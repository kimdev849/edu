import { Router, type Request } from 'express';
import type {
  Discount,
  Expense,
  FamilyDiscountRule,
  FeeCategory,
  FeePeriodicity,
  FeeStructure,
  FinancialActivity,
  InstallmentPlan,
  Invoice,
  Payment,
  PaymentMethod,
  PaymentPolicy,
  Reminder,
  StudentFee,
} from '../types';
import { getDb, saveDb } from '../db/store';
import { currentUser, requireAuth, requirePermission } from '../middleware/auth';
import { asyncHandler, assert } from '../middleware/http';
import { logActivity } from '../services/activity';
import {
  buildDetailedReport,
  buildFamilyAccounts,
  buildInstallmentRows,
  buildInvoiceRows,
  buildPaymentRows,
  buildStudentAccount,
  buildStudentFees,
  cancelInstallmentPlan,
  cancelPayment,
  computedInvoiceStatus,
  computeEnrollmentPreview,
  createCustomSchedule,
  createInstallmentPlan,
  debtRows,
  deferInstallment,
  discountAmountFor,
  enrollStudentFinances,
  findFamilyAccount,
  generateStudentInvoices,
  installmentCount,
  invoicePaidAmount,
  logFinancialActivity,
  normalizeFeeKind,
  normalizePaymentMethod,
  normalizePaymentPolicy,
  normalizePeriodicity,
  openInvoicesForStudent,
  paymentImpact,
  paymentMethodLabel,
  recordFamilyPayment,
  recordPayment,
  regenerateUnpaidInvoices,
  resolvePaymentPolicy,
  reviseInstallmentPlan,
  runTransaction,
  studentAccountSummary,
  totalOutstanding,
  type InvoiceFilters,
  type PaymentFilters,
} from '../utils/finance';
import { monthKey, monthLabel, normalize, percent, todayIso, uid } from '../utils/format';

// ---------------------------------------------------------------------------
// Utilitaires communs
// ---------------------------------------------------------------------------

function q(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function yearParam(value: unknown): string | undefined {
  const id = q(value);
  return id === 'all' ? undefined : id;
}

function queryFilters(req: Request): InvoiceFilters {
  return {
    search: q(req.query.search),
    classId: q(req.query.classId),
    levelId: q(req.query.levelId),
    status: q(req.query.status),
    categoryId: q(req.query.categoryId),
    academicYearId: yearParam(req.query.academicYearId),
    studentId: q(req.query.studentId),
    from: q(req.query.from),
    to: q(req.query.to),
    includeCancelled: q(req.query.includeCancelled) === '1',
  };
}

function paymentFilters(req: Request): PaymentFilters {
  return {
    search: q(req.query.search),
    classId: q(req.query.classId),
    method: q(req.query.method),
    from: q(req.query.from),
    to: q(req.query.to),
    academicYearId: yearParam(req.query.academicYearId),
    studentId: q(req.query.studentId),
    status: q(req.query.status),
  };
}

function requirePositiveAmount(value: unknown, label: string): number {
  const amount = Math.round(Number(value));
  assert(Number.isFinite(amount) && amount > 0, 400, `${label} doit être supérieur à zéro.`);
  return amount;
}

function activeYear(db: ReturnType<typeof getDb>) {
  return db.academicYears.find((year) => year.isActive) ?? db.academicYears[0] ?? null;
}

function yearOf(db: ReturnType<typeof getDb>, academicYearId?: string) {
  if (academicYearId) {
    const year = db.academicYears.find((item) => item.id === academicYearId);
    assert(year, 404, 'Année scolaire introuvable.');
    return year;
  }
  return activeYear(db);
}

function scopeOf(req: Request) {
  const db = getDb();
  const requestedYear = q(req.query.academicYearId);
  const allYears = requestedYear === 'all';
  const year = allYears ? null : yearOf(db, requestedYear);
  let from = year?.startDate ?? q(req.query.from) ?? '1970-01-01';
  let to = year?.endDate ?? q(req.query.to) ?? '2999-12-31';
  const termId = q(req.query.termId);
  if (termId) {
    const term = db.terms.find((item) => item.id === termId);
    assert(term, 404, 'Trimestre introuvable.');
    from = term.startDate;
    to = term.endDate;
  }
  const month = q(req.query.month);
  if (month && /^\d{4}-\d{2}$/.test(month)) {
    const [y, m] = month.split('-').map(Number);
    from = `${month}-01`;
    const lastDay = new Date(y, m, 0).getDate();
    to = `${month}-${String(lastDay).padStart(2, '0')}`;
  }
  return {
    db,
    year,
    from,
    to,
    classId: q(req.query.classId),
    levelId: q(req.query.levelId),
    categoryId: q(req.query.categoryId),
    termId,
    month,
  };
}

function invoiceFilterForScope(
  yearId: string | null,
  classId?: string,
  levelId?: string,
  categoryId?: string,
): InvoiceFilters {
  return {
    academicYearId: yearId ?? undefined,
    classId,
    levelId,
    categoryId,
  };
}

// ---------------------------------------------------------------------------
// Tableau de bord financier et rapports
// ---------------------------------------------------------------------------

function buildOverview(req: Request) {
  const { db, year, from, to, classId, levelId, categoryId } = scopeOf(req);
  const today = todayIso();
  const filters = invoiceFilterForScope(year?.id ?? null, classId, levelId, categoryId);
  const allRows = buildInvoiceRows(db, filters);
  const rows = allRows.filter((row) => row.invoice.lifecycle !== 'brouillon');

  const invoiced = rows.reduce((sum, row) => sum + row.invoice.amount, 0);
  const discounts = rows.reduce((sum, row) => sum + row.invoice.discountAmount, 0);
  const paid = rows.reduce((sum, row) => sum + row.paid, 0);
  const outstanding = rows.reduce((sum, row) => sum + row.balance, 0);
  const overdue = rows.reduce((sum, row) => sum + (row.overdue ? row.balance : 0), 0);

  const payments = buildPaymentRows(db, {
    academicYearId: year?.id,
    classId,
    status: 'valide',
  });
  const todayIncome = payments
    .filter((payment) => payment.date === today)
    .reduce((sum, payment) => sum + payment.amount, 0);
  const currentMonth = monthKey(new Date());
  const monthIncome = payments
    .filter((payment) => monthKey(payment.date) === currentMonth)
    .reduce((sum, payment) => sum + payment.amount, 0);

  const expensesInScope = db.expenses.filter(
    (expense) => expense.date >= from && expense.date <= to,
  );
  const expenses = expensesInScope.reduce((sum, expense) => sum + expense.amount, 0);

  const studentIds = new Set(rows.map((row) => row.invoice.studentId));

  const statusOrder = ['payee', 'partielle', 'retard', 'emise', 'brouillon'] as const;
  const statusSplit = statusOrder.map((status) => {
    const matching = allRows.filter((row) => row.status === status);
    return {
      status,
      count: matching.length,
      amount: matching.reduce((sum, row) => sum + row.invoice.amount, 0),
      balance: matching.reduce((sum, row) => sum + row.balance, 0),
    };
  });

  const months: Array<{ key: string; label: string; recettes: number; depenses: number; solde: number }> = [];
  for (let index = 11; index >= 0; index -= 1) {
    const date = new Date();
    date.setDate(1);
    date.setMonth(date.getMonth() - index);
    const key = monthKey(date);
    const recettes = payments
      .filter((payment) => monthKey(payment.date) === key)
      .reduce((sum, payment) => sum + payment.amount, 0);
    const monthExpenses = db.expenses
      .filter((expense) => monthKey(expense.date) === key)
      .reduce((sum, expense) => sum + expense.amount, 0);
    months.push({
      key,
      label: monthLabel(key),
      recettes,
      depenses: monthExpenses,
      solde: recettes - monthExpenses,
    });
  }

  const categoryMap = new Map<string, { id: string; name: string; invoiced: number; paid: number; balance: number }>();
  for (const row of rows) {
    const category = db.feeCategories.find((item) => item.id === row.invoice.categoryId);
    const key = row.invoice.categoryId ?? 'sans-categorie';
    const entry = categoryMap.get(key) ?? {
      id: key,
      name: category?.name ?? 'Sans catégorie',
      invoiced: 0,
      paid: 0,
      balance: 0,
    };
    entry.invoiced += row.invoice.amount;
    entry.paid += row.paid;
    entry.balance += row.balance;
    categoryMap.set(key, entry);
  }

  const classMap = new Map<string, { id: string; name: string; invoiced: number; paid: number; balance: number; rate: number }>();
  for (const row of rows) {
    const key = row.className;
    const entry = classMap.get(key) ?? {
      id: key,
      name: row.className,
      invoiced: 0,
      paid: 0,
      balance: 0,
      rate: 0,
    };
    entry.invoiced += row.invoice.amount;
    entry.paid += row.paid;
    entry.balance += row.balance;
    classMap.set(key, entry);
  }
  const byClass = [...classMap.values()]
    .map((entry) => ({ ...entry, rate: percent(entry.paid, entry.invoiced) }))
    .sort((a, b) => b.invoiced - a.invoiced);

  const methodMap = new Map<string, number>();
  for (const payment of payments) {
    const label = payment.methodLabel || paymentMethodLabel(payment.method);
    methodMap.set(label, (methodMap.get(label) ?? 0) + payment.amount);
  }

  return {
    totals: {
      invoiced,
      discounts,
      paid,
      outstanding,
      overdue,
      recoveryRate: percent(paid, invoiced),
      todayIncome,
      monthIncome,
      expenses,
      balance: paid - expenses,
      invoiceCount: rows.length,
      studentCount: studentIds.size,
      receiptCount: payments.length,
    },
    series: months,
    statusSplit,
    byCategory: [...categoryMap.values()].sort((a, b) => b.invoiced - a.invoiced),
    byClass,
    byMethod: [...methodMap.entries()].map(([name, value]) => ({ name, value })),
    recentPayments: payments.slice(0, 6),
    recentActivities: db.financialActivities
      .slice()
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 8),
    expensesByCategory: Object.entries(
      expensesInScope.reduce<Record<string, number>>((acc, expense) => {
        acc[expense.category || 'Divers'] = (acc[expense.category || 'Divers'] ?? 0) + expense.amount;
        return acc;
      }, {}),
    ).map(([name, value]) => ({ name, value })),
    scope: {
      academicYearId: year?.id ?? null,
      academicYearName: year?.name ?? 'Toutes les années',
      from,
      to,
      termId: q(req.query.termId) ?? null,
      month: q(req.query.month) ?? null,
      classId: classId ?? null,
      levelId: levelId ?? null,
      categoryId: categoryId ?? null,
    },
  };
}

