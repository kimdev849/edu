import { useEffect, useState } from 'react';
import type { AcademicYear, Cycle, Level, SchoolClass, Subject, Term } from '@/types';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Input, Select } from '@/components/ui/Input';
import { Toggle } from '@/components/ui/Toggle';
import { useToast } from '@/hooks/useToast';
import { academicsService } from '@/services/academics.service';
import type { StaffDirectoryEntry } from '@/services/staff.service';
import { CYCLE_LABELS } from '@/config/labels';
import { currentSchoolYearRange, findCurrentAcademicYear, resolveCoefficient } from '@/utils/academic';
import { DEFAULT_CLASS_SECTIONS } from '@/data/defaults';
import { cn } from '@/utils/format';

interface BaseModalProps {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
}

// ---------------------------------------------------------------------------
// Année scolaire
// ---------------------------------------------------------------------------

export function YearFormModal({
  open,
  onClose,
  onSaved,
  year,
  years = [],
  classes = [],
}: BaseModalProps & { year: AcademicYear | null; years?: AcademicYear[]; classes?: SchoolClass[] }) {
  const toast = useToast();
  const [name, setName] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [isActive, setIsActive] = useState(false);
  const [copyFromYearId, setCopyFromYearId] = useState('');
  const [copyRows, setCopyRows] = useState<
    Array<{ sourceClassId: string; name: string; registrationFee: string; reRegistrationFee: string; tuitionFee: string }>
  >([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    // Une nouvelle année reprend par défaut la période de la rentrée en cours.
    const range = currentSchoolYearRange();
    setName(year?.name ?? range.name);
    setStartDate(year?.startDate ?? range.startDate);
    setEndDate(year?.endDate ?? range.endDate);
    setIsActive(year?.isActive ?? true);
    setCopyFromYearId('');
    setCopyRows([]);
  }, [open, year]);

  useEffect(() => {
    if (!copyFromYearId) {
      setCopyRows([]);
      return;
    }
    setCopyRows(
      classes
        .filter((schoolClass) => schoolClass.academicYearId === copyFromYearId && !schoolClass.archivedAt)
        .map((schoolClass) => ({
          sourceClassId: schoolClass.id,
          name: schoolClass.name,
          registrationFee: String(schoolClass.registrationFee ?? 0),
          reRegistrationFee: String(schoolClass.reRegistrationFee ?? 0),
          tuitionFee: String(schoolClass.tuitionFee ?? 0),
        })),
    );
  }, [copyFromYearId, classes]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim() || !startDate || !endDate) {
      toast.error('Renseignez le libellé et les dates de l’année.');
      return;
    }
    if (startDate >= endDate) {
      toast.error('La date de fin doit être postérieure à la date de début.');
      return;
    }
    setSaving(true);
    try {
      if (year) {
        await academicsService.updateYear(year.id, { name, startDate, endDate, isActive });
      } else {
        const created = await academicsService.createYear({ name, startDate, endDate, isActive });
        if (copyFromYearId && copyRows.length > 0) {
          await academicsService.copyClassesToYear(created.id, {
            fromYearId: copyFromYearId,
            classes: copyRows.map((row) => ({
              sourceClassId: row.sourceClassId,
              name: row.name.trim(),
              registrationFee: Number(row.registrationFee) || 0,
              reRegistrationFee: Number(row.reRegistrationFee) || 0,
              tuitionFee: Number(row.tuitionFee) || 0,
            })),
          });
        }
      }
      toast.success(year ? 'Année scolaire mise à jour.' : 'Année scolaire créée.');
      onSaved();
      onClose();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Enregistrement impossible.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={year ? 'Modifier l’année scolaire' : 'Nouvelle année scolaire'}
      size="md"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Annuler</Button>
          <Button type="submit" form="year-form" loading={saving}>Enregistrer</Button>
        </>
      }
    >
      <form id="year-form" onSubmit={submit} className="space-y-4" noValidate>
        <Input label="Libellé" required value={name} onChange={(event) => setName(event.target.value)} placeholder="2026-2027" />
        <div className="grid grid-cols-2 gap-3">
          <Input label="Début" type="date" required value={startDate} onChange={(event) => setStartDate(event.target.value)} />
          <Input label="Fin" type="date" required value={endDate} onChange={(event) => setEndDate(event.target.value)} />
        </div>
        <Toggle checked={isActive} onChange={setIsActive} label="Année active" description="Une seule année peut être active à la fois." />
        {!year ? (
          <div className="space-y-3 rounded-lg border border-slate-100 bg-slate-50/50 p-3">
            <Select
              label="Reprendre les classes d’une année précédente (facultatif)"
              value={copyFromYearId}
              onChange={(event) => setCopyFromYearId(event.target.value)}
            >
              <option value="">Ne pas reprendre de classes</option>
              {years.map((item) => (
                <option key={item.id} value={item.id}>{item.name}</option>
              ))}
            </Select>
            {copyRows.length > 0 ? (
              <div className="space-y-2">
                <p className="text-[11px] text-slate-500">
                  Ajustez les tarifs pour la nouvelle année. Les factures de l’année précédente ne sont pas modifiées.
                </p>
                {copyRows.map((row, index) => (
                  <div key={row.sourceClassId} className="rounded-md border border-slate-200 bg-white p-2.5">
                    <p className="mb-2 text-xs font-semibold text-navy-900">{row.name}</p>
                    <div className="grid grid-cols-3 gap-2">
                      <Input
                        label="Inscription"
                        type="number"
                        min={0}
                        value={row.registrationFee}
                        onChange={(event) =>
                          setCopyRows((current) =>
                            current.map((item, i) => (i === index ? { ...item, registrationFee: event.target.value } : item)),
                          )
                        }
                      />
                      <Input
                        label="Réinscription"
                        type="number"
                        min={0}
                        value={row.reRegistrationFee}
                        onChange={(event) =>
                          setCopyRows((current) =>
                            current.map((item, i) => (i === index ? { ...item, reRegistrationFee: event.target.value } : item)),
                          )
                        }
                      />
                      <Input
                        label="Scolarité"
                        type="number"
                        min={0}
                        value={row.tuitionFee}
                        onChange={(event) =>
                          setCopyRows((current) =>
                            current.map((item, i) => (i === index ? { ...item, tuitionFee: event.target.value } : item)),
                          )
                        }
                      />
                    </div>
                  </div>
                ))}
              </div>
            ) : copyFromYearId ? (
              <p className="text-[11px] text-slate-400">Cette année ne contient aucune classe active à reprendre.</p>
            ) : null}
          </div>
        ) : null}
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Trimestre
// ---------------------------------------------------------------------------

export function TermFormModal({
  open,
  onClose,
  onSaved,
  term,
  years,
}: BaseModalProps & { term: Term | null; years: AcademicYear[] }) {
  const toast = useToast();
  const [name, setName] = useState('');
  const [yearId, setYearId] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [order, setOrder] = useState('1');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(term?.name ?? '');
    setYearId(term?.academicYearId ?? findCurrentAcademicYear(years)?.id ?? '');
    setStartDate(term?.startDate ?? '');
    setEndDate(term?.endDate ?? '');
    setOrder(String(term?.order ?? 1));
  }, [open, term, years]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim() || !yearId || !startDate || !endDate) {
      toast.error('Renseignez tous les champs du trimestre.');
      return;
    }
    setSaving(true);
    try {
      const payload = { name, academicYearId: yearId, startDate, endDate, order: Number(order) };
      if (term) await academicsService.updateTerm(term.id, payload);
      else await academicsService.createTerm(payload);
      toast.success('Trimestre enregistré.');
      onSaved();
      onClose();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Enregistrement impossible.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={term ? 'Modifier le trimestre' : 'Nouveau trimestre'}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Annuler</Button>
          <Button type="submit" form="term-form" loading={saving}>Enregistrer</Button>
        </>
      }
    >
      <form id="term-form" onSubmit={submit} className="space-y-4" noValidate>
        <Input label="Libellé" required value={name} onChange={(event) => setName(event.target.value)} placeholder="Trimestre 1" />
        <Select label="Année scolaire" required value={yearId} onChange={(event) => setYearId(event.target.value)}>
          <option value="">Sélectionner…</option>
          {years.map((year) => (
            <option key={year.id} value={year.id}>{year.name}</option>
          ))}
        </Select>
        <div className="grid grid-cols-2 gap-3">
          <Input label="Début" type="date" required value={startDate} onChange={(event) => setStartDate(event.target.value)} />
          <Input label="Fin" type="date" required value={endDate} onChange={(event) => setEndDate(event.target.value)} />
        </div>
        <Input label="Ordre" type="number" min={1} max={6} value={order} onChange={(event) => setOrder(event.target.value)} />
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Niveau
// ---------------------------------------------------------------------------

