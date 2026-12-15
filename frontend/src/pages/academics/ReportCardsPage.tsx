import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CheckCircle2, ChevronLeft, History, Printer, Users } from 'lucide-react';
import type {
  AcademicYear,
  ReportCardData,
  ReportCardSnapshot,
  SchoolClass,
  SchoolIdentity,
  Student,
  Term,
} from '@/types';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, CardBody } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/EmptyState';
import { useAuth } from '@/hooks/useAuth';
import { useDataVersion } from '@/hooks/useDataVersion';
import { useToast } from '@/hooks/useToast';
import { academicsService } from '@/services/academics.service';
import { studentsService } from '@/services/students.service';
import { settingsService } from '@/services/settings.service';
import {
  cycleLabel,
  cycleOfClass,
  findCurrentAcademicYear,
  periodsForClass,
} from '@/utils/academic';
import { cn, formatDate } from '@/utils/format';

function bulletinTitle(report: ReportCardData): string {
  if (report.cycle === 'primaire') return 'Bulletin mensuel';
  if (report.term.kind === 'semestre') return 'Bulletin semestriel';
  if (report.term.kind === 'personnalise') return 'Bulletin de période';
  return 'Bulletin trimestriel';
}

function scoreText(score: number | null, maxScore: number): string {
  return score === null ? '—' : `${Number(score).toFixed(2)} / ${maxScore}`;
}

function appreciationFor(average: number | null, hasGrades: boolean, exempted: boolean, passThreshold: number): string {
  if (exempted) return 'Dispensé';
  if (!hasGrades || average === null) return 'Non évalué';
  if (average >= 16) return 'Très bien';
  if (average >= 14) return 'Bien';
  if (average >= 12) return 'Assez bien';
  if (average >= passThreshold) return 'Passable';
  return 'Insuffisant';
}

