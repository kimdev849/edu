import { useEffect, useMemo, useState } from 'react';
import { CalendarRange, CheckCircle2, ListChecks, Plus, Save, SlidersHorizontal, Trash2 } from 'lucide-react';
import type { Cycle, EvaluationType, Subject, Term } from '@/types';
import type { AcademicsOverview, GradingConfig } from '@/services/academics.service';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Input, Select } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Tabs } from '@/components/ui/Tabs';
import { Toggle } from '@/components/ui/Toggle';
import { EmptyState } from '@/components/ui/EmptyState';
import { useConfirm } from '@/hooks/useConfirm';
import { useToast } from '@/hooks/useToast';
import { academicsService } from '@/services/academics.service';
import { CYCLE_LABELS, PERIOD_KIND_LABELS } from '@/config/labels';
import { cycleLabel, findCurrentAcademicYear } from '@/utils/academic';
import { cn, formatDate } from '@/utils/format';

const CYCLES: Cycle[] = ['primaire', 'college', 'lycee'];

type SettingsTab = 'periods' | 'evaluations' | 'coefficients' | 'options';

const tabItems = [
  { key: 'periods', label: 'Périodes', icon: <CalendarRange size={14} /> },
  { key: 'evaluations', label: 'Évaluations', icon: <ListChecks size={14} /> },
  { key: 'coefficients', label: 'Coefficients & séries', icon: <SlidersHorizontal size={14} /> },
  { key: 'options', label: 'Calcul & appréciations', icon: <CheckCircle2 size={14} /> },
];

interface TermFormState {
  id: string | null;
  name: string;
  kind: Term['kind'];
  cycle: Cycle | '';
  month: string;
  startDate: string;
  endDate: string;
  weight: string;
  order: string;
}

const emptyTermForm = (): TermFormState => ({
  id: null,
  name: '',
  kind: 'trimestre',
  cycle: '',
  month: '',
  startDate: '',
  endDate: '',
  weight: '1',
  order: '',
});