export function LevelFormModal({ open, onClose, onSaved, level }: BaseModalProps & { level: Level | null }) {
  const toast = useToast();
  const [name, setName] = useState('');
  const [cycle, setCycle] = useState<Cycle>('college');
  const [order, setOrder] = useState('1');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(level?.name ?? '');
    setCycle(level?.cycle ?? 'college');
    setOrder(String(level?.order ?? 1));
  }, [open, level]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim()) {
      toast.error('Le nom du niveau est obligatoire.');
      return;
    }
    setSaving(true);
    try {
      const payload = { name: name.trim(), cycle, order: Number(order), active: level?.active ?? true };
      if (level) await academicsService.updateLevel(level.id, payload);
      else await academicsService.createLevel(payload);
      toast.success('Niveau enregistré.');
      onSaved();
      onClose();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Enregistrement impossible.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={level ? 'Modifier le niveau' : 'Nouveau niveau'}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Annuler</Button>
          <Button type="submit" form="level-form" loading={saving}>Enregistrer</Button>
        </>
      }
    >
      <form id="level-form" onSubmit={submit} className="space-y-4" noValidate>
        <Input
          label="Nom du niveau"
          required
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="6ème"
          hint="Un niveau est une étape du cursus (CP1, 6ème, Terminale). Les classes et les matières s’y rattachent."
        />
        <Select label="Cycle" value={cycle} onChange={(event) => setCycle(event.target.value as Cycle)}>
          {Object.entries(CYCLE_LABELS).map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </Select>
        <Input label="Ordre" type="number" min={1} value={order} onChange={(event) => setOrder(event.target.value)} />
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Classe
// ---------------------------------------------------------------------------

export function ClassFormModal({
  open,
  onClose,
  onSaved,
  schoolClass,
  levels,
  years,
  staff,
  series = [],
  subjects = [],
}: BaseModalProps & {
  schoolClass: SchoolClass | null;
  levels: Level[];
  years: AcademicYear[];
  staff: StaffDirectoryEntry[];
  series?: Array<{ id: string; name: string; levelIds: string[] }>;
  subjects?: Subject[];
}) {
  const toast = useToast();
  const [name, setName] = useState('');
  const [levelId, setLevelId] = useState('');
  const [serieId, setSerieId] = useState('');
  const [yearId, setYearId] = useState('');
  const [mainTeacherId, setMainTeacherId] = useState('');
  const [room, setRoom] = useState('');
  const [capacity, setCapacity] = useState('30');
  const [registrationFee, setRegistrationFee] = useState('0');
  const [reRegistrationFee, setReRegistrationFee] = useState('0');
  const [tuitionFee, setTuitionFee] = useState('200000');
  const [active, setActive] = useState(true);
  const [subjectCoefficients, setSubjectCoefficients] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const selectableLevels = levels.filter(
    (level) => level.active !== false || level.id === schoolClass?.levelId,
  );
  const availableClassSubjects = subjects.filter(
    (subject) => subject.levelIds.length === 0 || subject.levelIds.includes(levelId),
  );

  const defaultSubjectCoefficients = (targetLevelId: string): Record<string, string> => {
    const list = subjects.filter(
      (subject) => subject.levelIds.length === 0 || subject.levelIds.includes(targetLevelId),
    );
    const next: Record<string, string> = {};
    list.forEach((subject) => {
      next[subject.id] = String(
        resolveCoefficient(subject, targetLevelId, serieId || null, schoolClass?.id ?? null),
      );
    });
    return next;
  };

  const initialSubjectCoefficients = (targetLevelId: string): Record<string, string> => {
    if (!schoolClass) return defaultSubjectCoefficients(targetLevelId);
    if (!Array.isArray(schoolClass.subjectIds)) return defaultSubjectCoefficients(targetLevelId);
    const selected = new Set(schoolClass.subjectIds);
    const next: Record<string, string> = {};
    subjects
      .filter((subject) => subject.levelIds.length === 0 || subject.levelIds.includes(targetLevelId))
      .forEach((subject) => {
        if (!selected.has(subject.id)) return;
        next[subject.id] = String(
          resolveCoefficient(subject, targetLevelId, schoolClass.serieId ?? null, schoolClass.id),
        );
      });
    return next;
  };

  useEffect(() => {
    if (!open) return;
    const defaultLevel =
      levels.find((level) => level.active !== false)?.id ?? levels[0]?.id ?? '';
    setName(schoolClass?.name ?? '');
    setLevelId(schoolClass?.levelId ?? defaultLevel);
    setSerieId(schoolClass?.serieId ?? '');
    setYearId(schoolClass?.academicYearId ?? findCurrentAcademicYear(years)?.id ?? '');
    setMainTeacherId(schoolClass?.mainTeacherId ?? '');
    setRoom(schoolClass?.room ?? '');
    setCapacity(schoolClass?.capacity ? String(schoolClass.capacity) : '');
    setRegistrationFee(String(schoolClass?.registrationFee ?? 0));
    setReRegistrationFee(String(schoolClass?.reRegistrationFee ?? 0));
    setTuitionFee(String(schoolClass ? schoolClass.tuitionFee : 200000));
    setActive(schoolClass?.active !== false);
    setSubjectCoefficients(initialSubjectCoefficients(schoolClass?.levelId ?? defaultLevel));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, schoolClass, levels, years]);

  const selectedLevel = levels.find((level) => level.id === levelId);
  const availableSeries = series.filter((serie) => serie.levelIds.includes(levelId));
  const classPresets = selectedLevel
    ? DEFAULT_CLASS_SECTIONS.map((section) => `${selectedLevel.name} ${section}`)
    : [];

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim() || !levelId || !yearId) {
      toast.error('Renseignez le nom, le niveau et l’année scolaire.');
      return;
    }
    if (selectedLevel && selectedLevel.active === false && selectedLevel.id !== schoolClass?.levelId) {
      toast.error('Ce niveau est désactivé : activez-le ou choisissez un niveau actif.');
      return;
    }
    const selectedSubjects = availableClassSubjects.filter(
      (subject) => subjectCoefficients[subject.id] !== undefined,
    );
    if (availableClassSubjects.length > 0 && selectedSubjects.length === 0) {
      toast.error('Sélectionnez au moins une matière enseignée dans cette classe.');
      return;
    }
    const invalidSubject = selectedSubjects.find(
      (subject) => !(Number(subjectCoefficients[subject.id]) > 0),
    );
    if (invalidSubject) {
      toast.error(`Le coefficient de ${invalidSubject.name} doit être supérieur à 0.`);
      return;
    }
    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        levelId,
        serieId: serieId || null,
        academicYearId: yearId,
        mainTeacherId: mainTeacherId || null,
        room,
        capacity: capacity.trim() === '' ? 0 : Number(capacity),
        registrationFee: Number(registrationFee) || 0,
        reRegistrationFee: Number(reRegistrationFee) || 0,
        tuitionFee: Number(tuitionFee) || 0,
        active,
        subjects: selectedSubjects.map((subject) => ({
          subjectId: subject.id,
          coefficient: Number(subjectCoefficients[subject.id]),
        })),
      };
      if (schoolClass) await academicsService.updateClass(schoolClass.id, payload);
      else await academicsService.createClass(payload);
      toast.success('Classe enregistrée.');
      onSaved();
      onClose();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Enregistrement impossible.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={schoolClass ? 'Modifier la classe' : 'Nouvelle classe'}
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Annuler</Button>
          <Button type="submit" form="class-form" loading={saving}>Enregistrer</Button>
        </>
      }
    >
      <form id="class-form" onSubmit={submit} className="space-y-4" noValidate>
        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label="Nom de la classe"
            required
            list="class-name-options"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="6ème A"
            hint="Une classe regroupe des élèves d’un niveau pour une année. Choisissez un nom prédéfini ou saisissez le vôtre."
          />
          <datalist id="class-name-options">
            {classPresets.map((preset) => (
              <option key={preset} value={preset} />
            ))}
          </datalist>
          <Select
            label="Niveau de rattachement"
            required
            value={levelId}
            onChange={(event) => {
              const nextLevelId = event.target.value;
              setLevelId(nextLevelId);
              setSubjectCoefficients(defaultSubjectCoefficients(nextLevelId));
            }}
          >
            <option value="">Sélectionner…</option>
            {selectableLevels.map((level) => (
              <option key={level.id} value={level.id}>{level.name} — {CYCLE_LABELS[level.cycle]}</option>
            ))}
          </Select>
          <Select label="Année scolaire" required value={yearId} onChange={(event) => setYearId(event.target.value)}>
            <option value="">Sélectionner…</option>
            {years.map((year) => (
              <option key={year.id} value={year.id}>{year.name}</option>
            ))}
          </Select>
          {availableSeries.length > 0 ? (
            <Select
              label="Série (facultatif)"
              value={serieId}
              onChange={(event) => setSerieId(event.target.value)}
              hint="Au lycée, la série détermine les coefficients appliqués aux matières."
            >
              <option value="">Aucune série</option>
              {availableSeries.map((serie) => (
                <option key={serie.id} value={serie.id}>Série {serie.name}</option>
              ))}
            </Select>
          ) : null}
          <Select label="Professeur principal" value={mainTeacherId} onChange={(event) => setMainTeacherId(event.target.value)}>
            <option value="">Non assigné</option>
            {staff
              .filter((member) => member.status === 'actif')
              .map((member) => (
                <option key={member.id} value={member.id}>{member.firstName} {member.lastName}</option>
              ))}
          </Select>
          <Input label="Salle" value={room} onChange={(event) => setRoom(event.target.value)} placeholder="Salle 10" />
          <Input
            label="Effectif maximal (facultatif)"
            type="number"
            min={0}
            value={capacity}
            onChange={(event) => setCapacity(event.target.value)}
            placeholder="Non défini"
          />
        </div>
        <div className="space-y-3 rounded-lg border border-emerald-100 bg-emerald-50/30 p-3">
          <div>
            <h4 className="text-xs font-semibold text-navy-900">Matières et coefficients par défaut</h4>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Cochez les matières enseignées dans cette classe et ajustez leur coefficient. Ils seront
              préremplis automatiquement dans les bulletins de la classe.
            </p>
          </div>
          {availableClassSubjects.length === 0 ? (
            <p className="text-[11px] text-slate-500">
              Aucune matière n’est rattachée à ce niveau. Enregistrez d’abord les matières dans l’onglet
              « Matières ».
            </p>
          ) : (
            <div className="space-y-1.5">
              {availableClassSubjects.map((subject) => {
                const checked = subjectCoefficients[subject.id] !== undefined;
                return (
                  <div
                    key={subject.id}
                    className="flex items-center gap-3 rounded-md border border-slate-200 bg-white px-2.5 py-2"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setSubjectCoefficients((current) => {
                          const next = { ...current };
                          if (checked) delete next[subject.id];
                          else {
                            next[subject.id] = String(
                              resolveCoefficient(subject, levelId, serieId || null, schoolClass?.id ?? null),
                            );
                          }
                          return next;
                        })
                      }
                      className="h-4 w-4 rounded border-slate-300 text-royal-600"
                      aria-label={`Enseigner ${subject.name}`}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-medium text-navy-900">{subject.name}</p>
                      <p className="text-[10px] text-slate-400">Coefficient par défaut : {subject.coefficient}</p>
                    </div>
                    <input
                      type="number"
                      min={1}
                      step={0.5}
                      disabled={!checked}
                      value={subjectCoefficients[subject.id] ?? ''}
                      onChange={(event) =>
                        setSubjectCoefficients((current) => ({
                          ...current,
                          [subject.id]: event.target.value,
                        }))
                      }
                      className="h-8 w-20 rounded-md border border-line px-2 text-right text-xs tabular disabled:bg-slate-50 disabled:text-slate-400"
                      aria-label={`Coefficient de ${subject.name}`}
                    />
                  </div>
                );
              })}
            </div>
          )}
        </div>
        <div className="space-y-3 rounded-lg border border-royal-100 bg-royal-50/40 p-3">
          <div>
            <h4 className="text-xs font-semibold text-navy-900">Paramétrage des frais scolaires</h4>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Ces tarifs sont associés à cette classe pour l’année scolaire sélectionnée et appliqués
              automatiquement à l’inscription (frais d’inscription + scolarité) ou à la réinscription
              (frais de réinscription + scolarité).
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <Input
              label="A. Frais d’inscription"
              type="number"
              min={0}
              value={registrationFee}
              onChange={(event) => setRegistrationFee(event.target.value)}
              hint="Nouvel élève, première inscription"
            />
            <Input
              label="B. Frais de réinscription"
              type="number"
              min={0}
              value={reRegistrationFee}
              onChange={(event) => setReRegistrationFee(event.target.value)}
              hint="Ancien élève, nouvelle année"
            />
            <Input
              label="C. Frais de scolarité annuels"
              type="number"
              min={0}
              value={tuitionFee}
              onChange={(event) => setTuitionFee(event.target.value)}
              hint="Écolage total de l’année"
            />
          </div>
        </div>
        <Toggle
          checked={active}
          onChange={setActive}
          label="Classe active"
          description="Une classe inactive n’apparaît plus dans les inscriptions, sans supprimer ses données historiques."
        />
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Matière
// ---------------------------------------------------------------------------

