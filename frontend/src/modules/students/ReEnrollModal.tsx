import { useEffect, useMemo, useState } from 'react';
import { CalendarPlus } from 'lucide-react';
import type { AcademicYear, Level, PaymentMethod, SchoolClass, Student } from '@/types';
import type { EnrollmentPreview } from '@/services/finance.service';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Input, Select } from '@/components/ui/Input';
import { Badge } from '@/components/ui/Badge';
import { useToast } from '@/hooks/useToast';
import { reEnrollStudent } from '@/services/students.service';
import { enrollmentPreviewService } from '@/services/finance.service';
import { PAYMENT_METHOD_LABELS } from '@/config/labels';
import { formatCurrency } from '@/utils/format';

interface ReEnrollModalProps {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
  student: Student;
  years: AcademicYear[];
  classes: SchoolClass[];
  levels?: Level[];
}

export function ReEnrollModal({ open, onClose, onSaved, student, years, classes, levels = [] }: ReEnrollModalProps) {
  const toast = useToast();
  const [academicYearId, setAcademicYearId] = useState('');
  const [classId, setClassId] = useState('');
  const [preview, setPreview] = useState<EnrollmentPreview | null>(null);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('espece');
  const [target, setTarget] = useState<'auto' | 'scolarite' | 'inscription'>('scolarite');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setAcademicYearId(years.find((year) => year.isActive)?.id ?? years[0]?.id ?? '');
    setClassId(student.classId ?? '');
    setAmount('');
    setMethod('espece');
    setTarget('scolarite');
    setPreview(null);
  }, [open, years, student.classId]);

  const availableClasses = useMemo(
    () =>
      classes.filter(
        (schoolClass) =>
          schoolClass.active !== false &&
          !schoolClass.archivedAt &&
          (!academicYearId || schoolClass.academicYearId === academicYearId) &&
          levels.find((level) => level.id === schoolClass.levelId)?.active !== false,
      ),
    [classes, academicYearId, levels],
  );

  useEffect(() => {
    if (!open || !classId || !academicYearId) {
      setPreview(null);
      return;
    }
    let active = true;
    enrollmentPreviewService
      .get({ classId, academicYearId, studentId: student.id, enrollmentKind: 'reinscription' })
      .then((data) => {
        if (active) setPreview(data);
      })
      .catch(() => {
        if (active) setPreview(null);
      });
    return () => {
      active = false;
    };
  }, [open, classId, academicYearId, student.id]);

  const paidAmount = Math.round(Number(amount) || 0);
  const hasTuitionKind = Boolean(preview?.items.some((item) => item.feeKind === 'scolarite'));
  const netTotal = preview?.totals.net ?? 0;

  const submit = async () => {
    if (!academicYearId) {
      toast.error('Sélectionnez l’année de réinscription.');
      return;
    }
    if (paidAmount > 0 && preview && paidAmount > netTotal) {
      toast.error('Le versement initial ne peut pas dépasser le net à payer.');
      return;
    }
    setSaving(true);
    try {
      const result = await reEnrollStudent(student.id, {
        academicYearId,
        classId: classId || null,
        initialPayment:
          paidAmount > 0
            ? {
                amount: paidAmount,
                method,
                ...(hasTuitionKind && target !== 'auto' ? { feeKind: target } : {}),
              }
            : { amount: 0 },
      });
      toast.success(
        `Réinscription enregistrée. ${result.invoices} facture(s) générée(s), ${result.fees} tarif(s) appliqué(s).${
          paidAmount > 0 ? ` Versement de ${formatCurrency(paidAmount)} encaissé.` : ''
        }`,
      );
      onSaved();
      onClose();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Réinscription impossible.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Réinscrire l’élève"
      description="La réinscription applique automatiquement les frais de réinscription et la scolarité de la classe et de l’année choisies."
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Annuler
          </Button>
          <Button icon={<CalendarPlus size={15} />} loading={saving} onClick={() => void submit()}>
            Réinscrire
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Select
          label="Année scolaire"
          required
          value={academicYearId}
          onChange={(event) => setAcademicYearId(event.target.value)}
        >
          <option value="">Sélectionner</option>
          {years.map((year) => (
            <option key={year.id} value={year.id}>
              {year.name}
            </option>
          ))}
        </Select>
        <Select label="Classe" value={classId} onChange={(event) => setClassId(event.target.value)}>
          <option value="">Conserver / non affecté</option>
          {availableClasses.map((schoolClass) => (
            <option key={schoolClass.id} value={schoolClass.id}>
              {schoolClass.name}
            </option>
          ))}
        </Select>
      </div>

      {preview ? (
        <div className="mt-4 space-y-2 rounded-lg border border-line bg-slate-50/60 p-3">
          <div className="flex flex-wrap gap-2">
            <Badge tone="neutral">Total net : {formatCurrency(preview.totals.net)}</Badge>
            {preview.kindTotals?.reinscription ? (
              <Badge tone="warning">Réinscription : {formatCurrency(preview.kindTotals.reinscription)}</Badge>
            ) : null}
            {preview.kindTotals?.scolarite ? (
              <Badge tone="success">Scolarité : {formatCurrency(preview.kindTotals.scolarite)}</Badge>
            ) : null}
          </div>
          <ul className="space-y-1 text-[11px] text-slate-600">
            {preview.items.map((item) => (
              <li key={item.feeStructureId ?? item.label}>
                {item.label} — <strong>{formatCurrency(item.net)}</strong>
              </li>
            ))}
            {preview.items.length === 0 ? (
              <li className="text-slate-400">Aucun frais configuré pour cette classe.</li>
            ) : null}
          </ul>
        </div>
      ) : null}

      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <Input
          label="Versement initial (facultatif)"
          type="number"
          min={0}
          max={netTotal || undefined}
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          placeholder="0"
        />
        <Select label="Mode de paiement" value={method} onChange={(event) => setMethod(event.target.value as PaymentMethod)}>
          {Object.entries(PAYMENT_METHOD_LABELS).map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </Select>
        {hasTuitionKind ? (
          <Select
            label="Affecter à"
            value={target}
            onChange={(event) => setTarget(event.target.value as 'auto' | 'scolarite' | 'inscription')}
          >
            <option value="scolarite">Scolarité</option>
            <option value="auto">Répartition automatique</option>
            <option value="inscription">Frais de réinscription</option>
          </Select>
        ) : null}
      </div>

      <p className="mt-3 rounded-md bg-emerald-50 p-2.5 text-2xs leading-relaxed text-emerald-800">
        La réinscription est idempotente : les factures déjà générées pour cette année ne seront pas
        dupliquées. Les tarifs sont ceux paramétrés sur la classe pour l’année sélectionnée.
      </p>
    </Modal>
  );
}
