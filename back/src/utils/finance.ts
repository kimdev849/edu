import { HttpError } from '../middleware/http';
import type {
  ComputedInvoiceStatus,
  Database,
  Discount,
  FeeKind,
  FeePeriodicity,
  FeeStructure,
  FinancialActivity,
  Installment,
  InstallmentPlan,
  InstallmentStatus,
  Invoice,
  Payment,
  PaymentAllocation,
  PaymentMethod,
  PaymentPolicy,
  SchoolClass,
  Student,
  StudentFee,
} from '../types';
import { clamp, normalize, percent, todayIso, uid } from './format';

// ---------------------------------------------------------------------------
// Libellés et périodicités
// ---------------------------------------------------------------------------

export const FEE_KIND_LABELS: Record<FeeKind, string> = {
  inscription: 'Frais d’inscription',
  reinscription: 'Frais de réinscription',
  scolarite: 'Frais de scolarité',
  autre: 'Autres frais',
};

export function normalizeFeeKind(value: unknown): FeeKind {
  return value === 'inscription' || value === 'reinscription' || value === 'scolarite' || value === 'autre'
    ? value
    : 'autre';
}

export const PERIODICITY_LABELS: Record<FeePeriodicity, string> = {
  unique: 'Paiement unique',
  mensuel: 'Mensuel',
  trimestriel: 'Trimestriel',
  annuel: 'Annuel',
};

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  espece: 'Espèces',
  mtn_momo: 'MTN Mobile Money',
  airtel_money: 'Airtel Money',
  mobile: 'Mobile money',
  virement: 'Virement bancaire',
  cheque: 'Chèque',
  autre: 'Autre moyen',
};

const MONTHS_FR = [
  'Janvier',
  'Février',
  'Mars',
  'Avril',
  'Mai',
  'Juin',
  'Juillet',
  'Août',
  'Septembre',
  'Octobre',
  'Novembre',
  'Décembre',
];

export function normalizePeriodicity(value: unknown): FeePeriodicity {
  return value === 'mensuel' || value === 'trimestriel' || value === 'annuel'
    ? value
    : 'unique';
}

export function normalizePaymentMethod(value: unknown): PaymentMethod {
  const raw = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (raw === 'mtn' || raw === 'mtn_momo' || raw === 'mtn-momo' || raw === 'mtn mobile money' || raw === 'momo') {
    return 'mtn_momo';
  }
  if (raw === 'airtel' || raw === 'airtel_money' || raw === 'airtel-money' || raw === 'airtel money') {
    return 'airtel_money';
  }
  return raw === 'mobile' || raw === 'virement' || raw === 'cheque' || raw === 'autre' ? raw : 'espece';
}

export function paymentMethodLabel(method: PaymentMethod, custom?: string): string {
  if (method === 'autre' && custom?.trim()) return custom.trim();
  return PAYMENT_METHOD_LABELS[method];
}

export function installmentCount(periodicity: FeePeriodicity, requested?: number): number {
  if (periodicity === 'mensuel') return clamp(Math.round(Number(requested) || 10), 1, 12);
  if (periodicity === 'trimestriel') return 3;
  return 1;
}

