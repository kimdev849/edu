import { useEffect, useMemo, useState } from 'react';
import { Save } from 'lucide-react';
import type {
  AcademicYear,
  FeeCategory,
  FeePeriodicity,
  FeeStructure,
  Level,
  SchoolClass,
  Student,
  StudentFee,
} from '@/types';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Input, Select } from '@/components/ui/Input';
import { useToast } from '@/hooks/useToast';
import { FINANCE_PERIODICITY_OPTIONS, FEE_PERIODICITY_LABELS } from '@/config/labels';
import { feesService, studentFeesService } from '@/services/finance.service';
import { formatCurrency, todayIso } from '@/utils/format';

type Kind = 'standard' | 'individual';

interface FeeModalProps {
  open: boolean;
  kind: Kind;
  onClose: () => void;
  onSaved: () => void;
  years: AcademicYear[];
  categories: FeeCategory[];
  levels: Level[];
  classes: SchoolClass[];
  students: Student[];
  editing?: FeeStructure | StudentFee | null;
  defaultYearId?: string;
  defaultStudentId?: string;
}

interface FormState {
  studentId: string;
  categoryId: string;
  academicYearId: string;
  levelId: string;
  classId: string;
  label: string;
  amount: string;
  periodicity: FeePeriodicity;
  installments: string;
  firstDueDate: string;
  mandatory: boolean;
  active: boolean;
  applyToUnpaid: boolean;
  reason: string;
}

const DEFAULT_INSTALLMENTS: Record<FeePeriodicity, number> = {
  unique: 1,
  mensuel: 10,
  trimestriel: 3,
  annuel: 1,
};