export function GradingSettingsPage() {
  const toast = useToast();
  const confirm = useConfirm();
  const [overview, setOverview] = useState<AcademicsOverview | null>(null);
  const [config, setConfig] = useState<GradingConfig | null>(null);
  const [tab, setTab] = useState<SettingsTab>('periods');
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const [overviewData, configData] = await Promise.all([
      academicsService.overview(),
      academicsService.gradingConfig(),
    ]);
    setOverview(overviewData);
    setConfig(configData);
  };

  useEffect(() => {
    void load().catch((error) => {
      toast.error(error instanceof Error ? error.message : 'Chargement impossible.');
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const years = overview?.years ?? [];
  const levels = overview?.levels ?? [];
  const subjects = overview?.subjects ?? [];
  const series = config?.series ?? [];
  const terms = config?.periods ?? [];

  // -------------------------------------------------------------------------
  // Périodes
  // -------------------------------------------------------------------------
  const [yearId, setYearId] = useState('');
  const [termModal, setTermModal] = useState(false);
  const [termForm, setTermForm] = useState<TermFormState>(emptyTermForm());

  useEffect(() => {
    if (yearId || years.length === 0) return;
    setYearId(findCurrentAcademicYear(years)?.id ?? years[0].id);
  }, [years, yearId]);

  const yearTerms = useMemo(
    () =>
      terms
        .filter((term) => term.academicYearId === yearId)
        .sort((a, b) => a.order - b.order || a.startDate.localeCompare(b.startDate)),
    [terms, yearId],
  );

  const openTermModal = (term?: Term) => {
    if (term) {
      setTermForm({
        id: term.id,
        name: term.name,
        kind: term.kind ?? 'trimestre',
        cycle: term.cycle ?? '',
        month: term.month ?? '',
        startDate: term.startDate,
        endDate: term.endDate,
        weight: String(term.weight ?? 1),
        order: String(term.order),
      });
    } else {
      setTermForm({ ...emptyTermForm(), order: String(yearTerms.length + 1) });
    }
    setTermModal(true);
  };

  const submitTerm = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!termForm.name.trim() || !termForm.startDate || !termForm.endDate || !yearId) {
      toast.error('Renseignez le nom et les dates de la période.');
      return;
    }
    if (termForm.kind === 'mois' && !termForm.month) {
      toast.error('Choisissez le mois concerné.');
      return;
    }
    const payload: Partial<Term> = {
      name: termForm.name.trim(),
      academicYearId: yearId,
      startDate: termForm.startDate,
      endDate: termForm.endDate,
      kind: termForm.kind,
      cycle: termForm.cycle || null,
      weight: Number(termForm.weight) || 1,
      order: Number(termForm.order) || yearTerms.length + 1,
      ...(termForm.kind === 'mois' ? { month: termForm.month } : {}),
    };
    setBusy(true);
    try {
      if (termForm.id) await academicsService.updateTerm(termForm.id, payload);
      else await academicsService.createTerm(payload as Parameters<typeof academicsService.createTerm>[0]);
      toast.success(termForm.id ? 'Période mise à jour.' : 'Période ajoutée.');
      setTermModal(false);
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Enregistrement impossible.');
    } finally {
      setBusy(false);
    }
  };

  const createMonthly = async () => {
    if (!yearId) return;
    setBusy(true);
    try {
      const result = await academicsService.createMonthlyTerms(yearId);
      toast.success(
        result.created > 0
          ? `${result.created} mois du primaire ont été créés.`
          : 'Les mois du primaire existent déjà pour cette année.',
      );
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Création impossible.');
    } finally {
      setBusy(false);
    }
  };

  const toggleClosed = async (term: Term) => {
    if (term.closed) {
      const ok = await confirm({
        title: 'Réouvrir la période',
        message: `La période « ${term.name} » sera de nouveau modifiable. Les bulletins déjà archivés sont conservés.`,
        confirmLabel: 'Réouvrir',
      });
      if (!ok) return;
      try {
        await academicsService.reopenTerm(term.id);
        toast.success(`La période « ${term.name} » est réouverte.`);
        await load();
      } catch (error) {
        toast.error(error instanceof Error ? error.message : 'Réouverture impossible.');
      }
      return;
    }
    const ok = await confirm({
      title: 'Clôturer la période',
      message: `La période « ${term.name} » ne sera plus modifiable et un bulletin sera archivé pour chaque élève. Vous pourrez la réouvrir si nécessaire.`,
      confirmLabel: 'Clôturer',
    });
    if (!ok) return;
    try {
      const result = await academicsService.closeTerm(term.id);
      toast.success(`Période clôturée. ${result.snapshots} bulletin(s) archivé(s).`);
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Clôture impossible.');
    }
  };

  const removeTerm = async (term: Term) => {
    const ok = await confirm({
      title: 'Supprimer la période',
      message: `La période « ${term.name} » sera supprimée. Cette action est impossible si des notes y sont rattachées.`,
      confirmLabel: 'Supprimer',
      danger: true,
    });
    if (!ok) return;
    try {
      await academicsService.removeTerm(term.id);
      toast.success('Période supprimée.');
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Suppression impossible.');
    }
  };

  // -------------------------------------------------------------------------
  // Types d'évaluations
  // -------------------------------------------------------------------------
  const [evalForm, setEvalForm] = useState<{
    id: string | null;
    label: string;
    weight: string;
    cycles: Cycle[];
    active: boolean;
  }>({ id: null, label: '', weight: '1', cycles: ['college', 'lycee'], active: true });

  const resetEvalForm = () =>
    setEvalForm({ id: null, label: '', weight: '1', cycles: ['college', 'lycee'], active: true });

  const editEval = (type: EvaluationType) =>
    setEvalForm({ id: type.id, label: type.label, weight: String(type.weight), cycles: [...type.cycles], active: type.active });

  const submitEval = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!evalForm.label.trim()) {
      toast.error('Donnez un nom à ce type d’évaluation.');
      return;
    }
    if (evalForm.cycles.length === 0) {
      toast.error('Choisissez au moins un cycle concerné.');
      return;
    }
    if (!(Number(evalForm.weight) > 0)) {
      toast.error('La pondération doit être un nombre supérieur à 0.');
      return;
    }
    setBusy(true);
    try {
      const payload = {
        label: evalForm.label.trim(),
        weight: Number(evalForm.weight),
        cycles: evalForm.cycles,
        active: evalForm.active,
      };
      if (evalForm.id) await academicsService.updateEvaluationType(evalForm.id, payload);
      else await academicsService.createEvaluationType(payload);
      toast.success(evalForm.id ? 'Type d’évaluation mis à jour.' : 'Type d’évaluation ajouté.');
      resetEvalForm();
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Enregistrement impossible.');
    } finally {
      setBusy(false);
    }
  };

  const removeEval = async (type: EvaluationType) => {
    const ok = await confirm({
      title: 'Supprimer le type d’évaluation',
      message: `« ${type.label} » sera supprimé. Cette action est impossible si des notes utilisent déjà ce type.`,
      confirmLabel: 'Supprimer',
      danger: true,
    });
    if (!ok) return;
    try {
      await academicsService.removeEvaluationType(type.id);
      toast.success('Type d’évaluation supprimé.');
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Suppression impossible.');
    }
  };

  // -------------------------------------------------------------------------
  // Coefficients & séries
  // -------------------------------------------------------------------------
  const [subjectId, setSubjectId] = useState('');
  const [defaultCoefficient, setDefaultCoefficient] = useState('1');
  const [subjectLevelIds, setSubjectLevelIds] = useState<string[]>([]);
  const [overrides, setOverrides] = useState<Record<string, string>>({});
  const [serieName, setSerieName] = useState('');
  const [serieLevelIds, setSerieLevelIds] = useState<string[]>([]);

  const selectedSubject: Subject | undefined = subjects.find((subject) => subject.id === subjectId);

  useEffect(() => {
    if (subjectId && subjects.some((subject) => subject.id === subjectId)) return;
    setSubjectId(subjects[0]?.id ?? '');
  }, [subjects, subjectId]);

  useEffect(() => {
    if (!selectedSubject) return;
    setDefaultCoefficient(String(selectedSubject.coefficient ?? 1));
    setSubjectLevelIds([...(selectedSubject.levelIds ?? [])]);
    const next: Record<string, string> = {};
    (selectedSubject.coefficients ?? []).forEach((entry) => {
      next[`${entry.levelId}::${entry.serieId ?? ''}`] = String(entry.coefficient);
    });
    setOverrides(next);
  }, [selectedSubject]);

  const saveSubjectCoefficients = async () => {
    if (!selectedSubject) return;
    const base = Number(defaultCoefficient);
    if (!(base > 0)) {
      toast.error('Le coefficient par défaut doit être supérieur à 0.');
      return;
    }
    if (subjectLevelIds.length === 0) {
      toast.error('Sélectionnez au moins un niveau où la matière est enseignée.');
      return;
    }
    const coefficients: Array<{ levelId: string; serieId: string | null; coefficient: number }> = [];
    for (const level of levels) {
      if (!subjectLevelIds.includes(level.id)) continue;
      const levelValue = (overrides[`${level.id}::`] ?? '').trim();
      if (levelValue !== '') {
        const value = Number(levelValue);
        if (!(value > 0)) {
          toast.error(`Le coefficient de ${level.name} doit être supérieur à 0.`);
          return;
        }
        coefficients.push({ levelId: level.id, serieId: null, coefficient: value });
      }
      for (const serie of series) {
        if (!serie.levelIds.includes(level.id)) continue;
        const serieValue = (overrides[`${level.id}::${serie.id}`] ?? '').trim();
        if (serieValue !== '') {
          const value = Number(serieValue);
          if (!(value > 0)) {
            toast.error(`Le coefficient ${level.name} / série ${serie.name} doit être supérieur à 0.`);
            return;
          }
          coefficients.push({ levelId: level.id, serieId: serie.id, coefficient: value });
        }
      }
    }
    setBusy(true);
    try {
      await academicsService.updateSubject(selectedSubject.id, {
        coefficient: base,
        levelIds: subjectLevelIds,
        coefficients,
      });
      toast.success(`Les coefficients de ${selectedSubject.name} ont été enregistrés.`);
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Enregistrement impossible.');
    } finally {
      setBusy(false);
    }
  };

  const addSerie = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!serieName.trim()) {
      toast.error('Donnez un nom à la série (ex. A, C, D).');
      return;
    }
    if (serieLevelIds.length === 0) {
      toast.error('Choisissez au moins un niveau concerné par la série.');
      return;
    }
    setBusy(true);
    try {
      await academicsService.createSerie({ name: serieName.trim(), levelIds: serieLevelIds });
      toast.success(`Série ${serieName.trim()} ajoutée.`);
      setSerieName('');
      setSerieLevelIds([]);
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Enregistrement impossible.');
    } finally {
      setBusy(false);
    }
  };

  const removeSerie = async (id: string, name: string) => {
    const ok = await confirm({
      title: 'Supprimer la série',
      message: `La série « ${name} » sera supprimée. Cette action est impossible si des classes l’utilisent.`,
      confirmLabel: 'Supprimer',
      danger: true,
    });
    if (!ok) return;
    try {
      await academicsService.removeSerie(id);
      toast.success('Série supprimée.');
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Suppression impossible.');
    }
  };

  // -------------------------------------------------------------------------
  // Calcul & appréciations
  // -------------------------------------------------------------------------
  const [showRanking, setShowRanking] = useState(true);
  const [showClassAverage, setShowClassAverage] = useState(true);
  const [maxScore, setMaxScore] = useState('20');
  const [passThreshold, setPassThreshold] = useState('10');
  const [yearlyRule, setYearlyRule] = useState<'moyenne_des_periodes' | 'moyenne_generale'>('moyenne_des_periodes');
  const [bands, setBands] = useState<GradingConfig['settings']['appreciations']>([]);

  useEffect(() => {
    if (!config) return;
    setShowRanking(config.settings.showRanking);
    setShowClassAverage(config.settings.showClassAverage);
    setMaxScore(String(config.settings.maxScore));
    setPassThreshold(String(config.settings.passThreshold));
    setYearlyRule(config.settings.yearlyRule);
    setBands(config.settings.appreciations.map((band) => ({ ...band })));
  }, [config]);

  const saveOptions = async (event: React.FormEvent) => {
    event.preventDefault();
    const score = Number(maxScore);
    const threshold = Number(passThreshold);
    if (!(score > 0) || score > 100) {
      toast.error('Le barème doit être un nombre entre 1 et 100 (20 par exemple).');
      return;
    }
    if (!(threshold >= 0) || threshold > score) {
      toast.error(`Le seuil de réussite doit être compris entre 0 et ${score}.`);
      return;
    }
    if (bands.length === 0) {
      toast.error('Ajoutez au moins un palier d’appréciation.');
      return;
    }
    for (const band of bands) {
      if (!band.label.trim()) {
        toast.error('Chaque palier doit avoir un libellé.');
        return;
      }
      if (!(Number(band.min) >= 0) || Number(band.min) > score) {
        toast.error(`Le minimum du palier « ${band.label} » doit être compris entre 0 et ${score}.`);
        return;
      }
    }
    setBusy(true);
    try {
      await academicsService.updateGradingSettings({
        showRanking,
        showClassAverage,
        maxScore: score,
        passThreshold: threshold,
        yearlyRule,
        appreciations: bands.map((band) => ({
          ...band,
          min: Number(band.min),
          label: band.label.trim(),
        })),
      });
      toast.success('Les règles de calcul ont été enregistrées.');
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Enregistrement impossible.');
    } finally {
      setBusy(false);
    }
  };

  const updateBand = (index: number, patch: Partial<GradingConfig['settings']['appreciations'][number]>) => {
    setBands((current) => current.map((band, i) => (i === index ? { ...band, ...patch } : band)));
  };

  if (!overview || !config) {
    return (
      <>
        <PageHeader eyebrow="Configuration" title="Règles pédagogiques" subtitle="Chargement…" />
        <Card>
          <div className="space-y-3 p-6">
            <div className="h-32 animate-pulse rounded bg-slate-100" />
          </div>
        </Card>
      </>
    );
  }

  return (
    <>
      <PageHeader
        eyebrow="Configuration"
        title="Règles pédagogiques"
        subtitle="Périodes, types d’évaluations, coefficients, barème et appréciations. Chaque cycle garde ses propres règles."
      />

      <Tabs
        items={tabItems}
        value={tab}
        onChange={(key) => setTab(key as SettingsTab)}
        className="mb-5"
      />

      {tab === 'periods' ? (
        <div className="space-y-5">
          <Card>
            <CardBody>
              <div className="flex flex-wrap items-end justify-between gap-3">
                <label className="block min-w-[220px]">
                  <span className="mb-1.5 block text-xs font-medium text-slate-600">Année scolaire</span>
                  <select
                    value={yearId}
                    onChange={(event) => setYearId(event.target.value)}
                    className="h-10 w-full rounded-lg border border-line bg-white px-3 text-sm text-slate-700 focus:border-royal-400 focus:outline-none focus:ring-4 focus:ring-royal-100"
                  >
                    {years.map((year) => (
                      <option key={year.id} value={year.id}>
                        {year.name} {year.isActive ? '(active)' : ''}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" onClick={() => void createMonthly()} loading={busy}>
                    Créer les mois du primaire
                  </Button>
                  <Button icon={<Plus size={15} />} onClick={() => openTermModal()}>
                    Ajouter une période
                  </Button>
                </div>
              </div>
              <p className="mt-3 text-xs text-slate-500">
                Au primaire, une période est en général un mois (Septembre, Octobre…). Au collège et au lycée, ce sont
                les trimestres ou les semestres. Une période clôturée est protégée : les notes ne peuvent plus être
                modifiées avant sa réouverture.
              </p>
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title={`Périodes de l’année (${yearTerms.length})`}
              subtitle="Chaque période peut être un mois, un trimestre, un semestre ou une période personnalisée."
            />
            {yearTerms.length === 0 ? (
              <EmptyState
                title="Aucune période configurée"
                description="Ajoutez les trimestres, les semestres ou les mois du primaire."
                icon={<CalendarRange size={20} />}
              />
            ) : (
              <div className="divide-y divide-slate-100">
                {yearTerms.map((term) => (
                  <div key={term.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-medium text-slate-800">{term.name}</p>
                        <Badge tone="neutral">{PERIOD_KIND_LABELS[term.kind ?? 'trimestre'] ?? 'Période'}</Badge>
                        <Badge tone="neutral">{term.cycle ? cycleLabel(term.cycle) : 'Tous les cycles'}</Badge>
                        {term.closed ? <Badge tone="warning">Clôturée</Badge> : null}
                      </div>
                      <p className="mt-1 text-xs text-slate-400">
                        {formatDate(term.startDate)} → {formatDate(term.endDate)} · poids annuel {term.weight ?? 1}
                        {term.closed && term.closedBy ? ` · clôturée par ${term.closedBy}` : ''}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {!term.closed ? (
                        <Button variant="ghost" size="sm" onClick={() => openTermModal(term)}>
                          Modifier
                        </Button>
                      ) : null}
                      <Button
                        variant={term.closed ? 'outline' : 'ghost'}
                        size="sm"
                        onClick={() => void toggleClosed(term)}
                      >
                        {term.closed ? 'Réouvrir' : 'Clôturer'}
                      </Button>
                      {!term.closed ? (
                        <button
                          type="button"
                          onClick={() => void removeTerm(term)}
                          className="rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          aria-label={`Supprimer ${term.name}`}
                        >
                          <Trash2 size={15} />
                        </button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      ) : null}

      {tab === 'evaluations' ? (
        <div className="grid gap-5 lg:grid-cols-5">
          <Card className="lg:col-span-2">
            <CardHeader
              title={evalForm.id ? 'Modifier le type d’évaluation' : 'Ajouter un type d’évaluation'}
              subtitle="Interrogation, devoir, composition… avec sa pondération."
            />
            <CardBody>
              <form onSubmit={submitEval} className="space-y-4" noValidate>
                <Input
                  label="Nom du type"
                  required
                  value={evalForm.label}
                  onChange={(event) => setEvalForm((current) => ({ ...current, label: event.target.value }))}
                  placeholder="Interrogation"
                />
                <Input
                  label="Pondération"
                  type="number"
                  min={0.5}
                  step={0.5}
                  required
                  value={evalForm.weight}
                  onChange={(event) => setEvalForm((current) => ({ ...current, weight: event.target.value }))}
                  hint="Une composition pondérée ×2 compte deux fois plus qu’un devoir ×1 dans la moyenne de la matière."
                />
                <div>
                  <p className="mb-2 text-xs font-medium text-slate-600">Cycles concernés</p>
                  <div className="flex flex-wrap gap-1.5">
                    {CYCLES.map((cycle) => {
                      const selected = evalForm.cycles.includes(cycle);
                      return (
                        <button
                          key={cycle}
                          type="button"
                          onClick={() =>
                            setEvalForm((current) => ({
                              ...current,
                              cycles: current.cycles.includes(cycle)
                                ? current.cycles.filter((item) => item !== cycle)
                                : [...current.cycles, cycle],
                            }))
                          }
                          className={cn(
                            'rounded-full border px-3 py-1 text-[11px] font-medium transition',
                            selected
                              ? 'border-royal-500 bg-royal-50 text-royal-700'
                              : 'border-slate-200 text-slate-500 hover:border-slate-300',
                          )}
                        >
                          {CYCLE_LABELS[cycle]}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <Toggle
                  checked={evalForm.active}
                  onChange={(checked) => setEvalForm((current) => ({ ...current, active: checked }))}
                  label="Utilisé pour la saisie"
                  description="Désactivez-le pour le masquer sans perdre les notes déjà saisies."
                />
                <div className="flex justify-end gap-2">
                  {evalForm.id ? (
                    <Button type="button" variant="ghost" onClick={resetEvalForm}>
                      Annuler
                    </Button>
                  ) : null}
                  <Button type="submit" icon={<Save size={14} />} loading={busy}>
                    Enregistrer
                  </Button>
                </div>
              </form>
            </CardBody>
          </Card>

          <Card className="lg:col-span-3">
            <CardHeader
              title={`Types d’évaluations (${config.evaluationTypes.length})`}
              subtitle="Ils déterminent les colonnes du tableau de saisie et le poids de chaque note."
            />
            {config.evaluationTypes.length === 0 ? (
              <EmptyState title="Aucun type d’évaluation" description="Ajoutez au moins une composition." />
            ) : (
              <div className="divide-y divide-slate-100">
                {config.evaluationTypes.map((type) => (
                  <div key={type.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-medium text-slate-800">{type.label}</p>
                        <Badge tone="royal">Pondération ×{type.weight}</Badge>
                        {!type.active ? <Badge tone="neutral">Désactivé</Badge> : null}
                      </div>
                      <p className="mt-1 text-xs text-slate-400">
                        {type.cycles.map((cycle) => cycleLabel(cycle)).join(' · ')}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Button variant="ghost" size="sm" onClick={() => editEval(type)}>
                        Modifier
                      </Button>
                      <button
                        type="button"
                        onClick={() => void removeEval(type)}
                        className="rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        aria-label={`Supprimer ${type.label}`}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      ) : null}

      {tab === 'coefficients' ? (
        <div className="space-y-5">
          <Card>
            <CardHeader
              title="Coefficients des matières"
              subtitle="Coefficient par défaut, puis un coefficient différent par niveau et, au lycée, par série."
            />
            <CardBody>
              {subjects.length === 0 ? (
                <EmptyState title="Aucune matière" description="Créez d’abord les matières dans Structure académique." />
              ) : (
                <div className="space-y-5">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="block">
                      <span className="mb-1.5 block text-xs font-medium text-slate-600">Matière</span>
                      <select
                        value={subjectId}
                        onChange={(event) => setSubjectId(event.target.value)}
                        className="h-10 w-full rounded-lg border border-line bg-white px-3 text-sm text-slate-700 focus:border-royal-400 focus:outline-none focus:ring-4 focus:ring-royal-100"
                      >
                        {subjects.map((subject) => (
                          <option key={subject.id} value={subject.id}>
                            {subject.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <Input
                      label="Coefficient par défaut"
                      type="number"
                      min={0.5}
                      step={0.5}
                      value={defaultCoefficient}
                      onChange={(event) => setDefaultCoefficient(event.target.value)}
                      hint="Utilisé pour un niveau qui n’a pas de coefficient spécifique."
                    />
                  </div>

                  <div>
                    <p className="mb-2 text-xs font-medium text-slate-600">Niveaux où la matière est enseignée</p>
                    <div className="flex flex-wrap gap-1.5">
                      {levels.map((level) => {
                        const selected = subjectLevelIds.includes(level.id);
                        return (
                          <button
                            key={level.id}
                            type="button"
                            onClick={() =>
                              setSubjectLevelIds((current) =>
                                current.includes(level.id)
                                  ? current.filter((id) => id !== level.id)
                                  : [...current, level.id],
                              )
                            }
                            className={cn(
                              'rounded-full border px-2.5 py-1 text-[11px] font-medium transition',
                              selected
                                ? 'border-royal-500 bg-royal-50 text-royal-700'
                                : 'border-slate-200 text-slate-500 hover:border-slate-300',
                            )}
                          >
                            {level.name}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {selectedSubject ? (
                    <div>
                      <p className="mb-2 text-xs font-medium text-slate-600">
                        Coefficients par niveau et par série — laisser vide pour utiliser le coefficient par défaut
                      </p>
                      <div className="overflow-x-auto rounded-lg border border-line">
                        <table className="w-full min-w-[520px] border-collapse text-sm">
                          <thead>
                            <tr className="border-b border-slate-100 bg-slate-50/60 text-left text-2xs font-semibold uppercase tracking-[0.06em] text-muted">
                              <th className="px-3 py-2">Niveau / Série</th>
                              <th className="px-3 py-2">Matière</th>
                              <th className="px-3 py-2 text-center">Coefficient</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {levels
                              .filter((level) => subjectLevelIds.includes(level.id))
                              .map((level) => {
                                const levelSeries = series.filter((serie) => serie.levelIds.includes(level.id));
                                return (
                                  <FragmentRows key={level.id}>
                                    <tr>
                                      <td className="px-3 py-2 text-xs font-medium text-slate-700">{level.name}</td>
                                      <td className="px-3 py-2 text-xs text-slate-500">
                                        {selectedSubject.name}
                                      </td>
                                      <td className="px-3 py-2 text-center">
                                        <input
                                          type="number"
                                          min={0.5}
                                          step={0.5}
                                          value={overrides[`${level.id}::`] ?? ''}
                                          placeholder={defaultCoefficient || '1'}
                                          onChange={(event) =>
                                            setOverrides((current) => ({
                                              ...current,
                                              [`${level.id}::`]: event.target.value,
                                            }))
                                          }
                                          aria-label={`Coefficient ${selectedSubject.name} en ${level.name}`}
                                          className="h-9 w-24 rounded-md border border-slate-200 bg-white px-2 text-center text-sm text-slate-700 focus:border-royal-400 focus:outline-none focus:ring-2 focus:ring-royal-100"
                                        />
                                      </td>
                                    </tr>
                                    {levelSeries.map((serie) => (
                                      <tr key={`${level.id}-${serie.id}`} className="bg-slate-50/40">
                                        <td className="px-3 py-2 pl-6 text-xs text-slate-600">
                                          {level.name} · Série {serie.name}
                                        </td>
                                        <td className="px-3 py-2 text-xs text-slate-500">{selectedSubject.name}</td>
                                        <td className="px-3 py-2 text-center">
                                          <input
                                            type="number"
                                            min={0.5}
                                            step={0.5}
                                            value={overrides[`${level.id}::${serie.id}`] ?? ''}
                                            placeholder={overrides[`${level.id}::`] || defaultCoefficient || '1'}
                                            onChange={(event) =>
                                              setOverrides((current) => ({
                                                ...current,
                                                [`${level.id}::${serie.id}`]: event.target.value,
                                              }))
                                            }
                                            aria-label={`Coefficient ${selectedSubject.name} en ${level.name} série ${serie.name}`}
                                            className="h-9 w-24 rounded-md border border-slate-200 bg-white px-2 text-center text-sm text-slate-700 focus:border-royal-400 focus:outline-none focus:ring-2 focus:ring-royal-100"
                                          />
                                        </td>
                                      </tr>
                                    ))}
                                  </FragmentRows>
                                );
                              })}
                            {subjectLevelIds.length === 0 ? (
                              <tr>
                                <td colSpan={3} className="px-3 py-4 text-center text-xs text-slate-400">
                                  Sélectionnez au moins un niveau ci-dessus.
                                </td>
                              </tr>
                            ) : null}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ) : null}

                  <div className="flex justify-end">
                    <Button icon={<Save size={15} />} loading={busy} onClick={() => void saveSubjectCoefficients()}>
                      Enregistrer les coefficients de {selectedSubject?.name ?? 'la matière'}
                    </Button>
                  </div>
                </div>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title={`Séries (${series.length})`}
              subtitle="Utile au lycée : une matière peut avoir un coefficient différent en série A et en série C."
            />
            <CardBody>
              <form onSubmit={addSerie} className="mb-4 grid gap-3 rounded-lg border border-line bg-slate-50/40 p-3 sm:grid-cols-[1fr_2fr_auto] sm:items-end">
                <Input
                  label="Nom de la série"
                  value={serieName}
                  onChange={(event) => setSerieName(event.target.value)}
                  placeholder="C"
                />
                <div>
                  <p className="mb-1.5 text-[13px] font-medium text-slate-700">Niveaux concernés</p>
                  <div className="flex flex-wrap gap-1.5">
                    {levels.map((level) => {
                      const selected = serieLevelIds.includes(level.id);
                      return (
                        <button
                          key={level.id}
                          type="button"
                          onClick={() =>
                            setSerieLevelIds((current) =>
                              current.includes(level.id)
                                ? current.filter((id) => id !== level.id)
                                : [...current, level.id],
                            )
                          }
                          className={cn(
                            'rounded-full border px-2.5 py-1 text-[11px] font-medium transition',
                            selected
                              ? 'border-royal-500 bg-royal-50 text-royal-700'
                              : 'border-slate-200 bg-white text-slate-500 hover:border-slate-300',
                          )}
                        >
                          {level.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <Button type="submit" icon={<Plus size={15} />} loading={busy}>
                  Ajouter la série
                </Button>
              </form>
              {series.length === 0 ? (
                <p className="text-xs text-slate-400">Aucune série définie. Les classes peuvent fonctionner sans série.</p>
              ) : (
                <div className="divide-y divide-slate-100 rounded-lg border border-line">
                  {series.map((serie) => (
                    <div key={serie.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
                      <div>
                        <p className="text-sm font-medium text-slate-800">Série {serie.name}</p>
                        <p className="text-xs text-slate-400">
                          {serie.levelIds
                            .map((id) => levels.find((level) => level.id === id)?.name ?? '—')
                            .join(' · ') || 'Aucun niveau'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void removeSerie(serie.id, serie.name)}
                        className="rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        aria-label={`Supprimer la série ${serie.name}`}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </CardBody>
          </Card>
        </div>
      ) : null}

      {tab === 'options' ? (
        <form onSubmit={saveOptions} className="space-y-5" noValidate>
          <Card>
            <CardHeader
              title="Affichage et calcul"
              subtitle="Ces options s’appliquent aux bulletins et aux classements."
            />
            <CardBody className="space-y-5">
              <Toggle
                checked={showRanking}
                onChange={setShowRanking}
                label="Afficher le classement"
                description="Le rang des élèves apparaît sur les bulletins et dans la page Classements."
              />
              <Toggle
                checked={showClassAverage}
                onChange={setShowClassAverage}
                label="Afficher la moyenne de la classe"
                description="La moyenne du groupe est affichée sur le bulletin de chaque élève."
              />
              <div className="grid gap-3 sm:grid-cols-2">
                <Input
                  label="Barème des notes"
                  type="number"
                  min={1}
                  max={100}
                  value={maxScore}
                  onChange={(event) => setMaxScore(event.target.value)}
                  hint="20 dans la plupart des établissements."
                />
                <Input
                  label="Seuil de réussite"
                  type="number"
                  min={0}
                  step={0.5}
                  value={passThreshold}
                  onChange={(event) => setPassThreshold(event.target.value)}
                  hint="En dessous de ce seuil, la matière est considérée insuffisante."
                />
              </div>
              <label className="block">
                <span className="mb-1.5 block text-xs font-medium text-slate-600">Moyenne annuelle</span>
                <select
                  value={yearlyRule}
                  onChange={(event) => setYearlyRule(event.target.value as typeof yearlyRule)}
                  className="h-10 w-full rounded-lg border border-line bg-white px-3 text-sm text-slate-700 focus:border-royal-400 focus:outline-none focus:ring-4 focus:ring-royal-100"
                >
                  <option value="moyenne_des_periodes">Moyenne des périodes (chaque période compte selon son poids)</option>
                  <option value="moyenne_generale">Moyenne générale de toutes les notes de l’année</option>
                </select>
              </label>
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title="Appréciations et décisions"
              subtitle="Pour chaque tranche de moyenne : un libellé, un commentaire et une décision."
              action={
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  icon={<Plus size={14} />}
                  onClick={() =>
                    setBands((current) => [
                      ...current,
                      { id: `appr_${Date.now()}`, min: 0, label: '', comment: '', decision: '' },
                    ])
                  }
                >
                  Ajouter un palier
                </Button>
              }
            />
            <CardBody className="space-y-3">
              {bands.map((band, index) => (
                <div key={band.id || index} className="grid gap-2 rounded-lg border border-line p-3 sm:grid-cols-[80px_140px_1fr_160px_auto] sm:items-start">
                  <Input
                    label="À partir de"
                    type="number"
                    min={0}
                    step={0.5}
                    value={String(band.min)}
                    onChange={(event) => updateBand(index, { min: Number(event.target.value) })}
                  />
                  <Input
                    label="Mention"
                    value={band.label}
                    onChange={(event) => updateBand(index, { label: event.target.value })}
                    placeholder="Bien"
                  />
                  <Input
                    label="Commentaire"
                    value={band.comment}
                    onChange={(event) => updateBand(index, { comment: event.target.value })}
                    placeholder="Très bon travail d’ensemble."
                  />
                  <Input
                    label="Décision"
                    value={band.decision}
                    onChange={(event) => updateBand(index, { decision: event.target.value })}
                    placeholder="Admis(e)"
                  />
                  <button
                    type="button"
                    onClick={() => setBands((current) => current.filter((_, i) => i !== index))}
                    className="mt-6 rounded-md p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    aria-label={`Supprimer le palier ${band.label || index + 1}`}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              ))}
              {bands.length === 0 ? (
                <p className="text-xs text-slate-400">Ajoutez au moins un palier d’appréciation.</p>
              ) : null}
            </CardBody>
          </Card>

          <div className="flex justify-end">
            <Button type="submit" icon={<Save size={15} />} loading={busy}>
              Enregistrer les règles de calcul
            </Button>
          </div>
        </form>
      ) : null}

      <Modal
        open={termModal}
        onClose={() => setTermModal(false)}
        title={termForm.id ? 'Modifier la période' : 'Ajouter une période'}
        size="md"
        footer={
          <>
            <Button variant="ghost" onClick={() => setTermModal(false)}>
              Annuler
            </Button>
            <Button type="submit" form="term-config-form" loading={busy}>
              Enregistrer
            </Button>
          </>
        }
      >
        <form id="term-config-form" onSubmit={submitTerm} className="space-y-4" noValidate>
          <Input
            label="Nom de la période"
            required
            value={termForm.name}
            onChange={(event) => setTermForm((current) => ({ ...current, name: event.target.value }))}
            placeholder="Septembre, Trimestre 1, Semestre 1…"
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <Select
              label="Type de période"
              value={termForm.kind ?? 'trimestre'}
              onChange={(event) =>
                setTermForm((current) => ({ ...current, kind: event.target.value as Term['kind'] }))
              }
            >
              {Object.entries(PERIOD_KIND_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
            <Select
              label="Cycle concerné"
              value={termForm.cycle ?? ''}
              onChange={(event) =>
                setTermForm((current) => ({ ...current, cycle: event.target.value as Cycle | '' }))
              }
            >
              <option value="">Tous les cycles</option>
              {CYCLES.map((cycle) => (
                <option key={cycle} value={cycle}>
                  {CYCLE_LABELS[cycle]}
                </option>
              ))}
            </Select>
          </div>
          {termForm.kind === 'mois' ? (
            <Input
              label="Mois"
              type="month"
              required
              value={termForm.month}
              onChange={(event) => setTermForm((current) => ({ ...current, month: event.target.value }))}
            />
          ) : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Début"
              type="date"
              required
              value={termForm.startDate}
              onChange={(event) => setTermForm((current) => ({ ...current, startDate: event.target.value }))}
            />
            <Input
              label="Fin"
              type="date"
              required
              value={termForm.endDate}
              onChange={(event) => setTermForm((current) => ({ ...current, endDate: event.target.value }))}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Poids dans la moyenne annuelle"
              type="number"
              min={0.5}
              step={0.5}
              value={termForm.weight}
              onChange={(event) => setTermForm((current) => ({ ...current, weight: event.target.value }))}
              hint="1 par défaut ; les trimestres ont souvent le même poids."
            />
            <Input
              label="Ordre d’affichage"
              type="number"
              min={1}
              value={termForm.order}
              onChange={(event) => setTermForm((current) => ({ ...current, order: event.target.value }))}
            />
          </div>
        </form>
      </Modal>
    </>
  );
}

function FragmentRows({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
