import type { ReportCardData, SchoolIdentity } from '@/types';
import { cycleLabel } from '@/utils/academic';
import { cn, formatDate } from '@/utils/format';

function appreciationFor(
  average: number | null,
  hasGrades: boolean,
  exempted: boolean,
  passThreshold: number,
): string {
  if (exempted) return 'Dispensé';
  if (!hasGrades || average === null) return 'Non évalué';
  if (average >= 16) return 'Très bien';
  if (average >= 14) return 'Bien';
  if (average >= 12) return 'Assez bien';
  if (average >= passThreshold) return 'Passable';
  return 'Insuffisant';
}

function bulletinTitle(report: ReportCardData): string {
  if (report.cycle === 'primaire') return 'Bulletin mensuel';
  if (report.term.kind === 'semestre') return 'Bulletin semestriel';
  if (report.term.kind === 'personnalise') return 'Bulletin de période';
  return 'Bulletin trimestriel';
}

function scoreText(score: number | null, maxScore: number): string {
  return score === null ? '—' : `${Number(score).toFixed(2)} / ${maxScore}`;
}

interface ReportCardSheetProps {
  report: ReportCardData;
  settings: SchoolIdentity | null;
  className?: string;
}

/** Bulletin imprimable : aperçu fidèle au document imprimé (A4). */
export function ReportCardSheet({ report, settings, className }: ReportCardSheetProps) {
  const reportSettings = report.settings ?? { showRanking: true, showClassAverage: true, maxScore: 20, passThreshold: 10 };
  const maxScore = reportSettings.maxScore;
  const evaluations =
    report.results[0]?.evaluations ??
    report.evaluationTypes.map((type) => ({ typeId: type.id, label: type.label, weight: type.weight, score: null }));
  const schoolName = settings?.name?.trim() ?? '';
  const logoText =
    settings?.shortName?.trim().slice(0, 2).toUpperCase() ||
    schoolName.slice(0, 2).toUpperCase() ||
    'EF';
  const weightedTotal = report.hasGrades
    ? report.results
        .filter((result) => result.hasGrades && result.weightedTotal !== null)
        .reduce((sum, result) => sum + (result.weightedTotal ?? 0), 0)
        .toFixed(2)
    : '—';

  return (
    <div className={cn('document-sheet rounded-lg bg-white shadow-card ring-1 ring-slate-200 print:ring-0', className)}>
      <div className="flex items-start justify-between gap-4 border-b-2 border-navy-900 pb-4">
        <div className="flex items-start gap-3">
          {settings?.showLogoOnDocuments !== false ? (
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg bg-navy-900 text-lg font-bold text-white">
              {logoText}
            </div>
          ) : null}
          <div>
            {schoolName ? (
              <h2 className="text-base font-bold uppercase tracking-wide text-navy-900">{schoolName}</h2>
            ) : null}
            {[settings?.address, settings?.city].filter(Boolean).length > 0 ? (
              <p className="text-[11px] text-slate-500">
                {[settings?.address, settings?.city].filter(Boolean).join(' · ')}
              </p>
            ) : null}
            {[settings?.phone ? `Tél. ${settings.phone}` : '', settings?.email].filter(Boolean).length > 0 ? (
              <p className="text-[11px] text-slate-500">
                {[settings?.phone ? `Tél. ${settings.phone}` : '', settings?.email].filter(Boolean).join(' · ')}
              </p>
            ) : null}
            {settings?.motto ? <p className="text-[11px] italic text-slate-400">{settings.motto}</p> : null}
          </div>
        </div>
        <div className="shrink-0 text-right">
          <p className="text-xs font-semibold uppercase tracking-wider text-royal-700">{bulletinTitle(report)}</p>
          <p className="text-[11px] text-slate-500">Année scolaire {report.year?.name ?? '—'}</p>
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
          <p className="text-[10px] uppercase tracking-wide text-slate-400">Effectif / Rang</p>
          <p className="text-slate-700">
            {report.classSize} élève(s)
            {reportSettings.showRanking && report.rank > 0 ? ` · ${report.rank}e` : ''}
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
            <th className="px-2 py-2 text-center font-medium">Moyenne / {maxScore}</th>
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
                    {result.exempted ? '—' : scoreText(own?.score ?? null, maxScore)}
                  </td>
                );
              })}
              <td
                className={cn(
                  'px-2 py-1.5 text-center font-semibold',
                  result.average === null
                    ? 'text-slate-400'
                    : result.average >= reportSettings.passThreshold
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
                {appreciationFor(result.average, result.hasGrades, result.exempted, reportSettings.passThreshold)}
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
            <td className="px-2 py-2 text-center">{report.hasGrades ? report.average.toFixed(2) : 'Non évalué'}</td>
            <td className="px-2 py-2 text-center">{weightedTotal}</td>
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
                    : `${result.average.toFixed(2)} / ${maxScore}`}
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
                <span>{appreciationFor(result.average, result.hasGrades, false, reportSettings.passThreshold)}</span>
              ) : null}
            </div>
          </div>
        ))}
      </div>

      <div className="mt-4 grid gap-3 grid-cols-2 sm:grid-cols-4">
        <div className="rounded-lg border border-slate-200 p-2.5 text-center">
          <p className="text-[10px] uppercase tracking-wide text-slate-400">Moyenne générale</p>
          <p className="mt-0.5 text-lg font-bold text-navy-900">
            {report.hasGrades ? `${report.average.toFixed(2)} / ${maxScore}` : 'Non évalué'}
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
              {report.classAverage === null ? 'Non évalué' : `${report.classAverage.toFixed(2)} / ${maxScore}`}
            </p>
          </div>
        ) : null}
        <div className="rounded-lg border border-slate-200 p-2.5 text-center">
          <p className="text-[10px] uppercase tracking-wide text-slate-400">Mention / Décision</p>
          <p className="mt-0.5 text-sm font-bold text-navy-900">
            {report.hasGrades ? `${report.mention} · ${report.decision}` : 'Non évalué'}
          </p>
        </div>
      </div>

      <div className="mt-3 grid gap-3 sm:grid-cols-4">
        <div className="rounded-lg border border-slate-200 p-2.5 text-center">
          <p className="text-[10px] uppercase tracking-wide text-slate-400">Total coefficients</p>
          <p className="mt-0.5 text-base font-bold text-navy-900">{report.totalCoefficients}</p>
        </div>
        <div className="rounded-lg border border-slate-200 p-2.5 text-center">
          <p className="text-[10px] uppercase tracking-wide text-slate-400">Présences</p>
          <p className="mt-0.5 text-base font-bold text-navy-900">
            {report.attendance.total > 0 ? report.attendance.present : '—'}
          </p>
        </div>
        <div className="rounded-lg border border-slate-200 p-2.5 text-center">
          <p className="text-[10px] uppercase tracking-wide text-slate-400">Absences / retards</p>
          <p className="mt-0.5 text-base font-bold text-navy-900">
            {report.attendance.total > 0
              ? `${report.attendance.absent} / ${report.attendance.late}`
              : 'Aucun appel'}
          </p>
        </div>
        <div className="rounded-lg border border-slate-200 p-2.5 text-center">
          <p className="text-[10px] uppercase tracking-wide text-slate-400">Taux de présence</p>
          <p className="mt-0.5 text-base font-bold text-navy-900">
            {report.attendance.total > 0 ? `${report.attendance.rate} %` : '—'}
          </p>
        </div>
      </div>

      {report.annual && report.annual.periods.length > 1 && report.annual.hasGrades ? (
        <div className="mt-3 rounded-lg border border-slate-200 p-2.5">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
            Moyenne annuelle ({report.year?.name ?? ''})
          </p>
          <p className="mt-0.5 text-base font-bold text-navy-900">
            {report.annual.average === null ? 'Non évalué' : `${report.annual.average.toFixed(2)} / ${maxScore}`}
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
          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Appréciation générale</p>
          <p className="mt-1 min-h-[38px] rounded border border-slate-200 p-2 text-[11px] italic text-slate-600">
            {report.teacherComment || '—'}
          </p>
        </div>
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
            Décision du conseil de classe
          </p>
          <p className="mt-1 min-h-[38px] rounded border border-slate-200 p-2 text-[11px] font-semibold text-slate-700">
            {report.hasGrades ? report.decision : 'Non évalué'}
          </p>
        </div>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Observation de l’enseignant</p>
          <div className="mt-1 min-h-[52px] rounded border border-slate-200 p-2" />
        </div>
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
            Cycle & professeur principal
          </p>
          <p className="mt-1 rounded border border-slate-200 p-2 text-[11px] text-slate-700">
            {cycleLabel(report.cycle)}
            {report.serie ? ` · Série ${report.serie.name}` : ''}
            <br />
            Professeur principal : <strong>{report.mainTeacher}</strong>
          </p>
        </div>
      </div>

      <div className="mt-6 flex items-end justify-between gap-6 text-[11px] text-slate-500">
        <div>
          {settings?.printFooter ? <p className="italic">{settings.printFooter}</p> : null}
          <p className="mt-1 text-[10px] text-slate-400">
            Édité le {formatDate(new Date())}
            {settings?.website ? ` · ${settings.website}` : ''}
          </p>
        </div>
        <div className="flex gap-10 text-center">
          <div>
            <p className="font-medium text-slate-600">Le professeur principal</p>
            <p className="mt-6 border-t border-dashed border-slate-300 pt-1 text-[10px] text-slate-400">
              {report.mainTeacher}
            </p>
          </div>
          <div>
            <p className="font-medium text-slate-600">La direction</p>
            <p className="mt-6 border-t border-dashed border-slate-300 pt-1 text-[10px] text-slate-400">
              {settings?.director || 'Signature et cachet'}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