export const financeRouter = Router();
financeRouter.use(requireAuth);

financeRouter.get(
  '/dashboard',
  requirePermission('finance.view'),
  asyncHandler(async (req, res) => {
    res.json(buildOverview(req));
  }),
);

financeRouter.get(
  '/reports',
  requirePermission('finance.view'),
  asyncHandler(async (req, res) => {
    res.json(buildOverview(req));
  }),
);

// ---------------------------------------------------------------------------
// Catégories de frais
// ---------------------------------------------------------------------------

financeRouter.get(
  '/categories',
  requirePermission('finance.view'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const all = q(req.query.all) === '1';
    res.json(db.feeCategories.filter((category) => all || category.active));
  }),
);

financeRouter.post(
  '/categories',
  requirePermission('finance.manage'),
  asyncHandler(async (req, res) => {
    const input = (req.body ?? {}) as Partial<FeeCategory>;
    assert(typeof input.name === 'string' && input.name.trim(), 400, 'Le nom est obligatoire.');
    const db = getDb();
    assert(
      !db.feeCategories.some(
        (category) => normalize(category.name) === normalize(input.name as string),
      ),
      400,
      'Une catégorie porte déjà ce nom.',
    );
    const category: FeeCategory = {
      id: uid('cat'),
      name: input.name.trim(),
      description: input.description ?? '',
      defaultPeriodicity: normalizePeriodicity(input.defaultPeriodicity),
      active: input.active ?? true,
      createdAt: new Date().toISOString(),
    };
    db.feeCategories.push(category);
    logFinancialActivity(db, {
      type: 'tarif',
      title: 'Catégorie de frais créée',
      description: category.name,
      amount: 0,
      actor: currentUser(res).name,
      studentId: null,
      invoiceId: null,
      paymentId: null,
    });
    await saveDb(db);
    res.status(201).json(category);
  }),
);

financeRouter.put(
  '/categories/:id',
  requirePermission('finance.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const category = db.feeCategories.find((item) => item.id === req.params.id);
    assert(category, 404, 'Catégorie introuvable.');
    const input = (req.body ?? {}) as Partial<FeeCategory>;
    if (typeof input.name === 'string' && input.name.trim()) category.name = input.name.trim();
    if (typeof input.description === 'string') category.description = input.description;
    if (input.defaultPeriodicity) category.defaultPeriodicity = normalizePeriodicity(input.defaultPeriodicity);
    if (typeof input.active === 'boolean') category.active = input.active;
    await saveDb(db);
    res.json(category);
  }),
);

financeRouter.delete(
  '/categories/:id',
  requirePermission('finance.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    assert(db.feeCategories.some((item) => item.id === req.params.id), 404, 'Catégorie introuvable.');
    assert(
      !db.feeStructures.some((fee) => fee.categoryId === req.params.id),
      400,
      'Cette catégorie est utilisée par un tarif : désactivez-la plutôt.',
    );
    assert(
      !db.studentFees.some((fee) => fee.categoryId === req.params.id),
      400,
      'Cette catégorie est utilisée par des frais individuels : désactivez-la plutôt.',
    );
    assert(
      !db.invoices.some((invoice) => invoice.categoryId === req.params.id),
      400,
      'Cette catégorie est utilisée par des factures : désactivez-la plutôt.',
    );
    db.feeCategories = db.feeCategories.filter((item) => item.id !== req.params.id);
    await saveDb(db);
    res.status(204).end();
  }),
);

// ---------------------------------------------------------------------------
// Tarifs standards (grille)
// ---------------------------------------------------------------------------

function normalizeFeeStructure(
  db: ReturnType<typeof getDb>,
  input: Partial<FeeStructure>,
  fallback?: FeeStructure,
): FeeStructure {
  const periodicity = normalizePeriodicity(input.periodicity ?? fallback?.periodicity);
  const firstDueDate =
    input.firstDueDate ??
    (input as { dueDate?: string }).dueDate ??
    fallback?.firstDueDate ??
    todayIso();
  const categoryId = input.categoryId ?? fallback?.categoryId;
  assert(categoryId, 400, 'La catégorie est obligatoire.');
  assert(
    db.feeCategories.some((category) => category.id === categoryId),
    400,
    'Catégorie de frais introuvable.',
  );
  assert(input.academicYearId ?? fallback?.academicYearId, 400, 'L’année scolaire est obligatoire.');
  assert(
    db.academicYears.some((year) => year.id === (input.academicYearId ?? fallback?.academicYearId)),
    400,
    'Année scolaire introuvable.',
  );
  const label = (input.label ?? fallback?.label ?? '').trim();
  assert(label, 400, 'L’intitulé est obligatoire.');
  const amount = Math.round(Number(input.amount ?? fallback?.amount));
  assert(Number.isFinite(amount) && amount > 0, 400, 'Le montant doit être supérieur à zéro.');

  return {
    id: fallback?.id ?? uid('fee'),
    categoryId: categoryId as string,
    academicYearId: (input.academicYearId ?? fallback?.academicYearId) as string,
    levelId: input.levelId !== undefined ? input.levelId || null : (fallback?.levelId ?? null),
    classId: input.classId !== undefined ? input.classId || null : (fallback?.classId ?? null),
    label,
    amount,
    periodicity,
    installments: installmentCount(periodicity, input.installments ?? fallback?.installments),
    firstDueDate,
    mandatory: input.mandatory ?? fallback?.mandatory ?? true,
    active: input.active ?? fallback?.active ?? true,
    createdAt: fallback?.createdAt ?? new Date().toISOString(),
    ...(input.feeKind !== undefined || fallback?.feeKind !== undefined
      ? { feeKind: normalizeFeeKind(input.feeKind ?? fallback?.feeKind) }
      : {}),
  };
}

financeRouter.get(
  '/fees',
  requirePermission('finance.view'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const yearId = yearParam(req.query.academicYearId);
    const levelId = q(req.query.levelId);
    const classId = q(req.query.classId);
    const categoryId = q(req.query.categoryId);
    res.json(
      db.feeStructures.filter(
        (fee) =>
          (!yearId || fee.academicYearId === yearId) &&
          (!levelId || fee.levelId === levelId) &&
          (!classId || fee.classId === classId) &&
          (!categoryId || fee.categoryId === categoryId),
      ),
    );
  }),
);

financeRouter.post(
  '/fees',
  requirePermission('finance.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const fee = normalizeFeeStructure(db, (req.body ?? {}) as Partial<FeeStructure>);
    db.feeStructures.push(fee);
    logFinancialActivity(db, {
      type: 'tarif',
      title: 'Tarif créé',
      description: `${fee.label} — ${fee.amount.toLocaleString('fr-FR')} FCFA`,
      amount: fee.amount,
      actor: currentUser(res).name,
      studentId: null,
      invoiceId: null,
      paymentId: null,
    });
    await saveDb(db);
    res.status(201).json(fee);
  }),
);

financeRouter.put(
  '/fees/:id',
  requirePermission('finance.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const fee = db.feeStructures.find((item) => item.id === req.params.id);
    assert(fee, 404, 'Tarif introuvable.');
    const updated = normalizeFeeStructure(db, (req.body ?? {}) as Partial<FeeStructure>, fee);
    db.feeStructures = db.feeStructures.map((item) => (item.id === fee.id ? updated : item));
    logFinancialActivity(db, {
      type: 'tarif',
      title: 'Tarif modifié',
      description: `${updated.label} — ${updated.amount.toLocaleString('fr-FR')} FCFA (les factures déjà émises restent inchangées)`,
      amount: updated.amount,
      actor: currentUser(res).name,
      studentId: null,
      invoiceId: null,
      paymentId: null,
    });
    await saveDb(db);
    res.json(updated);
  }),
);

financeRouter.delete(
  '/fees/:id',
  requirePermission('finance.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    assert(db.feeStructures.some((item) => item.id === req.params.id), 404, 'Tarif introuvable.');
    db.feeStructures = db.feeStructures.filter((item) => item.id !== req.params.id);
    await saveDb(db);
    res.status(204).end();
  }),
);

// ---------------------------------------------------------------------------
// Tarification individuelle
// ---------------------------------------------------------------------------

financeRouter.get(
  '/student-fees',
  requirePermission('finance.view'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const studentId = q(req.query.studentId);
    const yearId = yearParam(req.query.academicYearId);
    const categoryId = q(req.query.categoryId);
    res.json(
      db.studentFees.filter(
        (fee) =>
          (!studentId || fee.studentId === studentId) &&
          (!yearId || fee.academicYearId === yearId) &&
          (!categoryId || fee.categoryId === categoryId),
      ),
    );
  }),
);

