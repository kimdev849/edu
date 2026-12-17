import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Info, Lock, Printer, Save, Users } from 'lucide-react';
import type { GradeExemption, ReportCardData, Student, Subject } from '@/types';
import type { AcademicsOverview } from '@/services/academics.service';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/EmptyState';
import { useAuth } from '@/hooks/useAuth';
import { useDataVersion } from '@/hooks/useDataVersion';
import { useSchoolSettings } from '@/hooks/useSchoolSettings';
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
import { openReportCardsPrint } from '@/utils/report-card-docs';
import { cn } from '@/utils/format';

type CellValues = Record<string, string>;

function keyOf(studentId: string, subjectId: string, typeId: string): string {
  return `${studentId}|${subjectId}|${typeId}`;
}

function parseScore(value: string): number | null {
  if (value.trim() === '') return null;
  const parsed = Number(value.replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : null;
}

function snapshot(values: CellValues): CellValues {
  return { ...values };
}

export function BulletinEntryPage() {
  const { can } = useAuth();
  const version = useDataVersion();
  const toast = useToast();
  const settings = useSchoolSettings();
  const canManage = can('grades.manage');

  const [overview, setOverview] = useState<AcademicsOverview | null>(null);
  const [yearId, setYearId] = useState('');
  const [classId, setClassId] = useState('');
  const [termId, setTermId] = useState('');
  const [mode, setMode] = useState<'individuel' | 'collectif'>('individuel');
  const [studentId, setStudentId] = useState('');
  const [evaluationTypeId, setEvaluationTypeId] = useState('');
  const [students, setStudents] = useState<Student[]>([]);
  const [exemptions, setExemptions] = useState<GradeExemption[]>([]);
  const [reports, setReports] = useState<ReportCardData[]>([]);
  const [values, setValues] = useState<CellValues>({});
  const [savedValues, setSavedValues] = useState<CellValues>({});
  const [coeffInputs, setCoeffInputs] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    academicsService
      .overview()
      .then((data) => {
        if (!active) return;
        setOverview(data);
        const activeYear = findCurrentAcademicYear(data.years);
        setYearId((current) => (data.years.some((year) => year.id === current) ? current : activeYear?.id ?? ''));
      })
      .catch((error) => {
        if (active) toast.error(error instanceof Error ? error.message : 'Chargement impossible.');
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version]);

  const years = overview?.years ?? [];
  const classes = overview?.classes ?? [];
  const levels = overview?.levels ?? [];
  const allSubjects = overview?.subjects ?? [];
  const terms = overview?.terms ?? [];
  const maxScore = overview?.gradingSettings?.maxScore ?? 20;

  const yearClasses = useMemo(
    () =>
      classes
        .filter((item) => item.academicYearId === yearId && !item.archivedAt)
        .sort((a, b) => a.name.localeCompare(b.name)),
    [classes, yearId],
  );

  useEffect(() => {
    setClassId((current) => (yearClasses.some((item) => item.id === current) ? current : yearClasses[0]?.id ?? ''));
  }, [yearClasses]);

  const selectedClass = classes.find((item) => item.id === classId);
  const cycle = cycleOfClass(levels, selectedClass);
  const periods = useMemo(() => periodsForClass(terms, selectedClass, cycle), [terms, selectedClass, cycle]);
  const selectedTerm = terms.find((term) => term.id === termId);
  const evaluationTypes = useMemo(
    () => evaluationTypesForCycle(overview?.evaluationTypes ?? [], cycle),
    [overview?.evaluationTypes, cycle],
  );

  const classSubjects = useMemo(() => {
    if (!selectedClass) return [];
    if (Array.isArray(selectedClass.subjectIds) && selectedClass.subjectIds.length > 0) {
      const selected = new Set(selectedClass.subjectIds);
      return allSubjects.filter((subject) => selected.has(subject.id));
    }
    return allSubjects.filter((subject) => subject.levelIds.includes(selectedClass.levelId));
  }, [allSubjects, selectedClass]);

  useEffect(() => {
    setTermId((current) => {
      if (periods.some((term) => term.id === current)) return current;
      const open = periods.find((term) => !term.closed) ?? periods[0];
      return open?.id ?? '';
    });
  }, [periods]);

  useEffect(() => {
    setEvaluationTypeId((current) =>
      evaluationTypes.some((type) => type.id === current) ? current : evaluationTypes[0]?.id ?? '',
    );
  }, [evaluationTypes]);

  useEffect(() => {
    let active = true;
    if (!classId || !termId || !selectedClass) {
      setStudents([]);
      setExemptions([]);
      setReports([]);
      setValues({});
      setSavedValues({});
      return;
    }
    setLoading(true);
    Promise.all([
      studentsService.list({ classId, status: 'actif' }),
      academicsService.listGrades({ classId, termId }),
      academicsService.listExemptions({ classId, termId }),
      academicsService.reportCards(classId, termId),
    ])
      .then(([studentList, gradeList, exemptionList, reportList]) => {
        if (!active) return;
        const sorted = [...studentList].sort(
          (a, b) => a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName),
        );
        const next: CellValues = {};
        sorted.forEach((student) => {
          classSubjects.forEach((subject) => {
            evaluationTypes.forEach((type) => {
              const grade = gradeList.find(
                (item) =>
                  item.studentId === student.id &&
                  item.subjectId === subject.id &&
                  item.type === type.id,
              );
              next[keyOf(student.id, subject.id, type.id)] = grade ? String(grade.score) : '';
            });
          });
        });
        setStudents(sorted);
        setExemptions(exemptionList);
        setReports(reportList);
        setValues(next);
        setSavedValues(snapshot(next));
      })
      .catch((error) => {
        if (active) toast.error(error instanceof Error ? error.message : 'Chargement des bulletins impossible.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [classId, termId, reloadKey, version, overview]);

  useEffect(() => {
    setStudentId((current) =>
      students.some((student) => student.id === current) ? current : students[0]?.id ?? '',
    );
  }, [students]);

  const reportForStudent = reports.find((report) => report.student.id === studentId) ?? null;

  useEffect(() => {
    if (mode !== 'individuel' || !studentId || !selectedClass) return;
    const report = reports.find((item) => item.student.id === studentId);
    const next: Record<string, string> = {};
    classSubjects.forEach((subject) => {
      const result = report?.results.find((item) => item.subjectId === subject.id);
      next[subject.id] = String(
        result?.coefficient ??
          resolveCoefficient(subject, selectedClass.levelId, selectedClass.serieId ?? null, selectedClass.id),
      );
    });
    setCoeffInputs(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [studentId, mode, classId, termId, reports, classSubjects, selectedClass]);

  const defaultCoefficient = (subject: Subject): number =>
    selectedClass
      ? resolveCoefficient(
          subject,
          selectedClass.levelId,
          selectedClass.serieId ?? null,
          selectedClass.id,
        )
      : subject.coefficient || 1;

  const isExempted = (student: string, subject: string) =>
    exemptions.some(
      (entry) => entry.studentId === student && entry.subjectId === subject && entry.termId === termId,
    );

  const valueFor = (student: string, subject: string, type: string) =>
    values[keyOf(student, subject, type)] ?? '';

  const setValue = (student: string, subject: string, type: string, value: string) => {
    setValues((current) => ({ ...current, [keyOf(student, subject, type)]: value }));
  };

  const subjectAverageFor = (student: string, subject: string): number | null => {
    if (isExempted(student, subject)) return null;
    const parts = evaluationTypes
      .map((type) => ({
        score: parseScore(valueFor(student, subject, type.id)),
        weight: Number(type.weight) > 0 ? Number(type.weight) : 1,
      }))
      .filter((part): part is { score: number; weight: number } => part.score !== null);
    if (parts.length === 0) return null;
    const totalWeight = parts.reduce((sum, part) => sum + part.weight, 0);
    return parts.reduce((sum, part) => sum + part.score * part.weight, 0) / totalWeight;
  };

  const localSummary = useMemo(() => {
    if (mode !== 'individuel' || !studentId || !selectedClass) return null;
    let weightedTotal = 0;
    let totalCoefficients = 0;
    let missingSubjects = 0;
    classSubjects.forEach((subject) => {
      if (isExempted(studentId, subject.id)) return;
      const average = subjectAverageFor(studentId, subject.id);
      if (average === null) {
        missingSubjects += 1;
        return;
      }
      const raw = Number(coeffInputs[subject.id]);
      const coefficient = Number.isFinite(raw) && raw > 0 ? raw : defaultCoefficient(subject);
      weightedTotal += average * coefficient;
      totalCoefficients += coefficient;
    });
    return {
      average: totalCoefficients > 0 ? weightedTotal / totalCoefficients : null,
      totalCoefficients,
      missingSubjects,
      complete: classSubjects.length > 0 && missingSubjects === 0,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, studentId, selectedClass, classSubjects, coeffInputs, values, evaluationTypes, exemptions]);

  const dirtyCount = useMemo(
    () => Object.keys(values).filter((key) => (values[key] ?? '').trim() !== (savedValues[key] ?? '').trim()).length,
    [values, savedValues],
  );

  const readonly = !canManage || Boolean(selectedTerm?.closed);

  const validateValue = (raw: string, label: string): number | null | false => {
    const parsed = parseScore(raw);
    if (raw.trim() !== '' && parsed === null) {
      toast.error(`${label} : saisissez un nombre entre 0 et ${maxScore}.`);
      return false;
    }
    if (parsed !== null && (parsed < 0 || parsed > maxScore)) {
      toast.error(`${label} : la note doit être comprise entre 0 et ${maxScore}.`);
      return false;
    }
    return parsed;
  };

  const handleSave = async () => {
    if (readonly || !classId || !termId || !selectedClass) return;
    if (classSubjects.length === 0) {
      toast.error('Aucune matière n’est configurée pour cette classe.');
      return;
    }
    setSaving(true);
    try {
      if (mode === 'individuel') {
        if (!studentId) {
          toast.error('Sélectionnez un élève.');
          return;
        }
        const student = students.find((item) => item.id === studentId);
        const payloads: Array<{ subjectId: string; entries: Array<{ studentId: string; type: string; score: number | null }> }> = [];
        for (const subject of classSubjects) {
          if (isExempted(studentId, subject.id)) continue;
          const entries: Array<{ studentId: string; type: string; score: number | null }> = [];
          for (const type of evaluationTypes) {
            const raw = valueFor(studentId, subject.id, type.id);
            const score = validateValue(
              raw,
              `${student?.firstName ?? ''} ${student?.lastName ?? ''} — ${subject.name} (${type.label})`,
            );
            if (score === false) return;
            entries.push({ studentId, type: type.id, score });
          }
          payloads.push({ subjectId: subject.id, entries });
        }
        for (const payload of payloads) {
          await academicsService.saveGrades({
            classId,
            subjectId: payload.subjectId,
            termId,
            entries: payload.entries,
          });
        }
      } else {
        if (!evaluationTypeId) {
          toast.error('Sélectionnez un type d’évaluation.');
          return;
        }
        const type = evaluationTypes.find((item) => item.id === evaluationTypeId);
        for (const subject of classSubjects) {
          const entries: Array<{ studentId: string; type: string; score: number | null }> = [];
          for (const student of students) {
            if (isExempted(student.id, subject.id)) continue;
            const raw = valueFor(student.id, subject.id, evaluationTypeId);
            const score = validateValue(raw, `${student.firstName} ${student.lastName} — ${subject.name}`);
            if (score === false) return;
            entries.push({ studentId: student.id, type: evaluationTypeId, score });
          }
          if (entries.length === 0) continue;
          await academicsService.saveGrades({
            classId,
            subjectId: subject.id,
            termId,
            entries,
          });
        }
        void type;
      }
      setSavedValues(snapshot(values));
      toast.success(
        mode === 'individuel'
          ? 'Notes du bulletin enregistrées. Moyenne et rang ont été recalculés automatiquement.'
          : 'Notes de la classe enregistrées. Les bulletins sont recalculés automatiquement.',
      );
      setReloadKey((key) => key + 1);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Enregistrement impossible.');
    } finally {
      setSaving(false);
    }
  };

  const applyCoefficientChange = async (subject: Subject, coefficient: number | null) => {
    if (!studentId || !termId) return;
    const report = reports.find((item) => item.student.id === studentId);
    const previous = report?.results.find((item) => item.subjectId === subject.id)?.coefficient ?? defaultCoefficient(subject);
    try {
      let updated: ReportCardData;
      try {
        updated = await academicsService.setReportCardCoefficient(studentId, {
          termId,
          subjectId: subject.id,
          coefficient,
        });
      } catch (error) {
        if (error instanceof Error && error.message.includes('motif')) {
          const reason = window.prompt('Motif de la modification du bulletin validé :')?.trim() ?? '';
          if (reason.length < 3) {
            toast.error('Un motif est obligatoire pour modifier un bulletin déjà validé.');
            setCoeffInputs((current) => ({ ...current, [subject.id]: String(previous) }));
            return;
          }
          updated = await academicsService.setReportCardCoefficient(studentId, {
            termId,
            subjectId: subject.id,
            coefficient,
            reason,
          });
        } else {
          throw error;
        }
      }
      setReports((current) => current.map((item) => (item.student.id === studentId ? updated : item)));
      toast.success(
        coefficient === null
          ? `Coefficient de ${subject.name} réinitialisé pour ce bulletin.`
          : `Coefficient de ${subject.name} ajusté pour ce bulletin uniquement.`,
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Modification du coefficient impossible.');
      setCoeffInputs((current) => ({ ...current, [subject.id]: String(previous) }));
    }
  };

  const handleCoefficientBlur = (subject: Subject, raw: string) => {
    const value = Number(raw);
    const report = reports.find((item) => item.student.id === studentId);
    const existing = report?.results.find((item) => item.subjectId === subject.id)?.coefficient;
    if (!Number.isFinite(value) || value <= 0) {
      toast.error('Le coefficient doit être supérieur à 0.');
      setCoeffInputs((current) => ({
        ...current,
        [subject.id]: String(existing ?? defaultCoefficient(subject)),
      }));
      return;
    }
    if (existing !== undefined && Math.abs(existing - value) < 0.0001) return;
    void applyCoefficientChange(subject, value);
  };

  const printStudentBulletin = () => {
    if (!reportForStudent) {
      toast.error('Aucun bulletin calculé pour cet élève.');
      return;
    }
    openReportCardsPrint(
      [reportForStudent],
      settings,
      `Bulletin ${reportForStudent.student.lastName} ${reportForStudent.student.firstName}`,
    );
  };

  const selectedStudent = students.find((student) => student.id === studentId);

  return (
    <>
      <PageHeader
        eyebrow="Bulletins simplifiés"
        title="Saisie des notes par bulletin"
        subtitle="Les matières et coefficients de la classe sont déjà chargés. Saisissez les notes, ajustez un coefficient si nécessaire : EDUFLOW calcule le reste."
        actions={
          <>
            <Link
              to="/academics/report-cards"
              className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-600 transition hover:bg-slate-50"
            >
              Bulletins & validation
            </Link>
            {mode === 'individuel' ? (
              <Button variant="outline" icon={<Printer size={15} />} disabled={!reportForStudent} onClick={printStudentBulletin}>
                Bulletin PDF
              </Button>
            ) : null}
            <Button
              icon={<Save size={15} />}
              loading={saving}
              disabled={readonly || !classId || !termId || classSubjects.length === 0}
              onClick={() => void handleSave()}
            >
              Enregistrer les notes
            </Button>
          </>
        }
      />

      <Card className="mb-5">
        <CardBody className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-line bg-slate-50 p-1">
              <button
                type="button"
                onClick={() => setMode('individuel')}
                className={cn(
                  'rounded-md px-3 py-1.5 text-xs font-medium transition',
                  mode === 'individuel' ? 'bg-white text-navy-900 shadow-sm' : 'text-slate-500 hover:text-slate-700',
                )}
              >
                Bulletin d’un élève
              </button>
              <button
                type="button"
                onClick={() => setMode('collectif')}
                className={cn(
                  'rounded-md px-3 py-1.5 text-xs font-medium transition',
                  mode === 'collectif' ? 'bg-white text-navy-900 shadow-sm' : 'text-slate-500 hover:text-slate-700',
                )}
              >
                <Users size={13} className="mr-1 inline" /> Toute la classe
              </button>
            </div>
            <Badge tone="royal">{cycleLabel(cycle)}</Badge>
            {selectedTerm?.closed ? (
              <Badge tone="warning" dot>
                {selectedTerm.name} clôturé — lecture seule
              </Badge>
            ) : null}
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block">
              <span className="mb-1.5 block text-xs font-medium text-slate-600">1. Année scolaire</span>
              <select
                value={yearId}
                onChange={(event) => setYearId(event.target.value)}
                className="h-10 w-full rounded-lg border border-line bg-white px-3 text-sm text-slate-700 focus:border-royal-400 focus:outline-none focus:ring-4 focus:ring-royal-100"
              >
                <option value="">Sélectionner…</option>
                {years.map((year) => (
                  <option key={year.id} value={year.id}>{year.name}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs font-medium text-slate-600">2. Classe</span>
              <select
                value={classId}
                onChange={(event) => setClassId(event.target.value)}
                className="h-10 w-full rounded-lg border border-line bg-white px-3 text-sm text-slate-700 focus:border-royal-400 focus:outline-none focus:ring-4 focus:ring-royal-100"
              >
                <option value="">Sélectionner…</option>
                {yearClasses.map((item) => (
                  <option key={item.id} value={item.id}>{item.name}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs font-medium text-slate-600">3. Période</span>
              <select
                value={termId}
                onChange={(event) => setTermId(event.target.value)}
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
            {mode === 'individuel' ? (
              <label className="block">
                <span className="mb-1.5 block text-xs font-medium text-slate-600">4. Élève</span>
                <select
                  value={studentId}
                  onChange={(event) => setStudentId(event.target.value)}
                  className="h-10 w-full rounded-lg border border-line bg-white px-3 text-sm text-slate-700 focus:border-royal-400 focus:outline-none focus:ring-4 focus:ring-royal-100"
                >
                  <option value="">Sélectionner…</option>
                  {students.map((student) => (
                    <option key={student.id} value={student.id}>
                      {student.lastName} {student.firstName} — {student.matricule}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <label className="block">
                <span className="mb-1.5 block text-xs font-medium text-slate-600">4. Type de note saisi</span>
                <select
                  value={evaluationTypeId}
                  onChange={(event) => setEvaluationTypeId(event.target.value)}
                  className="h-10 w-full rounded-lg border border-line bg-white px-3 text-sm text-slate-700 focus:border-royal-400 focus:outline-none focus:ring-4 focus:ring-royal-100"
                >
                  {evaluationTypes.map((type) => (
                    <option key={type.id} value={type.id}>{type.label}</option>
                  ))}
                </select>
              </label>
            )}
          </div>
          {periods.length === 0 && selectedClass ? (
            <p className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-700">
              Aucune période n’est configurée pour ce cycle. Créez les trimestres ou mois dans « Structure académique ».
            </p>
          ) : null}
        </CardBody>
      </Card>

      {dirtyCount > 0 && !readonly ? (
        <div className="mb-4 flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-800">
          <Info size={14} /> {dirtyCount} champ(s) modifié(s) non enregistré(s).
        </div>
      ) : null}

      {!overview || loading ? (
        <Card>
          <CardBody className="space-y-2">
            {Array.from({ length: 5 }).map((_, index) => (
              <div key={index} className="h-10 animate-pulse rounded bg-slate-100" />
            ))}
          </CardBody>
        </Card>
      ) : !selectedClass || !termId ? (
        <EmptyState
          title="Sélectionnez une classe et une période"
          description="Les matières et coefficients enregistrés pour la classe seront chargés automatiquement."
        />
      ) : classSubjects.length === 0 ? (
        <EmptyState
          title="Aucune matière configurée pour cette classe"
          description="Ajoutez ou sélectionnez les matières et leurs coefficients dans la fiche de la classe (Structure académique)."
        />
      ) : mode === 'individuel' ? (
        !selectedStudent ? (
          <EmptyState title="Aucun élève dans cette classe" description="Inscrivez d’abord des élèves." />
        ) : (
          <>
            {localSummary && !localSummary.complete ? (
              <div className="mb-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
                <AlertTriangle size={15} className="mt-0.5 shrink-0" />
                <span>
                  Notes incomplètes ({localSummary.missingSubjects} matière(s) sans note) : la moyenne affichée est
                  provisoire et le rang définitif ne sera calculé qu’une fois toutes les matières renseignées.
                </span>
              </div>
            ) : null}
            {selectedTerm?.closed ? (
              <div className="mb-4 flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
                <Lock size={14} /> Cette période est clôturée : les notes sont en lecture seule.
              </div>
            ) : null}
            <Card>
              <CardHeader
                title={`Bulletin de ${selectedStudent.lastName} ${selectedStudent.firstName}`}
                subtitle={`${selectedClass.name} · ${selectedTerm?.name ?? ''} · ${selectedStudent.matricule}`}
                action={
                  reportForStudent?.complete === false ? (
                    <Badge tone="warning">Moyenne provisoire — notes incomplètes</Badge>
                  ) : (
                    <Badge tone="success" dot>{readonly ? 'Lecture seule' : 'Saisie automatique'}</Badge>
                  )
                }
              />
              <CardBody className="overflow-x-auto p-0">
                <table className="w-full min-w-[760px] text-left text-xs">
                  <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-3 py-2.5">Matière</th>
                      <th className="px-3 py-2.5 text-center">Coefficient</th>
                      {evaluationTypes.map((type) => (
                        <th key={type.id} className="px-3 py-2.5 text-center">
                          {type.label}
                          <span className="block text-[9px] normal-case text-slate-400">×{type.weight}</span>
                        </th>
                      ))}
                      <th className="px-3 py-2.5 text-right">Moyenne</th>
                      <th className="px-3 py-2.5 text-right">Moy. × coef.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {classSubjects.map((subject) => {
                      const exempted = isExempted(selectedStudent.id, subject.id);
                      const average = subjectAverageFor(selectedStudent.id, subject.id);
                      const rawCoef = Number(coeffInputs[subject.id]);
                      const coef = Number.isFinite(rawCoef) && rawCoef > 0 ? rawCoef : defaultCoefficient(subject);
                      const customized = Math.abs(coef - defaultCoefficient(subject)) > 0.0001;
                      return (
                        <tr key={subject.id} className={cn(exempted && 'bg-slate-50/70')}>
                          <td className="px-3 py-2">
                            <p className="font-medium text-navy-900">{subject.name}</p>
                            {exempted ? <Badge tone="neutral">Dispensé</Badge> : null}
                            {customized && !exempted ? (
                              <p className="mt-0.5 text-[10px] text-royal-700">
                                Coefficient personnalisé pour ce bulletin
                              </p>
                            ) : null}
                          </td>
                          <td className="px-3 py-2 text-center">
                            <div className="inline-flex items-center gap-1.5">
                              <input
                                type="number"
                                min={0.5}
                                step={0.5}
                                disabled={readonly || exempted}
                                value={coeffInputs[subject.id] ?? ''}
                                onChange={(event) =>
                                  setCoeffInputs((current) => ({
                                    ...current,
                                    [subject.id]: event.target.value,
                                  }))
                                }
                                onBlur={(event) => handleCoefficientBlur(subject, event.target.value)}
                                className="h-8 w-16 rounded-md border border-line px-2 text-center text-xs tabular disabled:bg-slate-50"
                                aria-label={`Coefficient de ${subject.name}`}
                              />
                              {customized && !readonly ? (
                                <button
                                  type="button"
                                  title="Rétablir le coefficient par défaut de la classe"
                                  onClick={() => void applyCoefficientChange(subject, null)}
                                  className="text-[10px] font-medium text-royal-700 hover:underline"
                                >
                                  Réinitialiser
                                </button>
                              ) : null}
                            </div>
                          </td>
                          {evaluationTypes.map((type) => (
                            <td key={type.id} className="px-3 py-2 text-center">
                              <input
                                type="number"
                                min={0}
                                max={maxScore}
                                step="0.01"
                                disabled={readonly || exempted}
                                value={valueFor(selectedStudent.id, subject.id, type.id)}
                                onChange={(event) =>
                                  setValue(selectedStudent.id, subject.id, type.id, event.target.value)
                                }
                                className="h-8 w-20 rounded-md border border-line px-2 text-center text-xs tabular focus:border-royal-400 focus:outline-none focus:ring-2 focus:ring-royal-100 disabled:bg-slate-50"
                                aria-label={`${subject.name} ${type.label}`}
                              />
                            </td>
                          ))}
                          <td className="px-3 py-2 text-right font-semibold tabular text-navy-900">
                            {exempted ? '—' : average === null ? <span className="text-slate-400">—</span> : average.toFixed(2)}
                          </td>
                          <td className="px-3 py-2 text-right tabular text-slate-600">
                            {exempted || average === null ? '—' : (average * coef).toFixed(2)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot className="bg-slate-50 font-semibold text-navy-900">
                    <tr>
                      <td className="px-3 py-2.5">Moyenne générale pondérée</td>
                      <td className="px-3 py-2.5 text-center">{localSummary?.totalCoefficients ?? 0}</td>
                      <td colSpan={evaluationTypes.length} className="px-3 py-2.5 text-[11px] font-normal text-slate-500">
                        {localSummary?.complete
                          ? 'Toutes les matières sont renseignées.'
                          : `${localSummary?.missingSubjects ?? 0} matière(s) en attente`}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        {localSummary?.average === null || localSummary === null
                          ? 'Non évalué'
                          : `${localSummary.average.toFixed(2)} / ${maxScore}`}
                      </td>
                      <td className="px-3 py-2.5 text-right">{reportForStudent?.rank ? `${reportForStudent.rank}e` : '—'}</td>
                    </tr>
                  </tfoot>
                </table>
              </CardBody>
            </Card>
            {reportForStudent?.complete ? (
              <div className="mt-4 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-800">
                <CheckCircle2 size={14} /> Moyenne et rang calculés automatiquement. Le coefficient ajusté ici ne
                modifie ni le coefficient par défaut de la matière, ni les bulletins déjà validés.
              </div>
            ) : null}
          </>
        )
      ) : (
        <>
          {students.length === 0 ? (
            <EmptyState title="Aucun élève actif dans cette classe" description="Inscrivez des élèves pour saisir leurs notes." />
          ) : (
            <Card>
              <CardHeader
                title={`Saisie collective — ${selectedClass.name}`}
                subtitle={`${selectedTerm?.name ?? ''} · ${evaluationTypes.find((t) => t.id === evaluationTypeId)?.label ?? ''} · ${students.length} élève(s) · ${classSubjects.length} matière(s)`}
                action={
                  selectedTerm?.closed ? (
                    <Badge tone="warning" dot>Clôturé</Badge>
                  ) : (
                    <Badge tone="success" dot>Saisie type tableur</Badge>
                  )
                }
              />
              <CardBody className="overflow-x-auto p-0">
                <table className="w-full min-w-[860px] text-left text-xs">
                  <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="sticky left-0 bg-slate-50 px-3 py-2.5">Élève</th>
                      {classSubjects.map((subject) => (
                        <th key={subject.id} className="px-2 py-2.5 text-center">
                          {subject.name}
                          <span className="block text-[9px] normal-case text-slate-400">coef. {defaultCoefficient(subject)}</span>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {students.map((student) => (
                      <tr key={student.id}>
                        <td className="sticky left-0 bg-white px-3 py-2 font-medium text-navy-900">
                          {student.lastName} {student.firstName}
                          <span className="block text-[10px] font-normal text-slate-400">{student.matricule}</span>
                        </td>
                        {classSubjects.map((subject) => {
                          const exempted = isExempted(student.id, subject.id);
                          return (
                            <td key={subject.id} className="px-1.5 py-1.5 text-center">
                              <input
                                type="number"
                                min={0}
                                max={maxScore}
                                step="0.01"
                                disabled={readonly || exempted}
                                value={valueFor(student.id, subject.id, evaluationTypeId)}
                                onChange={(event) =>
                                  setValue(student.id, subject.id, evaluationTypeId, event.target.value)
                                }
                                placeholder={exempted ? 'Disp.' : ''}
                                className="h-8 w-16 rounded-md border border-line px-1.5 text-center text-xs tabular focus:border-royal-400 focus:outline-none focus:ring-2 focus:ring-royal-100 disabled:bg-slate-50"
                                aria-label={`${student.lastName} ${subject.name}`}
                              />
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </CardBody>
            </Card>
          )}
        </>
      )}

      {reports.length > 0 ? (
        <p className="mt-4 text-[11px] text-slate-400">
          {reports.filter((report) => report.complete).length} bulletin(s) complet(s) ·{' '}
          {reports.filter((report) => report.complete === false).length} en attente de notes. La validation et la
          publication se font dans « Bulletins & validation ».
        </p>
      ) : null}
    </>
  );
}
