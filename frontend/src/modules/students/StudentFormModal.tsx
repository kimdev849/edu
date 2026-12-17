import { useEffect, useMemo, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, GraduationCap, UserRound, Users } from 'lucide-react';
import type { Gender, Level, PaymentMethod, SchoolClass, Student, StudentStatus } from '@/types';
import type { EnrollmentPreview } from '@/services/finance.service';
import { Button } from '@/components/ui/Button';
import { Input, Select, Textarea } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Badge } from '@/components/ui/Badge';
import { useToast } from '@/hooks/useToast';
import { studentsService } from '@/services/students.service';
import { enrollmentPreviewService } from '@/services/finance.service';
import { PAYMENT_METHOD_LABELS } from '@/config/labels';
import { cn, formatCurrency, formatDate, isFutureDate, isIsoDate, todayIso } from '@/utils/format';

interface StudentFormModalProps {
  open: boolean;
  onClose: () => void;
  student: Student | null;
  classes: SchoolClass[];
  levels?: Level[];
  onSaved: () => void;
}

interface FormState {
  firstName: string;
  lastName: string;
  gender: Gender;
  birthDate: string;
  birthPlace: string;
  classId: string;
  status: StudentStatus;
  enrollmentDate: string;
  address: string;
  parentName: string;
  parentRelation: string;
  parentPhone: string;
  parentEmail: string;
  parentAddress: string;
  bloodType: string;
  allergies: string;
  notes: string;
}

const emptyForm: FormState = {
  firstName: '',
  lastName: '',
  gender: 'M',
  birthDate: '',
  birthPlace: '',
  classId: '',
  status: 'actif',
  enrollmentDate: todayIso(),
  address: '',
  parentName: '',
  parentRelation: 'Père',
  parentPhone: '',
  parentEmail: '',
  parentAddress: '',
  bloodType: 'Inconnu',
  allergies: '',
  notes: '',
};

const bloodTypes = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'Inconnu'];

const editSteps = [
  { number: 1, title: 'Informations de l’élève', icon: UserRound },
  { number: 2, title: 'Parent ou responsable', icon: Users },
  { number: 3, title: 'Scolarité', icon: GraduationCap },
];

const createSteps = [
  { number: 1, title: 'Élève & responsable', icon: UserRound },
  { number: 2, title: 'Affectation classe', icon: GraduationCap },
  { number: 3, title: 'Frais applicables', icon: GraduationCap },
  { number: 4, title: 'Réductions / bourses', icon: Users },
  { number: 5, title: 'Versement initial', icon: Users },
  { number: 6, title: 'Plan de paiement', icon: Users },
  { number: 7, title: 'Confirmation', icon: Check },
];