financeRouter.post(
  '/student-fees',
  requirePermission('finance.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const input = (req.body ?? {}) as Partial<StudentFee> & { generate?: boolean };
    const student = db.students.find((item) => item.id === input.studentId);
    assert(student, 404, 'Élève introuvable.');
    const year = yearOf(db, input.academicYearId);
    assert(year, 400, 'L’année scolaire est obligatoire.');
    assert(input.categoryId, 400, 'La catégorie est obligatoire.');
    assert(
      db.feeCategories.some((category) => category.id === input.categoryId),
      400,
      'Catégorie de frais introuvable.',
    );
    assert(typeof input.label === 'string' && input.label.trim(), 400, 'L’intitulé est obligatoire.');
    const amount = requirePositiveAmount(input.amount, 'Le montant');
    const periodicity = normalizePeriodicity(input.periodicity);
    const now = new Date().toISOString();
    const fee: StudentFee = {
      id: uid('sfee'),
      studentId: student.id,
      academicYearId: year.id,
      feeStructureId: input.feeStructureId ?? null,
      categoryId: input.categoryId,
      label: input.label.trim(),
      amount,
      periodicity,
      installments: installmentCount(periodicity, input.installments),
      firstDueDate: input.firstDueDate || todayIso(),
      mandatory: input.mandatory ?? false,
      createdAt: now,
      updatedAt: now,
      updatedBy: currentUser(res).name,
      feeKind: input.feeKind ? normalizeFeeKind(input.feeKind) : 'autre',
      originalAmount: amount,
    };
    db.studentFees.push(fee);
    const created = input.generate === false
      ? 0
      : generateStudentInvoices(db, student, year.id, currentUser(res).name, {
          studentFeeIds: [fee.id],
        });
    logFinancialActivity(db, {
      type: 'tarif',
      title: 'Frais individuel ajouté',
      description: `${fee.label} — ${amount.toLocaleString('fr-FR')} FCFA pour ${student.firstName} ${student.lastName}`,
      amount,
      actor: currentUser(res).name,
      studentId: student.id,
      invoiceId: null,
      paymentId: null,
    });
    await saveDb(db);
    res.status(201).json({ fee, invoices: created });
  }),
);

financeRouter.put(
  '/student-fees/:id',
  requirePermission('finance.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const fee = db.studentFees.find((item) => item.id === req.params.id);
    assert(fee, 404, 'Tarif individuel introuvable.');
    const input = (req.body ?? {}) as Partial<StudentFee> & { applyToUnpaid?: boolean; reason?: string };
    if (typeof input.label === 'string' && input.label.trim()) fee.label = input.label.trim();
    if (input.categoryId) {
      assert(
        db.feeCategories.some((category) => category.id === input.categoryId),
        400,
        'Catégorie de frais introuvable.',
      );
      fee.categoryId = input.categoryId;
    }
    const previousAmount = fee.amount;
    if (input.amount !== undefined) {
      const nextAmount = requirePositiveAmount(input.amount, 'Le montant');
      if (nextAmount !== previousAmount) {
        const reason = input.reason?.trim() ?? '';
        assert(reason, 400, 'La justification de l’ajustement exceptionnel est obligatoire.');
        fee.amount = nextAmount;
        fee.originalAmount = fee.originalAmount ?? previousAmount;
        fee.overrideReason = reason;
        fee.overrideBy = currentUser(res).name;
        fee.overrideAt = new Date().toISOString();
        fee.overrideHistory = [
          ...(fee.overrideHistory ?? []),
          {
            date: fee.overrideAt,
            actor: currentUser(res).name,
            fromAmount: previousAmount,
            toAmount: nextAmount,
            reason,
          },
        ];
        logFinancialActivity(db, {
          type: 'ajustement',
          title: 'Tarif individuel ajusté exceptionnellement',
          description: `${fee.label} — ${previousAmount.toLocaleString('fr-FR')} → ${nextAmount.toLocaleString('fr-FR')} FCFA — motif : ${reason}`,
          amount: nextAmount - previousAmount,
          actor: currentUser(res).name,
          studentId: fee.studentId,
          invoiceId: null,
          paymentId: null,
        });
      }
    }
    if (input.periodicity) fee.periodicity = normalizePeriodicity(input.periodicity);
    fee.installments = installmentCount(fee.periodicity, input.installments ?? fee.installments);
    if (input.firstDueDate) fee.firstDueDate = input.firstDueDate;
    if (typeof input.mandatory === 'boolean') fee.mandatory = input.mandatory;
    fee.updatedAt = new Date().toISOString();
    fee.updatedBy = currentUser(res).name;

    const student = db.students.find((item) => item.id === fee.studentId);
    let regenerated = 0;
    if (input.applyToUnpaid && student) {
      regenerated = regenerateUnpaidInvoices(
        db,
        student,
        fee.academicYearId,
        fee,
        currentUser(res).name,
        `Révision tarifaire — ${fee.label}`,
      );
    }
    logFinancialActivity(db, {
      type: 'tarif',
      title: 'Tarif individuel modifié',
      description: `${fee.label} — ${fee.amount.toLocaleString('fr-FR')} FCFA${input.applyToUnpaid ? ' (factures non payées régénérées)' : ''}`,
      amount: fee.amount,
      actor: currentUser(res).name,
      studentId: fee.studentId,
      invoiceId: null,
      paymentId: null,
    });
    await saveDb(db);
    res.json({ fee, invoices: regenerated });
  }),
);

financeRouter.delete(
  '/student-fees/:id',
  requirePermission('finance.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const fee = db.studentFees.find((item) => item.id === req.params.id);
    assert(fee, 404, 'Tarif individuel introuvable.');
    const now = new Date().toISOString();
    db.invoices = db.invoices.map((invoice) => {
      if (
        invoice.studentId !== fee.studentId ||
        invoice.academicYearId !== fee.academicYearId ||
        invoice.feeStructureId !== fee.feeStructureId ||
        invoice.lifecycle === 'annulee' ||
        invoicePaidAmount(invoice.id, db.payments) > 0
      ) {
        return invoice;
      }
      return {
        ...invoice,
        lifecycle: 'annulee',
        cancelledAt: now,
        cancelledBy: currentUser(res).name,
        cancelReason: `Frais supprimé — ${fee.label}`,
      };
    });
    db.studentFees = db.studentFees.filter((item) => item.id !== fee.id);
    logFinancialActivity(db, {
      type: 'tarif',
      title: 'Frais individuel supprimé',
      description: `${fee.label} — les factures non payées ont été annulées`,
      amount: fee.amount,
      actor: currentUser(res).name,
      studentId: fee.studentId,
      invoiceId: null,
      paymentId: null,
    });
    await saveDb(db);
    res.status(204).end();
  }),
);

// ---------------------------------------------------------------------------
// Génération de facturation
// ---------------------------------------------------------------------------

financeRouter.post(
  '/generate',
  requirePermission('finance.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const input = (req.body ?? {}) as { academicYearId?: string; studentId?: string };
    const year = yearOf(db, input.academicYearId);
    assert(year, 400, 'L’année scolaire est obligatoire.');
    const students = db.students.filter(
      (student) =>
        student.classId &&
        student.status === 'actif' &&
        (!input.studentId || student.id === input.studentId),
    );
    let invoices = 0;
    let fees = 0;
    for (const student of students) {
      const result = enrollStudentFinances(db, student, year.id, currentUser(res).name);
      fees += result.fees;
      invoices += result.invoices;
    }
    logActivity(db, {
      type: 'payment',
      title: 'Facturation générée',
      description: `${invoices} facture(s) et ${fees} tarif(s) pour ${year.name}`,
      actor: currentUser(res).name,
    });
    await saveDb(db);
    res.json({ students: students.length, fees, invoices });
  }),
);

// ---------------------------------------------------------------------------
// Factures
// ---------------------------------------------------------------------------

interface ManualInvoiceLine {
  label?: string;
  amount?: number;
}

financeRouter.get(
  '/invoices',
  requirePermission('finance.view'),
  asyncHandler(async (req, res) => {
    res.json(buildInvoiceRows(getDb(), queryFilters(req)));
  }),
);

financeRouter.get(
  '/invoices/open',
  requirePermission('finance.view'),
  asyncHandler(async (req, res) => {
    const rows = buildInvoiceRows(getDb(), queryFilters(req)).filter(
      (row) => row.balance > 0 && row.status !== 'annulee',
    );
    res.json(rows);
  }),
);

financeRouter.get(
  '/invoices/:id',
  requirePermission('finance.view'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const row = buildInvoiceRows(db, {}).find((item) => item.invoice.id === req.params.id);
    assert(row, 404, 'Facture introuvable.');
    const payments = buildPaymentRows(db, {}).filter((payment) =>
      payment.allocations.some((allocation) => allocation.invoiceId === row.invoice.id),
    );
    res.json({ ...row, payments });
  }),
);

