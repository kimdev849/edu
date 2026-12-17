import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  FileArchive,
  History,
  Printer,
  RotateCcw,
  Users,
} from 'lucide-react';
import type {
  AcademicYear,
  Cycle,
  ReportCardData,
  ReportCardSnapshot,
  SchoolClass,
  SchoolIdentity,
  Term,
  Level,
} from '@/types';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, CardBody } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge, type BadgeTone } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/EmptyState';
import { Modal } from '@/components/ui/Modal';
import { SearchInput } from '@/components/ui/SearchInput';
import { Select, Textarea } from '@/components/ui/Input';
import { StatCard } from '@/components/ui/StatCard';
import { Avatar } from '@/components/ui/Avatar';
import { ReportCardSheet } from '@/components/report-cards/ReportCardSheet';
import { useAuth } from '@/hooks/useAuth';
import { useDataVersion } from '@/hooks/useDataVersion';
import { useToast } from '@/hooks/useToast';
import { academicsService } from '@/services/academics.service';
import { settingsService } from '@/services/settings.service';
import {
  cycleLabel,
  cycleOfClass,
  findCurrentAcademicYear,
  periodsForClass,
} from '@/utils/academic';
import {
  bulletinTitle,
  downloadReportCardsZip,
  openReportCardsPrint,
} from '@/utils/report-card-docs';
import { formatDate, normalize } from '@/utils/format';

type ReportStatus = 'incomplet' | 'pret' | 'genere' | 'valide';

const STATUS_META: Record<ReportStatus, { label: string; tone: BadgeTone }> = {
  incomplet: { label: 'Brouillon — notes incomplètes', tone: 'warning' },
  pret: { label: 'Brouillon', tone: 'info' },
  genere: { label: 'Brouillon (généré)', tone: 'royal' },
  valide: { label: 'Validé', tone: 'success' },
};

interface ReportRow {
  report: ReportCardData;
  active: ReportCardSnapshot | null;
  status: ReportStatus;
  missingSubjects: number;
  snapshots: ReportCardSnapshot[];
  exemptedSubjects: number;
}

function reasonLabel(reason: ReportCardSnapshot['reason']): string {
  if (reason === 'cloture') return 'Clôture de période';
  if (reason === 'generation') return 'Génération';
  return 'Validation';
}

