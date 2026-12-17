import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, CheckCircle2, Info, Lock, Save, Users } from 'lucide-react';
import type { Grade, GradeExemption, Student } from '@/types';
import type { AcademicsOverview } from '@/services/academics.service';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Avatar } from '@/components/ui/Avatar';
import { EmptyState } from '@/components/ui/EmptyState';
import { useAuth } from '@/hooks/useAuth';
import { useDataVersion } from '@/hooks/useDataVersion';
import { useToast } from '@/hooks/useToast';
import { academicsService } from '@/services/academics.service';
import { studentsService } from '@/services/students.service';
import {
  cycleLabel,
  cycleOfClass,
  evaluationTypesForCycle,
  findCurrentAcademicYear,
  periodsForClass,
  resolveCoefficient,
} from '@/utils/academic';
import { cn } from '@/utils/format';

type CellValues = Record<string, Record<string, string>>;

function parseScore(value: string): number | null {
  if (value.trim() === '') return null;
  const parsed = Number(value.replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : null;
}

function snapshot(values: CellValues): CellValues {
  return JSON.parse(JSON.stringify(values)) as CellValues;
}

export function GradesPage() {
  const { can } = useAuth();
  const version = useDataVersion();
  const toast = useToast();
  const [overview, setOverview] = useState<AcademicsOverview | null>(null);
  const [classId, setClassId] = useState('');
  const [termId, setTermId] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [students, setStudents] = useState<Student[]>([]);
  const [exemptions, setExemptions] = useState<GradeExemption[]>([]);
  const [values, setValues] = useState<CellValues>({});
  const [savedValues, setSavedValues] = useState<CellValues>({});
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busyExemption, setBusyExemption] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const canManage = can('grades.manage');

  const classes = overview?.classes ?? [];
  const levels = overview?.levels ?? [];
  const subjects = overview?.subjects ?? [];
  const terms = overview?.terms ?? [];
  const settings = overview?.gradingSettings;
  const maxScore = settings?.maxScore ?? 20;

  useEffect(() => {
    let active = true;
    academicsService.overview().then((data) => {
      if (!active) return;
      setOverview(data);
      const activeYear = findCurrentAcademicYear(data.years);
      const yearClasses = data.classes.filter((item) => !activeYear || item.academicYearId === activeYear.id);
      const preferredClasses = yearClasses.length > 0 ? yearClasses : data.classes;
      setClassId((current) =>
        preferredClasses.some((item) => item.id === current) ? current : preferredClasses[0]?.id ?? '',
      );
    });
    return () => {
      active = false;
    };
  }, [version]);

  const selectedClass = classes.find((item) => item.id === classId);
  const cycle = cycleOfClass(levels, selectedClass);
  const periods = useMemo(
    () => periodsForClass(terms, selectedClass, cycle),
    [terms, selectedClass, cycle],
  );
  const selectedTerm = terms.find((term) => term.id === termId);
  const availableSubjects = useMemo(
    () =>
      subjects.filter((subject) => {
        if (!selectedClass) return false;
        if (Array.isArray(selectedClass.subjectIds) && selectedClass.subjectIds.length > 0) {
          return selectedClass.subjectIds.includes(subject.id);
        }
        return subject.levelIds.includes(selectedClass.levelId);
      }),
    [subjects, selectedClass],
  );
  const evaluationTypes = useMemo(
    () => evaluationTypesForCycle(overview?.evaluationTypes ?? [], cycle),
    [overview?.evaluationTypes, cycle],
  );
  const subject = subjects.find((item) => item.id === subjectId);
  const coefficient =
    subject && selectedClass
      ? resolveCoefficient(subject, selectedClass.levelId, selectedClass.serieId ?? null, selectedClass.id)
      : null;

  // La période et la matière restent valides lorsque la classe change.
  useEffect(() => {
    setTermId((current) => {
      if (periods.some((term) => term.id === current)) return current;
      const open = periods.find((term) => !term.closed) ?? periods[0];
      return open?.id ?? '';
    });
  }, [periods]);

  useEffect(() => {
    setSubjectId((current) =>
      availableSubjects.some((item) => item.id === current) ? current : availableSubjects[0]?.id ?? '',
    );
  }, [availableSubjects]);

  useEffect(() => {
    let active = true;
    setSuccessMessage(null);
    if (!classId || !termId || !subjectId) {
      setStudents([]);
      setValues({});
      setSavedValues({});
      setExemptions([]);
      return;
    }
    setLoading(true);
    Promise.all([
      studentsService.list({ classId, status: 'actif' }),
      academicsService.listGrades({ classId, termId, subjectId }),
      academicsService.listExemptions({ classId, termId }),
    ])
      .then(([studentList, grades, exemptionList]) => {
        if (!active) return;
        const sorted = [...studentList].sort(
          (a, b) => a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName),
        );
        const nextValues: CellValues = {};
        sorted.forEach((student) => {
          const record: Record<string, string> = {};
          evaluationTypes.forEach((type) => {
            record[type.id] = '';
          });
          grades
            .filter((grade: Grade) => grade.studentId === student.id)
            .forEach((grade: Grade) => {
              record[grade.type] = String(grade.score);
            });
          nextValues[student.id] = record;
        });
        setStudents(sorted);
        setValues(nextValues);
        setSavedValues(snapshot(nextValues));
        setExemptions(exemptionList.filter((entry) => entry.subjectId === subjectId));
      })
      .catch((error) => {
        if (active) {
          toast.error(error instanceof Error ? error.message : 'Chargement impossible.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [classId, termId, subjectId, version, overview]);

  const isExempted = (studentId: string) =>
    exemptions.some((entry) => entry.studentId === studentId && entry.subjectId === subjectId && entry.termId === termId);

  const setScore = (studentId: string, typeId: string, value: string) => {
    setSuccessMessage(null);
    setValues((current) => ({
      ...current,
      [studentId]: { ...(current[studentId] ?? {}), [typeId]: value },
    }));
  };

  const cellState = (studentId: string, typeId: string): 'saved' | 'dirty' | 'empty' => {
    const currentValue = (values[studentId]?.[typeId] ?? '').trim();
    const savedValue = (savedValues[studentId]?.[typeId] ?? '').trim();
    if (currentValue === savedValue) {
      return currentValue !== '' ? 'saved' : 'empty';
    }
    return 'dirty';
  };

  const dirtyCount = useMemo(() => {
    let count = 0;
    students.forEach((student) => {
      evaluationTypes.forEach((type) => {
        if (cellState(student.id, type.id) === 'dirty') count += 1;
      });
    });
    return count;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [values, savedValues, students, evaluationTypes]);

  const subjectAverageFor = (student: Student): number | null => {
    if (isExempted(student.id)) return null;
    const parts = evaluationTypes
      .map((type) => ({ score: parseScore(values[student.id]?.[type.id] ?? ''), weight: type.weight }))
      .filter((part): part is { score: number; weight: number } => part.score !== null);
    if (parts.length === 0) return null;
    const totalWeight = parts.reduce((sum, part) => sum + part.weight, 0);
    return parts.reduce((sum, part) => sum + part.score * part.weight, 0) / totalWeight;
  };

  const subjectAverages = students
    .map((student) => subjectAverageFor(student))
    .filter((value): value is number => value !== null);
  const classAverage =
    subjectAverages.length > 0
      ? subjectAverages.reduce((sum, value) => sum + value, 0) / subjectAverages.length
      : null;

  const moveFocus = (columnIndex: number, rowIndex: number, direction: 1 | -1 | 'enter') => {
    const nextRow = direction === 'enter' ? rowIndex + 1 : rowIndex + direction;
    if (nextRow < 0 || nextRow >= students.length) return;
    const next = document.querySelector<HTMLInputElement>(
      `input[data-grade-cell="${columnIndex}-${nextRow}"]`,
    );
    if (next) {
      next.focus();
      next.select();
    }
  };

  const handleSave = async () => {
    if (!canManage || !classId || !termId || !subjectId || !selectedClass || !subject) return;
    if (selectedTerm?.closed) {
      toast.error('Cette période est clôturée. Demandez à l’administration de la réouvrir.');
      return;
    }
    const entries: Array<{ studentId: string; type: string; score: number | null }> = [];
    for (const student of students) {
      if (isExempted(student.id)) continue;
      for (const type of evaluationTypes) {
        const raw = values[student.id]?.[type.id] ?? '';
        const score = parseScore(raw);
        if (score === null && raw.trim() !== '') {
          toast.error(
            `Note invalide pour ${student.firstName} ${student.lastName} (${type.label}). Saisissez un nombre entre 0 et ${maxScore}.`,
          );
          return;
        }
        if (score !== null && (score < 0 || score > maxScore)) {
          toast.error(
            `La note de ${student.firstName} ${student.lastName} (${type.label}) doit être comprise entre 0 et ${maxScore}.`,
          );
          return;
        }
        entries.push({ studentId: student.id, type: type.id, score });
      }
    }
    setSaving(true);
    try {
      await academicsService.saveGrades({ classId, subjectId, termId, entries });
      setSavedValues(snapshot(values));
      const message = `Les notes de la classe ${selectedClass.name} en ${subject.name.toLowerCase()} ont été enregistrées avec succès.`;
      setSuccessMessage(message);
      toast.success(message);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Enregistrement impossible.');
    } finally {
      setSaving(false);
    }
  };

  const handleExemption = async (student: Student) => {
    if (!canManage || selectedTerm?.closed) return;
    const exempted = !isExempted(student.id);
    setBusyExemption(student.id);
    try {
      await academicsService.setExemption({
        studentId: student.id,
        subjectId,
        termId,
        exempted,
        reason: exempted ? 'Dispense accordée par l’établissement' : undefined,
      });
      setExemptions((current) => {
        if (!exempted) {
          return current.filter(
            (entry) => !(entry.studentId === student.id && entry.subjectId === subjectId && entry.termId === termId),
          );
        }
        return [
          ...current,
          {
            id: `local-${student.id}`,
            studentId: student.id,
            subjectId,
            termId,
            reason: '',
            createdAt: new Date().toISOString(),
          },
        ];
      });
      toast.success(
        exempted
          ? `${student.firstName} ${student.lastName} est dispensé de cette matière pour cette période.`
          : `La dispense de ${student.firstName} ${student.lastName} a été retirée.`,
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Enregistrement impossible.');
    } finally {
      setBusyExemption(null);
    }
  };

  const readonly = !canManage || Boolean(selectedTerm?.closed);
  const periodLabel = cycle === 'primaire' ? 'Mois' : 'Période';
  const className = selectedClass?.name ?? 'Classe';
  const subjectName = subject?.name ?? 'Matière';

  return (
    <>
      <PageHeader
        eyebrow="Évaluation"
        title="Saisie des notes"
        subtitle="Choisissez la classe, la période et la matière, puis saisissez les notes de toute la classe dans un seul tableau."
        actions={
          <>
            <Link
              to="/academics/report-cards"
              className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-600 transition hover:bg-slate-50"
            >
              <BookOpen size={14} /> Voir les bulletins
            </Link>
            <Button
              icon={<Save size={15} />}
              loading={saving}
              disabled={readonly || !subjectId || students.length === 0}
              onClick={() => void handleSave()}
            >
              Enregistrer les notes
            </Button>
          </>
        }
      />

      <Card className="mb-5">
        <CardBody>
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <Badge tone="royal">{cycleLabel(cycle)}</Badge>
            {selectedTerm?.closed ? (
              <Badge tone="warning" dot>
                {selectedTerm.name} clôturé — lecture seule
              </Badge>
            ) : (
              <span className="text-[11px] text-slate-400">
                Les notes sont enregistrées en une seule fois. Une note existante peut être corrigée à tout moment.
              </span>
            )}
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <label className="block">
              <span className="mb-1.5 block text-xs font-medium text-slate-600">1. Classe</span>
              <select
                value={classId}
                onChange={(event) => {
                  setClassId(event.target.value);
                  setSuccessMessage(null);
                }}
                className="h-10 w-full rounded-lg border border-line bg-white px-3 text-sm text-slate-700 focus:border-royal-400 focus:outline-none focus:ring-4 focus:ring-royal-100"
              >
                <option value="">Sélectionner une classe</option>
                {classes.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs font-medium text-slate-600">
                2. {periodLabel}
              </span>
              <select
                value={termId}
                onChange={(event) => {
                  setTermId(event.target.value);
                  setSuccessMessage(null);
                }}
                className="h-10 w-full rounded-lg border border-line bg-white px-3 text-sm text-slate-700 focus:border-royal-400 focus:outline-none focus:ring-4 focus:ring-royal-100"
              >
                <option value="">Sélectionner…</option>
                {periods.map((term) => (
                  <option key={term.id} value={term.id}>
                    {term.name}
                    {term.closed ? ' (clôturé)' : ''}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs font-medium text-slate-600">3. Matière</span>
              <select
                value={subjectId}
                onChange={(event) => {
                  setSubjectId(event.target.value);
                  setSuccessMessage(null);
                }}
                className="h-10 w-full rounded-lg border border-line bg-white px-3 text-sm text-slate-700 focus:border-royal-400 focus:outline-none focus:ring-4 focus:ring-royal-100"
              >
                <option value="">Sélectionner une matière</option>
                {availableSubjects.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                    {selectedClass
                      ? ` (coef. ${resolveCoefficient(item, selectedClass.levelId, selectedClass.serieId ?? null, selectedClass.id)})`
                      : ''}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {periods.length === 0 && selectedClass ? (
            <p className="mt-3 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-700">
              Aucune période n’est configurée pour le {cycleLabel(cycle).toLowerCase()}. L’administration peut les
              créer dans « Règles pédagogiques ».
            </p>
          ) : null}
        </CardBody>
      </Card>

      {successMessage ? (
        <div
          role="status"
          className="mb-5 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
        >
          <CheckCircle2 size={16} /> {successMessage}
        </div>
      ) : null}

      {dirtyCount > 0 && !readonly ? (
        <div className="mb-5 flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-800">
          <Info size={14} /> {dirtyCount} note(s) modifiée(s) non enregistrée(s). Cliquez sur « Enregistrer les
          notes » pour les conserver.
        </div>
      ) : null}

      <div className="mb-5 grid gap-4 sm:grid-cols-3">
        <div className="rounded-lg border border-line bg-white p-4 shadow-card">
          <p className="text-2xs font-semibold uppercase tracking-[0.06em] text-muted">Élèves dans la classe</p>
          <p className="mt-1.5 text-[22px] font-semibold tracking-tight text-navy-900 tabular">{students.length}</p>
        </div>
        <div className="rounded-lg border border-line bg-white p-4 shadow-card">
          <p className="text-2xs font-semibold uppercase tracking-[0.06em] text-muted">Notes saisies</p>
          <p className="mt-1.5 text-[22px] font-semibold tracking-tight text-royal-600 tabular">
            {students.reduce(
              (sum, student) =>
                sum +
                (isExempted(student.id)
                  ? 0
                  : evaluationTypes.filter((type) => (values[student.id]?.[type.id] ?? '').trim() !== '').length),
              0,
            )}{' '}
            <span className="text-xs font-normal text-slate-400">
              / {students.filter((student) => !isExempted(student.id)).length * evaluationTypes.length}
            </span>
          </p>
        </div>
        <div className="rounded-lg border border-line bg-white p-4 shadow-card">
          <p className="text-2xs font-semibold uppercase tracking-[0.06em] text-muted">Moyenne de la matière</p>
          <p className={cn('mt-1 text-xl font-semibold', classAverage === null ? 'text-slate-400' : classAverage >= (settings?.passThreshold ?? 10) ? 'text-emerald-600' : 'text-rose-600')}>
            {classAverage === null ? 'Non évalué' : `${classAverage.toFixed(2)} / ${maxScore}`}
          </p>
        </div>
      </div>

      <Card>
        <CardHeader
          title={`${className} · ${subjectName}`}
          subtitle={
            selectedTerm
              ? `${selectedTerm.name} · Coefficient ${coefficient ?? '—'} · ${evaluationTypes.map((type) => `${type.label} (×${type.weight})`).join(' · ')}`
              : 'Sélectionnez une période'
          }
          action={
            <Badge tone={selectedTerm?.closed ? 'warning' : canManage ? 'success' : 'neutral'} dot>
              {selectedTerm?.closed ? 'Clôturé' : canManage ? 'Saisie autorisée' : 'Lecture seule'}
            </Badge>
          }
        />
        {!classId || !subjectId || !termId ? (
          <EmptyState
            title="Sélectionnez une classe, une période et une matière"
            description="Tous les élèves de la classe apparaîtront dans un tableau unique."
            icon={<Users size={20} />}
          />
        ) : loading ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 6 }).map((_, index) => (
              <div key={index} className="h-10 animate-pulse rounded bg-slate-100" />
            ))}
          </div>
        ) : students.length === 0 ? (
          <EmptyState
            title="Aucun élève actif dans cette classe"
            description="Inscrivez des élèves dans cette classe pour saisir leurs notes."
          />
        ) : (
          <>
            {selectedTerm?.closed ? (
              <div className="flex items-center gap-2 border-b border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
                <Lock size={14} /> Cette période est clôturée : les notes sont en lecture seule. Seule
                l’administration peut la réouvrir.
              </div>
            ) : null}

            {/* Téléphone : une carte par élève */}
            <div className="divide-y divide-slate-100 md:hidden">
              {students.map((student) => {
                const exempted = isExempted(student.id);
                const average = subjectAverageFor(student);
                return (
                  <article key={student.id} className="px-4 py-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <Avatar firstName={student.firstName} lastName={student.lastName} size="sm" />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-slate-800">
                            {student.lastName} {student.firstName}
                          </p>
                          <p className="font-mono text-[11px] text-slate-400">{student.matricule}</p>
                        </div>
                      </div>
                      <div className="text-right">
                        <p className="text-[10px] uppercase tracking-wide text-slate-400">Moyenne</p>
                        {exempted ? (
                          <p className="text-xs font-medium text-slate-500">Dispensé</p>
                        ) : average !== null ? (
                          <p className={cn('text-sm font-semibold', average >= (settings?.passThreshold ?? 10) ? 'text-emerald-600' : 'text-rose-600')}>
                            {average.toFixed(2)}
                          </p>
                        ) : (
                          <p className="text-sm text-slate-400">Non évalué</p>
                        )}
                      </div>
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-2">
                      {evaluationTypes.map((type) => {
                        const state = cellState(student.id, type.id);
                        return (
                          <label key={type.id} className="block text-[11px] font-medium text-slate-500">
                            {type.label} / {maxScore}
                            <input
                              type="number"
                              inputMode="decimal"
                              min={0}
                              max={maxScore}
                              step={0.25}
                              value={values[student.id]?.[type.id] ?? ''}
                              onChange={(event) => setScore(student.id, type.id, event.target.value)}
                              disabled={readonly || exempted}
                              aria-label={`${type.label} de ${student.firstName} ${student.lastName}`}
                              placeholder="—"
                              className={cn(
                                'mt-1 h-10 w-full rounded-md border px-2 text-center text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-royal-100 disabled:bg-slate-50 disabled:text-slate-400',
                                state === 'dirty'
                                  ? 'border-amber-300 bg-amber-50/50'
                                  : state === 'saved'
                                    ? 'border-emerald-200 bg-emerald-50/40'
                                    : 'border-slate-200 bg-white focus:border-royal-400',
                              )}
                            />
                          </label>
                        );
                      })}
                    </div>
                    {canManage && !selectedTerm?.closed ? (
                      <button
                        type="button"
                        disabled={busyExemption === student.id}
                        onClick={() => void handleExemption(student)}
                        className="mt-2 text-[11px] font-medium text-royal-600 underline-offset-2 hover:underline disabled:opacity-50"
                      >
                        {exempted ? 'Retirer la dispense' : 'Marquer comme dispensé'}
                      </button>
                    ) : null}
                  </article>
                );
              })}
            </div>

            {/* Ordinateur : un tableau unique */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[720px] border-collapse text-sm">
                <thead>
                  <tr className="border-y border-slate-100 bg-slate-50/60 text-left text-2xs font-semibold uppercase tracking-[0.06em] text-muted">
                    <th className="px-4 py-2.5 font-semibold">Élève</th>
                    {evaluationTypes.map((type) => (
                      <th key={type.id} className="px-3 py-2.5 font-semibold">
                        {type.label}{' '}
                        <span className="font-normal normal-case text-slate-400">
                          / {maxScore} · ×{type.weight}
                        </span>
                      </th>
                    ))}
                    <th className="px-4 py-2.5 text-right font-semibold">Moyenne matière</th>
                    {canManage ? <th className="px-3 py-2.5 text-center font-semibold">Dispense</th> : null}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {students.map((student, rowIndex) => {
                    const exempted = isExempted(student.id);
                    const average = subjectAverageFor(student);
                    return (
                      <tr key={student.id} className="transition hover:bg-slate-50/60">
                        <td className="px-4 py-2">
                          <div className="flex items-center gap-2.5">
                            <Avatar firstName={student.firstName} lastName={student.lastName} size="sm" />
                            <div>
                              <p className="text-xs font-medium text-slate-800">
                                {student.lastName} {student.firstName}
                              </p>
                              <p className="text-[10px] text-slate-400">{student.matricule}</p>
                            </div>
                          </div>
                        </td>
                        {evaluationTypes.map((type, columnIndex) => {
                          const state = cellState(student.id, type.id);
                          return (
                            <td key={type.id} className="px-3 py-2">
                              <input
                                type="number"
                                inputMode="decimal"
                                min={0}
                                max={maxScore}
                                step={0.25}
                                value={values[student.id]?.[type.id] ?? ''}
                                onChange={(event) => setScore(student.id, type.id, event.target.value)}
                                onKeyDown={(event) => {
                                  if (event.key === 'Enter') {
                                    event.preventDefault();
                                    moveFocus(columnIndex, rowIndex, 'enter');
                                  } else if (event.key === 'ArrowDown') {
                                    event.preventDefault();
                                    moveFocus(columnIndex, rowIndex, 1);
                                  } else if (event.key === 'ArrowUp') {
                                    event.preventDefault();
                                    moveFocus(columnIndex, rowIndex, -1);
                                  }
                                }}
                                data-grade-cell={`${columnIndex}-${rowIndex}`}
                                disabled={readonly || exempted}
                                aria-label={`${type.label} de ${student.firstName} ${student.lastName}`}
                                placeholder="—"
                                className={cn(
                                  'h-8 w-20 rounded-md border px-2 text-center text-xs text-slate-700 focus:outline-none focus:ring-2 focus:ring-royal-100 disabled:bg-slate-50 disabled:text-slate-400',
                                  state === 'dirty'
                                    ? 'border-amber-300 bg-amber-50/50'
                                    : state === 'saved'
                                      ? 'border-emerald-200 bg-emerald-50/40'
                                      : 'border-slate-200 bg-white focus:border-royal-400',
                                  state !== 'empty' &&
                                    state !== 'dirty' &&
                                    parseScore(values[student.id]?.[type.id] ?? '') !== null &&
                                    (parseScore(values[student.id][type.id]) ?? 0) < (settings?.passThreshold ?? 10)
                                    ? 'text-rose-600'
                                    : '',
                                )}
                              />
                            </td>
                          );
                        })}
                        <td className="px-4 py-2 text-right">
                          {exempted ? (
                            <span className="text-[11px] font-medium text-slate-500">Dispensé</span>
                          ) : average !== null ? (
                            <span className={cn('text-xs font-semibold', average >= (settings?.passThreshold ?? 10) ? 'text-emerald-600' : 'text-rose-600')}>
                              {average.toFixed(2)}
                            </span>
                          ) : (
                            <span className="text-xs text-slate-400">Non évalué</span>
                          )}
                        </td>
                        {canManage ? (
                          <td className="px-3 py-2 text-center">
                            <button
                              type="button"
                              disabled={Boolean(selectedTerm?.closed) || busyExemption === student.id}
                              onClick={() => void handleExemption(student)}
                              aria-pressed={exempted}
                              className={cn(
                                'rounded-md border px-2 py-1 text-[11px] font-medium transition disabled:opacity-50',
                                exempted
                                  ? 'border-royal-300 bg-royal-50 text-royal-700'
                                  : 'border-slate-200 text-slate-500 hover:border-slate-300',
                              )}
                            >
                              {exempted ? 'Dispensé' : 'Dispenser'}
                            </button>
                          </td>
                        ) : null}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-4 py-3">
              <p className="flex items-center gap-1.5 text-[11px] text-slate-400">
                <Info size={12} /> Vert : note enregistrée. Orange : modification non enregistrée. Laissez vide pour
                effacer une note.
              </p>
              <Button
                icon={<CheckCircle2 size={15} />}
                loading={saving}
                disabled={readonly}
                onClick={() => void handleSave()}
              >
                Enregistrer les notes
              </Button>
            </div>
          </>
        )}
      </Card>
    </>
  );
}