financeRouter.post(
  '/invoices',
  requirePermission('finance.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const input = (req.body ?? {}) as {
      studentId?: string;
      academicYearId?: string;
      label?: string;
      lines?: ManualInvoiceLine[];
      dueDate?: string;
      categoryId?: string | null;
      discountAmount?: number;
      lifecycle?: 'brouillon' | 'emise';
    };
    const student = db.students.find((item) => item.id === input.studentId);
    assert(student, 404, 'Élève introuvable.');
    const year = yearOf(db, input.academicYearId);
    assert(year, 400, 'L’année scolaire est obligatoire.');
    assert(typeof input.label === 'string' && input.label.trim(), 400, 'L’intitulé est obligatoire.');
    assert(Array.isArray(input.lines) && input.lines.length > 0, 400, 'Au moins une ligne est requise.');
    const lines = input.lines.map((line) => ({
      label: (line.label ?? '').trim(),
      amount: Math.round(Number(line.amount)),
    }));
    assert(lines.every((line) => line.label && Number.isFinite(line.amount) && line.amount > 0), 400, 'Chaque ligne doit avoir un libellé et un montant positif.');
    const gross = lines.reduce((sum, line) => sum + line.amount, 0);
    const discountAmount = Math.max(0, Math.min(gross, Math.round(Number(input.discountAmount) || 0)));
    const lifecycle = input.lifecycle === 'brouillon' ? 'brouillon' : 'emise';
    assert(input.dueDate, 400, 'L’échéance est obligatoire.');
    const now = new Date().toISOString();
    const invoice: Invoice = {
      id: uid('inv'),
      studentId: student.id,
      studentName: `${student.firstName} ${student.lastName}`,
      matricule: student.matricule,
      academicYearId: year.id,
      categoryId: input.categoryId || null,
      feeStructureId: null,
      planId: null,
      installmentId: null,
      label: input.label.trim(),
      lines,
      grossAmount: gross,
      discountAmount,
      amount: gross - discountAmount,
      periodicity: 'unique',
      periodLabel: 'Facture individuelle',
      periodKey: `manual|${uid('period')}`,
      dueDate: input.dueDate,
      lifecycle,
      issuedAt: now.slice(0, 10),
      createdAt: now,
    };
    db.invoices.push(invoice);
    logFinancialActivity(db, {
      type: 'facture',
      title: lifecycle === 'brouillon' ? 'Facture créée en brouillon' : 'Facture individuelle émise',
      description: `${invoice.label} — ${invoice.amount.toLocaleString('fr-FR')} FCFA pour ${invoice.studentName}`,
      amount: invoice.amount,
      actor: currentUser(res).name,
      studentId: student.id,
      invoiceId: invoice.id,
      paymentId: null,
    });
    await saveDb(db);
    res.status(201).json(buildInvoiceRows(db, {}).find((row) => row.invoice.id === invoice.id));
  }),
);

financeRouter.put(
  '/invoices/:id/issue',
  requirePermission('finance.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const invoice = db.invoices.find((item) => item.id === req.params.id);
    assert(invoice, 404, 'Facture introuvable.');
    assert(invoice.lifecycle === 'brouillon', 400, 'Seule une facture en brouillon peut être émise.');
    invoice.lifecycle = 'emise';
    invoice.issuedAt = todayIso();
    logFinancialActivity(db, {
      type: 'facture',
      title: 'Facture émise',
      description: `${invoice.label} — ${invoice.amount.toLocaleString('fr-FR')} FCFA`,
      amount: invoice.amount,
      actor: currentUser(res).name,
      studentId: invoice.studentId,
      invoiceId: invoice.id,
      paymentId: null,
    });
    await saveDb(db);
    res.json(buildInvoiceRows(db, {}).find((row) => row.invoice.id === invoice.id));
  }),
);

financeRouter.put(
  '/invoices/:id/cancel',
  requirePermission('finance.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const invoice = db.invoices.find((item) => item.id === req.params.id);
    assert(invoice, 404, 'Facture introuvable.');
    assert(invoice.lifecycle !== 'annulee', 400, 'Cette facture est déjà annulée.');
    assert(
      invoicePaidAmount(invoice.id, db.payments) === 0,
      400,
      'Impossible d’annuler une facture déjà payée : annulez d’abord le paiement.',
    );
    const reason = String((req.body ?? {}).reason ?? '').trim();
    assert(reason, 400, 'Le motif d’annulation est obligatoire.');
    invoice.lifecycle = 'annulee';
    invoice.cancelledAt = new Date().toISOString();
    invoice.cancelledBy = currentUser(res).name;
    invoice.cancelReason = reason;
    logFinancialActivity(db, {
      type: 'annulation',
      title: 'Facture annulée',
      description: `${invoice.label} — motif : ${reason}`,
      amount: invoice.amount,
      actor: currentUser(res).name,
      studentId: invoice.studentId,
      invoiceId: invoice.id,
      paymentId: null,
    });
    await saveDb(db);
    res.json(buildInvoiceRows(db, {}).find((row) => row.invoice.id === invoice.id) ?? null);
  }),
);

// ---------------------------------------------------------------------------
// Paiements et reçus
// ---------------------------------------------------------------------------

financeRouter.get(
  '/payments',
  requirePermission('finance.view'),
  asyncHandler(async (req, res) => {
    res.json(buildPaymentRows(getDb(), paymentFilters(req)));
  }),
);

financeRouter.get(
  '/payments/:id',
  requirePermission('finance.view'),
  asyncHandler(async (req, res) => {
    const row = buildPaymentRows(getDb(), {}).find((item) => item.id === req.params.id);
    assert(row, 404, 'Paiement introuvable.');
    res.json(row);
  }),
);

financeRouter.post(
  '/payments',
  requirePermission('finance.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const input = (req.body ?? {}) as {
      studentId?: string;
      amount?: number;
      method?: PaymentMethod;
      methodLabel?: string;
      date?: string;
      note?: string;
      invoiceId?: string;
      allocations?: Array<{ invoiceId: string; amount: number }>;
      payerName?: string;
      transactionRef?: string;
      idempotencyKey?: string;
      feeKind?: string;
      overpaymentReason?: string;
    };
    const payment = runTransaction(db, (draft) =>
      recordPayment(
        draft,
        {
          studentId: input.studentId ?? '',
          amount: Number(input.amount),
          method: normalizePaymentMethod(input.method),
          methodLabel: input.methodLabel,
          date: input.date,
          note: input.note,
          invoiceId: input.invoiceId,
          allocations: input.allocations,
          payerName: input.payerName,
          transactionRef: input.transactionRef,
          idempotencyKey: input.idempotencyKey,
          ...(input.feeKind ? { feeKind: normalizeFeeKind(input.feeKind) } : {}),
          overpaymentReason: input.overpaymentReason,
        },
        currentUser(res).name,
      ),
    );
    await saveDb(db);
    const row = buildPaymentRows(db, {}).find((item) => item.id === payment.id);
    const yearId = db.invoices.find((invoice) => invoice.id === payment.invoiceId)?.academicYearId;
    const summary = studentAccountSummary(db, payment.studentId, yearId);
    const year = db.academicYears.find((item) => item.id === yearId);
    res.status(201).json({
      ...row,
      impact: paymentImpact(db, payment.studentId, yearId, payment.amount),
      paidBefore: Math.max(0, summary.paid - payment.amount),
      remainingBalance: summary.balance,
      totalDue: summary.invoiced,
      yearName: year?.name ?? '—',
    });
  }),
);

financeRouter.put(
  '/payments/:id/cancel',
  requirePermission('finance.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const payment = cancelPayment(
      db,
      req.params.id,
      String((req.body ?? {}).reason ?? ''),
      currentUser(res).name,
    );
    await saveDb(db);
    res.json(buildPaymentRows(db, {}).find((row) => row.id === payment.id));
  }),
);

financeRouter.get(
  '/receipts',
  requirePermission('finance.view'),
  asyncHandler(async (req, res) => {
    res.json(buildPaymentRows(getDb(), paymentFilters(req)));
  }),
);

financeRouter.get(
  '/receipts/:paymentId',
  requirePermission('finance.view'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const payment = buildPaymentRows(db, {}).find((row) => row.id === req.params.paymentId);
    assert(payment, 404, 'Reçu introuvable.');
    const student = db.students.find((item) => item.id === payment.studentId);
    const yearId = db.invoices.find((invoice) => invoice.id === payment.invoiceId)?.academicYearId;
    const year = db.academicYears.find((item) => item.id === yearId);
    const summary = studentAccountSummary(db, payment.studentId, yearId);
    res.json({
      payment,
      student,
      yearName: year?.name ?? '—',
      school: db.settings,
      allocations: payment.allocationsDetailed,
      remainingBalance: summary.balance,
      paidBefore: Math.max(0, summary.paid - payment.amount),
      totalDue: summary.invoiced,
      cancelled: payment.status === 'annule',
      cancelReason: payment.cancelReason ?? '',
    });
  }),
);

// ---------------------------------------------------------------------------
// Dettes et relances
// ---------------------------------------------------------------------------

financeRouter.get(
  '/debts',
  requirePermission('finance.view'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const filters = queryFilters(req);
    if (!filters.academicYearId) {
      const year = activeYear(db);
      if (year) filters.academicYearId = year.id;
    }
    const rows = debtRows(db, filters);
    const buckets = [
      { key: 'a_echoir', label: 'À échoir', min: -1, max: 0, amount: 0, count: 0 },
      { key: '1_30', label: '1 à 30 jours', min: 1, max: 30, amount: 0, count: 0 },
      { key: '31_60', label: '31 à 60 jours', min: 31, max: 60, amount: 0, count: 0 },
      { key: '61_90', label: '61 à 90 jours', min: 61, max: 90, amount: 0, count: 0 },
      { key: '90_plus', label: 'Plus de 90 jours', min: 91, max: 100000, amount: 0, count: 0 },
    ];
    rows.forEach((row) => {
      const bucket = buckets.find((item) => row.daysLate >= item.min && row.daysLate <= item.max);
      if (bucket) {
        bucket.amount += row.balance;
        bucket.count += 1;
      }
    });
    res.json({
      rows,
      total: rows.reduce((sum, row) => sum + row.balance, 0),
      overdueTotal: rows.reduce((sum, row) => sum + (row.daysLate > 0 ? row.balance : 0), 0),
      studentCount: new Set(rows.map((row) => row.invoice.studentId)).size,
      buckets,
      reminders: db.reminders
        .filter((reminder) => !filters.studentId || reminder.studentId === filters.studentId)
        .sort((a, b) => b.date.localeCompare(a.date))
        .slice(0, 20),
    });
  }),
);

