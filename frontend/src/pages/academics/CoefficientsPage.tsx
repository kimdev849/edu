import { useEffect, useMemo, useState } from 'react';
import { Copy, Download, History, Save, Upload } from 'lucide-react';
import type { AcademicYear, CoefficientHistoryEntry, Level, SchoolClass, Serie, Subject } from '@/types';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Input, Select } from '@/components/ui/Input';
import { useToast } from '@/hooks/useToast';
import { useAuth } from '@/hooks/useAuth';
import { academicsService } from '@/services/academics.service';
import { CYCLE_LABELS } from '@/config/labels';
import { exportToExcel, readExcelFile } from '@/utils/excel';
import { cn, formatDateTime, normalize } from '@/utils/format';

function resolveCoefficient(
  subject: Subject,
  levelId: string,
  serieId: string | null,
  classId: string | null,
): number {
  const entries = subject.coefficients ?? [];
  if (classId) {
    const byClass = entries.find((entry) => entry.classId === classId);
    if (byClass && byClass.coefficient > 0) return byClass.coefficient;
  }
  if (serieId) {
    const bySerie = entries.find(
      (entry) => !entry.classId && entry.levelId === levelId && entry.serieId === serieId,
    );
    if (bySerie && bySerie.coefficient > 0) return bySerie.coefficient;
  }
  const byLevel = entries.find(
    (entry) => !entry.classId && entry.levelId === levelId && !entry.serieId,
  );
  if (byLevel && byLevel.coefficient > 0) return byLevel.coefficient;
  return subject.coefficient > 0 ? subject.coefficient : 1;
}