export function ReportCardsPage() {
  const [searchParams] = useSearchParams();
  const { can } = useAuth();
  const toast = useToast();
  const version = useDataVersion();
  const canManage = can('academics.manage');

  const [settings, setSettings] = useState<SchoolIdentity | null>(null);
  const [years, setYears] = useState<AcademicYear[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [terms, setTerms] = useState<Term[]>([]);
  const [levels, setLevels] = useState<Level[]>([]);
  const [reports, setReports] = useState<ReportCardData[]>([]);
  const [snapshots, setSnapshots] = useState<ReportCardSnapshot[]>([]);

  const [selectedYearId, setSelectedYearId] = useState('');
  const [levelId, setLevelId] = useState('');
  const [classId, setClassId] = useState('');
  const [termId, setTermId] = useState('');
  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'' | ReportStatus>('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const [previewId, setPreviewId] = useState('');
  const [pendingStudent, setPendingStudent] = useState(() => searchParams.get('student') ?? '');
  const [viewSnapshotId, setViewSnapshotId] = useState('');

  const [bulkOpen, setBulkOpen] = useState(false);
  const [includeIncomplete, setIncludeIncomplete] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [validatingId, setValidatingId] = useState('');
  const [publishing, setPublishing] = useState(false);
  const [reopenTarget, setReopenTarget] = useState<ReportCardSnapshot | null>(null);
  const [reopenReason, setReopenReason] = useState('');
  const [reopening, setReopening] = useState(false);

  // -------------------------------------------------------------------------
  // Chargement du référentiel (années, classes, niveaux, périodes, identité)
  // -------------------------------------------------------------------------
  useEffect(() => {
    let active = true;
    academicsService
      .overview()
      .then((data) => {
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
        setSelectedYearId((current) => {
          if (current && data.years.some((year) => year.id === current)) return current;
          return activeYear?.id ?? data.years[0]?.id ?? '';
        });
        setReady(true);
      })
      .catch((error) => {
        toast.error(error instanceof Error ? error.message : 'Chargement du référentiel impossible.');
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version]);

  const yearClasses = useMemo(
    () =>
      classes
        .filter((item) => item.academicYearId === selectedYearId)
        .filter((item) => !levelId || item.levelId === levelId)
        .sort((a, b) => a.name.localeCompare(b.name)),
    [classes, selectedYearId, levelId],
  );

  const availableLevels = useMemo(
    () =>
      levels.filter((level) =>
        classes.some((item) => item.academicYearId === selectedYearId && item.levelId === level.id),
      ),
    [levels, classes, selectedYearId],
  );

  useEffect(() => {
    if (!ready) return;
    setClassId((current) => (yearClasses.some((item) => item.id === current) ? current : yearClasses[0]?.id ?? ''));
  }, [ready, yearClasses]);

  const selectedClass = classes.find((item) => item.id === classId);
  const cycle: Cycle = cycleOfClass(levels, selectedClass);
  const periods = useMemo(() => periodsForClass(terms, selectedClass, cycle), [terms, selectedClass, cycle]);
  const selectedTerm = terms.find((term) => term.id === termId);
  const selectedYear = years.find((year) => year.id === selectedYearId);
  const selectedLevel = levels.find((level) => level.id === selectedClass?.levelId);

  useEffect(() => {
    if (!ready) return;
    setTermId((current) => {
      if (periods.some((term) => term.id === current)) return current;
      const preferred = searchParams.get('term');
      if (preferred && periods.some((term) => term.id === preferred)) return preferred;
      return periods[0]?.id ?? '';
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, periods]);

  // Bulletins calculés (jamais stockés comme notes : calcul à la volée)
  useEffect(() => {
    if (!classId || !termId) {
      setReports([]);
      setLoading(false);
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
  }, [classId, termId, version, refreshKey]);

  // Instantanés (générés / validés / clôturés)
  useEffect(() => {
    if (!classId || !termId) {
      setSnapshots([]);
      return;
    }
    let active = true;
    academicsService
      .listSnapshots({ classId, termId })
      .then((list) => {
        if (active) setSnapshots(list);
      })
      .catch(() => {
        if (active) setSnapshots([]);
      });
    return () => {
      active = false;
    };
  }, [classId, termId, version, refreshKey]);

  // Réinitialise la sélection et l'aperçu quand la classe ou la période change
  useEffect(() => {
    setSelectedIds([]);
    setPreviewId('');
    setViewSnapshotId('');
  }, [classId, termId]);

  const rows = useMemo<ReportRow[]>(() => {
    return reports.map((report) => {
      const studentSnapshots = snapshots
        .filter((snapshot) => snapshot.studentId === report.student.id && snapshot.termId === report.term.id)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      const active =
        studentSnapshots.find((snapshot) => !snapshot.reopenedAt) ?? null;
      const missingSubjects =
        report.results.length === 0
          ? 1
          : report.results.filter((result) => !result.exempted && !result.hasGrades).length;
      let status: ReportStatus;
      if (active?.reason === 'validation') status = 'valide';
      else if (active && (active.reason === 'generation' || active.reason === 'cloture')) status = 'genere';
      else status = missingSubjects > 0 ? 'incomplet' : 'pret';
      return {
        report,
        active,
        status,
        missingSubjects,
        snapshots: studentSnapshots,
        exemptedSubjects: report.results.filter((result) => result.exempted).length,
      };
    });
  }, [reports, snapshots]);

  // Ouvre directement l'élève transmis par la fiche élève (?student=...)
  useEffect(() => {
    if (!pendingStudent || rows.length === 0) return;
    if (rows.some((row) => row.report.student.id === pendingStudent)) {
      setPreviewId(pendingStudent);
      setPendingStudent('');
    }
  }, [pendingStudent, rows]);

  const stats = useMemo(() => {
    let notesRecorded = 0;
    for (const row of rows) {
      for (const result of row.report.results) {
        notesRecorded += result.evaluations.filter((evaluation) => evaluation.score !== null).length;
      }
    }
    return {
      students: rows.length,
      notesRecorded,
      ready: rows.filter((row) => row.status === 'pret').length,
      incomplete: rows.filter((row) => row.status === 'incomplet').length,
      generated: rows.filter((row) => row.status === 'genere').length,
      validated: rows.filter((row) => row.status === 'valide').length,
      exempted: rows.filter((row) => row.exemptedSubjects > 0).length,
    };
  }, [rows]);

  const filteredRows = useMemo(() => {
    const needle = normalize(search.trim());
    return rows.filter((row) => {
      if (statusFilter && row.status !== statusFilter) return false;
      if (!needle) return true;
      const haystack = normalize(
        `${row.report.student.lastName} ${row.report.student.firstName} ${row.report.student.matricule}`,
      );
      return haystack.includes(needle);
    });
  }, [rows, search, statusFilter]);

  const previewIndex = rows.findIndex((row) => row.report.student.id === previewId);
  const previewRow = previewIndex >= 0 ? rows[previewIndex] : null;

  useEffect(() => {
    setViewSnapshotId('');
  }, [previewId]);

  const previewSnapshots = previewRow?.snapshots ?? [];
  const selectedSnapshot = viewSnapshotId
    ? previewSnapshots.find((snapshot) => snapshot.id === viewSnapshotId) ?? null
    : previewRow?.active ?? null;
  const displayedReport = selectedSnapshot ? selectedSnapshot.data : previewRow?.report ?? null;
  const latestReopened = previewRow?.snapshots.find((snapshot) => snapshot.reopenedAt) ?? null;

  const effectiveReport = (row: ReportRow): ReportCardData => (row.active ? row.active.data : row.report);
  const selectedRows = rows.filter((row) => selectedIds.includes(row.report.student.id));

  const refresh = () => setRefreshKey((key) => key + 1);

  // -------------------------------------------------------------------------
  // Actions métier
  // -------------------------------------------------------------------------
  const generate = async (studentIds: string[], bulk = false) => {
    if (!classId || !termId || studentIds.length === 0) return;
    setGenerating(true);
    try {
      const result = await academicsService.generateReportCards({ classId, termId, studentIds });
      if (result.created > 0) {
        toast.success(
          bulk
            ? `${result.created} bulletin(s) généré(s) pour la classe${result.skipped > 0 ? ` · ${result.skipped} déjà existant(s)` : ''}.`
            : 'Le bulletin a été généré. Vous pouvez le vérifier puis le valider.',
        );
      } else {
        toast.error('Aucun nouveau bulletin à générer : ils existent déjà ou aucun élève n’est éligible.');
      }
      setBulkOpen(false);
      refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Génération impossible.');
    } finally {
      setGenerating(false);
    }
  };

  const validateOne = async (studentId: string) => {
    if (!termId) return;
    setValidatingId(studentId);
    try {
      await academicsService.validateReportCard(studentId, termId);
      toast.success('Le bulletin a été validé et archivé. Il ne changera plus avec les notes.');
      refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Validation impossible.');
    } finally {
      setValidatingId('');
    }
  };

  const publishSnapshot = async (snapshotId: string) => {
    setPublishing(true);
    try {
      await academicsService.publishSnapshot(snapshotId);
      toast.success('Bulletin publié. Il est désormais figé et visible comme version publiée.');
      refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Publication impossible.');
    } finally {
      setPublishing(false);
    }
  };

  const confirmReopen = async () => {
    if (!reopenTarget) return;
    if (reopenReason.trim().length < 3) {
      toast.error('Indiquez le motif de la réouverture (3 caractères minimum).');
      return;
    }
    setReopening(true);
    try {
      await academicsService.reopenSnapshot(reopenTarget.id, reopenReason.trim());
      toast.success('Bulletin rouvert. L’ancien instantané reste conservé pour audit.');
      setReopenTarget(null);
      setReopenReason('');
      setViewSnapshotId('');
      refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Réouverture impossible.');
    } finally {
      setReopening(false);
    }
  };

  const bulkStudentIds = useMemo(() => {
    return rows
      .filter((row) => {
        if (row.active) return false;
        if (row.status === 'incomplet' && !includeIncomplete) return false;
        return row.status === 'pret' || row.status === 'incomplet';
      })
      .map((row) => row.report.student.id);
  }, [rows, includeIncomplete]);

  const openBulkModal = () => {
    setIncludeIncomplete(false);
    setBulkOpen(true);
  };

  const openPreview = (studentId: string) => {
    setPreviewId(studentId);
    setViewSnapshotId('');
  };

  const toggleSelected = (studentId: string) => {
    setSelectedIds((current) =>
      current.includes(studentId) ? current.filter((id) => id !== studentId) : [...current, studentId],
    );
  };

  const toggleAll = () => {
    const ids = filteredRows.map((row) => row.report.student.id);
    const allSelected = ids.length > 0 && ids.every((id) => selectedIds.includes(id));
    setSelectedIds(allSelected ? [] : ids);
  };

  const printReports = (list: ReportCardData[], label: string) => {
    if (list.length === 0) {
      toast.error('Aucun bulletin à imprimer.');
      return;
    }
    openReportCardsPrint(list, settings, label);
  };

  const className = selectedClass?.name ?? 'classe';
  const periodName = selectedTerm?.name ?? 'periode';

  return (
    <>
      {previewRow && displayedReport ? (
        <>
          <PageHeader
            eyebrow={`${selectedYear?.name ?? ''} · ${className} · ${periodName}`}
            title={`${displayedReport.student.lastName} ${displayedReport.student.firstName}`}
            subtitle={`${bulletinTitle(displayedReport)} · ${displayedReport.student.matricule} · ${previewIndex + 1} / ${rows.length}`}
            actions={
              <>
                <Button variant="outline" icon={<ArrowLeft size={15} />} onClick={() => setPreviewId('')}>
                  Retour à la classe
                </Button>
                <Button
                  variant="outline"
                  icon={<ChevronLeft size={15} />}
                  disabled={previewIndex <= 0}
                  onClick={() => setPreviewId(rows[previewIndex - 1]?.report.student.id ?? previewId)}
                >
                  Précédent
                </Button>
                <Button
                  variant="outline"
                  icon={<ChevronRight size={15} />}
                  disabled={previewIndex >= rows.length - 1}
                  onClick={() => setPreviewId(rows[previewIndex + 1]?.report.student.id ?? previewId)}
                >
                  Suivant
                </Button>
                <Button
                  icon={<Printer size={15} />}
                  onClick={() => printReports([displayedReport], `Bulletin ${displayedReport.student.lastName} ${displayedReport.student.firstName}`)}
                >
                  Imprimer / PDF
                </Button>
              </>
            }
          />

          <Card className="mb-4 print:hidden">
            <CardBody className="space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <Badge tone={STATUS_META[previewRow.status].tone}>{STATUS_META[previewRow.status].label}</Badge>
                {previewRow.active?.publishedAt ? <Badge tone="success">Publié</Badge> : null}
                <Badge tone="neutral">{cycleLabel(selectedClass ? cycleOfClass(levels, selectedClass) : 'college')}</Badge>
                {selectedClass && selectedLevel ? (
                  <Badge tone="neutral">
                    {selectedClass.name} · {selectedLevel.name}
                  </Badge>
                ) : null}
                {selectedTerm?.closed ? <Badge tone="warning">Période clôturée</Badge> : null}
                {previewRow.missingSubjects > 0 ? (
                  <span className="inline-flex items-center gap-1 text-amber-700">
                    <AlertTriangle size={13} /> {previewRow.missingSubjects} matière(s) sans note (affichées « Non évalué »)
                  </span>
                ) : null}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {previewSnapshots.length > 0 ? (
                  <label className="flex items-center gap-2 text-xs text-slate-600">
                    <History size={14} className="text-slate-400" />
                    <select
                      value={viewSnapshotId}
                      onChange={(event) => setViewSnapshotId(event.target.value)}
                      className="h-9 rounded-md border border-line bg-white px-2.5 text-xs text-slate-700 focus:border-royal-400 focus:outline-none focus:ring-2 focus:ring-royal-100"
                    >
                      <option value="">Aperçu actuel (dernier instantané actif)</option>
                      {previewSnapshots.map((snapshot) => (
                        <option key={snapshot.id} value={snapshot.id}>
                          {reasonLabel(snapshot.reason)} · {formatDate(snapshot.createdAt)} · {snapshot.createdBy}
                          {snapshot.reopenedAt ? ' · rouvert' : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
                {canManage && (!previewRow.active || previewRow.active.reason !== 'validation') ? (
                  <Button
                    variant="success"
                    size="sm"
                    icon={<CheckCircle2 size={14} />}
                    loading={validatingId === previewRow.report.student.id}
                    onClick={() => void validateOne(previewRow.report.student.id)}
                  >
                    Valider le bulletin
                  </Button>
                ) : null}
                {canManage && !previewRow.active && previewRow.status !== 'genere' && previewRow.status !== 'valide' ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={<Download size={14} />}
                    loading={generating}
                    onClick={() => void generate([previewRow.report.student.id])}
                  >
                    Générer le bulletin
                  </Button>
                ) : null}
                {canManage && previewRow.active?.reason === 'validation' && !previewRow.active.publishedAt ? (
                  <Button
                    variant="success"
                    size="sm"
                    icon={<CheckCircle2 size={14} />}
                    loading={publishing}
                    onClick={() => void publishSnapshot(previewRow.active!.id)}
                  >
                    Publier le bulletin
                  </Button>
                ) : null}
                {canManage && previewRow.active ? (
                  <Button
                    variant="outline"
                    size="sm"
                    icon={<RotateCcw size={14} />}
                    onClick={() => {
                      setReopenTarget(previewRow.active);
                      setReopenReason('');
                    }}
                  >
                    Rouvrir pour correction
                  </Button>
                ) : null}
                <Button
                  variant="ghost"
                  size="sm"
                  icon={<Printer size={14} />}
                  onClick={() => printReports([displayedReport], `Bulletin ${displayedReport.student.lastName} ${displayedReport.student.firstName}`)}
                >
                  Imprimer
                </Button>
              </div>
              {selectedSnapshot ? (
                <div className="flex flex-wrap items-center gap-2 rounded-lg border border-royal-200 bg-royal-50 px-3 py-2 text-xs text-royal-800">
                  <History size={14} />
                  <span>
                    Instantané « {reasonLabel(selectedSnapshot.reason)} » du {formatDate(selectedSnapshot.createdAt)} par{' '}
                    {selectedSnapshot.createdBy}. Les notes et coefficients affichés sont figés à cette date.
                  </span>
                  {selectedSnapshot.reopenedAt ? (
                    <Badge tone="warning">
                      Rouvert le {formatDate(selectedSnapshot.reopenedAt)} · {selectedSnapshot.reopenReason}
                    </Badge>
                  ) : null}
                </div>
              ) : latestReopened?.reopenedAt ? (
                <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                  <AlertTriangle size={14} />
                  Le bulletin a été rouvert le {formatDate(latestReopened.reopenedAt)} par {latestReopened.reopenedBy}.
                  Aperçu calculé avec les notes actuelles — validez pour créer un nouvel instantané.
                </div>
              ) : null}
            </CardBody>
          </Card>

          <div className="pb-4 print:p-0">
            <ReportCardSheet report={displayedReport} settings={settings} />
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 print:hidden">
            <Button variant="outline" icon={<ArrowLeft size={15} />} onClick={() => setPreviewId('')}>
              Retour à la classe
            </Button>
            <div className="flex gap-2">
              <Button
                variant="outline"
                icon={<ChevronLeft size={15} />}
                disabled={previewIndex <= 0}
                onClick={() => setPreviewId(rows[previewIndex - 1]?.report.student.id ?? previewId)}
              >
                Bulletin précédent
              </Button>
              <Button
                variant="outline"
                icon={<ChevronRight size={15} />}
                disabled={previewIndex >= rows.length - 1}
                onClick={() => setPreviewId(rows[previewIndex + 1]?.report.student.id ?? previewId)}
              >
                Bulletin suivant
              </Button>
            </div>
          </div>
        </>
      ) : (
        <>
          <PageHeader
            eyebrow="Évaluation"
            title="Bulletins scolaires"
            subtitle="Suivez l’état des bulletins de la classe, générez-les en un clic et imprimez-les au format A4."
            actions={
              <>
                {rows.length > 0 ? (
                  <Button
                    variant="secondary"
                    icon={<FileArchive size={15} />}
                    onClick={() =>
                      downloadReportCardsZip(
                        rows.map(effectiveReport),
                        settings,
                        `bulletins_${className}_${periodName}`,
                      )
                    }
                  >
                    ZIP de la classe
                  </Button>
                ) : null}
                {rows.length > 0 ? (
                  <Button
                    variant="outline"
                    icon={<Printer size={15} />}
                    onClick={() => printReports(rows.map(effectiveReport), `Bulletins ${className} — ${periodName}`)}
                  >
                    Imprimer tous
                  </Button>
                ) : null}
                {canManage ? (
                  <Button icon={<CheckCircle2 size={15} />} onClick={openBulkModal} disabled={rows.length === 0}>
                    Générer les bulletins de la classe
                  </Button>
                ) : null}
              </>
            }
          />

          <Card className="mb-4">
            <CardBody>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <Select
                  label="Année scolaire"
                  value={selectedYearId}
                  onChange={(event) => {
                    setSelectedYearId(event.target.value);
                    setLevelId('');
                  }}
                >
                  {years.length === 0 ? <option value="">Aucune année</option> : null}
                  {years.map((year) => (
                    <option key={year.id} value={year.id}>
                      {year.name}
                      {year.isActive ? ' (active)' : ''}
                    </option>
                  ))}
                </Select>
                <Select label="Niveau" value={levelId} onChange={(event) => setLevelId(event.target.value)}>
                  <option value="">Tous les niveaux</option>
                  {availableLevels.map((level) => (
                    <option key={level.id} value={level.id}>
                      {level.name} · {cycleLabel(level.cycle)}
                    </option>
                  ))}
                </Select>
                <Select
                  label="Classe"
                  value={classId}
                  onChange={(event) => setClassId(event.target.value)}
                  disabled={yearClasses.length === 0}
                >
                  {yearClasses.length === 0 ? <option value="">Aucune classe</option> : null}
                  {yearClasses.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </Select>
                <Select
                  label={cycle === 'primaire' ? 'Mois' : 'Période'}
                  value={termId}
                  onChange={(event) => setTermId(event.target.value)}
                  disabled={periods.length === 0}
                >
                  {periods.length === 0 ? <option value="">Aucune période</option> : null}
                  {periods.map((term) => (
                    <option key={term.id} value={term.id}>
                      {term.name}
                      {term.closed ? ' · clôturée' : ''}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                <Badge tone="royal">Année {selectedYear?.name ?? '—'}</Badge>
                <Badge tone="neutral">{selectedClass?.name ?? '—'}</Badge>
                <Badge tone="neutral">{cycleLabel(cycle)}</Badge>
                <Badge tone="neutral">{selectedTerm?.name ?? '—'}</Badge>
                {selectedTerm?.closed ? <Badge tone="warning">Période clôturée</Badge> : null}
                {rows.length > 0 ? (
                  <span>
                    {stats.validated} validé(s) · {stats.generated} généré(s) · {stats.ready} prêt(s) ·{' '}
                    {stats.incomplete} incomplet(s)
                  </span>
                ) : null}
              </div>
            </CardBody>
          </Card>

          {classId && termId && rows.length > 0 ? (
            <div className="mb-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <StatCard
                label="Élèves de la classe"
                value={String(stats.students)}
                hint={`${stats.notesRecorded} note(s) enregistrée(s)`}
                icon={<Users size={15} />}
                tone="royal"
              />
              <StatCard
                label="Prêts à générer"
                value={String(stats.ready)}
                hint="Notes complètes ou dispensées"
                icon={<CheckCircle2 size={15} />}
                tone="emerald"
              />
              <StatCard
                label="Notes incomplètes"
                value={String(stats.incomplete)}
                hint={`${stats.exempted} élève(s) avec dispense`}
                icon={<AlertTriangle size={15} />}
                tone="amber"
              />
              <StatCard
                label="Générés / validés"
                value={`${stats.generated + stats.validated}`}
                hint={`${stats.validated} validé(s) · ${stats.generated} généré(s)`}
                icon={<History size={15} />}
                tone="teal"
              />
            </div>
          ) : null}

          {loading ? (
            <Card>
              <div className="space-y-3 p-6">
                <div className="h-12 animate-pulse rounded bg-slate-100" />
                <div className="h-48 animate-pulse rounded bg-slate-100" />
              </div>
            </Card>
          ) : !classId || !termId ? (
            <Card>
              <EmptyState
                title="Sélectionnez une classe et une période"
                description="Choisissez une année scolaire, une classe puis une période pour afficher le suivi des bulletins."
                icon={<Users size={20} />}
              />
            </Card>
          ) : rows.length === 0 ? (
            <Card>
              <EmptyState
                title="Aucun élève actif dans cette classe"
                description="Les élèves actifs inscrits dans cette classe apparaîtront ici avec leur état de bulletin."
                icon={<Users size={20} />}
              />
            </Card>
          ) : (
            <Card>
              <CardBody className="p-0">
                <div className="flex flex-col gap-3 border-b border-line/80 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="grid flex-1 gap-2 sm:grid-cols-[minmax(220px,320px)_180px]">
                    <SearchInput
                      value={search}
                      onChange={setSearch}
                      placeholder="Rechercher un nom ou un matricule…"
                      ariaLabel="Rechercher un élève"
                    />
                    <Select
                      value={statusFilter}
                      onChange={(event) => setStatusFilter(event.target.value as '' | ReportStatus)}
                      aria-label="Filtrer par état de bulletin"
                    >
                      <option value="">Tous les états</option>
                      {(Object.keys(STATUS_META) as ReportStatus[]).map((status) => (
                        <option key={status} value={status}>
                          {STATUS_META[status].label}
                        </option>
                      ))}
                    </Select>
                  </div>
                  {selectedIds.length > 0 ? (
                    <div className="flex items-center gap-2">
                      <Badge tone="royal">{selectedIds.length} sélectionné(s)</Badge>
                      <Button
                        variant="secondary"
                        size="sm"
                        icon={<Printer size={14} />}
                        onClick={() =>
                          printReports(selectedRows.map(effectiveReport), `Bulletins sélectionnés — ${className}`)
                        }
                      >
                        Imprimer la sélection
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => setSelectedIds([])}>
                        Effacer
                      </Button>
                    </div>
                  ) : null}
                </div>

                <div className="table-scroll">
                  <table className="w-full min-w-[900px] text-left text-[13px]">
                    <thead className="border-b border-line bg-slate-50/80 text-2xs font-semibold uppercase tracking-[0.06em] text-slate-500">
                      <tr>
                        <th className="w-10 px-3 py-2.5">
                          <input
                            type="checkbox"
                            aria-label="Sélectionner tous les élèves affichés"
                            checked={
                              filteredRows.length > 0 &&
                              filteredRows.every((row) => selectedIds.includes(row.report.student.id))
                            }
                            onChange={toggleAll}
                            className="h-4 w-4 rounded border-line text-royal-600 focus:ring-royal-300"
                          />
                        </th>
                        <th className="px-3 py-2.5">Élève</th>
                        <th className="px-3 py-2.5 text-center">Moyenne</th>
                        <th className="px-3 py-2.5 text-center">Rang</th>
                        <th className="px-3 py-2.5">Mention</th>
                        <th className="px-3 py-2.5">État du bulletin</th>
                        <th className="px-3 py-2.5 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line/70">
                      {filteredRows.map((row) => {
                        const student = row.report.student;
                        const meta = STATUS_META[row.status];
                        const maxScore = row.report.settings.maxScore;
                        return (
                          <tr key={student.id} className="transition-colors hover:bg-slate-50/70">
                            <td className="px-3 py-2.5">
                              <input
                                type="checkbox"
                                aria-label={`Sélectionner ${student.lastName} ${student.firstName}`}
                                checked={selectedIds.includes(student.id)}
                                onChange={() => toggleSelected(student.id)}
                                className="h-4 w-4 rounded border-line text-royal-600 focus:ring-royal-300"
                              />
                            </td>
                            <td className="px-3 py-2.5">
                              <button
                                type="button"
                                onClick={() => openPreview(student.id)}
                                className="flex items-center gap-2.5 text-left"
                              >
                                <Avatar firstName={student.firstName} lastName={student.lastName} size="sm" />
                                <span>
                                  <span className="block font-medium text-navy-900">
                                    {student.lastName} {student.firstName}
                                  </span>
                                  <span className="block font-mono text-2xs text-slate-400">{student.matricule}</span>
                                </span>
                              </button>
                            </td>
                            <td className="px-3 py-2.5 text-center font-semibold text-navy-900">
                              {row.report.hasGrades ? `${row.report.average.toFixed(2)} / ${maxScore}` : 'Non évalué'}
                            </td>
                            <td className="px-3 py-2.5 text-center text-slate-600">
                              {row.report.rank > 0 ? `${row.report.rank}e / ${row.report.classSize}` : '—'}
                            </td>
                            <td className="px-3 py-2.5 text-slate-600">
                              {row.report.hasGrades ? row.report.mention : '—'}
                            </td>
                            <td className="px-3 py-2.5">
                              <Badge tone={meta.tone} dot>
                                {meta.label}
                              </Badge>
                              {row.status === 'incomplet' ? (
                                <p className="mt-1 text-2xs text-slate-400">
                                  {row.missingSubjects} matière(s) sans note
                                </p>
                              ) : null}
                            </td>
                            <td className="px-3 py-2.5">
                              <div className="flex items-center justify-end gap-1">
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  icon={<Eye size={13} />}
                                  onClick={() => openPreview(student.id)}
                                >
                                  Aperçu
                                </Button>
                                {canManage && !row.active && (row.status === 'pret' || row.status === 'incomplet') ? (
                                  <Button
                                    variant="secondary"
                                    size="sm"
                                    icon={<Download size={13} />}
                                    loading={generating}
                                    onClick={() => void generate([student.id])}
                                  >
                                    Générer
                                  </Button>
                                ) : null}
                                {canManage && row.active && row.active.reason !== 'validation' ? (
                                  <Button
                                    variant="success"
                                    size="sm"
                                    icon={<CheckCircle2 size={13} />}
                                    loading={validatingId === student.id}
                                    onClick={() => void validateOne(student.id)}
                                  >
                                    Valider
                                  </Button>
                                ) : null}
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  title="Imprimer / Enregistrer en PDF"
                                  aria-label={`Imprimer le bulletin de ${student.lastName} ${student.firstName}`}
                                  onClick={() =>
                                    printReports(
                                      [effectiveReport(row)],
                                      `Bulletin ${student.lastName} ${student.firstName}`,
                                    )
                                  }
                                >
                                  <Printer size={14} />
                                </Button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                      {filteredRows.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="px-3 py-10 text-center text-xs text-slate-500">
                            Aucun élève ne correspond aux filtres. Modifiez la recherche ou l’état sélectionné.
                          </td>
                        </tr>
                      ) : null}
                    </tbody>
                  </table>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line/80 px-4 py-3 text-[11px] text-slate-500">
                  <span>
                    {filteredRows.length} élève(s) affiché(s) sur {rows.length} · moyenne de la classe :{' '}
                    <strong className="text-slate-700">
                      {(() => {
                        const values = rows
                          .filter((row) => row.report.hasGrades)
                          .map((row) => row.report.average);
                        if (values.length === 0) return 'Non évaluée';
                        const average = values.reduce((sum, value) => sum + value, 0) / values.length;
                        return `${average.toFixed(2)} / ${rows[0]?.report.settings.maxScore ?? 20}`;
                      })()}
                    </strong>
                  </span>
                  <span>Les élèves sans note sont affichés « Non évalué », jamais 0.</span>
                </div>
              </CardBody>
            </Card>
          )}
        </>
      )}

      {/* Récapitulatif de génération groupée */}
      <Modal
        open={bulkOpen}
        onClose={() => setBulkOpen(false)}
        title="Générer les bulletins de la classe"
        description={`${selectedClass?.name ?? ''} · ${selectedTerm?.name ?? ''} · Année ${selectedYear?.name ?? ''}`}
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setBulkOpen(false)}>
              Annuler
            </Button>
            <Button
              icon={<CheckCircle2 size={15} />}
              loading={generating}
              disabled={bulkStudentIds.length === 0}
              onClick={() => void generate(bulkStudentIds, true)}
            >
              Générer {bulkStudentIds.length > 0 ? `${bulkStudentIds.length} bulletin(s)` : ''}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div className="rounded-lg border border-line bg-white p-3">
              <p className="text-2xs uppercase tracking-wide text-slate-400">Élèves de la classe</p>
              <p className="mt-1 text-xl font-semibold text-navy-900">{stats.students}</p>
            </div>
            <div className="rounded-lg border border-line bg-white p-3">
              <p className="text-2xs uppercase tracking-wide text-slate-400">Notes enregistrées</p>
              <p className="mt-1 text-xl font-semibold text-navy-900">{stats.notesRecorded}</p>
            </div>
            <div className="rounded-lg border border-line bg-white p-3">
              <p className="text-2xs uppercase tracking-wide text-slate-400">Bulletins prêts</p>
              <p className="mt-1 text-xl font-semibold text-emerald-700">{stats.ready}</p>
            </div>
            <div className="rounded-lg border border-line bg-white p-3">
              <p className="text-2xs uppercase tracking-wide text-slate-400">Notes manquantes</p>
              <p className="mt-1 text-xl font-semibold text-amber-700">{stats.incomplete}</p>
            </div>
            <div className="rounded-lg border border-line bg-white p-3">
              <p className="text-2xs uppercase tracking-wide text-slate-400">Élèves dispensés</p>
              <p className="mt-1 text-xl font-semibold text-navy-900">{stats.exempted}</p>
            </div>
            <div className="rounded-lg border border-line bg-white p-3">
              <p className="text-2xs uppercase tracking-wide text-slate-400">Déjà générés / validés</p>
              <p className="mt-1 text-xl font-semibold text-royal-700">{stats.generated + stats.validated}</p>
            </div>
          </div>

          <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            Les matières sans note ne sont jamais comptées comme zéro : elles apparaîtront « Non évalué » sur le
            bulletin. Les bulletins déjà générés ou validés ne sont pas recréés (rouvrez-les pour les corriger).
          </div>

          <label className="flex items-start gap-2.5 rounded-lg border border-line bg-slate-50/60 p-3 text-xs text-slate-700">
            <input
              type="checkbox"
              checked={includeIncomplete}
              onChange={(event) => setIncludeIncomplete(event.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-line text-royal-600 focus:ring-royal-300"
            />
            <span>
              Inclure aussi les élèves dont certaines notes sont manquantes ({stats.incomplete})
              <span className="mt-0.5 block text-2xs text-slate-500">
                Leurs matières sans note resteront « Non évalué ».
              </span>
            </span>
          </label>

          <p className="text-xs text-slate-500">
            {bulkStudentIds.length > 0
              ? `${bulkStudentIds.length} bulletin(s) seront générés et archivés. Vous pourrez ensuite les vérifier, les valider puis les imprimer.`
              : 'Aucun élève éligible avec les options sélectionnées. Activez l’option ci-dessus ou vérifiez les bulletins déjà générés.'}
          </p>
        </div>
      </Modal>

      {/* Réouverture tracée d'un bulletin */}
      <Modal
        open={Boolean(reopenTarget)}
        onClose={() => setReopenTarget(null)}
        title="Rouvrir le bulletin pour correction"
        description={
          reopenTarget
            ? `${reopenTarget.data.student.lastName} ${reopenTarget.data.student.firstName} · ${reopenTarget.data.term.name}`
            : undefined
        }
        footer={
          <>
            <Button variant="ghost" onClick={() => setReopenTarget(null)}>
              Annuler
            </Button>
            <Button
              variant="danger"
              icon={<RotateCcw size={14} />}
              loading={reopening}
              onClick={() => void confirmReopen()}
            >
              Rouvrir le bulletin
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-xs leading-relaxed text-slate-600">
            L’instantané actuel restera conservé pour l’audit avec sa date, son auteur et le motif ci-dessous. Vous
            pourrez corriger les notes puis générer et valider un nouveau bulletin.
          </p>
          <Textarea
            label="Motif de la réouverture"
            required
            rows={3}
            value={reopenReason}
            onChange={(event) => setReopenReason(event.target.value)}
            placeholder="Ex. : correction d’une note de mathématiques oubliée"
          />
        </div>
      </Modal>
    </>
  );
}