financeRouter.get(
  '/reminders',
  requirePermission('finance.view'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const studentId = q(req.query.studentId);
    res.json(
      db.reminders
        .filter((reminder) => !studentId || reminder.studentId === studentId)
        .sort((a, b) => b.date.localeCompare(a.date)),
    );
  }),
);

financeRouter.post(
  '/reminders',
  requirePermission('finance.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const input = (req.body ?? {}) as Partial<Reminder>;
    const student = db.students.find((item) => item.id === input.studentId);
    assert(student, 404, 'Élève introuvable.');
    assert(Array.isArray(input.invoiceIds) && input.invoiceIds.length > 0, 400, 'Sélectionnez au moins une facture.');
    assert(
      input.invoiceIds.every((id) =>
        db.invoices.some(
          (invoice) => invoice.id === id && invoice.studentId === student.id && invoice.lifecycle === 'emise',
        ),
      ),
      400,
      'Les factures sélectionnées doivent appartenir à cet élève.',
    );
    assert(typeof input.message === 'string' && input.message.trim(), 400, 'Le message est obligatoire.');
    const reminder: Reminder = {
      id: uid('rem'),
      studentId: student.id,
      invoiceIds: input.invoiceIds,
      channel: input.channel ?? 'appel',
      message: input.message.trim(),
      date: input.date || todayIso(),
      sentBy: currentUser(res).name,
    };
    db.reminders.push(reminder);
    logActivity(db, {
      type: 'system',
      title: 'Relance enregistrée',
      description: `${reminder.channel} — ${student.firstName} ${student.lastName} : ${reminder.message}`,
      actor: currentUser(res).name,
    });
    await saveDb(db);
    res.status(201).json(reminder);
  }),
);

// ---------------------------------------------------------------------------
// Échéanciers
// ---------------------------------------------------------------------------

financeRouter.get(
  '/installments',
  requirePermission('finance.view'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const studentId = q(req.query.studentId);
    const yearId = yearParam(req.query.academicYearId);
    const status = q(req.query.status);
    const plans = db.installmentPlans.filter(
      (plan) =>
        (!studentId || plan.studentId === studentId) &&
        (!yearId || plan.academicYearId === yearId) &&
        (!status || plan.status === status),
    );
    const planIds = new Set(plans.map((plan) => plan.id));
    const rows = buildInstallmentRows(db, {
      academicYearId: yearId,
      classId: q(req.query.classId),
      studentId,
      status: status && status !== 'actif' && status !== 'termine' && status !== 'annule' && status !== 'remplace' ? status : undefined,
      from: q(req.query.from),
      to: q(req.query.to),
      search: q(req.query.search),
    });
    res.json({
      rows,
      plans: plans
        .map((plan) => {
          const installments = db.installments.filter((item) => item.planId === plan.id);
          const amounts = installments.map((installment) => {
            const invoice = db.invoices.find((item) => item.id === installment.invoiceId);
            const paid = invoice ? invoicePaidAmount(invoice.id, db.payments) : 0;
            return { paid, balance: invoice ? Math.max(0, invoice.amount - paid) : installment.amount };
          });
          return {
            ...plan,
            studentName:
              db.students.find((item) => item.id === plan.studentId)?.firstName
                ? `${db.students.find((item) => item.id === plan.studentId)?.firstName} ${db.students.find((item) => item.id === plan.studentId)?.lastName}`
                : 'Élève supprimé',
            paid: amounts.reduce((sum, amount) => sum + amount.paid, 0),
            balance: amounts.reduce((sum, amount) => sum + amount.balance, 0),
            installments: installments
              .map((installment) => {
                const invoice = db.invoices.find((item) => item.id === installment.invoiceId);
                const paid = invoice ? invoicePaidAmount(invoice.id, db.payments) : 0;
                return {
                  ...installment,
                  paid,
                  balance: invoice ? Math.max(0, invoice.amount - paid) : installment.amount,
                  status: invoice ? computedInvoiceStatus(invoice, db.payments) : 'annulee',
                };
              })
              .sort((a, b) => a.number - b.number),
          };
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      studentCount: new Set(plans.map((plan) => plan.studentId)).size,
      planIds: [...planIds],
    });
  }),
);

financeRouter.post(
  '/installments',
  requirePermission('finance.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const input = (req.body ?? {}) as {
      studentId?: string;
      academicYearId?: string;
      invoiceIds?: string[];
      count?: number;
      firstDueDate?: string;
      label?: string;
      note?: string;
    };
    const year = yearOf(db, input.academicYearId);
    assert(year, 400, 'L’année scolaire est obligatoire.');
    const plan = createInstallmentPlan(
      db,
      {
        studentId: input.studentId ?? '',
        academicYearId: year.id,
        invoiceIds: input.invoiceIds,
        count: Number(input.count),
        firstDueDate: input.firstDueDate ?? todayIso(),
        label: input.label,
        note: input.note,
      },
      currentUser(res).name,
    );
    await saveDb(db);
    res.status(201).json(plan);
  }),
);

financeRouter.put(
  '/installments/:id/cancel',
  requirePermission('finance.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const plan = cancelInstallmentPlan(
      db,
      req.params.id,
      String((req.body ?? {}).reason ?? ''),
      currentUser(res).name,
    );
    await saveDb(db);
    res.json(plan);
  }),
);

// ---------------------------------------------------------------------------
// Réductions et bourses
// ---------------------------------------------------------------------------

financeRouter.get(
  '/discounts',
  requirePermission('finance.view'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const studentId = q(req.query.studentId);
    const yearId = yearParam(req.query.academicYearId);
    res.json(
      db.discounts
        .filter(
          (discount) =>
            (!studentId || discount.studentId === studentId) &&
            (!yearId || discount.academicYearId === yearId),
        )
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    );
  }),
);

financeRouter.post(
  '/discounts',
  requirePermission('finance.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const input = (req.body ?? {}) as Partial<Discount> & { applyToUnpaid?: boolean };
    const student = db.students.find((item) => item.id === input.studentId);
    assert(student, 404, 'Élève introuvable.');
    const year = yearOf(db, input.academicYearId);
    assert(year, 400, 'L’année scolaire est obligatoire.');
    assert(
      input.type === 'pourcentage' ||
        input.type === 'montant' ||
        input.type === 'bourse' ||
        input.type === 'exoneration',
      400,
      'Type de réduction invalide.',
    );
    const value = Math.round(Number(input.value) || 0);
    if (input.type === 'pourcentage') assert(value > 0 && value <= 100, 400, 'Le pourcentage doit être compris entre 1 et 100.');
    if (input.type === 'montant') assert(value > 0, 400, 'Le montant de la réduction doit être supérieur à zéro.');
    assert(typeof input.reason === 'string' && input.reason.trim(), 400, 'Le motif de la réduction est obligatoire.');
    if (input.categoryId) {
      assert(
        db.feeCategories.some((category) => category.id === input.categoryId),
        400,
        'Catégorie de frais introuvable.',
      );
    }
    const discount: Discount = {
      id: uid('dsc'),
      studentId: student.id,
      academicYearId: year.id,
      categoryId: input.categoryId || null,
      feeStructureId: input.feeStructureId || null,
      type: input.type,
      value: input.type === 'montant' ? value : input.type === 'pourcentage' ? value : 0,
      amount: 0,
      reason: input.reason.trim(),
      grantedBy: currentUser(res).name,
      validFrom: input.validFrom || todayIso(),
      validTo: input.validTo || '',
      createdAt: new Date().toISOString(),
    };
    db.discounts.push(discount);
    let regenerated = 0;
    if (input.applyToUnpaid) {
      const fees = db.studentFees.filter(
        (fee) =>
          fee.studentId === student.id &&
          fee.academicYearId === year.id &&
          (!discount.categoryId || fee.categoryId === discount.categoryId),
      );
      for (const fee of fees) {
        regenerated += regenerateUnpaidInvoices(
          db,
          student,
          year.id,
          fee,
          currentUser(res).name,
          `Nouvelle réduction — ${discount.reason}`,
        );
      }
    }
    logFinancialActivity(db, {
      type: 'reduction',
      title: 'Réduction accordée',
      description: `${discount.reason} — ${student.firstName} ${student.lastName}`,
      amount: discount.value,
      actor: currentUser(res).name,
      studentId: student.id,
      invoiceId: null,
      paymentId: null,
    });
    await saveDb(db);
    res.status(201).json({ discount, invoices: regenerated });
  }),
);

financeRouter.delete(
  '/discounts/:id',
  requirePermission('finance.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const discount = db.discounts.find((item) => item.id === req.params.id);
    assert(discount, 404, 'Réduction introuvable.');
    db.discounts = db.discounts.filter((item) => item.id !== discount.id);
    logFinancialActivity(db, {
      type: 'reduction',
      title: 'Réduction supprimée',
      description: `${discount.reason} — les factures déjà émises restent inchangées`,
      amount: discount.value,
      actor: currentUser(res).name,
      studentId: discount.studentId,
      invoiceId: null,
      paymentId: null,
    });
    await saveDb(db);
    res.status(204).end();
  }),
);

// ---------------------------------------------------------------------------
// Règles de réduction familiale automatique
// ---------------------------------------------------------------------------