export function CoefficientsPage() {
  const toast = useToast();
  const { can } = useAuth();
  const canManage = can('academics.manage');
  const [years, setYears] = useState<AcademicYear[]>([]);
  const [levels, setLevels] = useState<Level[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [series, setSeries] = useState<Serie[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [history, setHistory] = useState<CoefficientHistoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [yearId, setYearId] = useState('');
  const [cycle, setCycle] = useState('');
  const [levelId, setLevelId] = useState('');
  const [serieId, setSerieId] = useState('');
  const [classId, setClassId] = useState('');
  const [values, setValues] = useState<Record<string, string>>({});
  const [reason, setReason] = useState('');
  const [copyTargetClassId, setCopyTargetClassId] = useState('');
  const [copyLevelId, setCopyLevelId] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const [overview, historyRows] = await Promise.all([
        academicsService.overview(),
        academicsService.coefficientHistory(),
      ]);
      setYears(overview.years);
      setLevels(overview.levels);
      setClasses(overview.classes);
      setSeries(overview.series ?? []);
      setSubjects(overview.subjects);
      setHistory(historyRows);
      setYearId((current) => current || overview.years.find((year) => year.isActive)?.id || overview.years[0]?.id || '');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Chargement impossible.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const yearClasses = useMemo(
    () => classes.filter((item) => !yearId || item.academicYearId === yearId),
    [classes, yearId],
  );

  const scopedLevels = useMemo(
    () => levels.filter((level) => !cycle || level.cycle === cycle),
    [levels, cycle],
  );

  const scopedClasses = useMemo(
    () =>
      yearClasses.filter(
        (item) =>
          (!levelId || item.levelId === levelId) &&
          (!serieId || item.serieId === serieId),
      ),
    [yearClasses, levelId, serieId],
  );

  const selectedClass = yearClasses.find((item) => item.id === classId) ?? null;
  const effectiveLevelId = selectedClass?.levelId ?? levelId;

  const applicableSubjects = useMemo(
    () =>
      subjects.filter(
        (subject) =>
          !effectiveLevelId ||
          subject.levelIds.includes(effectiveLevelId) ||
          (subject.coefficients ?? []).some((entry) => entry.classId === classId),
      ),
    [subjects, effectiveLevelId, classId],
  );

  useEffect(() => {
    if (classId && !scopedClasses.some((item) => item.id === classId)) {
      setClassId('');
    }
  }, [scopedClasses, classId]);

  useEffect(() => {
    const next: Record<string, string> = {};
    applicableSubjects.forEach((subject) => {
      const entry = (subject.coefficients ?? []).find((item) => item.classId === classId);
      if (entry) next[subject.id] = String(entry.coefficient);
    });
    setValues(next);
  }, [applicableSubjects, classId]);

  const save = async () => {
    if (!classId) {
      toast.error('Sélectionnez une classe.');
      return;
    }
    const entries = Object.entries(values).map(([subjectId, value]) => {
      const trimmed = value.trim();
      return { subjectId, coefficient: trimmed === '' ? null : Number(trimmed) };
    });
    const invalid = entries.find((entry) => entry.coefficient !== null && !(entry.coefficient > 0));
    if (invalid) {
      toast.error('Chaque coefficient renseigné doit être supérieur à 0.');
      return;
    }
    setBusy(true);
    try {
      const result = await academicsService.saveClassCoefficients(classId, entries, reason.trim() || undefined);
      toast.success(`Coefficients enregistrés pour ${selectedClass?.name ?? 'la classe'} (${result.updated} matière(s)).`);
      setReason('');
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Enregistrement impossible.');
    } finally {
      setBusy(false);
    }
  };

  const copyToClass = async () => {
    if (!classId || !copyTargetClassId || copyTargetClassId === classId) {
      toast.error('Choisissez une classe de destination différente.');
      return;
    }
    setBusy(true);
    try {
      const result = await academicsService.copyCoefficients({
        fromClassId: classId,
        toClassIds: [copyTargetClassId],
        reason: reason.trim() || undefined,
      });
      toast.success(`Coefficients copiés vers la classe (${result.subjectsUpdated} matière(s)).`);
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Copie impossible.');
    } finally {
      setBusy(false);
    }
  };

  const copyToLevel = async () => {
    if (!classId || !copyLevelId) {
      toast.error('Choisissez un niveau de destination.');
      return;
    }
    setBusy(true);
    try {
      const result = await academicsService.copyCoefficients({
        fromClassId: classId,
        toLevelId: copyLevelId,
        reason: reason.trim() || undefined,
      });
      toast.success(`Coefficients appliqués à ${result.toClassIds.length} classe(s) du niveau.`);
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Application impossible.');
    } finally {
      setBusy(false);
    }
  };

  const exportExcel = () => {
    if (!selectedClass) {
      toast.error('Sélectionnez une classe à exporter.');
      return;
    }
    const rows = applicableSubjects.map((subject) => ({
      Matiere: subject.name,
      Code: subject.code,
      'Coefficient general': subject.coefficient,
      'Coefficient niveau': resolveCoefficient(subject, selectedClass.levelId, selectedClass.serieId ?? null, null),
      'Coefficient classe': resolveCoefficient(subject, selectedClass.levelId, selectedClass.serieId ?? null, selectedClass.id),
    }));
    exportToExcel(rows, `coefficients-${selectedClass.name.toLowerCase().replace(/\s+/g, '-')}.xlsx`, 'Coefficients');
  };

  const importExcel = async (file: File | null) => {
    if (!file || !selectedClass) return;
    try {
      const rows = await readExcelFile(file);
      const entries: Array<{ subjectId: string; coefficient: number | null }> = [];
      rows.forEach((row) => {
        const key = normalize(row['matiere'] || row['matière'] || row['subject'] || row['code'] || '');
        const raw = row['coefficient'] ?? row['coefficient classe'] ?? row['coefficient_classe'] ?? '';
        const subject = subjects.find(
          (item) => normalize(item.name) === key || normalize(item.code) === key,
        );
        if (!subject) return;
        const trimmed = String(raw).trim().replace(',', '.');
        entries.push({ subjectId: subject.id, coefficient: trimmed === '' ? null : Number(trimmed) });
      });
      if (entries.length === 0) {
        toast.error('Aucune matière reconnue dans le fichier (colonnes attendues : Matiere, Coefficient).');
        return;
      }
      const next: Record<string, string> = {};
      entries.forEach((entry) => {
        next[entry.subjectId] = entry.coefficient === null ? '' : String(entry.coefficient);
      });
      setValues((current) => ({ ...current, ...next }));
      toast.success(`${entries.length} coefficient(s) importé(s) : vérifiez puis enregistrez.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Fichier illisible.');
    }
  };

  const className = (id?: string | null) => classes.find((item) => item.id === id)?.name ?? '—';

  return (
    <>
      <PageHeader
        eyebrow="Paramètres académiques"
        title="Gestion des coefficients"
        subtitle="Un coefficient général par matière, puis par niveau, par série et par classe. Priorité : classe > série et niveau > niveau > général."
      />

      <Card className="mb-5">
        <CardBody className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <Select label="Année scolaire" value={yearId} onChange={(event) => setYearId(event.target.value)}>
            {years.map((year) => (
              <option key={year.id} value={year.id}>
                {year.name} {year.isActive ? '(active)' : ''}
              </option>
            ))}
          </Select>
          <Select
            label="Cycle"
            value={cycle}
            onChange={(event) => {
              setCycle(event.target.value);
              setLevelId('');
              setSerieId('');
              setClassId('');
            }}
          >
            <option value="">Tous les cycles</option>
            {Object.entries(CYCLE_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
          <Select
            label="Niveau"
            value={levelId}
            onChange={(event) => {
              setLevelId(event.target.value);
              setSerieId('');
              setClassId('');
            }}
          >
            <option value="">Tous les niveaux</option>
            {scopedLevels.map((level) => (
              <option key={level.id} value={level.id}>
                {level.name}
              </option>
            ))}
          </Select>
          <Select label="Série" value={serieId} onChange={(event) => { setSerieId(event.target.value); setClassId(''); }}>
            <option value="">Toutes les séries</option>
            {series
              .filter((serie) => !levelId || serie.levelIds.includes(levelId))
              .map((serie) => (
                <option key={serie.id} value={serie.id}>
                  Série {serie.name}
                </option>
              ))}
          </Select>
          <Select label="Classe" value={classId} onChange={(event) => setClassId(event.target.value)}>
            <option value="">Sélectionner une classe…</option>
            {scopedClasses.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </Select>
        </CardBody>
      </Card>

      {!selectedClass ? (
        <Card>
          <CardBody className="py-10 text-center text-sm text-slate-500">
            {loading ? 'Chargement…' : 'Sélectionnez une classe pour définir ses coefficients.'}
          </CardBody>
        </Card>
      ) : (
        <div className="space-y-5">
          <Card>
            <CardHeader
              title={`Coefficients — ${selectedClass.name}`}
              subtitle="Laisser vide pour hériter du coefficient de série/niveau puis du coefficient général."
              action={
                <div className="flex flex-wrap gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50">
                    <Upload size={14} /> Importer Excel
                    <input
                      type="file"
                      accept=".xlsx,.xls"
                      className="hidden"
                      onChange={(event) => void importExcel(event.target.files?.[0] ?? null)}
                    />
                  </label>
                  <Button variant="outline" size="sm" icon={<Download size={14} />} onClick={exportExcel}>
                    Exporter Excel
                  </Button>
                </div>
              }
            />
            <CardBody className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
                <Input
                  label="Motif de la modification (historique)"
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  placeholder="Ex. Réforme des coefficients 2026"
                />
                {canManage ? (
                  <Button icon={<Save size={15} />} loading={busy} onClick={() => void save()} className="self-end">
                    Enregistrer les coefficients
                  </Button>
                ) : null}
              </div>
              <div className="overflow-x-auto rounded-lg border border-line">
                <table className="w-full min-w-[620px] border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-slate-100 bg-slate-50/70 text-left text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-500">
                      <th className="px-3 py-2">Matière</th>
                      <th className="px-3 py-2 text-center">Général</th>
                      <th className="px-3 py-2 text-center">Niveau / série</th>
                      <th className="px-3 py-2 text-center">Coefficient de la classe</th>
                      <th className="px-3 py-2 text-center">Appliqué</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {applicableSubjects.map((subject) => {
                      const inherited = resolveCoefficient(
                        subject,
                        selectedClass.levelId,
                        selectedClass.serieId ?? null,
                        null,
                      );
                      const override = values[subject.id] ?? '';
                      const applied =
                        override.trim() !== '' && Number(override) > 0
                          ? Number(override)
                          : inherited;
                      return (
                        <tr key={subject.id}>
                          <td className="px-3 py-2">
                            <p className="text-xs font-medium text-slate-800">{subject.name}</p>
                            <p className="text-[10px] text-slate-400">{subject.code}</p>
                          </td>
                          <td className="px-3 py-2 text-center text-xs text-slate-500">{subject.coefficient}</td>
                          <td className="px-3 py-2 text-center text-xs text-slate-500">{inherited}</td>
                          <td className="px-3 py-2 text-center">
                            <input
                              type="number"
                              min={0.5}
                              step={0.5}
                              disabled={!canManage}
                              value={override}
                              placeholder={`${inherited}`}
                              onChange={(event) =>
                                setValues((current) => ({ ...current, [subject.id]: event.target.value }))
                              }
                              aria-label={`Coefficient de ${subject.name} en ${selectedClass.name}`}
                              className="h-9 w-24 rounded-md border border-slate-200 bg-white px-2 text-center text-sm text-slate-700 focus:border-royal-400 focus:outline-none focus:ring-2 focus:ring-royal-100 disabled:bg-slate-50"
                            />
                          </td>
                          <td className="px-3 py-2 text-center">
                            <Badge tone={override.trim() !== '' ? 'royal' : 'neutral'}>{applied}</Badge>
                          </td>
                        </tr>
                      );
                    })}
                    {applicableSubjects.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-3 py-6 text-center text-xs text-slate-400">
                          Aucune matière applicable à ce niveau. Ajoutez les matières dans la structure académique.
                        </td>
                      </tr>
                    ) : null}
                  </tbody>
                </table>
              </div>
            </CardBody>
          </Card>

          {canManage ? (
            <div className="grid gap-5 lg:grid-cols-2">
              <Card>
                <CardHeader
                  title="Copier vers une autre classe"
                  subtitle="Les coefficients appliqués à cette classe sont copiés vers la classe choisie."
                />
                <CardBody className="flex flex-wrap items-end gap-3">
                  <div className="min-w-[200px] flex-1">
                    <Select
                      label="Classe de destination"
                      value={copyTargetClassId}
                      onChange={(event) => setCopyTargetClassId(event.target.value)}
                    >
                      <option value="">Sélectionner…</option>
                      {yearClasses
                        .filter((item) => item.id !== classId)
                        .map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.name}
                          </option>
                        ))}
                    </Select>
                  </div>
                  <Button variant="outline" icon={<Copy size={14} />} loading={busy} onClick={() => void copyToClass()}>
                    Copier
                  </Button>
                </CardBody>
              </Card>
              <Card>
                <CardHeader
                  title="Appliquer à tout un niveau"
                  subtitle="Applique les coefficients courants à toutes les classes du niveau sélectionné."
                />
                <CardBody className="flex flex-wrap items-end gap-3">
                  <div className="min-w-[200px] flex-1">
                    <Select label="Niveau de destination" value={copyLevelId} onChange={(event) => setCopyLevelId(event.target.value)}>
                      <option value="">Sélectionner…</option>
                      {levels.map((level) => (
                        <option key={level.id} value={level.id}>
                          {level.name}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <Button variant="outline" icon={<Copy size={14} />} loading={busy} onClick={() => void copyToLevel()}>
                    Appliquer au niveau
                  </Button>
                </CardBody>
              </Card>
            </div>
          ) : null}
        </div>
      )}

      <Card className="mt-5">
        <CardHeader
          title="Historique des coefficients"
          subtitle="Chaque modification est conservée ; les bulletins déjà validés gardent les coefficients figés lors de leur validation."
          action={<Badge tone="neutral"><History size={11} /> {history.length}</Badge>}
        />
        <CardBody className="p-0">
          <div className="max-h-96 divide-y divide-slate-100 overflow-y-auto">
            {history.length === 0 ? (
              <p className="px-4 py-6 text-center text-xs text-slate-400">Aucune modification enregistrée.</p>
            ) : (
              history.map((entry) => (
                <div key={entry.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-slate-800">
                      {entry.subjectName} <span className="font-normal text-slate-400">· {entry.reason}</span>
                    </p>
                    <p className={cn('text-[11px] text-slate-400')}>
                      {formatDateTime(entry.date)} — {entry.actor}
                      {' · '}général {entry.before.coefficient} → {entry.after.coefficient}
                      {entry.after.coefficients.length !== entry.before.coefficients.length
                        ? ` · ${entry.after.coefficients.length} coefficient(s) spécifique(s)`
                        : ''}
                    </p>
                    {entry.after.coefficients.some((item) => item.classId) ? (
                      <p className="text-[10px] text-slate-400">
                        Classes :{' '}
                        {entry.after.coefficients
                          .filter((item) => item.classId)
                          .map((item) => `${className(item.classId)} (${item.coefficient})`)
                          .join(', ')}
                      </p>
                    ) : null}
                  </div>
                </div>
              ))
            )}
          </div>
        </CardBody>
      </Card>
    </>
  );
}