export function ReportCardsPage() {
  const [searchParams] = useSearchParams();
  const { can } = useAuth();
  const toast = useToast();
  const version = useDataVersion();
  const [settings, setSettings] = useState<SchoolIdentity | null>(null);
  const [years, setYears] = useState<AcademicYear[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [terms, setTerms] = useState<Term[]>([]);
  const [levels, setLevels] = useState<Awaited<ReturnType<typeof academicsService.overview>>['levels']>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [classId, setClassId] = useState('');
  const [termId, setTermId] = useState('');
  const [studentId, setStudentId] = useState(searchParams.get('student') ?? '');
  const [reports, setReports] = useState<ReportCardData[]>([]);
  const [snapshots, setSnapshots] = useState<ReportCardSnapshot[]>([]);
  const [snapshotId, setSnapshotId] = useState('');
  const [loading, setLoading] = useState(true);
  const [validating, setValidating] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    academicsService.overview().then(async (data) => {
      if (!active) return;
      const activeYear = findCurrentAcademicYear(data.years);
      settingsService
        .getIdentity()
        .then((value) => {
          if (active) setSettings(value);
        })
        .catch(() => undefined);
      setYears(data.years);
      setClasses(data.classes);
      setLevels(data.levels);
      setTerms(data.terms);
      const queryStudent = searchParams.get('student');
      if (queryStudent) {
        try {
          const student = await studentsService.get(queryStudent);
          if (student && active) {
            setClassId(student.classId ?? '');
            setStudentId(student.id);
          }
        } catch {
          // Élève introuvable : on retombe sur la première classe.
        }
      }
      if (active) {
        setClassId((current) => {
          if (current && data.classes.some((item) => item.id === current)) return current;
          const yearClasses = data.classes.filter((item) => !activeYear || item.academicYearId === activeYear.id);
          return (yearClasses[0] ?? data.classes[0])?.id ?? '';
        });
        setReady(true);
      }
    });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version]);

  const selectedClass = classes.find((item) => item.id === classId);
  const cycle = cycleOfClass(levels, selectedClass);
  const periods = useMemo(
    () => periodsForClass(terms, selectedClass, cycle),
    [terms, selectedClass, cycle],
  );
  const selectedTerm = terms.find((term) => term.id === termId);
  const selectedYear = years.find((year) => year.id === selectedTerm?.academicYearId);

  useEffect(() => {
    if (!ready) return;
    setTermId((current) => {
      if (periods.some((term) => term.id === current)) return current;
      const preferred = searchParams.get('term');
      if (preferred && periods.some((term) => term.id === preferred)) return preferred;
      return periods[0]?.id ?? '';
    });
  }, [ready, periods, searchParams]);

  useEffect(() => {
    if (!classId) return;
    let active = true;
    studentsService
      .list({ classId, status: 'actif' })
      .then((list) => {
        if (!active) return;
        const sorted = list.sort(
          (a, b) => a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName),
        );
        setStudents(sorted);
        setStudentId((current) => (sorted.some((student) => student.id === current) ? current : ''));
      })
      .catch(() => {
        if (active) setStudents([]);
      });
    return () => {
      active = false;
    };
  }, [classId, version]);

  useEffect(() => {
    if (!classId || !termId) {
      setReports([]);
      return;
    }
    let active = true;
    setLoading(true);
    academicsService
      .reportCards(classId, termId)
      .then((data) => {
        if (active) setReports(data);
      })
      .catch((error) => {
        if (active) {
          setReports([]);
          toast.error(error instanceof Error ? error.message : 'Chargement des bulletins impossible.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [classId, termId, version]);

  useEffect(() => {
    setSnapshotId('');
    if (!classId || !termId) {
      setSnapshots([]);
      return;
    }
    let active = true;
    academicsService
      .listSnapshots({ classId, termId, studentId: studentId || undefined })
      .then((list) => {
        if (active) setSnapshots(list);
      })
      .catch(() => {
        if (active) setSnapshots([]);
      });
    return () => {
      active = false;
    };
  }, [classId, termId, studentId, version]);

  const visibleReports = useMemo(
    () => (studentId ? reports.filter((report) => report.student.id === studentId) : reports),
    [reports, studentId],
  );
  const archivedSnapshot = snapshots.find((snapshot) => snapshot.id === snapshotId) ?? null;
  const displayedReports = archivedSnapshot ? [archivedSnapshot.data] : visibleReports;

  const averageOfClass = useMemo(() => {
    const values = displayedReports.filter((report) => report.hasGrades).map((report) => report.average);
    return values.length > 0 ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
  }, [displayedReports]);

  const headerName = settings?.name?.trim() ?? '';
  const logoText = settings?.shortName?.trim().slice(0, 2).toUpperCase() || headerName.slice(0, 2).toUpperCase();
  const maxScore = displayedReports[0]?.settings.maxScore ?? 20;
  const passThreshold = displayedReports[0]?.settings.passThreshold ?? 10;

  const handleValidate = async () => {
    if (!studentId || !termId) return;
    setValidating(true);
    try {
      const snapshot = await academicsService.validateReportCard(studentId, termId);
      setSnapshots((current) => [snapshot, ...current]);
      toast.success('Le bulletin a été validé et archivé.');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Validation impossible.');
    } finally {
      setValidating(false);
    }
  };

  return (
    <>
      <PageHeader
        eyebrow="Évaluation"
        title="Bulletins scolaires"
        subtitle="Générez, imprimez ou enregistrez en PDF les bulletins individuels ou toute une classe."
        actions={
          <>
            {can('academics.manage') && studentId && !archivedSnapshot ? (
              <Button
                variant="outline"
                icon={<CheckCircle2 size={15} />}
                loading={validating}
                onClick={() => void handleValidate()}
              >
                Valider le bulletin
              </Button>
            ) : null}
            <Button icon={<Printer size={15} />} onClick={() => window.print()} disabled={displayedReports.length === 0}>
              Imprimer / Enregistrer en PDF
            </Button>
            <Button variant="outline" icon={<ChevronLeft size={15} />} onClick={() => setStudentId('')} disabled={!studentId}>
              Toute la classe
            </Button>
          </>
        }
      />

      <Card className="mb-5 print:hidden">
        <CardBody>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block">
              <span className="mb-1.5 block text-xs font-medium text-slate-600">Classe</span>
              <select
                value={classId}
                onChange={(event) => {
                  setClassId(event.target.value);
                  setStudentId('');
                  setSnapshotId('');
                }}
                className="h-9 w-full rounded-md border border-line bg-white px-3 text-[13px] text-slate-700 focus:border-royal-400 focus:outline-none focus:ring-2 focus:ring-royal-100"
              >
                {classes.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs font-medium text-slate-600">
                {cycle === 'primaire' ? 'Mois' : 'Période'}
              </span>
              <select
                value={termId}
                onChange={(event) => {
                  setTermId(event.target.value);
                  setSnapshotId('');
                }}
                className="h-9 w-full rounded-md border border-line bg-white px-3 text-[13px] text-slate-700 focus:border-royal-400 focus:outline-none focus:ring-2 focus:ring-royal-100"
              >
                {periods.map((term) => (
                  <option key={term.id} value={term.id}>
                    {term.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs font-medium text-slate-600">Élève</span>
              <select
                value={studentId}
                onChange={(event) => {
                  setStudentId(event.target.value);
                  setSnapshotId('');
                }}
                className="h-9 w-full rounded-md border border-line bg-white px-3 text-[13px] text-slate-700 focus:border-royal-400 focus:outline-none focus:ring-2 focus:ring-royal-100"
              >
                <option value="">Toute la classe ({students.length})</option>
                {students.map((student) => (
                  <option key={student.id} value={student.id}>
                    {student.lastName} {student.firstName}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs font-medium text-slate-600">Ancien bulletin archivé</span>
              <select
                value={snapshotId}
                onChange={(event) => setSnapshotId(event.target.value)}
                disabled={snapshots.length === 0}
                className="h-9 w-full rounded-md border border-line bg-white px-3 text-[13px] text-slate-700 focus:border-royal-400 focus:outline-none focus:ring-2 focus:ring-royal-100 disabled:bg-slate-50 disabled:text-slate-400"
              >
                <option value="">Bulletin actuel</option>
                {snapshots.map((snapshot) => (
                  <option key={snapshot.id} value={snapshot.id}>
                    {snapshot.data.student.lastName} {snapshot.data.student.firstName} · {snapshot.data.term.name} ·{' '}
                    {formatDate(snapshot.createdAt)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
            <Badge tone="royal">Année scolaire {selectedYear?.name ?? '—'}</Badge>
            <Badge tone="neutral">{selectedClass?.name ?? '—'}</Badge>
            <Badge tone="neutral">{cycleLabel(cycle)}</Badge>
            <Badge tone="neutral">{selectedTerm?.name ?? '—'}</Badge>
            {selectedTerm?.closed ? <Badge tone="warning">Période clôturée</Badge> : null}
            <span>
              Moyenne de la sélection :{' '}
              <strong className="text-slate-600">
                {averageOfClass === null ? 'Non évaluée' : `${averageOfClass.toFixed(2)} / ${maxScore}`}
              </strong>
            </span>
            {snapshots.length > 0 ? (
              <span className="inline-flex items-center gap-1">
                <History size={12} /> {snapshots.length} bulletin(s) archivé(s)
              </span>
            ) : null}
          </div>
        </CardBody>
      </Card>

      {archivedSnapshot ? (
        <div className="mb-5 flex items-center gap-2 rounded-lg border border-royal-200 bg-royal-50 px-4 py-2.5 text-xs text-royal-800 print:hidden">
          <History size={14} /> Vous consultez un bulletin archivé le {formatDate(archivedSnapshot.createdAt)} par{' '}
          {archivedSnapshot.createdBy} ({archivedSnapshot.reason === 'cloture' ? 'clôture de période' : 'validation'}). Les
          coefficients et résultats affichés sont ceux de cette date.
        </div>
      ) : null}

      {loading ? (
        <Card className="print:hidden">
          <div className="space-y-3 p-6">
            <div className="h-64 animate-pulse rounded bg-slate-100" />
          </div>
        </Card>
      ) : displayedReports.length === 0 ? (
        <Card className="print:hidden">
          <EmptyState
            title="Aucun bulletin à afficher"
            description="Sélectionnez une classe et une période. Les élèves sans note apparaîtront avec la mention « Non évalué »."
            icon={<Users size={20} />}
          />
        </Card>
      ) : (
        <div className="space-y-6">
          {displayedReports.map((report, index) => {
            const reportSettings = report.settings ?? { showRanking: true, showClassAverage: true, maxScore, passThreshold };
            const reportMax = reportSettings.maxScore;
            const evaluations = report.results[0]?.evaluations ?? [];
            return (
              <div
                key={report.student.id}
                className={cn(
                  'document-sheet rounded-lg shadow-card ring-1 ring-slate-200 print:ring-0',
                  index < displayedReports.length - 1 && 'print:break-after-page',
                )}
              >
                <div className="flex items-start justify-between border-b-2 border-navy-900 pb-4">
                  <div className="flex items-start gap-3">
                    {settings?.showLogoOnDocuments !== false && logoText ? (
                      <div className="flex h-14 w-14 items-center justify-center rounded-lg bg-navy-900 text-lg font-bold text-white">
                        {logoText}
                      </div>
                    ) : null}
                    <div>
                      {headerName ? (
                        <h2 className="text-base font-bold uppercase tracking-wide text-navy-900">{headerName}</h2>
                      ) : null}
                      {[settings?.address, settings?.city].filter(Boolean).length > 0 ? (
                        <p className="text-[11px] text-slate-500">
                          {[settings?.address, settings?.city].filter(Boolean).join(' · ')}
                        </p>
                      ) : null}
                      {[settings?.phone, settings?.email].filter(Boolean).length > 0 ? (
                        <p className="text-[11px] text-slate-500">
                          {[settings?.phone, settings?.email].filter(Boolean).join(' · ')}
                        </p>
                      ) : null}
                      {settings?.motto ? <p className="text-[11px] italic text-slate-400">{settings.motto}</p> : null}
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="text-xs font-semibold uppercase tracking-wider text-royal-700">
                      {bulletinTitle(report)}
                    </p>
                    <p className="text-[11px] text-slate-500">{report.year?.name ?? selectedYear?.name ?? '—'}</p>
                    <p className="text-[11px] font-medium text-slate-600">{report.term.name}</p>
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-x-8 gap-y-2 rounded-lg bg-slate-50 p-3 text-[11px] sm:grid-cols-4">
                  <div>
                    <p className="text-[10px] uppercase tracking-wide text-slate-400">Nom et prénom</p>
                    <p className="font-semibold text-slate-800">
                      {report.student.lastName} {report.student.firstName}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase tracking-wide text-slate-400">Matricule</p>
                    <p className="font-mono text-slate-700">{report.student.matricule}</p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase tracking-wide text-slate-400">Classe</p>
                    <p className="text-slate-700">
                      {report.schoolClass.name}
                      {report.serie ? ` · Série ${report.serie.name}` : ''}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase tracking-wide text-slate-400">Cycle / Professeur principal</p>
                    <p className="text-slate-700">
                      {cycleLabel(report.cycle)} · {report.mainTeacher}
                    </p>
                  </div>
                </div>

                <table className="mt-4 hidden w-full border-collapse text-[11px] sm:table print:table">
                  <thead>
                    <tr className="bg-navy-900 text-white">
                      <th className="px-2 py-2 text-left font-medium">Matière</th>
                      <th className="px-2 py-2 text-center font-medium">Coef.</th>
                      {evaluations.map((evaluation) => (
                        <th key={evaluation.typeId} className="px-2 py-2 text-center font-medium">
                          {evaluation.label}
                        </th>
                      ))}
                      <th className="px-2 py-2 text-center font-medium">Moyenne / {reportMax}</th>
                      <th className="px-2 py-2 text-center font-medium">Moy. × coef.</th>
                      <th className="px-2 py-2 text-center font-medium">Appréciation</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.results.map((result) => (
                      <tr key={result.subjectId} className="border-b border-slate-100">
                        <td className="px-2 py-1.5 text-slate-700">{result.subjectName}</td>
                        <td className="px-2 py-1.5 text-center text-slate-600">{result.coefficient}</td>
                        {evaluations.map((evaluation) => {
                          const own = result.evaluations.find((item) => item.typeId === evaluation.typeId);
                          return (
                            <td key={evaluation.typeId} className="px-2 py-1.5 text-center text-slate-600">
                              {result.exempted ? '—' : scoreText(own?.score ?? null, reportMax)}
                            </td>
                          );
                        })}
                        <td
                          className={cn(
                            'px-2 py-1.5 text-center font-semibold',
                            result.average === null
                              ? 'text-slate-400'
                              : result.average >= report.settings.passThreshold
                                ? 'text-emerald-600'
                                : 'text-rose-600',
                          )}
                        >
                          {result.average === null ? 'Non évalué' : result.average.toFixed(2)}
                        </td>
                        <td className="px-2 py-1.5 text-center text-slate-600">
                          {result.weightedTotal === null ? '—' : result.weightedTotal.toFixed(2)}
                        </td>
                        <td className="px-2 py-1.5 text-center text-slate-500">
                          {appreciationFor(result.average, result.hasGrades, result.exempted, report.settings.passThreshold)}
                        </td>
                      </tr>
                    ))}
                    {report.results.length === 0 ? (
                      <tr>
                        <td colSpan={evaluations.length + 5} className="px-2 py-4 text-center text-slate-400">
                          Aucune matière rattachée à cette classe.
                        </td>
                      </tr>
                    ) : null}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-slate-300 bg-slate-50 font-semibold text-slate-800">
                      <td className="px-2 py-2">Total</td>
                      <td className="px-2 py-2 text-center">{report.totalCoefficients}</td>
                      {evaluations.map((evaluation) => (
                        <td key={evaluation.typeId} className="px-2 py-2" />
                      ))}
                      <td className="px-2 py-2 text-center">
                        {report.hasGrades ? report.average.toFixed(2) : 'Non évalué'}
                      </td>
                      <td className="px-2 py-2 text-center">
                        {report.hasGrades
                          ? report.results
                              .filter((result) => result.hasGrades && result.weightedTotal !== null)
                              .reduce((sum, result) => sum + (result.weightedTotal ?? 0), 0)
                              .toFixed(2)
                          : '—'}
                      </td>
                      <td className="px-2 py-2 text-center">{report.hasGrades ? report.mention : 'Non évalué'}</td>
                    </tr>
                  </tfoot>
                </table>

                <div className="mt-4 divide-y divide-slate-100 sm:hidden print:hidden">
                  {report.results.map((result) => (
                    <div key={result.subjectId} className="py-3">
                      <div className="flex items-start justify-between gap-3">
                        <p className="text-sm font-medium text-slate-800">{result.subjectName}</p>
                        <p className="shrink-0 text-sm font-bold text-slate-700">
                          {result.exempted
                            ? 'Dispensé'
                            : result.average === null
                              ? 'Non évalué'
                              : `${result.average.toFixed(2)} / ${reportMax}`}
                        </p>
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-500">
                        <span>Coef. {result.coefficient}</span>
                        {result.evaluations
                          .filter((evaluation) => evaluation.score !== null)
                          .map((evaluation) => (
                            <span key={evaluation.typeId}>
                              {evaluation.label} : {Number(evaluation.score).toFixed(2)}
                            </span>
                          ))}
                        {!result.exempted && result.average !== null ? (
                          <span>
                            {appreciationFor(result.average, result.hasGrades, false, report.settings.passThreshold)}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  ))}
                  <div className="mt-1 flex flex-wrap items-center justify-between gap-2 rounded-md bg-slate-50 px-3 py-2 text-[11px]">
                    <span className="font-semibold text-slate-700">Total coefficients : {report.totalCoefficients}</span>
                    <span className="font-semibold text-slate-700">
                      {report.hasGrades ? `${report.average.toFixed(2)} / ${reportMax}` : 'Non évalué'}
                    </span>
                  </div>
                </div>

                <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="rounded-lg border border-slate-200 p-2.5 text-center">
                    <p className="text-[10px] uppercase tracking-wide text-slate-400">Moyenne générale</p>
                    <p className="mt-0.5 text-lg font-bold text-navy-900">
                      {report.hasGrades ? `${report.average.toFixed(2)} / ${reportMax}` : 'Non évalué'}
                    </p>
                  </div>
                  {reportSettings.showRanking ? (
                    <div className="rounded-lg border border-slate-200 p-2.5 text-center">
                      <p className="text-[10px] uppercase tracking-wide text-slate-400">Rang</p>
                      <p className="mt-0.5 text-lg font-bold text-navy-900">
                        {report.rank > 0 ? `${report.rank}e` : '—'}{' '}
                        <span className="text-[11px] font-normal text-slate-400">/ {report.classSize}</span>
                      </p>
                    </div>
                  ) : null}
                  {reportSettings.showClassAverage ? (
                    <div className="rounded-lg border border-slate-200 p-2.5 text-center">
                      <p className="text-[10px] uppercase tracking-wide text-slate-400">Moyenne de la classe</p>
                      <p className="mt-0.5 text-lg font-bold text-navy-900">
                        {report.classAverage === null ? 'Non évalué' : `${report.classAverage.toFixed(2)} / ${reportMax}`}
                      </p>
                    </div>
                  ) : null}
                  <div className="rounded-lg border border-slate-200 p-2.5 text-center">
                    <p className="text-[10px] uppercase tracking-wide text-slate-400">Assiduité</p>
                    <p className="mt-0.5 text-lg font-bold text-navy-900">
                      {report.attendance.total > 0 ? `${report.attendance.rate} %` : '—'}
                    </p>
                    <p className="text-[10px] text-slate-400">
                      {report.attendance.total > 0
                        ? `${report.attendance.absent} absence(s), ${report.attendance.late} retard(s)`
                        : 'Aucun appel enregistré'}
                    </p>
                  </div>
                </div>

                {report.annual && report.annual.periods.length > 1 && report.annual.hasGrades ? (
                  <div className="mt-3 rounded-lg border border-slate-200 p-2.5">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                      Moyenne annuelle ({report.year?.name ?? ''})
                    </p>
                    <p className="mt-0.5 text-base font-bold text-navy-900">
                      {report.annual.average === null ? 'Non évalué' : `${report.annual.average.toFixed(2)} / ${reportMax}`}
                    </p>
                    <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[10px] text-slate-500">
                      {report.annual.periods
                        .filter((period) => period.hasGrades)
                        .map((period) => (
                          <span key={period.termId}>
                            {period.name} : {period.average === null ? '—' : period.average.toFixed(2)}
                          </span>
                        ))}
                    </div>
                  </div>
                ) : null}

                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                      Appréciation générale
                    </p>
                    <p className="mt-1 min-h-[38px] rounded border border-slate-200 p-2 text-[11px] italic text-slate-600">
                      {report.teacherComment}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Décision</p>
                    <p className="mt-1 min-h-[38px] rounded border border-slate-200 p-2 text-[11px] font-semibold text-slate-700">
                      {report.decision}
                    </p>
                  </div>
                </div>

                <div className="mt-6 flex items-end justify-between text-[11px] text-slate-500">
                  <div>
                    {settings?.printFooter ? <p className="italic">{settings.printFooter}</p> : null}
                    <p className="mt-1 text-[10px] text-slate-400">Édité le {formatDate(new Date())}</p>
                  </div>
                  <div className="flex gap-10 text-center">
                    <div>
                      <p className="font-medium text-slate-600">Le professeur principal</p>
                      <p className="mt-6 border-t border-dashed border-slate-300 pt-1 text-[10px] text-slate-400">
                        Signature
                      </p>
                    </div>
                    <div>
                      <p className="font-medium text-slate-600">La direction</p>
                      <p className="mt-6 border-t border-dashed border-slate-300 pt-1 text-[10px] text-slate-400">
                        {settings?.director || 'Signature'}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