financeRouter.get(
  '/family-discount-rules',
  requirePermission('finance.view'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const yearId = yearParam(req.query.academicYearId);
    res.json(
      (db.familyDiscountRules ?? [])
        .filter((rule) => !yearId || !rule.academicYearId || rule.academicYearId === yearId)
        .sort((a, b) => a.fromChildRank - b.fromChildRank),
    );
  }),
);

financeRouter.post(
  '/family-discount-rules',
  requirePermission('finance.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const input = (req.body ?? {}) as Partial<FamilyDiscountRule>;
    const fromChildRank = Math.max(2, Math.round(Number(input.fromChildRank) || 2));
    assert(input.type === 'pourcentage' || input.type === 'montant', 400, 'Type de réduction invalide.');
    const value = Math.round(Number(input.value) || 0);
    if (input.type === 'pourcentage') assert(value > 0 && value <= 100, 400, 'Le pourcentage doit être compris entre 1 et 100.');
    if (input.type === 'montant') assert(value > 0, 400, 'Le montant doit être supérieur à zéro.');
    const scope = input.scope === 'toutes' ? 'toutes' : 'scolarite';
    const academicYearId = input.academicYearId || null;
    if (academicYearId) {
      assert(db.academicYears.some((year) => year.id === academicYearId), 400, 'Année scolaire introuvable.');
    }
    const rule: FamilyDiscountRule = {
      id: uid('fdr'),
      academicYearId,
      fromChildRank,
      type: input.type,
      value,
      scope,
      categoryIds: Array.isArray(input.categoryIds) ? input.categoryIds : [],
      active: input.active ?? true,
      createdAt: new Date().toISOString(),
      createdBy: currentUser(res).name,
    };
    db.familyDiscountRules = [...(db.familyDiscountRules ?? []), rule];
    await saveDb(db);
    res.status(201).json(rule);
  }),
);

financeRouter.put(
  '/family-discount-rules/:id',
  requirePermission('finance.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const rule = (db.familyDiscountRules ?? []).find((item) => item.id === req.params.id);
    assert(rule, 404, 'Règle introuvable.');
    const input = (req.body ?? {}) as Partial<FamilyDiscountRule>;
    if (input.fromChildRank !== undefined) rule.fromChildRank = Math.max(2, Math.round(Number(input.fromChildRank) || rule.fromChildRank));
    if (input.type !== undefined) {
      assert(input.type === 'pourcentage' || input.type === 'montant', 400, 'Type de réduction invalide.');
      rule.type = input.type;
    }
    if (input.value !== undefined) {
      const value = Math.round(Number(input.value) || 0);
      if (rule.type === 'pourcentage') assert(value > 0 && value <= 100, 400, 'Le pourcentage doit être compris entre 1 et 100.');
      if (rule.type === 'montant') assert(value > 0, 400, 'Le montant doit être supérieur à zéro.');
      rule.value = value;
    }
    if (input.scope !== undefined) rule.scope = input.scope === 'toutes' ? 'toutes' : 'scolarite';
    if (input.active !== undefined) rule.active = Boolean(input.active);
    if (input.categoryIds !== undefined && Array.isArray(input.categoryIds)) rule.categoryIds = input.categoryIds;
    if (input.academicYearId !== undefined) {
      const yearId = input.academicYearId || null;
      if (yearId) assert(db.academicYears.some((year) => year.id === yearId), 400, 'Année scolaire introuvable.');
      rule.academicYearId = yearId;
    }
    await saveDb(db);
    res.json(rule);
  }),
);

financeRouter.delete(
  '/family-discount-rules/:id',
  requirePermission('finance.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    assert((db.familyDiscountRules ?? []).some((item) => item.id === req.params.id), 404, 'Règle introuvable.');
    db.familyDiscountRules = (db.familyDiscountRules ?? []).filter((item) => item.id !== req.params.id);
    await saveDb(db);
    res.status(204).end();
  }),
);


// ---------------------------------------------------------------------------
// Compte financier de l'élève et journal
// ---------------------------------------------------------------------------

financeRouter.get(
  '/students/:studentId/account',
  requirePermission('finance.view'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    res.json(buildStudentAccount(db, req.params.studentId, yearParam(req.query.academicYearId)));
  }),
);

financeRouter.get(
  '/activities',
  requirePermission('finance.view'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const studentId = q(req.query.studentId);
    const type = q(req.query.type);
    res.json(
      db.financialActivities
        .filter(
          (activity) =>
            (!studentId || activity.studentId === studentId) && (!type || activity.type === type),
        )
        .sort((a, b) => b.date.localeCompare(a.date))
        .slice(0, Number(q(req.query.limit)) || 200),
    );
  }),
);

// ---------------------------------------------------------------------------
// Dépenses et caisse
// ---------------------------------------------------------------------------

financeRouter.get(
  '/expenses',
  requirePermission('finance.view'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const category = q(req.query.category);
    const from = q(req.query.from);
    const to = q(req.query.to);
    const search = q(req.query.search);
    res.json(
      db.expenses
        .filter((expense) => {
          if (category && expense.category !== category) return false;
          if (from && expense.date < from) return false;
          if (to && expense.date > to) return false;
          if (search && !normalize(`${expense.label} ${expense.category}`).includes(normalize(search))) return false;
          return true;
        })
        .sort((a, b) => b.date.localeCompare(a.date)),
    );
  }),
);

financeRouter.post(
  '/expenses',
  requirePermission('finance.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const input = (req.body ?? {}) as Partial<Expense>;
    assert(typeof input.label === 'string' && input.label.trim(), 400, 'Le libellé est obligatoire.');
    const amount = requirePositiveAmount(input.amount, 'Le montant');
    assert(input.date, 400, 'La date est obligatoire.');
    const method = normalizePaymentMethod(input.method);
    const expense: Expense = {
      id: uid('exp'),
      label: input.label.trim(),
      category: input.category?.trim() || 'Divers',
      amount,
      date: input.date,
      method,
      methodLabel: paymentMethodLabel(method, input.methodLabel),
      recordedBy: currentUser(res).name,
      note: input.note ?? '',
    };
    db.expenses.unshift(expense);
    logFinancialActivity(db, {
      type: 'depense',
      title: 'Dépense enregistrée',
      description: `${expense.label} — ${expense.amount.toLocaleString('fr-FR')} FCFA`,
      amount: expense.amount,
      actor: currentUser(res).name,
      studentId: null,
      invoiceId: null,
      paymentId: null,
    });
    logActivity(db, {
      type: 'expense',
      title: 'Dépense enregistrée',
      description: `${expense.label} — ${expense.amount.toLocaleString('fr-FR')} FCFA`,
      actor: currentUser(res).name,
    });
    await saveDb(db);
    res.status(201).json(expense);
  }),
);

financeRouter.put(
  '/expenses/:id',
  requirePermission('finance.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const expense = db.expenses.find((item) => item.id === req.params.id);
    assert(expense, 404, 'Dépense introuvable.');
    const input = (req.body ?? {}) as Partial<Expense>;
    if (typeof input.label === 'string' && input.label.trim()) expense.label = input.label.trim();
    if (typeof input.category === 'string') expense.category = input.category.trim() || 'Divers';
    if (input.amount !== undefined) expense.amount = requirePositiveAmount(input.amount, 'Le montant');
    if (input.date) expense.date = input.date;
    if (input.method) {
      expense.method = normalizePaymentMethod(input.method);
      expense.methodLabel = paymentMethodLabel(expense.method, input.methodLabel);
    }
    if (typeof input.note === 'string') expense.note = input.note;
    logFinancialActivity(db, {
      type: 'depense',
      title: 'Dépense modifiée',
      description: `${expense.label} — ${expense.amount.toLocaleString('fr-FR')} FCFA`,
      amount: expense.amount,
      actor: currentUser(res).name,
      studentId: null,
      invoiceId: null,
      paymentId: null,
    });
    await saveDb(db);
    res.json(expense);
  }),
);

financeRouter.delete(
  '/expenses/:id',
  requirePermission('finance.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const expense = db.expenses.find((item) => item.id === req.params.id);
    assert(expense, 404, 'Dépense introuvable.');
    db.expenses = db.expenses.filter((item) => item.id !== expense.id);
    logFinancialActivity(db, {
      type: 'depense',
      title: 'Dépense supprimée',
      description: `${expense.label} — ${expense.amount.toLocaleString('fr-FR')} FCFA`,
      amount: -expense.amount,
      actor: currentUser(res).name,
      studentId: null,
      invoiceId: null,
      paymentId: null,
    });
    await saveDb(db);
    res.status(204).end();
  }),
);

financeRouter.get(
  '/cash-summary',
  requirePermission('finance.view'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const today = todayIso();
    const selectedYear = yearParam(req.query.academicYearId);
    const year = selectedYear ? yearOf(db, selectedYear) : null;
    const from = year?.startDate ?? '1970-01-01';
    const to = year?.endDate ?? '2999-12-31';
    const payments = db.payments.filter(
      (payment) =>
        payment.status === 'valide' &&
        payment.date >= from &&
        payment.date <= to,
    );
    const expenses = db.expenses.filter((expense) => expense.date >= from && expense.date <= to);
    const byMethod: Record<PaymentMethod, number> = {
      espece: 0,
      mtn_momo: 0,
      airtel_money: 0,
      mobile: 0,
      virement: 0,
      cheque: 0,
      autre: 0,
    };
    payments.forEach((payment) => {
      byMethod[payment.method] += payment.amount;
    });
    const totalIn = payments.reduce((sum, payment) => sum + payment.amount, 0);
    const totalOut = expenses.reduce((sum, expense) => sum + expense.amount, 0);
    res.json({
      todayIn: payments
        .filter((payment) => payment.date === today)
        .reduce((sum, payment) => sum + payment.amount, 0),
      todayOut: expenses
        .filter((expense) => expense.date === today)
        .reduce((sum, expense) => sum + expense.amount, 0),
      totalIn,
      totalOut,
      balance: totalIn - totalOut,
      byMethod,
      recentPayments: buildPaymentRows(db, { status: 'valide', academicYearId: year?.id }).slice(0, 6),
      recentExpenses: expenses.slice(0, 6),
      outstanding: totalOutstanding(db),
    });
  }),
);