export function FeeModal({
  open,
  kind,
  onClose,
  onSaved,
  years,
  categories,
  levels,
  classes,
  students,
  editing,
  defaultYearId,
  defaultStudentId,
}: FeeModalProps) {
  const toast = useToast();
  const selectableCategories = useMemo(
    () =>
      categories.filter(
        (category) => category.active || category.id === editing?.categoryId,
      ),
    [categories, editing],
  );
  const [form, setForm] = useState<FormState>({
    studentId: '',
    categoryId: '',
    academicYearId: '',
    levelId: '',
    classId: '',
    label: '',
    amount: '',
    periodicity: 'unique',
    installments: '1',
    firstDueDate: todayIso(),
    mandatory: false,
    active: true,
    applyToUnpaid: false,
    reason: '',
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editing) {
      setForm({
        studentId: 'studentId' in editing ? editing.studentId : '',
        categoryId: editing.categoryId ?? '',
        academicYearId: editing.academicYearId,
        levelId: 'levelId' in editing ? editing.levelId ?? '' : '',
        classId: 'classId' in editing ? editing.classId ?? '' : '',
        label: editing.label,
        amount: String(editing.amount),
        periodicity: editing.periodicity,
        installments: String(editing.installments),
        firstDueDate: editing.firstDueDate,
        mandatory: editing.mandatory,
        active: 'active' in editing ? editing.active : true,
        applyToUnpaid: false,
        reason: '',
      });
    } else {
      setForm({
        studentId: defaultStudentId ?? '',
        categoryId: selectableCategories[0]?.id ?? '',
        academicYearId: defaultYearId ?? years.find((year) => year.isActive)?.id ?? years[0]?.id ?? '',
        levelId: '',
        classId: '',
        label: '',
        amount: '',
        periodicity: 'unique',
        installments: '1',
        firstDueDate: todayIso(),
        mandatory: false,
        active: true,
        applyToUnpaid: false,
        reason: '',
      });
    }
  }, [open, editing, selectableCategories, years, defaultStudentId, defaultYearId]);

  const setPeriodicity = (periodicity: FeePeriodicity) => {
    setForm((current) => ({
      ...current,
      periodicity,
      installments: String(DEFAULT_INSTALLMENTS[periodicity]),
    }));
  };

  const submit = async () => {
    if (!form.academicYearId) {
      toast.error('Sélectionnez une année scolaire.');
      return;
    }
    if (kind === 'individual' && !form.studentId) {
      toast.error('Sélectionnez un élève.');
      return;
    }
    if (!form.categoryId) {
      toast.error('La catégorie est obligatoire.');
      return;
    }
    if (!form.label.trim()) {
      toast.error('L’intitulé est obligatoire.');
      return;
    }
    if (!(Number(form.amount) > 0)) {
      toast.error('Le montant doit être supérieur à zéro.');
      return;
    }
    if (
      kind === 'individual' &&
      editing &&
      'studentId' in editing &&
      Number(form.amount) !== editing.amount &&
      !form.reason.trim()
    ) {
      toast.error('La justification de l’ajustement exceptionnel est obligatoire.');
      return;
    }
    setSaving(true);
    try {
      if (kind === 'standard') {
        const payload = {
          categoryId: form.categoryId,
          academicYearId: form.academicYearId,
          levelId: form.levelId || null,
          classId: form.classId || null,
          label: form.label.trim(),
          amount: Number(form.amount),
          periodicity: form.periodicity,
          installments: Number(form.installments) || 1,
          firstDueDate: form.firstDueDate,
          mandatory: form.mandatory,
          active: form.active,
        };
        if (editing) {
          await feesService.update(editing.id, {
            ...payload,
            applyToUnpaid: form.applyToUnpaid,
          });
        } else {
          await feesService.create(payload);
        }
      } else {
        const payload = {
          studentId: form.studentId,
          academicYearId: form.academicYearId,
          feeStructureId: null,
          categoryId: form.categoryId,
          label: form.label.trim(),
          amount: Number(form.amount),
          periodicity: form.periodicity,
          installments: Number(form.installments) || 1,
          firstDueDate: form.firstDueDate,
          mandatory: form.mandatory,
        };
        if (editing) {
          await studentFeesService.update(editing.id, {
            ...payload,
            applyToUnpaid: form.applyToUnpaid,
            reason: form.reason.trim() || undefined,
          });
        } else {
          await studentFeesService.create({ ...payload, generate: true });
        }
      }
      toast.success(editing ? 'Tarif mis à jour.' : 'Tarif enregistré.');
      onSaved();
      onClose();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Enregistrement impossible.');
    } finally {
      setSaving(false);
    }
  };

  const filteredClasses = classes.filter(
    (schoolClass) => !form.levelId || schoolClass.levelId === form.levelId,
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? 'Modifier le tarif' : kind === 'standard' ? 'Nouveau tarif standard' : 'Nouveau tarif individuel'}
      description={
        kind === 'individual'
          ? 'Un tarif individuel s’applique à un seul élève et génère ses factures immédiatement.'
          : 'Le tarif standard s’applique aux élèves du niveau ou de la classe à la prochaine génération.'
      }
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Annuler
          </Button>
          <Button icon={<Save size={15} />} loading={saving} onClick={() => void submit()}>
            Enregistrer
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {kind === 'individual' ? (
          <Select
            label="Élève"
            required
            fieldClassName="sm:col-span-2"
            value={form.studentId}
            onChange={(event) => setForm((current) => ({ ...current, studentId: event.target.value }))}
          >
            <option value="">Sélectionner un élève</option>
            {students.map((student) => (
              <option key={student.id} value={student.id}>
                {student.lastName} {student.firstName} — {student.matricule}
              </option>
            ))}
          </Select>
        ) : null}

        <Select
          label="Catégorie"
          required
          hint={
            selectableCategories.length === 0
              ? 'Créez d’abord une catégorie dans l’onglet Catégories.'
              : undefined
          }
          value={form.categoryId}
          onChange={(event) => setForm((current) => ({ ...current, categoryId: event.target.value }))}
        >
          <option value="">Sélectionner</option>
          {selectableCategories.map((category) => (
            <option key={category.id} value={category.id}>
              {category.name}
            </option>
          ))}
        </Select>
        <Select
          label="Année scolaire"
          required
          value={form.academicYearId}
          onChange={(event) => setForm((current) => ({ ...current, academicYearId: event.target.value }))}
        >
          <option value="">Sélectionner</option>
          {years.map((year) => (
            <option key={year.id} value={year.id}>
              {year.name}
            </option>
          ))}
        </Select>

        {kind === 'standard' ? (
          <>
            <Select
              label="Niveau"
              value={form.levelId}
              onChange={(event) =>
                setForm((current) => ({ ...current, levelId: event.target.value, classId: '' }))
              }
              hint="Vide = tous les niveaux"
            >
              <option value="">Tous les niveaux</option>
              {levels.map((level) => (
                <option key={level.id} value={level.id}>
                  {level.name}
                </option>
              ))}
            </Select>
            <Select
              label="Classe"
              value={form.classId}
              onChange={(event) => setForm((current) => ({ ...current, classId: event.target.value }))}
              hint="Vide = toutes les classes"
            >
              <option value="">Toutes les classes</option>
              {filteredClasses.map((schoolClass) => (
                <option key={schoolClass.id} value={schoolClass.id}>
                  {schoolClass.name}
                </option>
              ))}
            </Select>
          </>
        ) : null}

        <Input
          label="Intitulé"
          required
          fieldClassName="sm:col-span-2"
          value={form.label}
          onChange={(event) => setForm((current) => ({ ...current, label: event.target.value }))}
          placeholder="Ex. Scolarité, cantine, transport…"
        />
        <Input
          label="Montant (FCFA)"
          type="number"
          min={0}
          required
          value={form.amount}
          onChange={(event) => setForm((current) => ({ ...current, amount: event.target.value }))}
          hint={Number(form.amount) > 0 ? formatCurrency(Number(form.amount)) : undefined}
        />
        <Select
          label="Périodicité"
          value={form.periodicity}
          onChange={(event) => setPeriodicity(event.target.value as FeePeriodicity)}
        >
          {FINANCE_PERIODICITY_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </Select>
        <Input
          label="Nombre d’échéances"
          type="number"
          min={1}
          max={12}
          value={form.installments}
          onChange={(event) => setForm((current) => ({ ...current, installments: event.target.value }))}
          hint={FEE_PERIODICITY_LABELS[form.periodicity]}
          disabled={form.periodicity === 'unique' || form.periodicity === 'annuel'}
        />
        <Input
          label="Première échéance"
          type="date"
          required
          value={form.firstDueDate}
          onChange={(event) => setForm((current) => ({ ...current, firstDueDate: event.target.value }))}
          hint={`Total : ${formatCurrency(Number(form.amount) || 0)}`}
        />

        {kind === 'standard' ? (
          <Select
            label="Obligatoire"
            value={form.mandatory ? 'oui' : 'non'}
            onChange={(event) => setForm((current) => ({ ...current, mandatory: event.target.value === 'oui' }))}
          >
            <option value="non">Facultatif</option>
            <option value="oui">Obligatoire</option>
          </Select>
        ) : (
          <Select
            label="Obligatoire"
            value={form.mandatory ? 'oui' : 'non'}
            onChange={(event) => setForm((current) => ({ ...current, mandatory: event.target.value === 'oui' }))}
          >
            <option value="non">Facultatif</option>
            <option value="oui">Obligatoire</option>
          </Select>
        )}
        {kind === 'standard' ? (
          <Select
            label="Statut du tarif"
            value={form.active ? 'actif' : 'inactif'}
            onChange={(event) => setForm((current) => ({ ...current, active: event.target.value === 'actif' }))}
          >
            <option value="actif">Actif</option>
            <option value="inactif">Inactif</option>
          </Select>
        ) : null}

        {editing && kind === 'individual' && 'studentId' in editing ? (
          <Input
            label="Justification de l’ajustement (obligatoire si le montant change)"
            fieldClassName="sm:col-span-2"
            value={form.reason}
            onChange={(event) => setForm((current) => ({ ...current, reason: event.target.value }))}
            placeholder="Ex. Décision de la direction, situation sociale exceptionnelle…"
          />
        ) : null}

        {editing ? (
          <div className="rounded-md border border-amber-200 bg-amber-50 p-3 sm:col-span-2">
            <label className="flex cursor-pointer items-start gap-2 text-xs text-amber-900">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={form.applyToUnpaid}
                onChange={(event) =>
                  setForm((current) => ({ ...current, applyToUnpaid: event.target.checked }))
                }
              />
              <span>
                Appliquer ce changement aux factures impayées de l’année : elles seront annulées puis
                régénérées avec le nouveau montant. Les factures déjà payées ou partiellement payées ne
                seront jamais modifiées.
              </span>
            </label>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