export function SubjectFormModal({
  open,
  onClose,
  onSaved,
  subject,
  levels,
}: BaseModalProps & { subject: Subject | null; levels: Level[] }) {
  const toast = useToast();
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [coefficient, setCoefficient] = useState('1');
  const [levelIds, setLevelIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(subject?.name ?? '');
    setCode(subject?.code ?? '');
    setCoefficient(String(subject?.coefficient ?? 1));
    setLevelIds(subject?.levelIds ?? levels.map((level) => level.id));
  }, [open, subject, levels]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim() || !code.trim()) {
      toast.error('Le nom et le code de la matière sont obligatoires.');
      return;
    }
    if (levelIds.length === 0) {
      toast.error('Sélectionnez au moins un niveau.');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        code: code.trim().toUpperCase(),
        coefficient: Number(coefficient),
        levelIds,
      };
      if (subject) await academicsService.updateSubject(subject.id, payload);
      else await academicsService.createSubject(payload);
      toast.success('Matière enregistrée.');
      onSaved();
      onClose();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Enregistrement impossible.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={subject ? 'Modifier la matière' : 'Nouvelle matière'}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Annuler</Button>
          <Button type="submit" form="subject-form" loading={saving}>Enregistrer</Button>
        </>
      }
    >
      <form id="subject-form" onSubmit={submit} className="space-y-4" noValidate>
        <Input label="Nom de la matière" required value={name} onChange={(event) => setName(event.target.value)} placeholder="Mathématiques" />
        <div className="grid grid-cols-2 gap-3">
          <Input label="Code" required value={code} onChange={(event) => setCode(event.target.value)} placeholder="MATH" />
          <Input label="Coefficient" type="number" min={1} max={10} value={coefficient} onChange={(event) => setCoefficient(event.target.value)} />
        </div>
        <div>
          <p className="mb-2 text-xs font-medium text-slate-600">Niveaux concernés</p>
          <div className="flex flex-wrap gap-1.5">
            {levels.map((level) => {
              const selected = levelIds.includes(level.id);
              return (
                <button
                  key={level.id}
                  type="button"
                  onClick={() =>
                    setLevelIds((current) =>
                      current.includes(level.id) ? current.filter((id) => id !== level.id) : [...current, level.id],
                    )
                  }
                  className={cn(
                    'rounded-full border px-2.5 py-1 text-[11px] font-medium transition',
                    selected ? 'border-royal-500 bg-royal-50 text-royal-700' : 'border-slate-200 text-slate-500 hover:border-slate-300',
                  )}
                >
                  {level.name}
                </button>
              );
            })}
          </div>
        </div>
      </form>
    </Modal>
  );
}