// ---------------------------------------------------------------------------
// Compatibilité : anciennes routes /fees, /invoices, /payments, /expenses
// ---------------------------------------------------------------------------

function ensureLegacyCategory(): string {
  const db = getDb();
  const existing = db.feeCategories.find((category) => category.active);
  if (existing) return existing.id;
  const category: FeeCategory = {
    id: uid('cat'),
    name: 'Frais généraux',
    description: '',
    defaultPeriodicity: 'unique',
    active: true,
    createdAt: new Date().toISOString(),
  };
  db.feeCategories.push(category);
  return category.id;
}

export const feesRouter = Router();
feesRouter.use(requireAuth);

feesRouter.get(
  '/',
  requirePermission('finance.view'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const levelId = q(req.query.levelId);
    res.json(db.feeStructures.filter((fee) => !levelId || fee.levelId === levelId));
  }),
);

feesRouter.post(
  '/',
  requirePermission('finance.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const input = (req.body ?? {}) as Partial<FeeStructure>;
    const categoryId = input.categoryId || ensureLegacyCategory();
    const periodicity = normalizePeriodicity(input.periodicity);
    const fee: FeeStructure = {
      id: uid('fee'),
      categoryId,
      academicYearId: input.academicYearId ?? activeYear(db)?.id ?? '',
      levelId: input.levelId ?? null,
      classId: input.classId ?? null,
      label: input.label?.trim() ?? '',
      amount: Math.round(Number(input.amount) || 0),
      periodicity,
      installments: installmentCount(periodicity, input.installments),
      firstDueDate: input.firstDueDate || (input as { dueDate?: string }).dueDate || todayIso(),
      mandatory: input.mandatory ?? true,
      active: true,
      createdAt: new Date().toISOString(),
    };
    assert(fee.label, 400, 'L’intitulé est obligatoire.');
    assert(fee.amount > 0, 400, 'Le montant doit être supérieur à zéro.');
    db.feeStructures.push(fee);
    await saveDb(db);
    res.status(201).json(fee);
  }),
);

feesRouter.put(
  '/:id',
  requirePermission('finance.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const fee = db.feeStructures.find((item) => item.id === req.params.id);
    assert(fee, 404, 'Tarif introuvable.');
    const input = (req.body ?? {}) as Partial<FeeStructure>;
    if (input.label !== undefined) fee.label = input.label;
    if (input.amount !== undefined) fee.amount = Math.round(Number(input.amount) || fee.amount);
    if (input.firstDueDate || (input as { dueDate?: string }).dueDate) {
      fee.firstDueDate = input.firstDueDate || (input as { dueDate?: string }).dueDate || fee.firstDueDate;
    }
    if (input.levelId !== undefined) fee.levelId = input.levelId || null;
    if (input.classId !== undefined) fee.classId = input.classId || null;
    if (input.categoryId) fee.categoryId = input.categoryId;
    if (input.periodicity) {
      fee.periodicity = normalizePeriodicity(input.periodicity);
      fee.installments = installmentCount(fee.periodicity, input.installments ?? fee.installments);
    }
    if (input.active !== undefined) fee.active = input.active;
    await saveDb(db);
    res.json(fee);
  }),
);

feesRouter.delete(
  '/:id',
  requirePermission('finance.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    db.feeStructures = db.feeStructures.filter((item) => item.id !== req.params.id);
    await saveDb(db);
    res.status(204).end();
  }),
);

feesRouter.post(
  '/generate-invoices',
  requirePermission('finance.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const year = yearOf(db, (req.body ?? {}).academicYearId);
    assert(year, 400, 'L’année scolaire est obligatoire.');
    let created = 0;
    db.students
      .filter((student) => student.status === 'actif' && student.classId)
      .forEach((student) => {
        created += enrollStudentFinances(db, student, year.id, currentUser(res).name).invoices;
      });
    await saveDb(db);
    res.json(created);
  }),
);

export const invoicesRouter = Router();
invoicesRouter.use(requireAuth);

function legacyInvoiceStatus(status: string): string {
  if (status === 'emise' || status === 'brouillon') return 'impayee';
  return status;
}

invoicesRouter.get(
  '/',
  requirePermission('finance.view'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const rows = buildInvoiceRows(db, queryFilters(req)).map((row) => ({
      ...row,
      student: db.students.find((item) => item.id === row.invoice.studentId) ?? null,
      status: legacyInvoiceStatus(row.status),
    }));
    res.json(rows);
  }),
);

invoicesRouter.get(
  '/open',
  requirePermission('finance.view'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const rows = buildInvoiceRows(db, queryFilters(req))
      .filter((row) => row.balance > 0 && row.invoice.lifecycle === 'emise')
      .map((row) => ({
        ...row,
        student: db.students.find((item) => item.id === row.invoice.studentId) ?? null,
        status: legacyInvoiceStatus(row.status),
      }));
    res.json(rows);
  }),
);

invoicesRouter.delete(
  '/:id',
  requirePermission('finance.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const invoice = db.invoices.find((item) => item.id === req.params.id);
    assert(invoice, 404, 'Facture introuvable.');
    assert(invoicePaidAmount(invoice.id, db.payments) === 0, 400, 'Impossible de supprimer une facture déjà payée.');
    invoice.lifecycle = 'annulee';
    invoice.cancelledAt = new Date().toISOString();
    invoice.cancelledBy = currentUser(res).name;
    invoice.cancelReason = 'Suppression via l’ancienne interface';
    await saveDb(db);
    res.status(204).end();
  }),
);

export const paymentsRouter = Router();
paymentsRouter.use(requireAuth);

paymentsRouter.get(
  '/',
  requirePermission('finance.view'),
  asyncHandler(async (req, res) => {
    res.json(buildPaymentRows(getDb(), paymentFilters(req)));
  }),
);

paymentsRouter.get(
  '/:id',
  requirePermission('finance.view'),
  asyncHandler(async (req, res) => {
    const row = buildPaymentRows(getDb(), {}).find((item) => item.id === req.params.id);
    assert(row, 404, 'Paiement introuvable.');
    res.json(row);
  }),
);

paymentsRouter.post(
  '/',
  requirePermission('finance.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const input = (req.body ?? {}) as {
      studentId?: string;
      invoiceId?: string;
      amount?: number;
      method?: PaymentMethod;
      date?: string;
      note?: string;
      feeKind?: string;
      allocations?: Array<{ invoiceId: string; amount: number }>;
    };
    const payment = recordPayment(
      db,
      {
        studentId: input.studentId ?? '',
        amount: Number(input.amount),
        method: normalizePaymentMethod(input.method),
        date: input.date,
        note: input.note,
        invoiceId: input.invoiceId,
        ...(input.feeKind ? { feeKind: normalizeFeeKind(input.feeKind) } : {}),
        allocations: input.allocations,
      },
      currentUser(res).name,
    );
    await saveDb(db);
    res.status(201).json(payment);
  }),
);

paymentsRouter.delete(
  '/:id',
  requirePermission('finance.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const payment = db.payments.find((item) => item.id === req.params.id);
    assert(payment, 404, 'Paiement introuvable.');
    if (payment.status !== 'annule') {
      cancelPayment(db, payment.id, 'Annulation via l’ancienne interface', currentUser(res).name);
      await saveDb(db);
    }
    res.status(204).end();
  }),
);

export const expensesRouter = Router();
expensesRouter.use(requireAuth);
expensesRouter.use((req, res, next) => {
  if (req.path === '/') return next();
  return next();
});

expensesRouter.get(
  '/',
  requirePermission('finance.view'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const category = q(req.query.category);
    const from = q(req.query.from);
    const to = q(req.query.to);
    res.json(
      db.expenses
        .filter(
          (expense) =>
            (!category || expense.category === category) &&
            (!from || expense.date >= from) &&
            (!to || expense.date <= to),
        )
        .sort((a, b) => b.date.localeCompare(a.date)),
    );
  }),
);

expensesRouter.post(
  '/',
  requirePermission('finance.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const input = (req.body ?? {}) as Partial<Expense>;
    assert(typeof input.label === 'string' && input.label.trim(), 400, 'Le libellé est obligatoire.');
    assert(Number(input.amount) > 0, 400, 'Le montant est invalide.');
    assert(input.date, 400, 'La date est obligatoire.');
    const method = normalizePaymentMethod(input.method);
    const expense: Expense = {
      id: uid('exp'),
      label: input.label.trim(),
      category: input.category || 'Divers',
      amount: Math.round(Number(input.amount)),
      date: input.date,
      method,
      methodLabel: paymentMethodLabel(method, input.methodLabel),
      recordedBy: currentUser(res).name,
      note: input.note ?? '',
    };
    db.expenses.unshift(expense);
    await saveDb(db);
    res.status(201).json(expense);
  }),
);