function addMonths(iso: string, months: number): string {
  const date = new Date(`${iso}T00:00:00`);
  const day = date.getDate();
  date.setDate(1);
  date.setMonth(date.getMonth() + months);
  const lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  date.setDate(Math.min(day, lastDay));
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export interface PeriodEntry {
  index: number;
  key: string;
  label: string;
  dueDate: string;
}

/**
 * Échéancier d'un frais : une entrée par période (mensuelle, trimestrielle ou
 * annuelle). La première échéance est fournie par le modèle tarifaire.
 */
export function buildPeriodSchedule(source: {
  periodicity: FeePeriodicity;
  installments?: number;
  firstDueDate: string;
  label: string;
}): PeriodEntry[] {
  const periodicity = normalizePeriodicity(source.periodicity);
  const count = installmentCount(periodicity, source.installments);
  const start = source.firstDueDate || todayIso();
  const entries: PeriodEntry[] = [];
  for (let index = 0; index < count; index += 1) {
    const dueDate =
      periodicity === 'mensuel'
        ? addMonths(start, index)
        : periodicity === 'trimestriel'
          ? addMonths(start, index * 3)
          : start;
    const month = MONTHS_FR[Number(dueDate.slice(5, 7)) - 1] ?? '';
    const periodLabel =
      periodicity === 'mensuel'
        ? `${month} ${dueDate.slice(0, 4)}`
        : periodicity === 'trimestriel'
          ? `${index + 1}${index === 0 ? 'er' : 'e'} trimestre`
          : 'Année scolaire';
    entries.push({
      index,
      key: `p${index + 1}`,
      label: `${source.label} — ${periodLabel}`,
      dueDate,
    });
  }
  return entries;
}

// ---------------------------------------------------------------------------
// Soldes et statuts calculés à partir des opérations enregistrées
// ---------------------------------------------------------------------------

interface PaymentLike {
  invoiceId?: string;
  amount: number;
  allocations?: PaymentAllocation[];
  status?: 'valide' | 'annule';
}

function allocationsOf(payment: PaymentLike): PaymentAllocation[] {
  if (Array.isArray(payment.allocations) && payment.allocations.length > 0) {
    return payment.allocations;
  }
  return payment.invoiceId ? [{ invoiceId: payment.invoiceId, amount: payment.amount }] : [];
}

export function validPayments(payments: PaymentLike[]): PaymentLike[] {
  return payments.filter((payment) => (payment.status ?? 'valide') === 'valide');
}

export function invoicePaidAmount(invoiceId: string, payments: PaymentLike[]): number {
  return validPayments(payments).reduce(
    (sum, payment) =>
      sum +
      allocationsOf(payment)
        .filter((allocation) => allocation.invoiceId === invoiceId)
        .reduce((total, allocation) => total + allocation.amount, 0),
    0,
  );
}

export function invoiceBalance(invoice: Invoice, payments: PaymentLike[]): number {
  return Math.max(0, Math.round(invoice.amount - invoicePaidAmount(invoice.id, payments)));
}

export function isInvoiceOverdue(invoice: Invoice, paid: number, today = todayIso()): boolean {
  return invoice.lifecycle !== 'brouillon' && invoice.lifecycle !== 'annulee' && paid < invoice.amount && invoice.dueDate < today;
}

export function computedInvoiceStatus(
  invoice: Invoice,
  payments: PaymentLike[],
  today = todayIso(),
): ComputedInvoiceStatus {
  if (invoice.lifecycle === 'annulee') return 'annulee';
  if (invoice.lifecycle === 'brouillon') return 'brouillon';
  const paid = invoicePaidAmount(invoice.id, payments);
  if (invoice.amount <= 0 || paid >= invoice.amount) return 'payee';
  if (paid > 0) return 'partielle';
  if (invoice.dueDate < today) return 'retard';
  return 'emise';
}

// ---------------------------------------------------------------------------
// Réductions
// ---------------------------------------------------------------------------

export function applicableDiscounts(
  db: Database,
  studentId: string,
  academicYearId: string,
  target: { categoryId: string | null; feeStructureId: string | null },
  date: string,
): Discount[] {
  return db.discounts.filter((discount) => {
    if (discount.studentId !== studentId || discount.academicYearId !== academicYearId) {
      return false;
    }
    if (discount.validFrom && discount.validFrom > date) return false;
    if (discount.validTo && discount.validTo < date) return false;
    if (discount.categoryId && discount.categoryId !== target.categoryId) return false;
    if (discount.feeStructureId && discount.feeStructureId !== target.feeStructureId) {
      return false;
    }
    return true;
  });
}

export function discountAmountFor(
  db: Database,
  studentId: string,
  academicYearId: string,
  gross: number,
  target: { categoryId: string | null; feeStructureId: string | null },
  date: string,
): number {
  if (gross <= 0) return 0;
  let total = 0;
  for (const discount of applicableDiscounts(db, studentId, academicYearId, target, date)) {
    const remaining = gross - total;
    if (remaining <= 0) break;
    if (discount.type === 'bourse' || discount.type === 'exoneration') {
      total += remaining;
    } else if (discount.type === 'pourcentage') {
      total += Math.round((gross * clamp(discount.value, 0, 100)) / 100);
    } else {
      total += clamp(Math.round(discount.value), 0, remaining);
    }
  }
  return clamp(Math.round(total), 0, gross);
}

// ---------------------------------------------------------------------------
// Génération des frais d'un élève (inscription / réinscription)
// ---------------------------------------------------------------------------

function levelOfStudent(db: Database, student: Student): string | null {
  const schoolClass = db.classes.find((item) => item.id === student.classId);
  return schoolClass?.levelId ?? null;
}

export type EnrollmentKind = 'inscription' | 'reinscription' | 'all';

function feeAppliesToEnrollment(fee: FeeStructure, kind: EnrollmentKind): boolean {
  if (kind === 'all') return true;
  const feeKind = fee.feeKind ?? 'autre';
  if (feeKind === 'autre' || feeKind === 'scolarite') return true;
  return feeKind === kind;
}

export function structuresForStudent(
  db: Database,
  student: Student,
  academicYearId: string,
  enrollmentKind: EnrollmentKind = 'all',
): FeeStructure[] {
  const levelId = levelOfStudent(db, student);
  const applicable = db.feeStructures.filter(
    (fee) =>
      fee.active &&
      fee.academicYearId === academicYearId &&
      feeAppliesToEnrollment(fee, enrollmentKind) &&
      (fee.classId === student.classId ||
        (fee.classId === null && fee.levelId === levelId) ||
        (fee.classId === null && fee.levelId === null)),
  );
  const specificity = (fee: FeeStructure) =>
    fee.classId === student.classId ? 3 : fee.levelId === levelId ? 2 : 1;
  const seen = new Set<string>();
  return applicable
    .slice()
    .sort((a, b) => specificity(b) - specificity(a) || a.label.localeCompare(b.label))
    .filter((fee) => {
      const key = `${fee.categoryId}|${fee.label}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

/**
 * Crée les tarifs individuels (StudentFee) manquants pour un élève et une année.
 * Les tarifs déjà appliqués ne sont jamais écrasés.
 */
export function buildStudentFees(
  db: Database,
  student: Student,
  academicYearId: string,
  actor: string,
  enrollmentKind: EnrollmentKind = 'all',
): StudentFee[] {
  const created: StudentFee[] = [];
  for (const structure of structuresForStudent(db, student, academicYearId, enrollmentKind)) {
    const exists = db.studentFees.some(
      (fee) =>
        fee.studentId === student.id &&
        fee.academicYearId === academicYearId &&
        fee.feeStructureId === structure.id,
    );
    if (exists) continue;
    const now = new Date().toISOString();
    const fee: StudentFee = {
      id: uid('sfee'),
      studentId: student.id,
      academicYearId,
      feeStructureId: structure.id,
      categoryId: structure.categoryId,
      label: structure.label,
      amount: structure.amount,
      periodicity: structure.periodicity,
      installments: structure.installments,
      firstDueDate: structure.firstDueDate,
      mandatory: structure.mandatory,
      createdAt: now,
      updatedAt: now,
      updatedBy: actor,
      feeKind: structure.feeKind ?? 'autre',
      originalAmount: structure.amount,
    };
    db.studentFees.push(fee);
    created.push(fee);
  }
  return created;
}

function logActivity(
  db: Database,
  activity: Omit<FinancialActivity, 'id' | 'date'> & { date?: string },
): void {
  db.financialActivities.push({
    ...activity,
    id: uid('fac'),
    date: activity.date ?? new Date().toISOString(),
  });
}

export function logFinancialActivity(
  db: Database,
  activity: Omit<FinancialActivity, 'id' | 'date'> & { date?: string },
): void {
  logActivity(db, activity);
}

/**
 * Génère les factures manquantes d'un élève à partir de ses tarifs individuels.
 * Aucune échéance déjà émise n'est recréée ni modifiée.
 */
export function generateStudentInvoices(
  db: Database,
  student: Student,
  academicYearId: string,
  actor: string,
  options: { studentFeeIds?: string[]; now?: string } = {},
): number {
  const now = options.now ?? todayIso();
  let created = 0;
  const fees = db.studentFees.filter(
    (fee) =>
      fee.studentId === student.id &&
      fee.academicYearId === academicYearId &&
      (!options.studentFeeIds || options.studentFeeIds.includes(fee.id)),
  );

  for (const fee of fees) {
    for (const entry of buildPeriodSchedule(fee)) {
      const periodKey = `${fee.id}|${entry.key}`;
      const exists = db.invoices.some(
        (invoice) =>
          invoice.studentId === student.id &&
          invoice.academicYearId === academicYearId &&
          invoice.periodKey === periodKey &&
          invoice.lifecycle !== 'annulee',
      );
      if (exists) continue;

      const grossAmount = Math.round(fee.amount);
      const discountAmount = discountAmountFor(
        db,
        student.id,
        academicYearId,
        grossAmount,
        { categoryId: fee.categoryId, feeStructureId: fee.feeStructureId },
        now,
      );
      const amount = Math.max(0, grossAmount - discountAmount);
      const invoice: Invoice = {
        id: uid('inv'),
        studentId: student.id,
        studentName: `${student.firstName} ${student.lastName}`,
        matricule: student.matricule,
        academicYearId,
        categoryId: fee.categoryId,
        feeStructureId: fee.feeStructureId,
        planId: null,
        installmentId: null,
        label: entry.label,
        lines: [{ label: entry.label, amount: grossAmount }],
        grossAmount,
        discountAmount,
        amount,
        periodicity: fee.periodicity,
        feeKind: fee.feeKind ?? 'autre',
        periodLabel: entry.label,
        periodKey,
        dueDate: entry.dueDate,
        lifecycle: 'emise',
        issuedAt: new Date().toISOString().slice(0, 10),
        createdAt: now,
      };
      db.invoices.push(invoice);
      if (discountAmount > 0) {
        logActivity(db, {
          type: 'reduction',
          title: 'Réduction appliquée',
          description: `${grossAmount.toLocaleString('fr-FR')} FCFA facturés, ${discountAmount.toLocaleString('fr-FR')} FCFA de réduction sur ${entry.label}`,
          amount: discountAmount,
          actor,
          studentId: student.id,
          invoiceId: invoice.id,
          paymentId: null,
        });
      }
      created += 1;
    }
  }

  if (created > 0) {
    logActivity(db, {
      type: 'facture',
      title: 'Facturation générée',
      description: `${created} facture(s) générée(s) pour ${student.firstName} ${student.lastName} (${student.matricule})`,
      amount: 0,
      actor,
      studentId: student.id,
      invoiceId: null,
      paymentId: null,
    });
  }
  return created;
}

/** Facturation complète d'une inscription : tarifs individuels puis échéances. */
export function applyFamilyDiscountRules(
  db: Database,
  student: Student,
  academicYearId: string,
  actor: string,
): void {
  const siblings = db.students.filter(
    (item) => item.status === 'actif' && familyKeyFor(item) === familyKeyFor(student),
  );
  if (siblings.length < 2) return;
  const ordered = siblings.slice().sort((a, b) => (a.enrollmentDate || a.createdAt).localeCompare(b.enrollmentDate || b.createdAt));
  const rank = ordered.findIndex((item) => item.id === student.id) + 1;
  if (rank < 1) return;
  const year = db.academicYears.find((item) => item.id === academicYearId);
  const scolariteCategory = db.feeCategories.find((category) => category.systemKind === 'scolarite');
  const rules = (db.familyDiscountRules ?? []).filter(
    (rule) =>
      rule.active &&
      (rule.academicYearId === null || rule.academicYearId === academicYearId) &&
      rule.fromChildRank <= rank,
  );
  for (const rule of rules) {
    const targetCategoryIds =
      rule.categoryIds && rule.categoryIds.length > 0
        ? rule.categoryIds
        : rule.scope === 'scolarite'
          ? [scolariteCategory?.id].filter(Boolean) as string[]
          : [null];
    for (const targetCategoryId of targetCategoryIds) {
      const already = db.discounts.some(
        (discount) =>
          discount.studentId === student.id &&
          discount.academicYearId === academicYearId &&
          (discount.categoryId ?? null) === (targetCategoryId ?? null) &&
          discount.reason.includes(`fdr:${rule.id}`),
      );
      if (already) continue;
      const discount: Discount = {
        id: uid('dsc'),
        studentId: student.id,
        academicYearId,
        categoryId: targetCategoryId,
        feeStructureId: null,
        type: rule.type,
        value: rule.value,
        amount: 0,
        reason: `Règle familiale automatique (fdr:${rule.id}) — ${rule.type === 'pourcentage' ? `${rule.value} %` : `${rule.value} FCFA`} à partir du ${rule.fromChildRank}e enfant`,
        grantedBy: actor,
        validFrom: year?.startDate ?? todayIso(),
        validTo: year?.endDate ?? '',
        createdAt: new Date().toISOString(),
      };
      db.discounts.push(discount);
      logFinancialActivity(db, {
        type: 'reduction',
        title: 'Réduction familiale automatique',
        description: `${student.firstName} ${student.lastName} — rang ${rank} dans la fratrie — ${discount.reason}`,
        amount: rule.value,
        actor,
        studentId: student.id,
        invoiceId: null,
        paymentId: null,
      });
    }
  }
}

export function enrollStudentFinances(
  db: Database,
  student: Student,
  academicYearId: string,
  actor: string,
  enrollmentKind: EnrollmentKind = 'all',
): { fees: number; invoices: number } {
  const fees = buildStudentFees(db, student, academicYearId, actor, enrollmentKind);
  applyFamilyDiscountRules(db, student, academicYearId, actor);
  const invoices = generateStudentInvoices(db, student, academicYearId, actor);
  return { fees: fees.length, invoices };
}

// ---------------------------------------------------------------------------
// Paramétrage des frais d'une classe (inscription, réinscription, scolarité)
// ---------------------------------------------------------------------------

const SYSTEM_CATEGORY_DEFS: Array<{ kind: FeeKind; name: string; description: string; periodicity: FeePeriodicity }> = [
  { kind: 'inscription', name: 'Frais d’inscription', description: 'Montant payé par un nouvel élève lors de sa première inscription.', periodicity: 'unique' },
  { kind: 'reinscription', name: 'Frais de réinscription', description: 'Montant payé par un ancien élève pour une nouvelle année scolaire.', periodicity: 'unique' },
  { kind: 'scolarite', name: 'Frais de scolarité', description: 'Écolage annuel de la classe.', periodicity: 'annuel' },
];

function ensureFeeCategories(db: Database): Record<FeeKind, string> {
  const result = {} as Record<FeeKind, string>;
  for (const def of SYSTEM_CATEGORY_DEFS) {
    let category = db.feeCategories.find((item) => item.systemKind === def.kind);
    if (!category) {
      const existing = db.feeCategories.find(
        (item) => item.name.trim().toLowerCase() === def.name.toLowerCase(),
      );
      if (existing) {
        existing.systemKind = def.kind;
        category = existing;
      }
    }
    if (!category) {
      category = {
        id: uid('cat'),
        name: def.name,
        description: def.description,
        defaultPeriodicity: def.periodicity,
        active: true,
        createdAt: new Date().toISOString(),
        systemKind: def.kind,
      };
      db.feeCategories.push(category);
    }
    result[def.kind] = category.id;
  }
  return result;
}

/**
 * Synchronise les trois frais d'une classe avec son paramétrage et son année.
 * Les factures et tarifs individuels déjà émis ne sont jamais modifiés.
 */
export function syncClassFeeStructures(
  db: Database,
  schoolClass: SchoolClass,
  actor: string,
): void {
  const year = db.academicYears.find((item) => item.id === schoolClass.academicYearId);
  if (!year) return;
  const hasConfigured = db.feeStructures.some(
    (fee) => fee.classId === schoolClass.id && fee.academicYearId === schoolClass.academicYearId && Boolean(fee.feeKind),
  );
  const total = (schoolClass.registrationFee ?? 0) + (schoolClass.reRegistrationFee ?? 0) + (schoolClass.tuitionFee ?? 0);
  if (total <= 0 && !hasConfigured) return;
  const categoryIds = ensureFeeCategories(db);
  const today = todayIso();
  const firstDueDate = year.startDate && year.startDate >= today ? year.startDate : today;
  const definitions: Array<{ kind: FeeKind; amount: number; label: string; periodicity: FeePeriodicity }> = [
    { kind: 'inscription', amount: schoolClass.registrationFee ?? 0, label: `Frais d’inscription — ${schoolClass.name}`, periodicity: 'unique' },
    { kind: 'reinscription', amount: schoolClass.reRegistrationFee ?? 0, label: `Frais de réinscription — ${schoolClass.name}`, periodicity: 'unique' },
    { kind: 'scolarite', amount: schoolClass.tuitionFee ?? 0, label: `Scolarité annuelle — ${schoolClass.name}`, periodicity: 'annuel' },
  ];
  for (const def of definitions) {
    const existing = db.feeStructures.find(
      (fee) =>
        fee.classId === schoolClass.id &&
        fee.academicYearId === schoolClass.academicYearId &&
        fee.feeKind === def.kind,
    );
    const amount = Math.max(0, Math.round(Number(def.amount) || 0));
    if (!existing) {
      if (amount <= 0) continue;
      const created: FeeStructure = {
        id: uid('fee'),
        categoryId: categoryIds[def.kind],
        academicYearId: schoolClass.academicYearId,
        levelId: null,
        classId: schoolClass.id,
        label: def.label,
        amount,
        periodicity: def.periodicity,
        installments: 1,
        firstDueDate,
        mandatory: true,
        active: true,
        createdAt: new Date().toISOString(),
        feeKind: def.kind,
      };
      db.feeStructures.push(created);
      logFinancialActivity(db, {
        type: 'tarif',
        title: 'Tarif de classe configuré',
        description: `${created.label} — ${amount.toLocaleString('fr-FR')} FCFA (${year.name})`,
        amount,
        actor,
        studentId: null,
        invoiceId: null,
        paymentId: null,
      });
      continue;
    }
    const previousAmount = existing.amount;
    const previousActive = existing.active;
    if (amount <= 0) {
      if (previousActive) {
        existing.active = false;
        existing.label = def.label;
        logFinancialActivity(db, {
          type: 'tarif',
          title: 'Tarif de classe désactivé',
          description: `${def.label} — les factures déjà émises restent inchangées`,
          amount: 0,
          actor,
          studentId: null,
          invoiceId: null,
          paymentId: null,
        });
      }
      continue;
    }
    if (previousAmount !== amount || !previousActive) {
      existing.amount = amount;
      existing.active = true;
      existing.label = def.label;
      existing.categoryId = categoryIds[def.kind];
      existing.periodicity = def.periodicity;
      existing.installments = 1;
      logFinancialActivity(db, {
        type: 'tarif',
        title: previousActive ? 'Tarif de classe modifié' : 'Tarif de classe réactivé',
        description: `${def.label} — ${previousAmount.toLocaleString('fr-FR')} → ${amount.toLocaleString('fr-FR')} FCFA (${year.name}, anciennes factures inchangées)`,
        amount,
        actor,
        studentId: null,
        invoiceId: null,
        paymentId: null,
      });
    }
  }
}

/** Régénère les factures non payées après modification d'un tarif individuel. */
export function regenerateUnpaidInvoices(
  db: Database,
  student: Student,
  academicYearId: string,
  studentFee: StudentFee,
  actor: string,
  reason: string,
): number {
  const paidInvoiceIds = new Set(
    db.payments
      .filter((payment) => (payment.status ?? 'valide') === 'valide')
      .flatMap((payment) => payment.allocations.map((allocation) => allocation.invoiceId)),
  );
  let cancelled = 0;
  db.invoices = db.invoices.map((invoice) => {
    if (
      invoice.studentId !== student.id ||
      invoice.academicYearId !== academicYearId ||
      invoice.feeStructureId !== studentFee.feeStructureId ||
      invoice.lifecycle === 'annulee' ||
      invoice.lifecycle === 'brouillon' ||
      paidInvoiceIds.has(invoice.id) ||
      invoicePaidAmount(invoice.id, db.payments) > 0
    ) {
      return invoice;
    }
    cancelled += 1;
    return {
      ...invoice,
      lifecycle: 'annulee',
      cancelledAt: new Date().toISOString(),
      cancelledBy: actor,
      cancelReason: reason,
    };
  });
  if (cancelled > 0) {
    logActivity(db, {
      type: 'ajustement',
      title: 'Factures annulées puis régénérées',
      description: `${cancelled} facture(s) non payée(s) annulée(s) pour appliquer le nouveau tarif de ${studentFee.label}`,
      amount: 0,
      actor,
      studentId: student.id,
      invoiceId: null,
      paymentId: null,
    });
  }
  return generateStudentInvoices(db, student, academicYearId, actor, {
    studentFeeIds: [studentFee.id],
  });
}

// ---------------------------------------------------------------------------
// Paiements
// ---------------------------------------------------------------------------

function financeError(message: string): HttpError {
  return new HttpError(/introuvable/i.test(message) ? 404 : 400, message);
}

export function nextReceiptNumber(db: Database): string {
  const year = new Date().getFullYear();
  const highest = db.payments.reduce((max, payment) => {
    const match = payment.receiptNumber?.match(/(\d+)$/);
    return match ? Math.max(max, Number(match[1])) : max;
  }, 0);
  return `REC-${year}-${String(highest + 1).padStart(4, '0')}`;
}

export function openInvoicesForStudent(
  db: Database,
  studentId: string,
  academicYearId?: string,
  feeKind?: FeeKind,
): Invoice[] {
  return db.invoices
    .filter(
      (invoice) =>
        invoice.studentId === studentId &&
        invoice.lifecycle !== 'annulee' &&
        invoice.lifecycle !== 'brouillon' &&
        (!academicYearId || invoice.academicYearId === academicYearId) &&
        (!feeKind || normalizeFeeKind(invoice.feeKind ?? 'autre') === feeKind) &&
        invoiceBalance(invoice, db.payments) > 0,
    )
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}

export interface PaymentInput {
  studentId: string;
  amount: number;
  method: PaymentMethod;
  methodLabel?: string;
  date?: string;
  note?: string;
  invoiceId?: string;
  allocations?: PaymentAllocation[];
  allowPartialInvoices?: boolean;
  payerName?: string;
  transactionRef?: string;
  idempotencyKey?: string;
  operationId?: string;
  /** Nature de frais ciblée par l'affectation automatique (ex. scolarité). */
  feeKind?: FeeKind;
  /** Trop-perçu explicitement autorisé et justifié (jamais silencieux). */
  overpaymentReason?: string;
}

export function recordPayment(
  db: Database,
  input: PaymentInput,
  actor: string,
): Payment {
  const student = db.students.find((item) => item.id === input.studentId);
  if (!student) throw financeError('Élève introuvable.');
  if (input.idempotencyKey) {
    const duplicate = db.payments.find((item) => item.idempotencyKey === input.idempotencyKey);
    if (duplicate) return duplicate;
  }
  const amount = Math.round(Number(input.amount));
  if (!Number.isFinite(amount) || amount <= 0) {
    throw financeError('Le montant doit être supérieur à zéro.');
  }
  const overpaymentReason = input.overpaymentReason?.trim() ?? '';

  const requested: PaymentAllocation[] = Array.isArray(input.allocations) && input.allocations.length > 0
    ? input.allocations.map((allocation) => ({
        invoiceId: allocation.invoiceId,
        amount: Math.round(Number(allocation.amount)),
      }))
    : input.invoiceId
      ? [{ invoiceId: input.invoiceId, amount }]
      : (() => {
          const allocations: PaymentAllocation[] = [];
          let remaining = amount;
          // Affectation par défaut : échéances impayées les plus anciennes d'abord.
          for (const invoice of openInvoicesForStudent(db, student.id, undefined, input.feeKind)) {
            if (remaining <= 0) break;
            const balance = invoiceBalance(invoice, db.payments);
            const share = Math.min(balance, remaining);
            if (share > 0) allocations.push({ invoiceId: invoice.id, amount: share });
            remaining -= share;
          }
          if (remaining > 0 && allocations.length === 0 && !overpaymentReason) {
            throw financeError('Aucune facture ouverte à régler pour cet élève.');
          }
          return allocations;
        })();

  if (requested.length === 0 && !overpaymentReason) {
    throw financeError('Aucune facture ouverte à régler pour cet élève.');
  }

  const total = requested.reduce((sum, allocation) => sum + allocation.amount, 0);
  if (total > amount) {
    throw financeError(
      `La répartition des paiements (${total.toLocaleString('fr-FR')} FCFA) ne peut pas dépasser le montant encaissé (${amount.toLocaleString('fr-FR')} FCFA).`,
    );
  }

  const validated: PaymentAllocation[] = [];
  const used = new Map<string, number>();
  for (const allocation of requested) {
    if (allocation.amount <= 0) {
      throw financeError('Chaque affectation doit être supérieure à zéro.');
    }
    const invoice = db.invoices.find((item) => item.id === allocation.invoiceId);
    if (!invoice) throw financeError('Facture introuvable.');
    if (invoice.studentId !== student.id) {
      throw financeError('La facture sélectionnée n’appartient pas à cet élève.');
    }
    if (invoice.lifecycle === 'annulee') throw financeError('Cette facture a été annulée.');
    if (invoice.lifecycle === 'brouillon') {
      throw financeError('Cette facture est encore en brouillon : émettez-la avant l’encaissement.');
    }
    const already = invoicePaidAmount(invoice.id, db.payments);
    const accounted = used.get(invoice.id) ?? 0;
    const balance = Math.max(0, invoice.amount - already - accounted);
    if (allocation.amount > balance && !overpaymentReason) {
      throw financeError(
        `Le montant dépasse le solde restant de ${invoice.label} (${balance.toLocaleString('fr-FR')} FCFA).`,
      );
    }
    const applied = Math.min(allocation.amount, balance);
    if (applied > 0) {
      used.set(invoice.id, accounted + applied);
      validated.push({ invoiceId: invoice.id, amount: applied });
    }
  }

  const allocatedTotal = validated.reduce((sum, allocation) => sum + allocation.amount, 0);
  const excess = amount - allocatedTotal;
  if (excess > 0 && !overpaymentReason) {
    throw financeError(
      `Le montant dépasse le solde dû de ${excess.toLocaleString('fr-FR')} FCFA : une opération explicitement autorisée et justifiée est requise.`,
    );
  }

  const payment: Payment = {
    id: uid('pay'),
    studentId: student.id,
    studentName: `${student.firstName} ${student.lastName}`,
    matricule: student.matricule,
    invoiceId: validated[0]?.invoiceId ?? '',
    amount,
    date: input.date || todayIso(),
    method: input.method,
    methodLabel: paymentMethodLabel(input.method, input.methodLabel),
    receiptNumber: nextReceiptNumber(db),
    recordedBy: actor,
    note: input.note ?? '',
    allocations: validated,
    status: 'valide',
    payerName: input.payerName?.trim() || student.parentName || '',
    transactionRef: input.transactionRef?.trim() || '',
    idempotencyKey: input.idempotencyKey,
    operationId: input.operationId,
    ...(excess > 0 ? { overpaymentAmount: excess, overpaymentReason } : {}),
  };
  db.payments.push(payment);

  logActivity(db, {
    type: 'paiement',
    title: 'Paiement enregistré',
    description: `${amount.toLocaleString('fr-FR')} FCFA encaissés pour ${payment.studentName} (${payment.matricule}) — reçu ${payment.receiptNumber}${excess > 0 ? ` (trop-perçu autorisé de ${excess.toLocaleString('fr-FR')} FCFA : ${overpaymentReason})` : ''}`,
    amount,
    actor,
    studentId: student.id,
    invoiceId: validated[0]?.invoiceId ?? null,
    paymentId: payment.id,
  });

  return payment;
}

export function cancelPayment(
  db: Database,
  paymentId: string,
  reason: string,
  actor: string,
): Payment {
  const payment = db.payments.find((item) => item.id === paymentId);
  if (!payment) throw financeError('Paiement introuvable.');
  if (payment.status === 'annule') throw financeError('Ce paiement est déjà annulé.');
  if (!reason.trim()) throw financeError('Le motif d’annulation est obligatoire.');

  const now = new Date().toISOString();
  payment.status = 'annule';
  payment.cancelledAt = now;
  payment.cancelledBy = actor;
  payment.cancelReason = reason.trim();

  logActivity(db, {
    type: 'annulation',
    title: 'Paiement annulé',
    description: `${payment.amount.toLocaleString('fr-FR')} FCFA annulés (reçu ${payment.receiptNumber}) — motif : ${reason.trim()}`,
    amount: payment.amount,
    actor,
    studentId: payment.studentId,
    invoiceId: payment.invoiceId || null,
    paymentId: payment.id,
  });
  return payment;
}

// ---------------------------------------------------------------------------
// Échéanciers
// ---------------------------------------------------------------------------

export interface InstallmentPlanInput {
  studentId: string;
  academicYearId: string;
  invoiceIds?: string[];
  count: number;
  firstDueDate: string;
  label?: string;
  note?: string;
  feeKind?: FeeKind;
}

export function createInstallmentPlan(
  db: Database,
  input: InstallmentPlanInput,
  actor: string,
): InstallmentPlan {
  const student = db.students.find((item) => item.id === input.studentId);
  if (!student) throw financeError('Élève introuvable.');
  const count = Math.round(Number(input.count));
  if (!Number.isFinite(count) || count < 1 || count > 24) {
    throw financeError('Le nombre de tranches doit être compris entre 1 et 24.');
  }
  if (!input.firstDueDate) throw financeError('La première échéance est obligatoire.');

  const open = openInvoicesForStudent(db, student.id, input.academicYearId, input.feeKind);
  const source = input.invoiceIds && input.invoiceIds.length > 0
    ? open.filter((invoice) => input.invoiceIds?.includes(invoice.id))
    : open;
  if (input.invoiceIds && source.length !== input.invoiceIds.length) {
    throw financeError('Toutes les factures sélectionnées doivent être ouvertes et appartenir à cet élève.');
  }
  if (source.length === 0) throw financeError('Aucune dette ouverte à rééchelonner.');

  const partiallyPaid = source.find(
    (invoice) => invoicePaidAmount(invoice.id, db.payments) > 0,
  );
  if (partiallyPaid) {
    throw financeError(
      `La facture « ${partiallyPaid.label} » a déjà reçu un paiement : rééchelonnez uniquement des factures non payées.`,
    );
  }

  const total = source.reduce((sum, invoice) => sum + invoiceBalance(invoice, db.payments), 0);
  if (total <= 0) throw financeError('Aucun montant restant à rééchelonner.');

  const planId = uid('plan');
  const label = input.label?.trim() || `Échéancier ${count} tranche(s)`;
  const shares: number[] = [];
  const base = Math.floor(total / count);
  for (let index = 0; index < count; index += 1) {
    shares.push(index === count - 1 ? total - base * (count - 1) : base);
  }

  const now = new Date().toISOString();
  const reason = `Rééchelonnement — ${label}`;
  source.forEach((invoice) => {
    invoice.lifecycle = 'annulee';
    invoice.cancelledAt = now;
    invoice.cancelledBy = actor;
    invoice.cancelReason = reason;
  });

  const plan: InstallmentPlan = {
    id: planId,
    studentId: student.id,
    academicYearId: input.academicYearId,
    label,
    totalAmount: total,
    installments: count,
    createdBy: actor,
    note: input.note ?? '',
    createdAt: now,
    status: 'actif',
  };
  db.installmentPlans.push(plan);

  shares.forEach((amount, index) => {
    const dueDate = addMonths(input.firstDueDate, index);
    const invoiceId = uid('inv');
    const invoice: Invoice = {
      id: invoiceId,
      studentId: student.id,
      studentName: `${student.firstName} ${student.lastName}`,
      matricule: student.matricule,
      academicYearId: input.academicYearId,
      categoryId: null,
      feeStructureId: null,
      planId,
      installmentId: null,
      label: `${label} — tranche ${index + 1}/${count}`,
      lines: [{ label: `Tranche ${index + 1}/${count}`, amount }],
      grossAmount: amount,
      discountAmount: 0,
      amount,
      periodicity: 'unique',
      periodLabel: `Tranche ${index + 1}/${count}`,
      periodKey: `${planId}|t${index + 1}`,
      dueDate,
      lifecycle: 'emise',
      issuedAt: now.slice(0, 10),
      createdAt: now,
    };
    db.invoices.push(invoice);
    const installment = {
      id: uid('inst'),
      planId,
      studentId: student.id,
      academicYearId: input.academicYearId,
      number: index + 1,
      label: `Tranche ${index + 1}/${count}`,
      amount,
      dueDate,
      invoiceId,
    };
    db.installments.push(installment);
    invoice.installmentId = installment.id;
  });

  logActivity(db, {
    type: 'echeancier',
    title: 'Échéancier créé',
    description: `${label} — ${count} tranche(s) pour ${total.toLocaleString('fr-FR')} FCFA`,
    amount: total,
    actor,
    studentId: student.id,
    invoiceId: null,
    paymentId: null,
  });
  return plan;
}

export function cancelInstallmentPlan(
  db: Database,
  planId: string,
  reason: string,
  actor: string,
): InstallmentPlan {
  const plan = db.installmentPlans.find((item) => item.id === planId);
  if (!plan) throw financeError('Échéancier introuvable.');
  if (plan.status === 'annule') throw financeError('Cet échéancier est déjà annulé.');
  if (!reason.trim()) throw financeError('Le motif d’annulation est obligatoire.');
  const now = new Date().toISOString();
  plan.status = 'annule';
  plan.cancelledAt = now;
  plan.cancelledBy = actor;
  plan.cancelReason = reason.trim();
  db.invoices = db.invoices.map((invoice) => {
    if (invoice.planId !== plan.id || invoice.lifecycle === 'annulee') return invoice;
    if (invoicePaidAmount(invoice.id, db.payments) > 0) return invoice;
    return {
      ...invoice,
      lifecycle: 'annulee',
      cancelledAt: now,
      cancelledBy: actor,
      cancelReason: `Échéancier annulé — ${reason.trim()}`,
    };
  });
  logActivity(db, {
    type: 'annulation',
    title: 'Échéancier annulé',
    description: `${plan.label} annulé — motif : ${reason.trim()}`,
    amount: plan.totalAmount,
    actor,
    studentId: plan.studentId,
    invoiceId: null,
    paymentId: null,
  });
  return plan;
}

// ---------------------------------------------------------------------------
// Compte financier de l'élève
// ---------------------------------------------------------------------------

export interface KindBalance {
  invoiced: number;
  paid: number;
  balance: number;
}

export interface StudentAccountSummary {
  invoiced: number;
  discounts: number;
  paid: number;
  balance: number;
  overdue: number;
  nextDueDate: string | null;
  recoveryRate: number;
  /** Soldes calculés séparément par nature de frais. */
  byKind: Record<FeeKind, KindBalance>;
}

export function emptyKindBalances(): Record<FeeKind, KindBalance> {
  return {
    inscription: { invoiced: 0, paid: 0, balance: 0 },
    reinscription: { invoiced: 0, paid: 0, balance: 0 },
    scolarite: { invoiced: 0, paid: 0, balance: 0 },
    autre: { invoiced: 0, paid: 0, balance: 0 },
  };
}

export function studentAccountSummary(
  db: Database,
  studentId: string,
  academicYearId?: string,
): StudentAccountSummary {
  const invoices = db.invoices.filter(
    (invoice) =>
      invoice.studentId === studentId &&
      invoice.lifecycle !== 'annulee' &&
      (!academicYearId || invoice.academicYearId === academicYearId),
  );
  const invoiced = invoices.reduce((sum, invoice) => sum + invoice.amount, 0);
  const discounts = invoices.reduce((sum, invoice) => sum + invoice.discountAmount, 0);
  const paid = invoices.reduce(
    (sum, invoice) => sum + invoicePaidAmount(invoice.id, db.payments),
    0,
  );
  const overdue = invoices.reduce(
    (sum, invoice) =>
      sum +
      (isInvoiceOverdue(invoice, invoicePaidAmount(invoice.id, db.payments))
        ? invoiceBalance(invoice, db.payments)
        : 0),
    0,
  );
  const nextDueDate =
    invoices
      .filter((invoice) => invoiceBalance(invoice, db.payments) > 0)
      .map((invoice) => invoice.dueDate)
      .sort()[0] ?? null;

  const byKind = emptyKindBalances();
  invoices.forEach((invoice) => {
    const kind = normalizeFeeKind(invoice.feeKind ?? 'autre');
    const invoicePaid = invoicePaidAmount(invoice.id, db.payments);
    byKind[kind].invoiced += invoice.amount;
    byKind[kind].paid += invoicePaid;
    byKind[kind].balance += Math.max(0, invoice.amount - invoicePaid);
  });

  return {
    invoiced,
    discounts,
    paid,
    balance: Math.max(0, invoiced - paid),
    overdue,
    nextDueDate,
    recoveryRate: percent(paid, invoiced),
    byKind,
  };
}

// ---------------------------------------------------------------------------
// Migration des données historiques
// ---------------------------------------------------------------------------

const LEGACY_CATEGORY_ID = 'cat_legacy';

/**
 * Complète les enregistrements historiques avec les champs du nouveau modèle.
 * Aucune facture, aucun paiement et aucun reçu existant n'est supprimé.
 */
type FinanceStore = Pick<
  Database,
  | 'feeCategories'
  | 'feeStructures'
  | 'studentFees'
  | 'invoices'
  | 'payments'
  | 'discounts'
  | 'familyDiscountRules'
  | 'installmentPlans'
  | 'installments'
  | 'reminders'
  | 'financialActivities'
  | 'expenses'
  | 'students'
  | 'classes'
>;

export function migrateFinanceData(db: FinanceStore): void {
  const now = new Date().toISOString();

  // Catégories de facturation par défaut disponibles pour chaque établissement.
  const defaultCategories: Array<{ name: string; description: string; periodicity: FeePeriodicity; systemKind?: FeeKind }> = [
    { name: 'Frais d’inscription', description: 'Montant payé par un nouvel élève lors de sa première inscription.', periodicity: 'unique', systemKind: 'inscription' },
    { name: 'Frais de réinscription', description: 'Montant payé par un ancien élève pour une nouvelle année scolaire.', periodicity: 'unique', systemKind: 'reinscription' },
    { name: 'Frais de scolarité', description: 'Écolage annuel de la classe.', periodicity: 'annuel', systemKind: 'scolarite' },
    { name: 'Frais d’examen', description: 'Frais liés aux examens et évaluations.', periodicity: 'unique' },
    { name: 'Frais de tenue', description: 'Frais d’uniforme et de tenue scolaire.', periodicity: 'unique' },
    { name: 'Frais de transport', description: 'Frais de transport scolaire.', periodicity: 'mensuel' },
    { name: 'Frais de fournitures', description: 'Frais de fournitures scolaires.', periodicity: 'unique' },
    { name: 'Frais divers', description: 'Autres frais divers.', periodicity: 'unique' },
  ];
  for (const def of defaultCategories) {
    const existing = db.feeCategories.find(
      (category) =>
        (def.systemKind && category.systemKind === def.systemKind) ||
        category.name.trim().toLowerCase() === def.name.toLowerCase(),
    );
    if (!existing) {
      db.feeCategories.push({
        id: uid('cat'),
        name: def.name,
        description: def.description,
        defaultPeriodicity: def.periodicity,
        active: true,
        createdAt: now,
        ...(def.systemKind ? { systemKind: def.systemKind } : {}),
      });
    } else {
      if (def.systemKind && !existing.systemKind) existing.systemKind = def.systemKind;
      if (!existing.description) existing.description = def.description;
    }
  }

  if (
    db.feeStructures.length > 0 &&
    db.feeStructures.some((fee) => !fee.categoryId) &&
    !db.feeCategories.some((category) => category.id === LEGACY_CATEGORY_ID)
  ) {
    db.feeCategories.push({
      id: LEGACY_CATEGORY_ID,
      name: 'Frais historiques',
      description: 'Catégorie créée lors de la migration des anciens frais.',
      defaultPeriodicity: 'unique',
      active: true,
      createdAt: now,
    });
  }

  db.feeStructures = db.feeStructures.map((fee) => ({
    ...fee,
    categoryId: fee.categoryId || LEGACY_CATEGORY_ID,
    classId: fee.classId ?? null,
    periodicity: normalizePeriodicity(fee.periodicity),
    installments: installmentCount(normalizePeriodicity(fee.periodicity), fee.installments),
    firstDueDate: fee.firstDueDate || (fee as { dueDate?: string }).dueDate || now.slice(0, 10),
    mandatory: fee.mandatory ?? true,
    active: fee.active ?? true,
    createdAt: fee.createdAt || now,
    ...(fee.feeKind ? { feeKind: normalizeFeeKind(fee.feeKind) } : {}),
  }));

  db.invoices = db.invoices.map((invoice) => {
    const student = db.students.find((item) => item.id === invoice.studentId);
    const gross = Math.round(Number(invoice.grossAmount ?? invoice.amount) || 0);
    const discount = Math.round(Number(invoice.discountAmount) || 0);
    return {
      ...invoice,
      studentName:
        invoice.studentName || (student ? `${student.firstName} ${student.lastName}` : 'Élève supprimé'),
      matricule: invoice.matricule || student?.matricule || '—',
      categoryId: invoice.categoryId ?? null,
      feeStructureId: invoice.feeStructureId ?? null,
      planId: invoice.planId ?? null,
      installmentId: invoice.installmentId ?? null,
      lines: Array.isArray(invoice.lines) && invoice.lines.length > 0
        ? invoice.lines
        : [{ label: invoice.label, amount: gross }],
      grossAmount: gross,
      discountAmount: discount,
      amount: Math.max(0, Math.round(Number(invoice.amount ?? gross - discount) || 0)),
      periodicity: normalizePeriodicity(invoice.periodicity),
      periodLabel: invoice.periodLabel || invoice.label,
      periodKey: invoice.periodKey || invoice.id,
      lifecycle: invoice.lifecycle ?? 'emise',
      issuedAt: invoice.issuedAt || (invoice.createdAt ?? now).slice(0, 10),
      createdAt: invoice.createdAt || now,
    };
  });
  db.invoices = db.invoices.map((invoice) => {
    if (invoice.feeKind) return { ...invoice, feeKind: normalizeFeeKind(invoice.feeKind) };
    const structure = db.feeStructures.find((fee) => fee.id === invoice.feeStructureId);
    if (structure?.feeKind) return { ...invoice, feeKind: structure.feeKind };
    const category = db.feeCategories.find((item) => item.id === invoice.categoryId);
    if (category?.systemKind) return { ...invoice, feeKind: category.systemKind };
    return invoice;
  });

  const invoiceById = new Map(db.invoices.map((invoice) => [invoice.id, invoice]));
  db.payments = db.payments.map((payment) => {
    const student = db.students.find((item) => item.id === payment.studentId);
    const allocations =
      Array.isArray(payment.allocations) && payment.allocations.length > 0
        ? payment.allocations
        : payment.invoiceId && invoiceById.has(payment.invoiceId)
          ? [{ invoiceId: payment.invoiceId, amount: Number(payment.amount) }]
          : [];
    return {
      ...payment,
      studentName:
        payment.studentName || (student ? `${student.firstName} ${student.lastName}` : 'Élève supprimé'),
      matricule: payment.matricule || student?.matricule || '—',
      method: normalizePaymentMethod(payment.method),
      methodLabel: payment.methodLabel || PAYMENT_METHOD_LABELS[normalizePaymentMethod(payment.method)],
      allocations,
      status: payment.status ?? 'valide',
    };
  });

  db.expenses = db.expenses.map((expense) => ({
    ...expense,
    method: normalizePaymentMethod(expense.method),
    methodLabel: expense.methodLabel || PAYMENT_METHOD_LABELS[normalizePaymentMethod(expense.method)],
  }));

  db.studentFees = (db.studentFees ?? []).map((fee) => {
    const structure = db.feeStructures.find((item) => item.id === fee.feeStructureId);
    const category = db.feeCategories.find((item) => item.id === fee.categoryId);
    return {
      ...fee,
      periodicity: normalizePeriodicity(fee.periodicity),
      installments: installmentCount(normalizePeriodicity(fee.periodicity), fee.installments),
      firstDueDate: fee.firstDueDate || fee.createdAt?.slice(0, 10) || now.slice(0, 10),
      mandatory: fee.mandatory ?? true,
      updatedAt: fee.updatedAt || fee.createdAt || now,
      updatedBy: fee.updatedBy || 'Migration',
      feeKind: normalizeFeeKind(fee.feeKind ?? structure?.feeKind ?? category?.systemKind ?? 'autre'),
      originalAmount: fee.originalAmount ?? fee.amount,
    };
  });

  db.discounts = db.discounts ?? [];
  db.familyDiscountRules = db.familyDiscountRules ?? [];
  db.installmentPlans = db.installmentPlans ?? [];
  db.installments = db.installments ?? [];
  db.reminders = db.reminders ?? [];
  db.financialActivities = db.financialActivities ?? [];
}

/** Total restant dû sur l'ensemble des factures actives. */
export function totalOutstanding(db: Database): number {
  return db.invoices
    .filter((invoice) => invoice.lifecycle !== 'annulee')
    .reduce((sum, invoice) => sum + invoiceBalance(invoice, db.payments), 0);
}

/** Soldes utilisés pour les rapports : factures annulées exclues. */
export function activeInvoices(db: Database): Invoice[] {
  return db.invoices.filter((invoice) => invoice.lifecycle !== 'annulee');
}

/** Montant encaissé sur une période (paiements valides uniquement). */
export function paymentsBetween(db: Database, from: string, to: string): Payment[] {
  return db.payments.filter(
    (payment) => payment.status === 'valide' && payment.date >= from && payment.date <= to,
  );
}

// ---------------------------------------------------------------------------
// Lignes enrichies pour l'API et l'interface
// ---------------------------------------------------------------------------

export interface InvoiceRowModel {
  invoice: Invoice;
  studentName: string;
  matricule: string;
  className: string;
  levelId: string | null;
  paid: number;
  balance: number;
  status: ComputedInvoiceStatus;
  overdue: boolean;
}

export interface InvoiceFilters {
  search?: string;
  classId?: string;
  levelId?: string;
  status?: string;
  categoryId?: string;
  academicYearId?: string;
  studentId?: string;
  from?: string;
  to?: string;
  includeCancelled?: boolean;
}

function matchesStudentScope(
  db: Database,
  studentId: string,
  filters: { classId?: string; levelId?: string; search?: string; studentName?: string },
): boolean {
  const student = db.students.find((item) => item.id === studentId);
  const schoolClass = db.classes.find((item) => item.id === student?.classId);
  if (filters.classId && student?.classId !== filters.classId) return false;
  if (filters.levelId && schoolClass?.levelId !== filters.levelId) return false;
  return true;
}

export function buildInvoiceRows(db: Database, filters: InvoiceFilters = {}): InvoiceRowModel[] {
  return db.invoices
    .filter((invoice) => {
      if (invoice.lifecycle === 'annulee' && !filters.includeCancelled) return false;
      if (filters.categoryId && invoice.categoryId !== filters.categoryId) return false;
      if (filters.academicYearId && invoice.academicYearId !== filters.academicYearId) {
        return false;
      }
      if (filters.studentId && invoice.studentId !== filters.studentId) return false;
      if (filters.classId && !matchesStudentScope(db, invoice.studentId, { classId: filters.classId })) {
        return false;
      }
      if (filters.levelId && !matchesStudentScope(db, invoice.studentId, { levelId: filters.levelId })) {
        return false;
      }
      if (filters.from && invoice.dueDate < filters.from) return false;
      if (filters.to && invoice.dueDate > filters.to) return false;
      if (filters.search) {
        const haystack = `${invoice.studentName} ${invoice.matricule} ${invoice.label} ${invoice.periodLabel}`.toLowerCase();
        const needle = filters.search
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '');
        if (!haystack.normalize('NFD').replace(/[\u0300-\u036f]/g, '').includes(needle)) return false;
      }
      return true;
    })
    .map((invoice) => {
      const student = db.students.find((item) => item.id === invoice.studentId) ?? null;
      const schoolClass = db.classes.find((item) => item.id === student?.classId);
      const paid = invoicePaidAmount(invoice.id, db.payments);
      const balance = Math.max(0, Math.round(invoice.amount - paid));
      return {
        invoice,
        studentName: invoice.studentName || (student ? `${student.firstName} ${student.lastName}` : 'Élève supprimé'),
        matricule: invoice.matricule || student?.matricule || '—',
        className: schoolClass?.name ?? '—',
        levelId: schoolClass?.levelId ?? null,
        paid,
        balance,
        status: computedInvoiceStatus(invoice, db.payments),
        overdue: isInvoiceOverdue(invoice, paid),
      };
    })
    .filter((row) =>
      filters.status
        ? filters.status === 'retard'
          ? row.overdue
          : row.status === filters.status
        : true,
    )
    .sort((a, b) => a.invoice.dueDate.localeCompare(b.invoice.dueDate));
}

export interface PaymentRowModel extends Payment {
  studentName: string;
  matricule: string;
  className: string;
  allocationsDetailed: Array<{ invoiceId: string; label: string; amount: number }>;
}

export interface PaymentFilters {
  search?: string;
  classId?: string;
  method?: string;
  from?: string;
  to?: string;
  academicYearId?: string;
  studentId?: string;
  status?: string;
}

export function buildPaymentRows(db: Database, filters: PaymentFilters = {}): PaymentRowModel[] {
  const validIds = new Set(activeInvoices(db).map((invoice) => invoice.id));
  return db.payments
    .filter((payment) => {
      if (filters.method && payment.method !== filters.method) return false;
      if (filters.status && (payment.status ?? 'valide') !== filters.status) return false;
      if (filters.from && payment.date < filters.from) return false;
      if (filters.to && payment.date > filters.to) return false;
      if (filters.studentId && payment.studentId !== filters.studentId) return false;
      if (filters.academicYearId) {
        const hasYear = payment.allocations.some((allocation) => {
          const invoice = db.invoices.find((item) => item.id === allocation.invoiceId);
          return invoice?.academicYearId === filters.academicYearId;
        });
        if (!hasYear) return false;
      }
      if (filters.classId && !matchesStudentScope(db, payment.studentId, { classId: filters.classId })) {
        return false;
      }
      if (filters.search) {
        const haystack = `${payment.studentName} ${payment.matricule} ${payment.receiptNumber}`.toLowerCase();
        if (!haystack.includes(filters.search.toLowerCase())) return false;
      }
      return true;
    })
    .map((payment) => {
      const student = db.students.find((item) => item.id === payment.studentId) ?? null;
      const schoolClass = db.classes.find((item) => item.id === student?.classId);
      return {
        ...payment,
        studentName: payment.studentName || (student ? `${student.firstName} ${student.lastName}` : 'Élève supprimé'),
        matricule: payment.matricule || student?.matricule || '—',
        className: schoolClass?.name ?? '—',
        allocationsDetailed: payment.allocations
          .filter((allocation) => validIds.has(allocation.invoiceId) || true)
          .map((allocation) => {
            const invoice = db.invoices.find((item) => item.id === allocation.invoiceId);
            return {
              invoiceId: allocation.invoiceId,
              label: invoice ? `${invoice.label}` : 'Facture supprimée',
              amount: allocation.amount,
            };
          }),
      };
    })
    .sort((a, b) => b.date.localeCompare(a.date));
}

export interface StudentAccount {
  studentId: string;
  academicYearId: string | null;
  studentName: string;
  matricule: string;
  className: string;
  yearName: string;
  summary: StudentAccountSummary;
  invoices: InvoiceRowModel[];
  payments: PaymentRowModel[];
  receipts: PaymentRowModel[];
  discounts: Discount[];
  plans: InstallmentPlan[];
  installments: Array<{
    id: string;
    planId: string;
    planLabel: string;
    number: number;
    label: string;
    amount: number;
    dueDate: string;
    invoiceId: string;
    paid: number;
    balance: number;
    status: ComputedInvoiceStatus | 'payee' | 'partielle' | 'retard';
  }>;
  activities: FinancialActivity[];
}

export function buildStudentAccount(
  db: Database,
  studentId: string,
  academicYearId?: string,
): StudentAccount {
  const student = db.students.find((item) => item.id === studentId) ?? null;
  const schoolClass = db.classes.find((item) => item.id === student?.classId);
  const year = academicYearId
    ? db.academicYears.find((item) => item.id === academicYearId)
    : db.academicYears.find((item) => item.isActive);
  const yearFilter = year?.id;

  const invoices = buildInvoiceRows(db, { studentId, academicYearId: yearFilter });
  const payments = buildPaymentRows(db, { studentId, academicYearId: yearFilter });
  const plans = db.installmentPlans.filter(
    (plan) =>
      plan.studentId === studentId && (!yearFilter || plan.academicYearId === yearFilter),
  );
  const planIds = new Set(plans.map((plan) => plan.id));

  return {
    studentId,
    academicYearId: yearFilter ?? null,
    studentName: student ? `${student.firstName} ${student.lastName}` : 'Élève supprimé',
    matricule: student?.matricule ?? '—',
    className: schoolClass?.name ?? '—',
    yearName: year?.name ?? 'Toutes les années',
    summary: studentAccountSummary(db, studentId, yearFilter),
    invoices,
    payments,
    receipts: payments,
    discounts: db.discounts.filter(
      (discount) =>
        discount.studentId === studentId &&
        (!yearFilter || discount.academicYearId === yearFilter),
    ),
    plans,
    installments: db.installments
      .filter((installment) => installment.studentId === studentId && planIds.has(installment.planId))
      .map((installment) => {
        const invoice = db.invoices.find((item) => item.id === installment.invoiceId);
        const paid = invoice ? invoicePaidAmount(invoice.id, db.payments) : 0;
        const balance = invoice ? Math.max(0, invoice.amount - paid) : installment.amount;
        const plan = plans.find((item) => item.id === installment.planId);
        const status: ComputedInvoiceStatus =
          balance <= 0
            ? 'payee'
            : paid > 0
              ? 'partielle'
              : installment.dueDate < todayIso()
                ? 'retard'
                : 'emise';
        return {
          id: installment.id,
          planId: installment.planId,
          planLabel: plan?.label ?? '—',
          number: installment.number,
          label: installment.label,
          amount: installment.amount,
          dueDate: installment.dueDate,
          invoiceId: installment.invoiceId,
          paid,
          balance,
          status,
        };
      })
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
    activities: db.financialActivities
      .filter(
        (activity) =>
          activity.studentId === studentId &&
          (!yearFilter ||
            activity.invoiceId === null ||
            db.invoices.find((invoice) => invoice.id === activity.invoiceId)?.academicYearId === yearFilter),
      )
      .sort((a, b) => b.date.localeCompare(a.date)),
  };
}

export function debtRows(db: Database, filters: InvoiceFilters = {}): Array<
  InvoiceRowModel & {
    daysLate: number;
    parentName: string;
    parentPhone: string;
    parentEmail: string;
  }
> {
  const today = todayIso();
  return buildInvoiceRows(db, filters)
    .filter((row) => row.balance > 0)
    .map((row) => {
      const student = db.students.find((item) => item.id === row.invoice.studentId);
      const daysLate =
        row.invoice.dueDate < today
          ? Math.max(
              0,
              Math.round(
                (Date.parse(`${today}T00:00:00`) -
                  Date.parse(`${row.invoice.dueDate}T00:00:00`)) /
                  86_400_000,
              ),
            )
          : 0;
      return {
        ...row,
        daysLate,
        parentName: student?.parentName ?? '—',
        parentPhone: student?.parentPhone ?? '—',
        parentEmail: student?.parentEmail ?? '—',
      };
    })
    .sort((a, b) => b.daysLate - a.daysLate || b.balance - a.balance);
}

// ---------------------------------------------------------------------------
// Transactions logiques et politiques de paiement
// ---------------------------------------------------------------------------

/**
 * Exécute une opération financière sur une copie cohérente des données puis
 * applique le résultat uniquement en cas de succès (rollback automatique en cas
 * d'erreur). Garantit qu'un encaissement et ses mises à jour restent solidaires.
 */
export function runTransaction<T>(db: Database, fn: (draft: Database) => T): T {
  const draft = JSON.parse(JSON.stringify(db)) as Database;
  const result = fn(draft);
  Object.assign(db, draft);
  return result;
}

export function defaultPaymentPolicy(academicYearId: string, actor: string): PaymentPolicy {
  const now = new Date().toISOString();
  return {
    id: uid('pol'),
    academicYearId,
    levelId: null,
    classId: null,
    minInitialType: 'montant',
    minInitialValue: 0,
    defaultInstallments: 3,
    frequencyMonths: 1,
    defaultDueDates: [],
    allowFreePayment: true,
    allowInstallments: true,
    allowDeferral: true,
    allowScheduleEdit: true,
    allowEnrollWithoutPayment: true,
    createdAt: now,
    updatedAt: now,
    updatedBy: actor,
  };
}

export function normalizePaymentPolicy(
  db: Database,
  input: Partial<PaymentPolicy>,
  actor: string,
): PaymentPolicy {
  const yearId = input.academicYearId ?? '';
  if (!db.academicYears.some((year) => year.id === yearId)) {
    throw financeError('Année scolaire introuvable pour la politique de paiement.');
  }
  const levelId = input.levelId || null;
  const classId = input.classId || null;
  if (levelId && !db.levels.some((level) => level.id === levelId)) {
    throw financeError('Niveau introuvable pour la politique de paiement.');
  }
  if (classId && !db.classes.some((schoolClass) => schoolClass.id === classId)) {
    throw financeError('Classe introuvable pour la politique de paiement.');
  }
  if (classId && levelId) {
    const schoolClass = db.classes.find((item) => item.id === classId);
    if (schoolClass?.levelId !== levelId) throw financeError('La classe ne correspond pas au niveau choisi.');
  }
  const minInitialType = input.minInitialType === 'pourcentage' ? 'pourcentage' : 'montant';
  const minInitialValue = Math.round(Number(input.minInitialValue) || 0);
  if (minInitialValue < 0) throw financeError('Le minimum à l’inscription ne peut pas être négatif.');
  if (minInitialType === 'pourcentage' && minInitialValue > 100) {
    throw financeError('Le pourcentage minimum ne peut pas dépasser 100 %.');
  }
  const defaultInstallments = Math.round(Number(input.defaultInstallments) || 1);
  if (defaultInstallments < 1 || defaultInstallments > 24) {
    throw financeError('Le nombre de tranches par défaut doit être compris entre 1 et 24.');
  }
  const frequencyMonths = Math.round(Number(input.frequencyMonths) || 1);
  if (frequencyMonths < 1 || frequencyMonths > 12) {
    throw financeError('La fréquence des paiements doit être comprise entre 1 et 12 mois.');
  }
  const defaultDueDates = Array.isArray(input.defaultDueDates)
    ? input.defaultDueDates.filter((date): date is string => typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)).sort()
    : [];
  const existing = input.id ? (db.paymentPolicies ?? []).find((item) => item.id === input.id) : undefined;
  const now = new Date().toISOString();
  return {
    id: existing?.id ?? input.id ?? uid('pol'),
    academicYearId: yearId,
    levelId,
    classId,
    minInitialType,
    minInitialValue,
    defaultInstallments,
    frequencyMonths,
    defaultDueDates,
    allowFreePayment: input.allowFreePayment ?? existing?.allowFreePayment ?? true,
    allowInstallments: input.allowInstallments ?? existing?.allowInstallments ?? true,
    allowDeferral: input.allowDeferral ?? existing?.allowDeferral ?? true,
    allowScheduleEdit: input.allowScheduleEdit ?? existing?.allowScheduleEdit ?? true,
    allowEnrollWithoutPayment: input.allowEnrollWithoutPayment ?? existing?.allowEnrollWithoutPayment ?? true,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    updatedBy: actor,
  };
}

export function resolvePaymentPolicy(
  db: Database,
  academicYearId: string,
  target: { classId?: string | null; levelId?: string | null } = {},
): PaymentPolicy | null {
  const policies = (db.paymentPolicies ?? []).filter((policy) => policy.academicYearId === academicYearId);
  const classId = target.classId ?? null;
  let levelId = target.levelId ?? null;
  if (!levelId && classId) levelId = db.classes.find((item) => item.id === classId)?.levelId ?? null;
  if (classId) {
    const byClass = policies.find((policy) => policy.classId === classId);
    if (byClass) return byClass;
  }
  if (levelId) {
    const byLevel = policies.find((policy) => !policy.classId && policy.levelId === levelId);
    if (byLevel) return byLevel;
  }
  return policies.find((policy) => !policy.classId && !policy.levelId) ?? null;
}

// ---------------------------------------------------------------------------
// Inscription : aperçu des frais et application financière
// ---------------------------------------------------------------------------

export interface FeePreviewLine {
  feeStructureId: string | null;
  categoryId: string;
  categoryName: string;
  label: string;
  feeKind: FeeKind;
  periodicity: FeePeriodicity;
  periods: number;
  gross: number;
  discount: number;
  net: number;
}

export interface EnrollmentPreview {
  classId: string;
  academicYearId: string;
  enrollmentKind: EnrollmentKind;
  items: FeePreviewLine[];
  totals: { gross: number; discount: number; net: number };
  /** Totaux nets par nature de frais (inscription, réinscription, scolarité, autre). */
  kindTotals: Record<FeeKind, number>;
  policy: PaymentPolicy | null;
  minInitialAmount: number;
  existingDiscounts: Discount[];
}

export function computeEnrollmentPreview(
  db: Database,
  classId: string,
  academicYearId: string,
  studentId?: string,
  enrollmentKind: EnrollmentKind = 'all',
): EnrollmentPreview {
  const schoolClass = db.classes.find((item) => item.id === classId);
  if (!schoolClass) throw financeError('Classe introuvable.');
  const levelId = schoolClass.levelId;
  const applicable = db.feeStructures.filter(
    (fee) =>
      fee.active &&
      fee.academicYearId === academicYearId &&
      feeAppliesToEnrollment(fee, enrollmentKind) &&
      (fee.classId === classId ||
        (fee.classId === null && fee.levelId === levelId) ||
        (fee.classId === null && fee.levelId === null)),
  );
  const specificity = (fee: FeeStructure) => (fee.classId === classId ? 3 : fee.levelId === levelId ? 2 : 1);
  const seen = new Set<string>();
  const structures = applicable
    .slice()
    .sort((a, b) => specificity(b) - specificity(a) || a.label.localeCompare(b.label))
    .filter((fee) => {
      const key = `${fee.categoryId}|${fee.label}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  const today = todayIso();
  const items: FeePreviewLine[] = structures.map((structure) => {
    const schedule = buildPeriodSchedule(structure);
    let gross = 0;
    let discount = 0;
    for (const _entry of schedule) {
      void _entry;
      const amount = Math.round(structure.amount);
      gross += amount;
      if (studentId) {
        discount += discountAmountFor(db, studentId, academicYearId, amount, {
          categoryId: structure.categoryId,
          feeStructureId: structure.id,
        }, today);
      }
    }
    const category = db.feeCategories.find((item) => item.id === structure.categoryId);
    return {
      feeStructureId: structure.id,
      categoryId: structure.categoryId,
      categoryName: category?.name ?? 'Autres frais',
      label: structure.label,
      feeKind: normalizeFeeKind(structure.feeKind ?? 'autre'),
      periodicity: structure.periodicity,
      periods: schedule.length,
      gross,
      discount,
      net: Math.max(0, gross - discount),
    };
  });
  const totals = items.reduce(
    (acc, item) => ({
      gross: acc.gross + item.gross,
      discount: acc.discount + item.discount,
      net: acc.net + item.net,
    }),
    { gross: 0, discount: 0, net: 0 },
  );
  const kindTotals: Record<FeeKind, number> = { inscription: 0, reinscription: 0, scolarite: 0, autre: 0 };
  items.forEach((item) => {
    kindTotals[item.feeKind] += item.net;
  });
  const policy = resolvePaymentPolicy(db, academicYearId, { classId });
  const minInitialAmount = policy
    ? policy.minInitialType === 'pourcentage'
      ? Math.round((totals.net * policy.minInitialValue) / 100)
      : policy.minInitialValue
    : 0;
  return {
    classId,
    academicYearId,
    enrollmentKind,
    items,
    totals,
    kindTotals,
    policy,
    minInitialAmount,
    existingDiscounts: studentId
      ? db.discounts.filter((discount) => discount.studentId === studentId && discount.academicYearId === academicYearId)
      : [],
  };
}

export interface EnrollmentDiscountInput {
  type: Discount['type'];
  value?: number;
  reason?: string;
  categoryId?: string | null;
  feeStructureId?: string | null;
  validFrom?: string;
  validTo?: string;
}

export interface EnrollmentFinanceOptions {
  /** Inscription (nouvel élève) ou réinscription (ancien élève). */
  enrollmentKind?: EnrollmentKind;
  initialPayment?: {
    amount?: number;
    method?: PaymentMethod;
    methodLabel?: string;
    date?: string;
    note?: string;
    payerName?: string;
    transactionRef?: string;
    idempotencyKey?: string;
    /** Nature des frais à régler en priorité (scolarité, inscription…). */
    feeKind?: FeeKind;
    overpaymentReason?: string;
  } | null;
  discounts?: EnrollmentDiscountInput[];
  plan?: {
    label?: string;
    note?: string;
    installments: Array<{ amount: number; dueDate: string; label?: string }>;
  } | null;
  /** Justification explicite pour déroger à la politique de paiement. */
  overridePolicyReason?: string;
}

export function applyEnrollmentFinances(
  db: Database,
  student: Student,
  academicYearId: string,
  actor: string,
  options: EnrollmentFinanceOptions = {},
): {
  fees: number;
  invoices: number;
  discounts: Discount[];
  payment: Payment | null;
  plan: InstallmentPlan | null;
} {
  const createdDiscounts: Discount[] = [];
  const now = new Date().toISOString();
  for (const entry of options.discounts ?? []) {
    if (!entry || !entry.type) continue;
    const type = entry.type;
    if (!['pourcentage', 'montant', 'bourse', 'exoneration'].includes(type)) {
      throw financeError('Type de réduction invalide.');
    }
    const value = Math.round(Number(entry.value) || 0);
    if (type === 'pourcentage' && !(value > 0 && value <= 100)) {
      throw financeError('Le pourcentage doit être compris entre 1 et 100.');
    }
    if (type === 'montant' && !(value > 0)) {
      throw financeError('Le montant de la réduction doit être supérieur à zéro.');
    }
    const reason = entry.reason?.trim() || (type === 'bourse' ? 'Bourse' : type === 'exoneration' ? 'Exonération' : 'Réduction à l’inscription');
    if (entry.categoryId && !db.feeCategories.some((category) => category.id === entry.categoryId)) {
      throw financeError('Catégorie de frais introuvable.');
    }
    const discount: Discount = {
      id: uid('dsc'),
      studentId: student.id,
      academicYearId,
      categoryId: entry.categoryId || null,
      feeStructureId: entry.feeStructureId || null,
      type,
      value: type === 'montant' || type === 'pourcentage' ? value : 0,
      amount: 0,
      reason,
      grantedBy: actor,
      validFrom: entry.validFrom || todayIso(),
      validTo: entry.validTo || '',
      createdAt: now,
    };
    db.discounts.push(discount);
    createdDiscounts.push(discount);
    logActivity(db, {
      type: 'reduction',
      title: 'Réduction accordée à l’inscription',
      description: `${reason} — ${student.firstName} ${student.lastName}`,
      amount: discount.value,
      actor,
      studentId: student.id,
      invoiceId: null,
      paymentId: null,
    });
  }

  const enrollmentKind = options.enrollmentKind ?? 'inscription';
  const fees = buildStudentFees(db, student, academicYearId, actor, enrollmentKind);
  const invoices = generateStudentInvoices(db, student, academicYearId, actor);

  let payment: Payment | null = null;
  const policy = resolvePaymentPolicy(db, academicYearId, { classId: student.classId });
  const override = options.overridePolicyReason?.trim() || '';
  if (options.initialPayment) {
    const amount = Math.round(Number(options.initialPayment.amount) || 0);
    if (amount > 0) {
      if (student.classId && policy && !override) {
        const preview = computeEnrollmentPreview(db, student.classId, academicYearId, student.id, enrollmentKind);
        if (preview.minInitialAmount > 0 && amount < preview.minInitialAmount) {
          throw financeError(
            `Le montant minimum à verser à l’inscription est de ${preview.minInitialAmount.toLocaleString('fr-FR')} FCFA (politique de paiement).`,
          );
        }
      }
      payment = recordPayment(
        db,
        {
          studentId: student.id,
          amount,
          method: normalizePaymentMethod(options.initialPayment.method),
          methodLabel: options.initialPayment.methodLabel,
          date: options.initialPayment.date,
          note: options.initialPayment.note || 'Versement à l’inscription',
          payerName: options.initialPayment.payerName,
          transactionRef: options.initialPayment.transactionRef,
          idempotencyKey: options.initialPayment.idempotencyKey,
          feeKind: options.initialPayment.feeKind,
          overpaymentReason: options.initialPayment.overpaymentReason,
        },
        actor,
      );
    } else if (policy && !policy.allowEnrollWithoutPayment && !override) {
      throw financeError('Une politique de paiement exige un versement initial : inscrivez l’élève avec un montant ou justifiez la dérogation.');
    }
  }

  let plan: InstallmentPlan | null = null;
  if (options.plan && Array.isArray(options.plan.installments) && options.plan.installments.length > 0) {
    if (policy && !policy.allowInstallments && !override) {
      throw financeError('Les échéanciers ne sont pas autorisés par la politique de paiement.');
    }
    const openNow = openInvoicesForStudent(db, student.id, academicYearId);
    const planFeeKind: FeeKind | undefined = openNow.some(
      (invoice) => normalizeFeeKind(invoice.feeKind ?? 'autre') === 'scolarite',
    )
      ? 'scolarite'
      : undefined;
    plan = createCustomSchedule(
      db,
      {
        studentId: student.id,
        academicYearId,
        installments: options.plan.installments,
        label: options.plan.label,
        note: options.plan.note || 'Plan de paiement défini à l’inscription',
        feeKind: planFeeKind,
      },
      actor,
    );
  }

  return { fees: fees.length, invoices, discounts: createdDiscounts, payment, plan };
}

// ---------------------------------------------------------------------------
// Échéanciers personnalisés, révision et report
// ---------------------------------------------------------------------------

export interface ScheduleInstallmentInput {
  amount: number;
  dueDate: string;
  label?: string;
}

export function installmentStatusOf(db: Database, installment: Installment): InstallmentStatus {
  const invoice = db.invoices.find((item) => item.id === installment.invoiceId);
  if (!invoice || invoice.lifecycle === 'annulee') return 'annulee';
  const paid = invoicePaidAmount(invoice.id, db.payments);
  if (invoice.amount <= 0 || paid >= invoice.amount) return 'payee';
  const today = todayIso();
  if (installment.dueDate < today) return 'retard';
  if (paid > 0) return 'partielle';
  if (installment.deferredAt) return 'reportee';
  return 'a_venir';
}

function validateScheduleInstallments(entries: ScheduleInstallmentInput[]): Array<{ amount: number; dueDate: string; label?: string }> {
  if (!Array.isArray(entries) || entries.length === 0) {
    throw financeError('Définissez au moins une échéance.');
  }
  if (entries.length > 24) throw financeError('Un échéancier ne peut pas dépasser 24 tranches.');
  return entries.map((entry, index) => {
    const amount = Math.round(Number(entry.amount));
    if (!Number.isFinite(amount) || amount <= 0) {
      throw financeError(`La tranche ${index + 1} doit avoir un montant positif.`);
    }
    if (!entry.dueDate || !/^\d{4}-\d{2}-\d{2}$/.test(entry.dueDate)) {
      throw financeError(`La date d’échéance de la tranche ${index + 1} est invalide.`);
    }
    return { amount, dueDate: entry.dueDate, label: entry.label };
  });
}

function createPlanRecords(
  db: Database,
  params: {
    student: Student;
    academicYearId: string;
    installments: Array<{ amount: number; dueDate: string; label?: string }>;
    label: string;
    note: string;
    actor: string;
    previousPlanId?: string | null;
    feeKind?: FeeKind;
  },
): InstallmentPlan {
  const { student, academicYearId, installments, actor } = params;
  const count = installments.length;
  const total = installments.reduce((sum, entry) => sum + entry.amount, 0);
  const now = new Date().toISOString();
  const planId = uid('plan');
  const plan: InstallmentPlan = {
    id: planId,
    studentId: student.id,
    academicYearId,
    label: params.label,
    totalAmount: total,
    installments: count,
    createdBy: actor,
    note: params.note,
    createdAt: now,
    status: 'actif',
    previousPlanId: params.previousPlanId ?? null,
    history: [{ date: now, actor, action: 'Création de l’échéancier', note: params.note }],
  };
  db.installmentPlans.push(plan);
  installments.forEach((entry, index) => {
    const invoiceId = uid('inv');
    const amount = entry.amount;
    const invoice: Invoice = {
      id: invoiceId,
      studentId: student.id,
      studentName: `${student.firstName} ${student.lastName}`,
      matricule: student.matricule,
      academicYearId,
      categoryId: null,
      feeStructureId: null,
      planId,
      installmentId: null,
      label: `${params.label} — ${entry.label || `tranche ${index + 1}/${count}`}`,
      lines: [{ label: `Tranche ${index + 1}/${count}`, amount }],
      grossAmount: amount,
      discountAmount: 0,
      amount,
      periodicity: 'unique',
      feeKind: params.feeKind ?? 'autre',
      periodLabel: `Tranche ${index + 1}/${count}`,
      periodKey: `${planId}|t${index + 1}`,
      dueDate: entry.dueDate,
      lifecycle: 'emise',
      issuedAt: now.slice(0, 10),
      createdAt: now,
    };
    db.invoices.push(invoice);
    const installment: Installment = {
      id: uid('inst'),
      planId,
      studentId: student.id,
      academicYearId,
      number: index + 1,
      label: `Tranche ${index + 1}/${count}`,
      amount,
      dueDate: entry.dueDate,
      invoiceId,
    };
    db.installments.push(installment);
    invoice.installmentId = installment.id;
  });
  logActivity(db, {
    type: 'echeancier',
    title: params.previousPlanId ? 'Échéancier révisé' : 'Échéancier créé',
    description: `${params.label} — ${count} tranche(s) pour ${total.toLocaleString('fr-FR')} FCFA`,
    amount: total,
    actor,
    studentId: student.id,
    invoiceId: null,
    paymentId: null,
  });
  return plan;
}

/** Déséchelonne une facture : conserve la partie déjà payée, annule le solde non payé. */
function detachInvoiceForReschedule(
  db: Database,
  invoice: Invoice,
  actor: string,
  reason: string,
): void {
  const now = new Date().toISOString();
  const paid = invoicePaidAmount(invoice.id, db.payments);
  if (paid > 0) {
    const previousAmount = invoice.amount;
    invoice.amount = paid;
    invoice.grossAmount = paid + (invoice.discountAmount ?? 0);
    invoice.lines = [{ label: `${invoice.label} — solde rééchelonné`, amount: paid }];
    logActivity(db, {
      type: 'ajustement',
      title: 'Facture partiellement rééchelonnée',
      description: `${invoice.label} : ${paid.toLocaleString('fr-FR')} FCFA déjà réglés conservés, ${(previousAmount - paid).toLocaleString('fr-FR')} FCFA rééchelonnés — ${reason}`,
      amount: previousAmount - paid,
      actor,
      studentId: invoice.studentId,
      invoiceId: invoice.id,
      paymentId: null,
    });
  } else {
    invoice.lifecycle = 'annulee';
    invoice.cancelledAt = now;
    invoice.cancelledBy = actor;
    invoice.cancelReason = reason;
  }
}

export function createCustomSchedule(
  db: Database,
  input: {
    studentId: string;
    academicYearId: string;
    installments: ScheduleInstallmentInput[];
    label?: string;
    note?: string;
    feeKind?: FeeKind;
  },
  actor: string,
): InstallmentPlan {
  const student = db.students.find((item) => item.id === input.studentId);
  if (!student) throw financeError('Élève introuvable.');
  if (!db.academicYears.some((year) => year.id === input.academicYearId)) {
    throw financeError('Année scolaire introuvable.');
  }
  const installments = validateScheduleInstallments(input.installments);
  const total = installments.reduce((sum, entry) => sum + entry.amount, 0);
  const open = openInvoicesForStudent(db, student.id, input.academicYearId, input.feeKind);
  if (open.length === 0) throw financeError('Aucune dette ouverte à échelonner.');
  const openBalance = open.reduce((sum, invoice) => sum + invoiceBalance(invoice, db.payments), 0);
  if (openBalance <= 0) throw financeError('Aucune dette ouverte à échelonner.');
  if (total !== openBalance) {
    throw financeError(
      `La somme des échéances (${total.toLocaleString('fr-FR')} FCFA) doit correspondre exactement au solde restant (${openBalance.toLocaleString('fr-FR')} FCFA).`,
    );
  }
  const label = input.label?.trim() || `Échéancier ${installments.length} tranche(s)`;
  open.forEach((invoice) => detachInvoiceForReschedule(db, invoice, actor, `Rééchelonnement — ${label}`));
  return createPlanRecords(db, {
    student,
    academicYearId: input.academicYearId,
    installments,
    label,
    note: input.note ?? '',
    actor,
    feeKind: input.feeKind,
  });
}

export function reviseInstallmentPlan(
  db: Database,
  planId: string,
  input: { installments: ScheduleInstallmentInput[]; reason: string; label?: string; note?: string },
  actor: string,
): InstallmentPlan {
  const plan = db.installmentPlans.find((item) => item.id === planId);
  if (!plan) throw financeError('Échéancier introuvable.');
  if (plan.status !== 'actif') throw financeError('Seul un échéancier actif peut être révisé.');
  const reason = input.reason?.trim() ?? '';
  if (!reason) throw financeError('Le motif de la modification est obligatoire.');
  const student = db.students.find((item) => item.id === plan.studentId);
  if (!student) throw financeError('Élève introuvable.');
  const installments = validateScheduleInstallments(input.installments);
  const total = installments.reduce((sum, entry) => sum + entry.amount, 0);
  const planInstallments = db.installments.filter((item) => item.planId === plan.id);
  const invoices = planInstallments
    .map((installment) => db.invoices.find((invoice) => invoice.id === installment.invoiceId))
    .filter((invoice): invoice is Invoice => Boolean(invoice && invoice.lifecycle !== 'annulee'));
  const remaining = invoices.reduce((sum, invoice) => sum + invoiceBalance(invoice, db.payments), 0);
  if (remaining <= 0) throw financeError('Cet échéancier est déjà soldé.');
  if (total !== remaining) {
    throw financeError(
      `La somme des nouvelles échéances (${total.toLocaleString('fr-FR')} FCFA) doit correspondre exactement au solde restant (${remaining.toLocaleString('fr-FR')} FCFA).`,
    );
  }
  const now = new Date().toISOString();
  invoices.forEach((invoice) => detachInvoiceForReschedule(db, invoice, actor, `Révision de l’échéancier — ${reason}`));
  plan.status = 'remplace';
  plan.replacedAt = now;
  plan.replacedBy = actor;
  plan.replaceReason = reason;
  plan.history = [...(plan.history ?? []), { date: now, actor, action: 'Révision de l’échéancier', note: reason }];
  const label = input.label?.trim() || `${plan.label} (révisé)`;
  const nextPlan = createPlanRecords(db, {
    student,
    academicYearId: plan.academicYearId,
    installments,
    label,
    note: input.note ?? reason,
    actor,
    previousPlanId: plan.id,
  });
  plan.replacedByPlanId = nextPlan.id;
  return nextPlan;
}

export function deferInstallment(
  db: Database,
  installmentId: string,
  newDueDate: string,
  reason: string,
  actor: string,
): Installment {
  const installment = db.installments.find((item) => item.id === installmentId);
  if (!installment) throw financeError('Échéance introuvable.');
  const invoice = db.invoices.find((item) => item.id === installment.invoiceId);
  if (!invoice || invoice.lifecycle === 'annulee') throw financeError('Cette échéance est annulée.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(newDueDate || '')) {
    throw financeError('La nouvelle date d’échéance est invalide.');
  }
  const motif = reason?.trim() ?? '';
  if (!motif) throw financeError('Le motif du report est obligatoire.');
  if (newDueDate < todayIso()) throw financeError('La nouvelle échéance ne peut pas être dans le passé.');
  if (newDueDate === installment.dueDate) throw financeError('La nouvelle date doit être différente de la date actuelle.');
  if (invoicePaidAmount(invoice.id, db.payments) >= invoice.amount) {
    throw financeError('Cette échéance est déjà soldée.');
  }
  const plan = db.installmentPlans.find((item) => item.id === installment.planId);
  if (plan && plan.status !== 'actif') throw financeError('Cet échéancier n’est plus actif.');
  const now = new Date().toISOString();
  installment.originalDueDate = installment.originalDueDate ?? installment.dueDate;
  installment.dueDate = newDueDate;
  installment.deferredAt = now;
  installment.deferredBy = actor;
  installment.deferReason = motif;
  invoice.dueDate = newDueDate;
  if (plan) {
    plan.history = [
      ...(plan.history ?? []),
      { date: now, actor, action: `Report de l’échéance ${installment.label} au ${newDueDate}`, note: motif },
    ];
  }
  logActivity(db, {
    type: 'echeancier',
    title: 'Échéance reportée',
    description: `${installment.label} reportée au ${newDueDate} — motif : ${motif}`,
    amount: installment.amount,
    actor,
    studentId: installment.studentId,
    invoiceId: installment.invoiceId,
    paymentId: null,
  });
  return installment;
}

export interface InstallmentRow {
  id: string;
  planId: string;
  planLabel: string;
  studentId: string;
  studentName: string;
  matricule: string;
  classId: string | null;
  className: string;
  academicYearId: string;
  number: number;
  label: string;
  amount: number;
  dueDate: string;
  originalDueDate?: string;
  invoiceId: string;
  paid: number;
  balance: number;
  status: InstallmentStatus;
  deferredAt?: string;
  deferredBy?: string;
  deferReason?: string;
}

export function buildInstallmentRows(
  db: Database,
  filters: {
    academicYearId?: string;
    classId?: string;
    studentId?: string;
    status?: string;
    from?: string;
    to?: string;
    search?: string;
  } = {},
): InstallmentRow[] {
  const rows: InstallmentRow[] = db.installments.map((installment) => {
    const invoice = db.invoices.find((item) => item.id === installment.invoiceId);
    const student = db.students.find((item) => item.id === installment.studentId);
    const schoolClass = db.classes.find((item) => item.id === student?.classId);
    const plan = db.installmentPlans.find((item) => item.id === installment.planId);
    const paid = invoice ? invoicePaidAmount(invoice.id, db.payments) : 0;
    const balance = invoice ? Math.max(0, invoice.amount - paid) : installment.amount;
    return {
      id: installment.id,
      planId: installment.planId,
      planLabel: plan?.label ?? '—',
      studentId: installment.studentId,
      studentName: student ? `${student.firstName} ${student.lastName}` : 'Élève supprimé',
      matricule: student?.matricule ?? '—',
      classId: student?.classId ?? null,
      className: schoolClass?.name ?? '—',
      academicYearId: installment.academicYearId,
      number: installment.number,
      label: installment.label,
      amount: invoice?.amount ?? installment.amount,
      dueDate: installment.dueDate,
      originalDueDate: installment.originalDueDate,
      invoiceId: installment.invoiceId,
      paid,
      balance,
      status: installmentStatusOf(db, installment),
      deferredAt: installment.deferredAt,
      deferredBy: installment.deferredBy,
      deferReason: installment.deferReason,
    };
  });
  return rows
    .filter((row) => {
      if (filters.academicYearId && row.academicYearId !== filters.academicYearId) return false;
      if (filters.classId && row.classId !== filters.classId) return false;
      if (filters.studentId && row.studentId !== filters.studentId) return false;
      if (filters.status && row.status !== filters.status) return false;
      if (filters.from && row.dueDate < filters.from) return false;
      if (filters.to && row.dueDate > filters.to) return false;
      if (filters.search && !normalize(`${row.studentName} ${row.matricule} ${row.label} ${row.planLabel}`).includes(normalize(filters.search))) {
        return false;
      }
      return true;
    })
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.number - b.number);
}

// ---------------------------------------------------------------------------
// Compte familial
// ---------------------------------------------------------------------------

export function familyKeyFor(student: Student): string {
  const name = normalize(student.parentName || `${student.lastName} ${student.firstName}`);
  const phone = (student.parentPhone || '').replace(/\D/g, '');
  return `${name}|${phone}`;
}

export interface FamilyChildAccount {
  student: Student;
  className: string;
  account: StudentAccount;
}

export interface FamilyAccount {
  key: string;
  parentName: string;
  parentPhone: string;
  parentEmail: string;
  children: FamilyChildAccount[];
  totals: { invoiced: number; discounts: number; paid: number; balance: number; overdue: number };
}

export function buildFamilyAccounts(db: Database, academicYearId?: string): FamilyAccount[] {
  const groups = new Map<string, Student[]>();
  db.students.forEach((student) => {
    const key = familyKeyFor(student);
    groups.set(key, [...(groups.get(key) ?? []), student]);
  });
  return [...groups.entries()]
    .map(([key, members]) => {
      const children: FamilyChildAccount[] = members
        .slice()
        .sort((a, b) => a.lastName.localeCompare(b.lastName))
        .map((student) => {
          const schoolClass = db.classes.find((item) => item.id === student.classId);
          return {
            student,
            className: schoolClass?.name ?? 'Non affecté',
            account: buildStudentAccount(db, student.id, academicYearId),
          };
        });
      const first = members.find((member) => member.parentName) ?? members[0];
      const totals = children.reduce(
        (acc, child) => ({
          invoiced: acc.invoiced + child.account.summary.invoiced,
          discounts: acc.discounts + child.account.summary.discounts,
          paid: acc.paid + child.account.summary.paid,
          balance: acc.balance + child.account.summary.balance,
          overdue: acc.overdue + child.account.summary.overdue,
        }),
        { invoiced: 0, discounts: 0, paid: 0, balance: 0, overdue: 0 },
      );
      return {
        key,
        parentName: first?.parentName || `${first?.lastName ?? ''} ${first?.firstName ?? ''}`.trim(),
        parentPhone: members.find((member) => member.parentPhone)?.parentPhone ?? '',
        parentEmail: members.find((member) => member.parentEmail)?.parentEmail ?? '',
        children,
        totals,
      };
    })
    .filter((family) => family.children.length > 0)
    .sort((a, b) => a.parentName.localeCompare(b.parentName));
}

export function findFamilyAccount(
  db: Database,
  filter: { key?: string; studentId?: string; academicYearId?: string },
): FamilyAccount | null {
  let key = filter.key;
  if (!key && filter.studentId) {
    const student = db.students.find((item) => item.id === filter.studentId);
    if (!student) return null;
    key = familyKeyFor(student);
  }
  if (!key) return null;
  return buildFamilyAccounts(db, filter.academicYearId).find((family) => family.key === key) ?? null;
}

export interface FamilyPaymentInput {
  familyKey?: string;
  studentIds?: string[];
  allocations?: Array<{ studentId: string; invoiceId: string; amount: number }>;
  amount?: number;
  method: PaymentMethod;
  methodLabel?: string;
  date?: string;
  note?: string;
  payerName?: string;
  transactionRef?: string;
  idempotencyKey?: string;
  overpaymentReason?: string;
}

export function recordFamilyPayment(
  db: Database,
  input: FamilyPaymentInput,
  actor: string,
): {
  operationId: string;
  payments: Payment[];
  summary: Array<{ studentId: string; studentName: string; amount: number; newBalance: number }>;
} {
  const allowedStudentIds = new Set<string>();
  if (input.familyKey) {
    const family = findFamilyAccount(db, { key: input.familyKey });
    if (!family) throw financeError('Famille introuvable.');
    family.children.forEach((child) => allowedStudentIds.add(child.student.id));
  }
  (input.studentIds ?? []).forEach((id) => {
    if (!db.students.some((student) => student.id === id)) throw financeError('Élève introuvable.');
    allowedStudentIds.add(id);
  });
  if (allowedStudentIds.size === 0) {
    throw financeError('Sélectionnez au moins un enfant de la famille.');
  }
  const grouped = new Map<string, Array<{ invoiceId: string; amount: number }>>();
  if (Array.isArray(input.allocations) && input.allocations.length > 0) {
    for (const allocation of input.allocations) {
      if (!allowedStudentIds.has(allocation.studentId)) {
        throw financeError('Une affectation concerne un élève hors de la famille sélectionnée.');
      }
      const amount = Math.round(Number(allocation.amount));
      if (!(amount > 0)) throw financeError('Chaque montant affecté doit être supérieur à zéro.');
      grouped.set(allocation.studentId, [
        ...(grouped.get(allocation.studentId) ?? []),
        { invoiceId: allocation.invoiceId, amount },
      ]);
    }
  } else {
    const amount = Math.round(Number(input.amount));
    if (!Number.isFinite(amount) || amount <= 0) {
      throw financeError('Le montant du paiement doit être supérieur à zéro.');
    }
    let remaining = amount;
    for (const studentId of allowedStudentIds) {
      const open = openInvoicesForStudent(db, studentId);
      for (const invoice of open) {
        if (remaining <= 0) break;
        const balance = invoiceBalance(invoice, db.payments);
        const share = Math.min(balance, remaining);
        if (share > 0) {
          grouped.set(studentId, [...(grouped.get(studentId) ?? []), { invoiceId: invoice.id, amount: share }]);
          remaining -= share;
        }
      }
      if (remaining <= 0) break;
    }
    if (remaining > 0) {
      if (!input.overpaymentReason?.trim()) {
        throw financeError(
          `Le montant dépasse le solde total de la famille de ${remaining.toLocaleString('fr-FR')} FCFA : une justification explicite est requise.`,
        );
      }
      const firstId = [...allowedStudentIds][0];
      grouped.set(firstId, [...(grouped.get(firstId) ?? []), { invoiceId: '', amount: remaining }]);
    }
  }
  if (grouped.size === 0) throw financeError('Aucune échéance à régler pour cette famille.');
  const operationId = uid('op');
  const payments: Payment[] = [];
  for (const [studentId, allocations] of grouped.entries()) {
    const realAllocations = allocations.filter((allocation) => allocation.invoiceId);
    const total = allocations.reduce((sum, allocation) => sum + allocation.amount, 0);
    if (total <= 0) continue;
    const payment = recordPayment(
      db,
      {
        studentId,
        amount: total,
        method: normalizePaymentMethod(input.method),
        methodLabel: input.methodLabel,
        date: input.date,
        note: input.note || `Paiement familial ${operationId}`,
        payerName: input.payerName,
        transactionRef: input.transactionRef,
        idempotencyKey: input.idempotencyKey ? `${input.idempotencyKey}:${studentId}` : undefined,
        operationId,
        allocations: realAllocations.length > 0 ? realAllocations : undefined,
        overpaymentReason: input.overpaymentReason,
      },
      actor,
    );
    payments.push(payment);
  }
  logActivity(db, {
    type: 'paiement',
    title: 'Paiement familial enregistré',
    description: `Opération ${operationId} — ${payments.length} enfant(s) réglé(s) pour ${payments.reduce((sum, payment) => sum + payment.amount, 0).toLocaleString('fr-FR')} FCFA`,
    amount: payments.reduce((sum, payment) => sum + payment.amount, 0),
    actor,
    studentId: null,
    invoiceId: null,
    paymentId: payments[0]?.id ?? null,
  });
  const summary = payments.map((payment) => {
    const account = studentAccountSummary(db, payment.studentId);
    return {
      studentId: payment.studentId,
      studentName: payment.studentName,
      amount: payment.amount,
      newBalance: account.balance,
    };
  });
  return { operationId, payments, summary };
}

// ---------------------------------------------------------------------------
// Impact d'un paiement et rapports détaillés
// ---------------------------------------------------------------------------

export interface PaymentImpact {
  amountReceived: number;
  totalPaid: number;
  newBalance: number;
  settledInstallments: Array<{ id: string; label: string; amount: number }>;
  partialInstallments: Array<{ id: string; label: string; amount: number; balance: number }>;
  remainingInstallments: Array<{ id: string; label: string; amount: number; balance: number }>;
}

export function paymentImpact(db: Database, studentId: string, academicYearId?: string, amountReceived = 0): PaymentImpact {
  const summary = studentAccountSummary(db, studentId, academicYearId);
  const rows = buildInstallmentRows(db, { studentId, academicYearId });
  return {
    amountReceived,
    totalPaid: summary.paid,
    newBalance: summary.balance,
    settledInstallments: rows
      .filter((row) => row.status === 'payee')
      .map((row) => ({ id: row.id, label: row.label, amount: row.amount })),
    partialInstallments: rows
      .filter((row) => row.status === 'partielle')
      .map((row) => ({ id: row.id, label: row.label, amount: row.amount, balance: row.balance })),
    remainingInstallments: rows
      .filter((row) => row.status === 'a_venir' || row.status === 'reportee')
      .map((row) => ({ id: row.id, label: row.label, amount: row.amount, balance: row.balance })),
  };
}

export interface DetailedFinanceReport {
  generatedAt: string;
  scope: { academicYearId: string | null; from?: string; to?: string; classId?: string; levelId?: string };
  totals: { invoiced: number; discounts: number; collected: number; outstanding: number; overdue: number };
  byStudent: Array<{
    studentId: string;
    studentName: string;
    matricule: string;
    className: string;
    invoiced: number;
    discounts: number;
    paid: number;
    balance: number;
    overdue: number;
  }>;
  byClass: Array<{ className: string; invoiced: number; paid: number; balance: number; recoveryRate: number }>;
  byMethod: Array<{ name: string; count: number; amount: number }>;
  byCategory: Array<{ name: string; invoiced: number; paid: number; balance: number }>;
  paidInstallments: InstallmentRow[];
  unpaidInstallments: InstallmentRow[];
  overdueInstallments: InstallmentRow[];
  families: FamilyAccount[];
}

export function buildDetailedReport(
  db: Database,
  filters: InvoiceFilters & { from?: string; to?: string } = {},
): DetailedFinanceReport {
  const { from: _from, to: _to, ...invoiceFilters } = filters;
  void _from;
  void _to;
  const rows = buildInvoiceRows(db, invoiceFilters).filter((row) => row.invoice.lifecycle !== 'brouillon');
  const payments = buildPaymentRows(db, {
    academicYearId: filters.academicYearId,
    classId: filters.classId,
    from: filters.from,
    to: filters.to,
    status: 'valide',
  });
  const byStudentMap = new Map<string, DetailedFinanceReport['byStudent'][number]>();
  const byClassMap = new Map<string, { className: string; invoiced: number; paid: number; balance: number }>();
  const byCategoryMap = new Map<string, { name: string; invoiced: number; paid: number; balance: number }>();
  for (const row of rows) {
    const studentKey = row.invoice.studentId;
    const current = byStudentMap.get(studentKey) ?? {
      studentId: studentKey,
      studentName: row.studentName,
      matricule: row.matricule,
      className: row.className,
      invoiced: 0,
      discounts: 0,
      paid: 0,
      balance: 0,
      overdue: 0,
    };
    current.invoiced += row.invoice.amount;
    current.discounts += row.invoice.discountAmount;
    current.paid += row.paid;
    current.balance += row.balance;
    current.overdue += row.overdue ? row.balance : 0;
    byStudentMap.set(studentKey, current);

    const classEntry = byClassMap.get(row.className) ?? { className: row.className, invoiced: 0, paid: 0, balance: 0 };
    classEntry.invoiced += row.invoice.amount;
    classEntry.paid += row.paid;
    classEntry.balance += row.balance;
    byClassMap.set(row.className, classEntry);

    const category = db.feeCategories.find((item) => item.id === row.invoice.categoryId);
    const categoryName = category?.name ?? 'Autres frais';
    const categoryEntry = byCategoryMap.get(categoryName) ?? { name: categoryName, invoiced: 0, paid: 0, balance: 0 };
    categoryEntry.invoiced += row.invoice.amount;
    categoryEntry.paid += row.paid;
    categoryEntry.balance += row.balance;
    byCategoryMap.set(categoryName, categoryEntry);
  }
  const methodMap = new Map<string, { name: string; count: number; amount: number }>();
  for (const payment of payments) {
    const label = payment.methodLabel || paymentMethodLabel(payment.method);
    const entry = methodMap.get(label) ?? { name: label, count: 0, amount: 0 };
    entry.count += 1;
    entry.amount += payment.amount;
    methodMap.set(label, entry);
  }
  const installmentRows = buildInstallmentRows(db, {
    academicYearId: filters.academicYearId,
    classId: filters.classId,
    studentId: filters.studentId,
  });
  const totals = rows.reduce(
    (acc, row) => ({
      invoiced: acc.invoiced + row.invoice.amount,
      discounts: acc.discounts + row.invoice.discountAmount,
      collected: acc.collected + row.paid,
      outstanding: acc.outstanding + row.balance,
      overdue: acc.overdue + (row.overdue ? row.balance : 0),
    }),
    { invoiced: 0, discounts: 0, collected: 0, outstanding: 0, overdue: 0 },
  );
  return {
    generatedAt: new Date().toISOString(),
    scope: {
      academicYearId: filters.academicYearId ?? null,
      from: filters.from,
      to: filters.to,
      classId: filters.classId,
      levelId: filters.levelId,
    },
    totals,
    byStudent: [...byStudentMap.values()].sort((a, b) => b.balance - a.balance),
    byClass: [...byClassMap.values()]
      .map((entry) => ({ ...entry, recoveryRate: percent(entry.paid, entry.invoiced) }))
      .sort((a, b) => b.invoiced - a.invoiced),
    byMethod: [...methodMap.values()].sort((a, b) => b.amount - a.amount),
    byCategory: [...byCategoryMap.values()].sort((a, b) => b.invoiced - a.invoiced),
    paidInstallments: installmentRows.filter((row) => row.status === 'payee'),
    unpaidInstallments: installmentRows.filter((row) => row.status !== 'payee' && row.status !== 'annulee'),
    overdueInstallments: installmentRows.filter((row) => row.status === 'retard'),
    families: buildFamilyAccounts(db, filters.academicYearId),
  };
}