function addMonths(iso: string, months: number): string {
  const date = new Date(`${iso}T00:00:00`);
  const day = date.getDate();
  date.setDate(1);
  date.setMonth(date.getMonth() + months);
  const lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  date.setDate(Math.min(day, lastDay));
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

interface PlanRow {
  amount: string;
  dueDate: string;
}

type DiscountType = '' | 'montant' | 'pourcentage' | 'bourse' | 'exoneration';

export function StudentFormModal({ open, onClose, student, classes, levels = [], onSaved }: StudentFormModalProps) {
  const toast = useToast();
  const [form, setForm] = useState<FormState>(emptyForm);
  const [errors, setErrors] = useState<Partial<Record<keyof FormState, string>>>({});
  const [saving, setSaving] = useState(false);
  const [step, setStep] = useState(1);
  const isCreate = !student;
  const steps = isCreate ? createSteps : editSteps;
  const lastStep = steps.length;

  // Étape financière (inscription uniquement)
  const [preview, setPreview] = useState<EnrollmentPreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [discountType, setDiscountType] = useState<DiscountType>('');
  const [discountValue, setDiscountValue] = useState('');
  const [discountReason, setDiscountReason] = useState('');
  const [initialAmount, setInitialAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('espece');
  const [paymentMethodLabel, setPaymentMethodLabel] = useState('');
  const [paymentDate, setPaymentDate] = useState(todayIso());
  const [paymentRef, setPaymentRef] = useState('');
  const [payerName, setPayerName] = useState('');
  const [planMode, setPlanMode] = useState<'1' | '2' | '3' | '4' | 'custom' | 'none'>('4');
  const [paymentTarget, setPaymentTarget] = useState<'auto' | 'scolarite' | 'inscription'>('auto');
  const [planRows, setPlanRows] = useState<PlanRow[]>([]);
  const [planFirstDate, setPlanFirstDate] = useState(todayIso());
  const [financeError, setFinanceError] = useState('');

  useEffect(() => {
    if (!open) return;
    setErrors({});
    setStep(1);
    setPreview(null);
    setDiscountType('');
    setDiscountValue('');
    setDiscountReason('');
    setInitialAmount('');
    setPaymentMethod('espece');
    setPaymentMethodLabel('');
    setPaymentDate(todayIso());
    setPaymentRef('');
    setPayerName('');
    setPlanMode('none');
    setPaymentTarget('auto');
    setPlanRows([]);
    setPlanFirstDate(todayIso());
    setFinanceError('');
    if (student) {
      setForm({
        firstName: student.firstName,
        lastName: student.lastName,
        gender: student.gender,
        birthDate: student.birthDate,
        birthPlace: student.birthPlace,
        classId: student.classId ?? '',
        status: student.status,
        enrollmentDate: student.enrollmentDate,
        address: student.address,
        parentName: student.parentName,
        parentRelation: student.parentRelation,
        parentPhone: student.parentPhone,
        parentEmail: student.parentEmail,
        parentAddress: student.parentAddress,
        bloodType: student.bloodType,
        allergies: student.allergies,
        notes: student.notes,
      });
    } else {
      setForm(emptyForm);
    }
  }, [open, student]);

  const availableClasses = useMemo(
    () =>
      classes.filter((schoolClass) => {
        if (student && schoolClass.id === student.classId) return true;
        if (schoolClass.active === false || schoolClass.archivedAt) return false;
        const level = levels.find((item) => item.id === schoolClass.levelId);
        return !level || level.active !== false;
      }),
    [classes, levels, student],
  );
  const selectedClass = classes.find((schoolClass) => schoolClass.id === form.classId);

  useEffect(() => {
    if (!open || !isCreate || !form.classId) return;
    let active = true;
    setPreviewLoading(true);
    setPreview(null);
    enrollmentPreviewService
      .get({ classId: form.classId, enrollmentKind: 'inscription' })
      .then((data) => {
        if (!active) return;
        setPreview(data);
        setPaymentTarget(data.kindTotals?.scolarite && data.items.some((item) => item.feeKind === 'scolarite') ? 'scolarite' : 'auto');
        const count = Math.min(4, Math.max(1, data.policy?.defaultInstallments ?? 3));
        setPlanMode(String(count) as '1' | '2' | '3' | '4');
        const firstDate = data.policy?.defaultDueDates[0] || todayIso();
        setPlanFirstDate(firstDate);
      })
      .catch((error) => {
        if (active) setPreview(null);
        if (active) setFinanceError(error instanceof Error ? error.message : 'Frais indisponibles.');
      })
      .finally(() => {
        if (active) setPreviewLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, isCreate, form.classId]);

  const estimatedDiscount = useMemo(() => {
    if (!preview || !discountType) return 0;
    const value = Number(discountValue) || 0;
    if (discountType === 'pourcentage') {
      return Math.min(preview.totals.net, Math.round((preview.totals.net * Math.max(0, Math.min(100, value))) / 100));
    }
    if (discountType === 'montant') {
      return preview.items.reduce((sum, item) => {
        const perPeriod = item.periods > 0 ? Math.round(item.gross / item.periods) : 0;
        return sum + Math.min(Math.max(0, Math.round(value)), perPeriod) * item.periods;
      }, 0);
    }
    // bourse / exonération : couvre le net
    return preview.totals.net;
  }, [preview, discountType, discountValue]);

  const netAfterDiscount = Math.max(0, (preview?.totals.net ?? 0) - estimatedDiscount);
  const paidAmount = Math.round(Number(initialAmount) || 0);
  const remaining = Math.max(0, netAfterDiscount - paidAmount);
  const adjustedKindTotals = useMemo(() => {
    const result: Record<'inscription' | 'reinscription' | 'scolarite' | 'autre', number> = {
      inscription: 0,
      reinscription: 0,
      scolarite: 0,
      autre: 0,
    };
    if (!preview) return result;
    const value = Number(discountValue) || 0;
    preview.items.forEach((item) => {
      let itemDiscount = 0;
      if (discountType === 'pourcentage') {
        itemDiscount = Math.round((item.gross * Math.min(100, Math.max(0, value))) / 100);
      } else if (discountType === 'montant') {
        const perPeriod = item.periods > 0 ? Math.round(item.gross / item.periods) : 0;
        itemDiscount = Math.min(Math.round(value), perPeriod) * item.periods;
      } else if (discountType === 'bourse' || discountType === 'exoneration') {
        itemDiscount = item.gross;
      }
      const kind = item.feeKind ?? 'autre';
      result[kind] += Math.max(0, item.net - itemDiscount);
    });
    return result;
  }, [preview, discountType, discountValue]);
  const kindTotals = adjustedKindTotals;
  const hasSeparateKinds = Boolean(
    preview && (kindTotals.inscription > 0 || kindTotals.reinscription > 0) && kindTotals.scolarite > 0,
  );
  const inscriptionNet = kindTotals.inscription + kindTotals.reinscription;
  const paymentToTuition = !hasSeparateKinds
    ? paidAmount
    : paymentTarget === 'scolarite'
      ? paidAmount
      : paymentTarget === 'auto'
        ? Math.max(0, paidAmount - inscriptionNet)
        : 0;
  const remainingToSchedule = hasSeparateKinds
    ? Math.max(0, kindTotals.scolarite - paymentToTuition)
    : remaining;

  // Proposition automatique d'échéancier sur le solde restant
  useEffect(() => {
    if (!isCreate) return;
    if (planMode === 'none' || remainingToSchedule <= 0) {
      setPlanRows([]);
      return;
    }
    const count = planMode === 'custom' ? Math.max(1, planRows.length || 1) : Number(planMode);
    const base = Math.floor(remainingToSchedule / count);
    const next: PlanRow[] = [];
    for (let index = 0; index < count; index += 1) {
      next.push({
        amount: String(index === count - 1 ? remainingToSchedule - base * (count - 1) : base),
        dueDate: addMonths(planFirstDate, index),
      });
    }
    setPlanRows(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planMode, remainingToSchedule, planFirstDate, isCreate]);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => (current[key] ? { ...current, [key]: undefined } : current));
  };

  const errorsFor = (target: number): Partial<Record<keyof FormState, string>> => {
    const next: Partial<Record<keyof FormState, string>> = {};
    if (isCreate) {
      if (target === 1) {
        if (!form.firstName.trim()) next.firstName = 'Le prénom est obligatoire.';
        if (!form.lastName.trim()) next.lastName = 'Le nom est obligatoire.';
        if (!form.birthDate) next.birthDate = 'La date de naissance est obligatoire.';
        else if (!isIsoDate(form.birthDate)) next.birthDate = 'Date de naissance invalide.';
        else if (isFutureDate(form.birthDate)) next.birthDate = 'La date de naissance ne peut pas être dans le futur.';
        if (!form.parentName.trim()) next.parentName = 'Le nom du parent ou tuteur est obligatoire.';
        if (!form.parentPhone.trim()) next.parentPhone = 'Le téléphone du parent est obligatoire.';
        if (form.parentEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.parentEmail)) next.parentEmail = 'Adresse e-mail invalide.';
      }
      if (target === 2) {
        if (!form.classId) next.classId = 'Sélectionnez une classe.';
      }
      return next;
    }
    if (target === 1) {
      if (!form.firstName.trim()) next.firstName = 'Le prénom est obligatoire.';
      if (!form.lastName.trim()) next.lastName = 'Le nom est obligatoire.';
      if (!form.birthDate) next.birthDate = 'La date de naissance est obligatoire.';
      else if (!isIsoDate(form.birthDate)) next.birthDate = 'Date de naissance invalide.';
      else if (isFutureDate(form.birthDate)) next.birthDate = 'La date de naissance ne peut pas être dans le futur.';
    }
    if (target === 2) {
      if (!form.parentName.trim()) next.parentName = 'Le nom du parent ou tuteur est obligatoire.';
      if (!form.parentPhone.trim()) next.parentPhone = 'Le téléphone du parent est obligatoire.';
      if (form.parentEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.parentEmail)) next.parentEmail = 'Adresse e-mail invalide.';
    }
    if (target === 3) {
      if (!form.classId) next.classId = 'Sélectionnez une classe.';
    }
    return next;
  };

  const validateStep = (target: number): boolean => {
    const next = errorsFor(target);
    setErrors((current) => ({ ...current, ...next }));
    if (Object.keys(next).length > 0) return false;
    if (!isCreate) return true;
    setFinanceError('');
    if (target === 4 && discountType) {
      const value = Number(discountValue);
      if (discountType === 'montant' && !(value > 0)) {
        setFinanceError('Le montant de la réduction doit être supérieur à zéro.');
        return false;
      }
      if (discountType === 'pourcentage' && !(value > 0 && value <= 100)) {
        setFinanceError('Le pourcentage doit être compris entre 1 et 100.');
        return false;
      }
    }
    if (target === 5) {
      const policy = preview?.policy;
      if (!(paidAmount >= 0)) {
        setFinanceError('Montant invalide.');
        return false;
      }
      if (paidAmount > netAfterDiscount) {
        setFinanceError('Le versement initial ne peut pas dépasser le net à payer.');
        return false;
      }
      if (policy && paidAmount === 0 && !policy.allowEnrollWithoutPayment) {
        setFinanceError('La politique de paiement exige un versement initial.');
        return false;
      }
      if (policy && preview && preview.minInitialAmount > 0 && paidAmount > 0 && paidAmount < preview.minInitialAmount) {
        setFinanceError(`Le minimum à verser à l’inscription est de ${formatCurrency(preview.minInitialAmount)}.`);
        return false;
      }
      if (paidAmount > 0 && paymentMethod === 'autre' && !paymentMethodLabel.trim()) {
        setFinanceError('Précisez le moyen de paiement personnalisé.');
        return false;
      }
      if (paidAmount > 0 && !paymentDate) {
        setFinanceError('La date de versement est obligatoire.');
        return false;
      }
    }
    if (target === 6 && remainingToSchedule > 0 && planMode !== 'none') {
      const total = planRows.reduce((sum, row) => sum + (Number(row.amount) || 0), 0);
      if (planRows.length === 0) {
        setFinanceError('Ajoutez au moins une échéance.');
        return false;
      }
      if (planRows.some((row) => !(Number(row.amount) > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(row.dueDate))) {
        setFinanceError('Chaque échéance doit avoir un montant positif et une date valide.');
        return false;
      }
      if (total !== remainingToSchedule) {
        setFinanceError(
          `La somme des échéances (${formatCurrency(total)}) doit correspondre exactement au solde de scolarité à répartir (${formatCurrency(remainingToSchedule)}).`,
        );
        return false;
      }
    }
    return true;
  };

  const goNext = () => {
    if (validateStep(step)) setStep((current) => Math.min(lastStep, current + 1));
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (step < lastStep) {
      goNext();
      return;
    }
    if (isCreate) {
      for (let index = 1; index < lastStep; index += 1) {
        if (!validateStep(index)) {
          setStep(index);
          return;
        }
      }
    } else {
      const next = { ...errorsFor(1), ...errorsFor(2), ...errorsFor(3) };
      setErrors(next);
      if (Object.keys(next).length > 0) {
        if (next.firstName || next.lastName || next.birthDate) setStep(1);
        else if (next.parentName || next.parentPhone || next.parentEmail) setStep(2);
        else setStep(3);
        return;
      }
    }
    setSaving(true);
    try {
      const basePayload = {
        ...form,
        classId: form.classId || null,
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
      };
      if (student) {
        await studentsService.update(student.id, basePayload);
        toast.success('Le dossier de l’élève a été mis à jour.');
      } else {
        const discounts =
          discountType && estimatedDiscount > 0
            ? [
                {
                  type: discountType,
                  value: discountType === 'montant' || discountType === 'pourcentage' ? Math.round(Number(discountValue) || 0) : 0,
                  reason: discountReason.trim() || undefined,
                },
              ]
            : [];
        const plan =
          remainingToSchedule > 0 && planMode !== 'none'
            ? {
                label: `Plan de paiement — ${selectedClass?.name ?? 'inscription'}`,
                installments: planRows.map((row) => ({
                  amount: Math.round(Number(row.amount) || 0),
                  dueDate: row.dueDate,
                })),
              }
            : null;
        const response = await studentsService.create({
          ...basePayload,
          enrollment: {
            academicYearId: selectedClass?.academicYearId,
            enrollmentKind: 'inscription',
            initialPayment:
              paidAmount > 0
                ? {
                    amount: paidAmount,
                    method: paymentMethod,
                    methodLabel: paymentMethod === 'autre' ? paymentMethodLabel.trim() : undefined,
                    date: paymentDate,
                    payerName: payerName.trim() || form.parentName.trim(),
                    transactionRef: paymentRef.trim(),
                    ...(paymentTarget !== 'auto' ? { feeKind: paymentTarget } : {}),
                  }
                : { amount: 0 },
            discounts,
            plan,
          },
        });
        const invoices = (response as unknown as { generatedInvoices?: number }).generatedInvoices ?? 0;
        toast.success(
          `Élève inscrit — ${invoices} facture(s) générée(s)${paidAmount > 0 ? `, versement initial de ${formatCurrency(paidAmount)} encaissé` : ''}${plan ? ', échéancier créé' : ''}.`,
        );
      }
      onSaved();
      onClose();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Enregistrement impossible.');
    } finally {
      setSaving(false);
    }
  };

  const fullName = `${form.firstName} ${form.lastName}`.trim() || 'Nouvel élève';

  const renderStudentStep = () => (
    <section className="space-y-4">
      <div>
        <h3 className="text-sm font-semibold text-navy-900">Informations de l’élève</h3>
        <p className="mt-0.5 text-xs text-slate-500">Renseignez les champs marqués d’un astérisque.</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label="Prénom" required value={form.firstName} onChange={(event) => set('firstName', event.target.value)} error={errors.firstName} placeholder="ex. Awa" />
        <Input label="Nom" required value={form.lastName} onChange={(event) => set('lastName', event.target.value)} error={errors.lastName} placeholder="ex. Diop" />
        <Select label="Sexe" value={form.gender} onChange={(event) => set('gender', event.target.value as Gender)}>
          <option value="M">Masculin</option>
          <option value="F">Féminin</option>
        </Select>
        <Input label="Date de naissance" type="date" required max={todayIso()} value={form.birthDate} onChange={(event) => set('birthDate', event.target.value)} error={errors.birthDate} />
        <Input label="Lieu de naissance" value={form.birthPlace} onChange={(event) => set('birthPlace', event.target.value)} placeholder="ex. Cotonou" />
        <Select label="Groupe sanguin" value={form.bloodType} onChange={(event) => set('bloodType', event.target.value)}>
          {bloodTypes.map((type) => (
            <option key={type} value={type}>{type}</option>
          ))}
        </Select>
        <Input label="Adresse de l’élève" value={form.address} onChange={(event) => set('address', event.target.value)} fieldClassName="sm:col-span-2" />
        <Input label="Allergies / précautions" value={form.allergies} onChange={(event) => set('allergies', event.target.value)} fieldClassName="sm:col-span-2" />
      </div>
      {isCreate ? (
        <>
          <div className="border-t border-slate-100 pt-4">
            <h3 className="text-sm font-semibold text-navy-900">Parent ou responsable</h3>
            <p className="mt-0.5 text-xs text-slate-500">Les enfants partageant ce responsable forment un compte familial.</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Nom complet" required value={form.parentName} onChange={(event) => set('parentName', event.target.value)} error={errors.parentName} placeholder="ex. M. Koffi Adjovi" />
            <Select label="Lien avec l’élève" value={form.parentRelation} onChange={(event) => set('parentRelation', event.target.value)}>
              <option value="Père">Père</option>
              <option value="Mère">Mère</option>
              <option value="Tuteur">Tuteur</option>
            </Select>
            <Input label="Téléphone" type="tel" required value={form.parentPhone} onChange={(event) => set('parentPhone', event.target.value)} error={errors.parentPhone} placeholder="+229 97 00 00 00" />
            <Input label="E-mail" type="email" value={form.parentEmail} onChange={(event) => set('parentEmail', event.target.value)} error={errors.parentEmail} />
            <Input label="Adresse du parent" value={form.parentAddress} onChange={(event) => set('parentAddress', event.target.value)} fieldClassName="sm:col-span-2" />
          </div>
        </>
      ) : null}
    </section>
  );

  const renderParentStep = () => (
    <section className="space-y-4">
      <div>
        <h3 className="text-sm font-semibold text-navy-900">Parent ou responsable</h3>
        <p className="mt-0.5 text-xs text-slate-500">Ces coordonnées servent aux convocations, aux reçus et aux appels.</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label="Nom complet" required value={form.parentName} onChange={(event) => set('parentName', event.target.value)} error={errors.parentName} />
        <Select label="Lien avec l’élève" value={form.parentRelation} onChange={(event) => set('parentRelation', event.target.value)}>
          <option value="Père">Père</option>
          <option value="Mère">Mère</option>
          <option value="Tuteur">Tuteur</option>
        </Select>
        <Input label="Téléphone" type="tel" required value={form.parentPhone} onChange={(event) => set('parentPhone', event.target.value)} error={errors.parentPhone} />
        <Input label="E-mail" type="email" value={form.parentEmail} onChange={(event) => set('parentEmail', event.target.value)} error={errors.parentEmail} />
        <Input label="Adresse du parent" value={form.parentAddress} onChange={(event) => set('parentAddress', event.target.value)} fieldClassName="sm:col-span-2" />
      </div>
    </section>
  );

  const renderClassSelect = (withDate: boolean) => (
    <div className="grid gap-4 sm:grid-cols-2">
      <Select label="Classe" required value={form.classId} onChange={(event) => set('classId', event.target.value)} error={errors.classId} fieldClassName="sm:col-span-2">
        <option value="">Sélectionner une classe…</option>
        {availableClasses.map((schoolClass) => (
          <option key={schoolClass.id} value={schoolClass.id}>{schoolClass.name}</option>
        ))}
      </Select>
      <Select label="Statut de l’élève" value={form.status} onChange={(event) => set('status', event.target.value as StudentStatus)}>
        <option value="actif">Actif</option>
        <option value="inactif">Inactif</option>
        <option value="transfere">Transféré</option>
        <option value="diplome">Diplômé</option>
      </Select>
      {withDate ? <Input label="Date d’inscription" type="date" value={form.enrollmentDate} onChange={(event) => set('enrollmentDate', event.target.value)} /> : null}
      <Textarea label="Observations internes" value={form.notes} onChange={(event) => set('notes', event.target.value)} fieldClassName="sm:col-span-2" />
    </div>
  );

  const renderStep = () => {
    if (!isCreate) {
      if (step === 1) return renderStudentStep();
      if (step === 2) return renderParentStep();
      return (
        <section className="space-y-4">
          <h3 className="text-sm font-semibold text-navy-900">Scolarité</h3>
          {renderClassSelect(true)}
        </section>
      );
    }
    if (step === 1) return renderStudentStep();
    if (step === 2) {
      return (
        <section className="space-y-4">
          <h3 className="text-sm font-semibold text-navy-900">Étape 2 — Affectation à une classe</h3>
          <p className="text-xs text-slate-500">
            La classe détermine le niveau (donc les coefficients) et les frais applicables.
          </p>
          {renderClassSelect(true)}
        </section>
      );
    }
    if (step === 3) {
      return (
        <section className="space-y-4">
          <h3 className="text-sm font-semibold text-navy-900">Étape 3 — Frais applicables</h3>
          {previewLoading ? <p className="text-xs text-slate-400">Calcul des frais…</p> : null}
          {!previewLoading && !preview ? <p className="text-xs text-slate-400">Sélectionnez une classe pour afficher les frais.</p> : null}
          {preview ? (
            <>
              <div className="overflow-x-auto rounded-lg border border-line">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-100 bg-slate-50/60 text-left text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                      <th className="px-3 py-2">Frais</th>
                      <th className="px-3 py-2">Catégorie</th>
                      <th className="px-3 py-2 text-center">Périodes</th>
                      <th className="px-3 py-2 text-right">Brut</th>
                      <th className="px-3 py-2 text-right">Net</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {preview.items.map((item) => (
                      <tr key={item.feeStructureId ?? item.label}>
                        <td className="px-3 py-2 text-xs font-medium text-slate-700">{item.label}</td>
                        <td className="px-3 py-2 text-xs text-slate-500">{item.categoryName}</td>
                        <td className="px-3 py-2 text-center text-xs text-slate-500">{item.periods}</td>
                        <td className="px-3 py-2 text-right text-xs text-slate-600">{formatCurrency(item.gross)}</td>
                        <td className="px-3 py-2 text-right text-xs font-semibold text-slate-800">{formatCurrency(item.net)}</td>
                      </tr>
                    ))}
                    {preview.items.length === 0 ? (
                      <tr><td colSpan={5} className="px-3 py-5 text-center text-xs text-slate-400">Aucun frais configuré pour cette classe ; vous pourrez les ajouter dans Tarification.</td></tr>
                    ) : null}
                  </tbody>
                </table>
              </div>
              <div className="flex flex-wrap gap-2">
                <Badge tone="neutral">Total brut : {formatCurrency(preview.totals.gross)}</Badge>
                <Badge tone="royal">Total net : {formatCurrency(preview.totals.net)}</Badge>
                {preview.kindTotals?.inscription ? (
                  <Badge tone="neutral">Inscription : {formatCurrency(preview.kindTotals.inscription)}</Badge>
                ) : null}
                {preview.kindTotals?.reinscription ? (
                  <Badge tone="neutral">Réinscription : {formatCurrency(preview.kindTotals.reinscription)}</Badge>
                ) : null}
                {preview.kindTotals?.scolarite ? (
                  <Badge tone="success">Scolarité : {formatCurrency(preview.kindTotals.scolarite)}</Badge>
                ) : null}
                {preview.minInitialAmount > 0 ? (
                  <Badge tone="warning">Minimum à l’inscription : {formatCurrency(preview.minInitialAmount)}</Badge>
                ) : null}
              </div>
              {preview.policy ? (
                <p className="text-[11px] text-slate-400">
                  Politique de paiement : {preview.policy.defaultInstallments} tranche(s) proposée(s) par défaut ·{' '}
                  {preview.policy.allowFreePayment ? 'paiement libre autorisé' : 'paiement libre non autorisé'} ·{' '}
                  {preview.policy.allowEnrollWithoutPayment ? 'inscription sans versement autorisée' : 'versement initial obligatoire'}.
                </p>
              ) : null}
            </>
          ) : null}
        </section>
      );
    }
    if (step === 4) {
      return (
        <section className="space-y-4">
          <h3 className="text-sm font-semibold text-navy-900">Étape 4 — Réductions ou bourses éventuelles</h3>
          <div className="grid gap-3 sm:grid-cols-3">
            <Select label="Type" value={discountType} onChange={(event) => setDiscountType(event.target.value as DiscountType)}>
              <option value="">Aucune réduction</option>
              <option value="montant">Réduction en montant</option>
              <option value="pourcentage">Réduction en pourcentage</option>
              <option value="bourse">Bourse</option>
              <option value="exoneration">Exonération</option>
            </Select>
            {discountType === 'montant' || discountType === 'pourcentage' ? (
              <Input
                label={discountType === 'pourcentage' ? 'Pourcentage (%)' : 'Montant (FCFA)'}
                type="number"
                min={0}
                value={discountValue}
                onChange={(event) => setDiscountValue(event.target.value)}
              />
            ) : null}
            <Input
              label="Motif"
              value={discountReason}
              onChange={(event) => setDiscountReason(event.target.value)}
              placeholder="Ex. Fratrie, bourse sociale…"
              disabled={!discountType}
            />
          </div>
          <div className="rounded-lg border border-line bg-slate-50/60 p-3 text-xs text-slate-600">
            <p>Brut : <strong>{formatCurrency(preview?.totals.gross ?? 0)}</strong></p>
            <p>Réduction estimée : <strong className="text-emerald-600">- {formatCurrency(estimatedDiscount)}</strong></p>
            <p>Net après réduction : <strong className="text-navy-900">{formatCurrency(netAfterDiscount)}</strong></p>
          </div>
        </section>
      );
    }
    if (step === 5) {
      return (
        <section className="space-y-4">
          <h3 className="text-sm font-semibold text-navy-900">Étape 5 — Montant versé à l’inscription</h3>
          <div className="flex flex-wrap gap-2">
            <Badge tone="royal">Net à payer : {formatCurrency(netAfterDiscount)}</Badge>
            {preview?.minInitialAmount ? <Badge tone="warning">Minimum : {formatCurrency(preview.minInitialAmount)}</Badge> : null}
            {preview?.policy && !preview.policy.allowEnrollWithoutPayment ? (
              <Badge tone="danger">Versement obligatoire</Badge>
            ) : (
              <Badge tone="success">Inscription sans versement autorisée</Badge>
            )}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Montant versé maintenant (entier, 0 autorisé selon politique)"
              type="number"
              min={0}
              max={netAfterDiscount}
              step={1}
              value={initialAmount}
              onChange={(event) => setInitialAmount(event.target.value)}
              placeholder="0"
            />
            <Select label="Mode de paiement" value={paymentMethod} onChange={(event) => setPaymentMethod(event.target.value as PaymentMethod)}>
              {Object.entries(PAYMENT_METHOD_LABELS).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </Select>
            <Select
              label="Affecter le versement à"
              value={paymentTarget}
              onChange={(event) => setPaymentTarget(event.target.value as 'auto' | 'scolarite' | 'inscription')}
              hint={hasSeparateKinds ? 'Les frais d’inscription et la scolarité ont des soldes séparés.' : undefined}
            >
              <option value="auto">Répartition automatique (plus ancienne facture)</option>
              <option value="scolarite">Scolarité</option>
              <option value="inscription">Inscription</option>
            </Select>
            {paymentMethod === 'autre' ? (
              <Input label="Précisez le moyen" value={paymentMethodLabel} onChange={(event) => setPaymentMethodLabel(event.target.value)} />
            ) : null}
            <Input label="Date du versement" type="date" value={paymentDate} onChange={(event) => setPaymentDate(event.target.value)} />
            <Input label="Payeur" value={payerName} onChange={(event) => setPayerName(event.target.value)} placeholder={form.parentName || 'Parent / tuteur'} />
            <Input label="Référence de transaction" value={paymentRef} onChange={(event) => setPaymentRef(event.target.value)} />
          </div>
          <div className="rounded-lg border border-line bg-slate-50/60 p-3 text-xs text-slate-600">
            Solde restant après versement : <strong className="text-navy-900">{formatCurrency(remaining)}</strong>
            {hasSeparateKinds ? (
              <span className="ml-2 text-slate-500">
                dont solde de scolarité à échelonner : {formatCurrency(remainingToSchedule)}
              </span>
            ) : null}
          </div>
        </section>
      );
    }
    if (step === 6) {
      return (
        <section className="space-y-4">
          <h3 className="text-sm font-semibold text-navy-900">Étape 6 — Plan de paiement du solde</h3>
          <p className="text-xs text-slate-500">
            Solde de scolarité restant à répartir : <strong className="text-navy-900">{formatCurrency(remainingToSchedule)}</strong>. Vous pouvez modifier librement montants et dates.
          </p>
          {remainingToSchedule > 0 ? (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <Select label="Répartition" value={planMode} onChange={(event) => setPlanMode(event.target.value as typeof planMode)}>
                  <option value="none">Ne pas définir d’échéancier maintenant</option>
                  <option value="1">Régler en une fois</option>
                  <option value="2">Régler en deux fois</option>
                  <option value="3">Régler en trois fois</option>
                  <option value="4">Régler en quatre fois</option>
                  <option value="custom">Personnaliser les échéances</option>
                </Select>
                <Input label="Première échéance" type="date" value={planFirstDate} onChange={(event) => setPlanFirstDate(event.target.value)} />
              </div>
              {planMode !== 'none' ? (
                <div className="space-y-2">
                  {planRows.map((row, index) => (
                    <div key={index} className="flex flex-wrap items-end gap-2 rounded-lg border border-line p-2.5">
                      <Badge tone="neutral">Tranche {index + 1}</Badge>
                      <div className="min-w-[120px] flex-1">
                        <Input
                          label="Montant"
                          type="number"
                          min={0}
                          value={row.amount}
                          onChange={(event) =>
                            setPlanRows((current) =>
                              current.map((item, i) => (i === index ? { ...item, amount: event.target.value } : item)),
                            )
                          }
                        />
                      </div>
                      <div className="min-w-[140px]">
                        <Input
                          label="Date limite"
                          type="date"
                          value={row.dueDate}
                          onChange={(event) =>
                            setPlanRows((current) =>
                              current.map((item, i) => (i === index ? { ...item, dueDate: event.target.value } : item)),
                            )
                          }
                        />
                      </div>
                      {planRows.length > 1 ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setPlanMode('custom');
                            setPlanRows((current) => current.filter((_, i) => i !== index));
                          }}
                        >
                          Retirer
                        </Button>
                      ) : null}
                    </div>
                  ))}
                  <button
                    type="button"
                    className="text-xs font-medium text-royal-700 hover:underline"
                    onClick={() => {
                      setPlanMode('custom');
                      setPlanRows((current) => [
                        ...current,
                        { amount: '0', dueDate: addMonths(planFirstDate, current.length) },
                      ]);
                    }}
                  >
                    + Ajouter une tranche
                  </button>
                  <p className="text-[11px] text-slate-400">
                    Somme des échéances : {formatCurrency(planRows.reduce((sum, row) => sum + (Number(row.amount) || 0), 0))}{' '}
                    — doit correspondre exactement au solde de scolarité restant ({formatCurrency(remainingToSchedule)}).
                  </p>
                </div>
              ) : null}
            </>
          ) : (
            <p className="rounded-lg border border-emerald-100 bg-emerald-50/60 p-3 text-xs text-emerald-700">
              Le versement initial couvre la totalité des frais : aucun échéancier n’est nécessaire.
            </p>
          )}
        </section>
      );
    }
    // Étape 7 : confirmation
    return (
      <section className="space-y-4">
        <h3 className="text-sm font-semibold text-navy-900">Étape 7 — Confirmation avant validation</h3>
        <dl className="grid gap-3 rounded-lg border border-line bg-slate-50/60 p-4 text-xs sm:grid-cols-2">
          <div><dt className="text-slate-400">Élève</dt><dd className="font-medium text-slate-800">{fullName}</dd></div>
          <div><dt className="text-slate-400">Classe</dt><dd className="font-medium text-slate-800">{selectedClass?.name ?? '—'}</dd></div>
          <div><dt className="text-slate-400">Responsable</dt><dd className="font-medium text-slate-800">{form.parentName || '—'} · {form.parentPhone || '—'}</dd></div>
          <div><dt className="text-slate-400">Frais bruts</dt><dd className="font-medium text-slate-800">{formatCurrency(preview?.totals.gross ?? 0)}</dd></div>
          <div><dt className="text-slate-400">Réductions</dt><dd className="font-medium text-emerald-600">- {formatCurrency(estimatedDiscount)}</dd></div>
          <div><dt className="text-slate-400">Net à payer</dt><dd className="font-semibold text-navy-900">{formatCurrency(netAfterDiscount)}</dd></div>
          <div><dt className="text-slate-400">Versement à l’inscription</dt><dd className="font-medium text-slate-800">{formatCurrency(paidAmount)} {paidAmount > 0 ? `(${PAYMENT_METHOD_LABELS[paymentMethod]})` : ''}</dd></div>
          <div><dt className="text-slate-400">Solde restant</dt><dd className="font-semibold text-rose-600">{formatCurrency(remaining)}</dd></div>
        </dl>
        {remainingToSchedule > 0 && planMode !== 'none' && planRows.length > 0 ? (
          <div className="rounded-lg border border-line p-3">
            <p className="text-xs font-semibold text-slate-700">Échéancier prévu ({planRows.length} tranche(s))</p>
            <ul className="mt-2 space-y-1 text-[11px] text-slate-600">
              {planRows.map((row, index) => (
                <li key={index}>Tranche {index + 1} : <strong>{formatCurrency(Number(row.amount) || 0)}</strong> — {formatDate(row.dueDate)}</li>
              ))}
            </ul>
          </div>
        ) : remainingToSchedule > 0 ? (
          <p className="text-[11px] text-slate-500">Aucun échéancier ne sera créé maintenant ; le solde restera dû sur les factures.</p>
        ) : null}
        <p className="text-[11px] text-slate-400">
          À la validation : création du dossier élève, facturation des frais, application de la réduction éventuelle,
          encaissement du versement initial avec reçu numéroté et enregistrement de l’échéancier.
        </p>
      </section>
    );
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={student ? 'Modifier le dossier élève' : 'Inscrire un nouvel élève'}
      description={
        student
          ? `Matricule ${student.matricule} · avancez étape par étape pour vérifier les informations.`
          : 'Parcours complet : élève, classe, frais, réductions, versement initial, plan de paiement et confirmation.'
      }
      size="lg"
      footer={
        <>
          {step > 1 ? (
            <Button variant="ghost" icon={<ChevronLeft size={15} />} onClick={() => setStep((current) => current - 1)}>
              Précédent
            </Button>
          ) : (
            <Button variant="ghost" onClick={onClose}>
              Annuler
            </Button>
          )}
          {step < lastStep ? (
            <Button onClick={goNext}>
              Suivant <ChevronRight size={15} />
            </Button>
          ) : (
            <Button type="submit" form="student-form" loading={saving}>
              {student ? 'Enregistrer les modifications' : 'Inscrire l’élève'}
            </Button>
          )}
        </>
      }
    >
      <form id="student-form" onSubmit={handleSubmit} className="space-y-6" noValidate>
        <div>
          <div className="mb-3 flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-slate-500">Étape {step} sur {lastStep}</p>
            <Badge tone="royal">{steps[step - 1]?.title}</Badge>
          </div>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-7">
            {steps.map((item) => {
              const done = item.number < step;
              const active = item.number === step;
              return (
                <button
                  key={item.number}
                  type="button"
                  onClick={() => {
                    if (item.number < step) setStep(item.number);
                  }}
                  className={cn(
                    'rounded-xl border p-2 text-left transition-colors',
                    active ? 'border-royal-300 bg-royal-50/60' : done ? 'border-emerald-200 bg-emerald-50/50' : 'border-line bg-slate-50/50',
                  )}
                >
                  <span
                    className={cn(
                      'mb-1 flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-bold',
                      active ? 'bg-royal-600 text-white' : done ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-500',
                    )}
                  >
                    {done ? <Check size={12} /> : item.number}
                  </span>
                  <p className="text-[10px] font-semibold leading-snug text-slate-700">{item.title}</p>
                </button>
              );
            })}
          </div>
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-100">
            <div className="h-full rounded-full bg-royal-600 transition-all duration-200" style={{ width: `${(step / lastStep) * 100}%` }} />
          </div>
        </div>

        {renderStep()}

        {financeError ? (
          <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">{financeError}</p>
        ) : null}
      </form>
    </Modal>
  );
}