expensesRouter.put(
  '/:id',
  requirePermission('finance.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const expense = db.expenses.find((item) => item.id === req.params.id);
    assert(expense, 404, 'Dépense introuvable.');
    const input = (req.body ?? {}) as Partial<Expense>;
    const { id: _id, recordedBy: _recordedBy, ...updates } = input;
    void _id;
    void _recordedBy;
    Object.assign(expense, updates);
    if (updates.method) {
      expense.method = normalizePaymentMethod(updates.method);
      expense.methodLabel = paymentMethodLabel(expense.method, updates.methodLabel);
    }
    await saveDb(db);
    res.json(expense);
  }),
);

expensesRouter.delete(
  '/:id',
  requirePermission('finance.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    assert(db.expenses.some((expense) => expense.id === req.params.id), 404, 'Dépense introuvable.');
    db.expenses = db.expenses.filter((expense) => expense.id !== req.params.id);
    await saveDb(db);
    res.status(204).end();
  }),
);

// ---------------------------------------------------------------------------
// Politiques de paiement
// ---------------------------------------------------------------------------

financeRouter.get(
  '/payment-policies',
  requirePermission('finance.view'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const yearId = yearParam(req.query.academicYearId);
    const classId = q(req.query.classId);
    const levelId = q(req.query.levelId);
    const resolvedYear = yearId ?? activeYear(db)?.id;
    res.json({
      policies: (db.paymentPolicies ?? []).filter((policy) => !yearId || policy.academicYearId === yearId),
      resolved: resolvedYear
        ? resolvePaymentPolicy(db, resolvedYear, { classId, levelId })
        : null,
    });
  }),
);

financeRouter.post(
  '/payment-policies',
  requirePermission('finance.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const input = (req.body ?? {}) as Partial<PaymentPolicy>;
    const existingId = input.id;
    const policy = runTransaction(db, (draft) => {
      const existing = existingId ? (draft.paymentPolicies ?? []).find((item) => item.id === existingId) : undefined;
      const candidate = normalizePaymentPolicy(
        draft,
        { ...input, id: existing?.id ?? input.id },
        currentUser(res).name,
      );
      const duplicate = (draft.paymentPolicies ?? []).find(
        (item) =>
          item.id !== candidate.id &&
          item.academicYearId === candidate.academicYearId &&
          (item.classId ?? null) === (candidate.classId ?? null) &&
          (item.levelId ?? null) === (candidate.levelId ?? null),
      );
      assert(!duplicate, 409, 'Une politique existe déjà pour ce périmètre : modifiez-la plutôt.');
      draft.paymentPolicies = existing
        ? (draft.paymentPolicies ?? []).map((item) => (item.id === existing.id ? candidate : item))
        : [...(draft.paymentPolicies ?? []), candidate];
      logFinancialActivity(draft, {
        type: 'tarif',
        title: existing ? 'Politique de paiement modifiée' : 'Politique de paiement créée',
        description: `${candidate.minInitialType === 'pourcentage' ? `${candidate.minInitialValue} %` : `${candidate.minInitialValue.toLocaleString('fr-FR')} FCFA`} minimum à l’inscription · ${candidate.defaultInstallments} tranche(s) par défaut (les plans existants restent inchangés)`,
        amount: candidate.minInitialValue,
        actor: currentUser(res).name,
        studentId: null,
        invoiceId: null,
        paymentId: null,
      });
      return candidate;
    });
    await saveDb(db);
    res.status(existingId ? 200 : 201).json(policy);
  }),
);

financeRouter.delete(
  '/payment-policies/:id',
  requirePermission('finance.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    assert((db.paymentPolicies ?? []).some((item) => item.id === req.params.id), 404, 'Politique de paiement introuvable.');
    db.paymentPolicies = (db.paymentPolicies ?? []).filter((item) => item.id !== req.params.id);
    await saveDb(db);
    res.status(204).end();
  }),
);

// ---------------------------------------------------------------------------
// Inscription : aperçu des frais applicables
// ---------------------------------------------------------------------------

financeRouter.get(
  '/enrollment-preview',
  requirePermission('finance.view'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const classId = q(req.query.classId);
    assert(classId, 400, 'La classe est obligatoire.');
    const year = yearOf(db, yearParam(req.query.academicYearId));
    assert(year, 400, 'L’année scolaire est obligatoire.');
    const requestedKind = q(req.query.enrollmentKind);
    const enrollmentKind = requestedKind === 'reinscription' || requestedKind === 'inscription' || requestedKind === 'all'
      ? requestedKind
      : 'inscription';
    res.json(computeEnrollmentPreview(db, classId, year.id, q(req.query.studentId), enrollmentKind));
  }),
);

// ---------------------------------------------------------------------------
// Échéanciers personnalisés : création, révision, report
// ---------------------------------------------------------------------------

financeRouter.post(
  '/students/:studentId/schedule',
  requirePermission('finance.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const input = (req.body ?? {}) as {
      academicYearId?: string;
      label?: string;
      note?: string;
      feeKind?: string;
      installments?: Array<{ amount?: number; dueDate?: string; label?: string }>;
    };
    const year = yearOf(db, input.academicYearId);
    assert(year, 400, 'L’année scolaire est obligatoire.');
    const result = runTransaction(db, (draft) => {
      const plan = createCustomSchedule(
        draft,
        {
          studentId: req.params.studentId,
          academicYearId: year.id,
          installments: (input.installments ?? []).map((entry) => ({
            amount: Number(entry.amount),
            dueDate: String(entry.dueDate ?? ''),
            label: entry.label,
          })),
          label: input.label,
          note: input.note,
          ...(input.feeKind ? { feeKind: normalizeFeeKind(input.feeKind) } : {}),
        },
        currentUser(res).name,
      );
      return {
        plan,
        rows: buildInstallmentRows(draft, { studentId: req.params.studentId, academicYearId: year.id }),
        impact: paymentImpact(draft, req.params.studentId, year.id),
      };
    });
    await saveDb(db);
    res.status(201).json(result);
  }),
);

financeRouter.put(
  '/installments/:id/revise',
  requirePermission('finance.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const input = (req.body ?? {}) as {
      installments?: Array<{ amount?: number; dueDate?: string; label?: string }>;
      reason?: string;
      label?: string;
      note?: string;
    };
    const result = runTransaction(db, (draft) => {
      const plan = reviseInstallmentPlan(
        draft,
        req.params.id,
        {
          installments: (input.installments ?? []).map((entry) => ({
            amount: Number(entry.amount),
            dueDate: String(entry.dueDate ?? ''),
            label: entry.label,
          })),
          reason: input.reason ?? '',
          label: input.label,
          note: input.note,
        },
        currentUser(res).name,
      );
      return { plan, rows: buildInstallmentRows(draft, { studentId: plan.studentId }) };
    });
    await saveDb(db);
    res.json(result);
  }),
);

financeRouter.put(
  '/installments/:id/defer',
  requirePermission('finance.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const input = (req.body ?? {}) as { dueDate?: string; reason?: string };
    const installment = runTransaction(db, (draft) =>
      deferInstallment(
        draft,
        req.params.id,
        String(input.dueDate ?? ''),
        String(input.reason ?? ''),
        currentUser(res).name,
      ),
    );
    await saveDb(db);
    const row = buildInstallmentRows(db, {}).find((item) => item.id === installment.id) ?? null;
    res.json(row);
  }),
);

// ---------------------------------------------------------------------------
// Compte familial et paiement multi-enfants
// ---------------------------------------------------------------------------

financeRouter.get(
  '/families',
  requirePermission('finance.view'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    res.json(buildFamilyAccounts(db, yearParam(req.query.academicYearId)));
  }),
);

financeRouter.get(
  '/families/account',
  requirePermission('finance.view'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const family = findFamilyAccount(db, {
      key: q(req.query.key),
      studentId: q(req.query.studentId),
      academicYearId: yearParam(req.query.academicYearId),
    });
    assert(family, 404, 'Famille introuvable.');
    res.json(family);
  }),
);

financeRouter.post(
  '/payments/family',
  requirePermission('finance.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const input = (req.body ?? {}) as {
      familyKey?: string;
      studentIds?: string[];
      allocations?: Array<{ studentId: string; invoiceId: string; amount: number }>;
      amount?: number;
      method?: PaymentMethod;
      methodLabel?: string;
      date?: string;
      note?: string;
      payerName?: string;
      transactionRef?: string;
      idempotencyKey?: string;
      overpaymentReason?: string;
    };
    const result = runTransaction(db, (draft) =>
      recordFamilyPayment(
        draft,
        {
          familyKey: input.familyKey,
          studentIds: input.studentIds,
          allocations: input.allocations,
          amount: input.amount,
          method: normalizePaymentMethod(input.method),
          methodLabel: input.methodLabel,
          date: input.date,
          note: input.note,
          payerName: input.payerName,
          transactionRef: input.transactionRef,
          idempotencyKey: input.idempotencyKey,
          overpaymentReason: input.overpaymentReason,
        },
        currentUser(res).name,
      ),
    );
    await saveDb(db);
    res.status(201).json({
      ...result,
      rows: result.payments.map((payment) => buildPaymentRows(db, {}).find((row) => row.id === payment.id)),
    });
  }),
);

// ---------------------------------------------------------------------------
// Rapport financier détaillé
// ---------------------------------------------------------------------------

financeRouter.get(
  '/reports/detailed',
  requirePermission('finance.view'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    res.json(
      buildDetailedReport(db, {
        academicYearId: yearParam(req.query.academicYearId),
        classId: q(req.query.classId),
        levelId: q(req.query.levelId),
        categoryId: q(req.query.categoryId),
        studentId: q(req.query.studentId),
        status: q(req.query.status),
        from: q(req.query.from),
        to: q(req.query.to),
      }),
    );
  }),
);
