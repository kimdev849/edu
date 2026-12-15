import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  BadgePercent,
  Banknote,
  FileText,
  Landmark,
  PiggyBank,
  Plus,
  Receipt,
  RefreshCw,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { AcademicYear, FeeCategory, Level, SchoolClass, Term } from '@/types';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { StatCard } from '@/components/ui/StatCard';
import { Badge } from '@/components/ui/Badge';
import { Select } from '@/components/ui/Input';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { Modal } from '@/components/ui/Modal';
import { useAuth } from '@/hooks/useAuth';
import { useDataVersion } from '@/hooks/useDataVersion';
import { useToast } from '@/hooks/useToast';
import { academicsService } from '@/services/academics.service';
import {
  feeCategoriesService,
  feesService,
  financeOverviewService,
  type FinanceOverview,
  type PaymentRowModel,
} from '@/services/finance.service';
import { INVOICE_STATUS_LABELS, INVOICE_STATUS_TONES } from '@/config/labels';
import { formatCompactCurrency, formatCurrency, formatDate, formatDateTime, formatNumber } from '@/utils/format';
import { PaymentModal } from '@/modules/finance/PaymentModal';
import { InvoiceModal } from '@/modules/finance/InvoiceModal';

const COLORS = ['#244b3c', '#3f735f', '#6b9d86', '#c59b4a', '#9a6b3f', '#64748b'];

export function FinancePage() {
  const { can } = useAuth();
  const version = useDataVersion();
  const toast = useToast();
  const canManage = can('finance.manage');

  const [years, setYears] = useState<AcademicYear[]>([]);
  const [terms, setTerms] = useState<Term[]>([]);
  const [levels, setLevels] = useState<Level[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [categories, setCategories] = useState<FeeCategory[]>([]);
  const [overview, setOverview] = useState<FinanceOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState({
    academicYearId: '',
    termId: '',
    month: '',
    classId: '',
    levelId: '',
    categoryId: '',
  });
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [invoiceOpen, setInvoiceOpen] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [generateOpen, setGenerateOpen] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([
      academicsService.listYears(),
      academicsService.overview(),
      feeCategoriesService.list(),
    ]).then(([yearList, academic, categoryList]) => {
      if (!active) return;
      setYears(yearList);
      setTerms(academic.terms);
      setLevels(academic.levels);
      setClasses(academic.classes);
      setCategories(categoryList);
      setFilters((current) => ({
        ...current,
        academicYearId:
          current.academicYearId ||
          yearList.find((year) => year.isActive)?.id ||
          yearList[0]?.id ||
          '',
      }));
    });
    return () => {
      active = false;
    };
  }, [version]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    financeOverviewService
      .overview({
        academicYearId: filters.academicYearId || undefined,
        termId: filters.termId || undefined,
        month: filters.month || undefined,
        classId: filters.classId || undefined,
        levelId: filters.levelId || undefined,
        categoryId: filters.categoryId || undefined,
      })
      .then((data) => {
        if (active) setOverview(data);
      })
      .catch((error) => {
        if (active) toast.error(error instanceof Error ? error.message : 'Chargement impossible.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [filters, version]);

  const statusRows = useMemo(() => overview?.statusSplit ?? [], [overview]);

  const paymentColumns: Array<Column<PaymentRowModel>> = [
    {
      key: 'receipt',
      header: 'Reçu',
      render: (row) => <span className="font-medium text-navy-900">{row.receiptNumber}</span>,
    },
    { key: 'date', header: 'Date', render: (row) => formatDate(row.date) },
    { key: 'student', header: 'Élève', render: (row) => `${row.studentName} · ${row.className}` },
    { key: 'method', header: 'Mode', render: (row) => row.methodLabel },
    {
      key: 'amount',
      header: 'Montant',
      align: 'right',
      render: (row) => formatCurrency(row.amount),
    },
  ];

  const generateYearId = filters.academicYearId && filters.academicYearId !== 'all' ? filters.academicYearId : '';
  const generateYear = years.find((year) => year.id === generateYearId) ?? null;

  const handleGenerate = async () => {
    if (!generateYearId) {
      toast.error('Sélectionnez une année scolaire précise (pas « Toutes les années »).');
      return;
    }
    setGenerating(true);
    try {
      const result = await feesService.generateInvoices(generateYearId);
      toast.success(
        `${result.invoices} facture(s) générée(s) pour ${formatNumber(result.students)} élève(s). Les factures déjà existantes ne sont pas dupliquées.`,
      );
      setGenerateOpen(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Génération impossible.');
    } finally {
      setGenerating(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Tableau de bord financier"
        subtitle="Facturation, encaissements, recouvrement et trésorerie de l’établissement."
        actions={
          <>
            <Button variant="secondary" icon={<RefreshCw size={15} />} onClick={() => setGenerateOpen(true)} disabled={!canManage}>
              Générer la facturation
            </Button>
            <Button variant="secondary" icon={<FileText size={15} />} onClick={() => setInvoiceOpen(true)} disabled={!canManage}>
              Facture individuelle
            </Button>
            <Button icon={<Wallet size={15} />} onClick={() => setPaymentOpen(true)} disabled={!canManage}>
              Encaisser
            </Button>
          </>
        }
      />

      <Card className="mb-4">
        <CardBody className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          <Select label="Année" value={filters.academicYearId} onChange={(event) => setFilters((f) => ({ ...f, academicYearId: event.target.value }))}>
            <option value="all">Toutes les années</option>
            {years.map((year) => (
              <option key={year.id} value={year.id}>
                {year.name}
              </option>
            ))}
          </Select>
          <Select label="Trimestre" value={filters.termId} onChange={(event) => setFilters((f) => ({ ...f, termId: event.target.value, month: '' }))}>
            <option value="">Toute l’année</option>
            {terms
              .filter((term) => !filters.academicYearId || filters.academicYearId === 'all' || term.academicYearId === filters.academicYearId)
              .map((term) => (
                <option key={term.id} value={term.id}>
                  {term.name}
                </option>
              ))}
          </Select>
          <Select label="Mois" value={filters.month} onChange={(event) => setFilters((f) => ({ ...f, month: event.target.value, termId: '' }))}>
            <option value="">Tous les mois</option>
            {Array.from({ length: 12 }).map((_, index) => {
              const date = new Date();
              date.setMonth(date.getMonth() - index);
              const value = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
              return (
                <option key={value} value={value}>
                  {date.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })}
                </option>
              );
            })}
          </Select>
          <Select label="Niveau" value={filters.levelId} onChange={(event) => setFilters((f) => ({ ...f, levelId: event.target.value, classId: '' }))}>
            <option value="">Tous les niveaux</option>
            {levels.map((level) => (
              <option key={level.id} value={level.id}>
                {level.name}
              </option>
            ))}
          </Select>
          <Select label="Classe" value={filters.classId} onChange={(event) => setFilters((f) => ({ ...f, classId: event.target.value }))}>
            <option value="">Toutes les classes</option>
            {classes
              .filter((schoolClass) => !filters.levelId || schoolClass.levelId === filters.levelId)
              .map((schoolClass) => (
                <option key={schoolClass.id} value={schoolClass.id}>
                  {schoolClass.name}
                </option>
              ))}
          </Select>
          <Select label="Catégorie" value={filters.categoryId} onChange={(event) => setFilters((f) => ({ ...f, categoryId: event.target.value }))}>
            <option value="">Toutes les catégories</option>
            {categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </Select>
        </CardBody>
      </Card>

      <Card className="mb-4">
        <CardBody>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-sm font-semibold text-navy-900">Accès rapides</p>
              <p className="mt-0.5 text-[11px] text-slate-400">Les opérations financières du quotidien.</p>
            </div>
            <Badge tone="neutral">Gestion avancée disponible dans le menu</Badge>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            <button
              type="button"
              onClick={() => setPaymentOpen(true)}
              disabled={!canManage}
              className="flex items-center gap-2 rounded-xl border border-line/90 bg-white px-3 py-2.5 text-left transition hover:border-royal-200 hover:bg-royal-50/40 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
                <Banknote size={15} />
              </span>
              <span className="text-[11px] font-semibold leading-snug text-slate-700">Encaisser un paiement</span>
            </button>
            <button
              type="button"
              onClick={() => setInvoiceOpen(true)}
              disabled={!canManage}
              className="flex items-center gap-2 rounded-xl border border-line/90 bg-white px-3 py-2.5 text-left transition hover:border-royal-200 hover:bg-royal-50/40 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-royal-50 text-royal-700">
                <Plus size={15} />
              </span>
              <span className="text-[11px] font-semibold leading-snug text-slate-700">Créer une facture</span>
            </button>
            <Link to="/finance/facturation" className="flex items-center gap-2 rounded-xl border border-line/90 bg-white px-3 py-2.5 transition hover:border-royal-200 hover:bg-royal-50/40">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sky-50 text-sky-700">
                <Receipt size={15} />
              </span>
              <span className="text-[11px] font-semibold leading-snug text-slate-700">Consulter les factures</span>
            </Link>
            <Link to="/finance/dettes" className="flex items-center gap-2 rounded-xl border border-line/90 bg-white px-3 py-2.5 transition hover:border-royal-200 hover:bg-royal-50/40">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-700">
                <AlertTriangle size={15} />
              </span>
              <span className="text-[11px] font-semibold leading-snug text-slate-700">Voir les impayés</span>
            </Link>
            <Link to="/finance/depenses" className="flex items-center gap-2 rounded-xl border border-line/90 bg-white px-3 py-2.5 transition hover:border-royal-200 hover:bg-royal-50/40">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-rose-50 text-rose-700">
                <Landmark size={15} />
              </span>
              <span className="text-[11px] font-semibold leading-snug text-slate-700">Enregistrer une dépense</span>
            </Link>
            <Link to="/finance/recus" className="flex items-center gap-2 rounded-xl border border-line/90 bg-white px-3 py-2.5 transition hover:border-royal-200 hover:bg-royal-50/40">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-teal-700">
                <FileText size={15} />
              </span>
              <span className="text-[11px] font-semibold leading-snug text-slate-700">Consulter les reçus</span>
            </Link>
          </div>
        </CardBody>
      </Card>

      <div className={`grid gap-4 sm:grid-cols-2 xl:grid-cols-4 ${loading ? 'opacity-60' : ''}`}>
        <StatCard
          label="Total facturé"
          value={overview ? formatCurrency(overview.totals.invoiced) : '—'}
          hint={overview ? `${formatNumber(overview.totals.invoiceCount)} facture(s)` : undefined}
          icon={<Receipt size={15} />}
          tone="royal"
        />
        <StatCard
          label="Total encaissé"
          value={overview ? formatCurrency(overview.totals.paid) : '—'}
          hint={overview ? `Taux de recouvrement ${overview.totals.recoveryRate} %` : undefined}
          icon={<Banknote size={15} />}
          tone="emerald"
        />
        <StatCard
          label="Restant à recouvrer"
          value={overview ? formatCurrency(overview.totals.outstanding) : '—'}
          hint={overview ? `${formatNumber(overview.totals.studentCount)} élève(s) concerné(s)` : undefined}
          icon={<PiggyBank size={15} />}
          tone="amber"
        />
        <StatCard
          label="Retards"
          value={overview ? formatCurrency(overview.totals.overdue) : '—'}
          hint="Solde des échéances dépassées"
          icon={<AlertTriangle size={15} />}
          tone="rose"
        />
        <StatCard
          label="Réductions accordées"
          value={overview ? formatCurrency(overview.totals.discounts) : '—'}
          icon={<BadgePercent size={15} />}
          tone="violet"
        />
        <StatCard
          label="Recettes du jour"
          value={overview ? formatCurrency(overview.totals.todayIncome) : '—'}
          hint={overview ? `Mois : ${formatCurrency(overview.totals.monthIncome)}` : undefined}
          icon={<TrendingUp size={15} />}
          tone="teal"
        />
        <StatCard
          label="Dépenses"
          value={overview ? formatCurrency(overview.totals.expenses) : '—'}
          icon={<Landmark size={15} />}
          tone="rose"
        />
        <StatCard
          label="Solde financier"
          value={overview ? formatCurrency(overview.totals.balance) : '—'}
          hint="Encaissements − dépenses"
          icon={<Wallet size={15} />}
          tone="emerald"
        />
        <StatCard
          label="Factures en retard"
          value={formatNumber(
            overview?.statusSplit.find((row) => row.status === 'retard')?.count ?? 0,
          )}
          hint={formatCurrency(
            overview?.statusSplit.find((row) => row.status === 'retard')?.balance ?? 0,
          )}
          icon={<AlertTriangle size={15} />}
          tone="rose"
        />
        <StatCard
          label="Taux de recouvrement"
          value={overview ? `${overview.totals.recoveryRate} %` : '—'}
          hint="Encaissé / facturé"
          icon={<TrendingUp size={15} />}
          tone="teal"
        />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader
            title="Évolution des recettes et des dépenses"
            subtitle="12 derniers mois"
            action={<Badge tone="royal">{overview?.scope.academicYearName ?? '—'}</Badge>}
          />
          <CardBody className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={overview?.series ?? []} margin={{ top: 4, right: 8, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <YAxis tickFormatter={(value) => formatCompactCurrency(Number(value))} tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                <Tooltip formatter={(value) => formatCurrency(Number(value))} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="recettes" name="Recettes" fill="#244b3c" radius={[3, 3, 0, 0]} />
                <Bar dataKey="depenses" name="Dépenses" fill="#c59b4a" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Modes de paiement" subtitle="Encaissements de la période" />
          <CardBody className="h-72">
            {(overview?.byMethod.length ?? 0) === 0 ? (
              <p className="pt-16 text-center text-xs text-slate-500">Aucun encaissement sur la période.</p>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={overview?.byMethod ?? []}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={48}
                    outerRadius={78}
                    paddingAngle={2}
                  >
                    {(overview?.byMethod ?? []).map((entry, index) => (
                      <Cell key={entry.name} fill={COLORS[index % COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(value) => formatCurrency(Number(value))} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </CardBody>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader title="Recettes par catégorie" subtitle="Montants encaissés sur la période" />
          <CardBody className="h-64">
            {(overview?.byCategory ?? []).filter((row) => row.paid > 0).length === 0 ? (
              <p className="pt-16 text-center text-xs text-slate-500">Aucun encaissement sur la période.</p>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={(overview?.byCategory ?? [])
                      .filter((row) => row.paid > 0)
                      .map((row) => ({ name: row.name, value: row.paid }))}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={44}
                    outerRadius={74}
                    paddingAngle={2}
                  >
                    {(overview?.byCategory ?? [])
                      .filter((row) => row.paid > 0)
                      .map((row, index) => (
                        <Cell key={row.id} fill={COLORS[index % COLORS.length]} />
                      ))}
                  </Pie>
                  <Tooltip formatter={(value) => formatCurrency(Number(value))} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Dépenses par catégorie" subtitle="Sorties enregistrées sur la période" />
          <CardBody className="h-64">
            {(overview?.expensesByCategory ?? []).length === 0 ? (
              <p className="pt-16 text-center text-xs text-slate-500">Aucune dépense sur la période.</p>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={overview?.expensesByCategory ?? []}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={44}
                    outerRadius={74}
                    paddingAngle={2}
                  >
                    {(overview?.expensesByCategory ?? []).map((entry, index) => (
                      <Cell key={entry.name} fill={COLORS[(index + 2) % COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(value) => formatCurrency(Number(value))} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Répartition des impayés par classe" subtitle="Solde restant à recouvrer" />
          <CardBody className="h-64">
            {(overview?.byClass ?? []).filter((row) => row.balance > 0).length === 0 ? (
              <p className="pt-16 text-center text-xs text-slate-500">Aucun impayé sur la période.</p>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={(overview?.byClass ?? [])
                    .filter((row) => row.balance > 0)
                    .slice(0, 8)}
                  margin={{ top: 4, right: 8, left: -12, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <YAxis tickFormatter={(value) => formatCompactCurrency(Number(value))} tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                  <Tooltip formatter={(value) => formatCurrency(Number(value))} />
                  <Bar dataKey="balance" name="Impayés" fill="#c69b57" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardBody>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 2xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader title="État des factures" subtitle="Répartition par statut calculé" />
          <CardBody className="p-0">
            <DataTable
              columns={[
                {
                  key: 'status',
                  header: 'Statut',
                  render: (row) => (
                    <Badge tone={INVOICE_STATUS_TONES[row.status as keyof typeof INVOICE_STATUS_TONES] ?? 'neutral'}>
                      {INVOICE_STATUS_LABELS[row.status as keyof typeof INVOICE_STATUS_LABELS] ?? row.status}
                    </Badge>
                  ),
                },
                { key: 'count', header: 'Factures', align: 'right', render: (row) => formatNumber(row.count) },
                { key: 'amount', header: 'Montant', align: 'right', render: (row) => formatCurrency(row.amount) },
                { key: 'balance', header: 'Solde', align: 'right', render: (row) => formatCurrency(row.balance) },
              ]}
              data={statusRows}
              rowKey={(row) => row.status}
              compact
              emptyTitle="Aucune facture"
            />
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            title="Recouvrement par classe"
            subtitle="Taux encaissé / facturé"
            action={
              <Link to="/finance/dettes" className="inline-flex items-center gap-1 text-xs font-medium text-royal-700 hover:underline">
                Dettes <ArrowRight size={12} />
              </Link>
            }
          />
          <CardBody className="p-0">
            <DataTable
              columns={[
                { key: 'name', header: 'Classe' },
                { key: 'invoiced', header: 'Facturé', align: 'right', render: (row) => formatCurrency(row.invoiced) },
                { key: 'paid', header: 'Encaissé', align: 'right', render: (row) => formatCurrency(row.paid) },
                {
                  key: 'rate',
                  header: 'Taux',
                  align: 'right',
                  render: (row) => (
                    <Badge tone={row.rate >= 80 ? 'success' : row.rate >= 50 ? 'warning' : 'danger'}>{row.rate} %</Badge>
                  ),
                },
              ]}
              data={overview?.byClass.slice(0, 6) ?? []}
              rowKey={(row) => row.id}
              compact
              emptyTitle="Aucune classe facturée"
            />
          </CardBody>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 2xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card>
          <CardHeader
            title="Derniers encaissements"
            action={
              <Link to="/finance/paiements" className="inline-flex items-center gap-1 text-xs font-medium text-royal-700 hover:underline">
                Tous les paiements <ArrowRight size={12} />
              </Link>
            }
          />
          <CardBody className="p-0">
            <DataTable
              columns={paymentColumns}
              data={overview?.recentPayments ?? []}
              rowKey={(row) => row.id}
              compact
              emptyTitle="Aucun paiement"
              emptyDescription="Les encaissements apparaîtront ici."
            />
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Journal financier" subtitle="Dernières opérations tracées" />
          <CardBody className="space-y-3">
            {(overview?.recentActivities.length ?? 0) === 0 ? (
              <p className="text-xs text-slate-500">Aucune opération enregistrée.</p>
            ) : (
              overview?.recentActivities.map((activity) => (
                <div key={activity.id} className="flex gap-2.5 border-b border-line/70 pb-2.5 last:border-0 last:pb-0">
                  <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded bg-slate-100 text-slate-500">
                    <Plus size={12} />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-navy-900">{activity.title}</p>
                    <p className="mt-0.5 text-2xs leading-relaxed text-slate-500">{activity.description}</p>
                    <p className="mt-0.5 text-2xs text-slate-400">
                      {formatDateTime(activity.date)} · {activity.actor}
                    </p>
                  </div>
                </div>
              ))
            )}
          </CardBody>
        </Card>
      </div>

      <div className="mt-4 grid gap-4">
        <Card>
          <CardHeader title="Facturation par catégorie" />
          <CardBody className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={overview?.byCategory ?? []} margin={{ top: 4, right: 12, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} interval={0} angle={-12} textAnchor="end" height={46} />
                <YAxis tickFormatter={(value) => formatCompactCurrency(Number(value))} tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                <Tooltip formatter={(value) => formatCurrency(Number(value))} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Line type="monotone" dataKey="invoiced" name="Facturé" stroke="#244b3c" strokeWidth={2} dot={{ r: 2 }} />
                <Line type="monotone" dataKey="paid" name="Encaissé" stroke="#3f735f" strokeWidth={2} dot={{ r: 2 }} />
              </LineChart>
            </ResponsiveContainer>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Derniers reçus" subtitle="Chaque paiement conserve son reçu" />
          <CardBody className="p-0">
            <DataTable
              columns={[
                { key: 'receipt', header: 'N° reçu', render: (row) => row.receiptNumber },
                { key: 'student', header: 'Élève', render: (row) => row.studentName },
                { key: 'date', header: 'Date', render: (row) => formatDate(row.date) },
                { key: 'amount', header: 'Montant', align: 'right', render: (row) => formatCurrency(row.amount) },
              ]}
              data={overview?.recentPayments ?? []}
              rowKey={(row) => `receipt-${row.id}`}
              compact
              emptyTitle="Aucun reçu"
            />
          </CardBody>
        </Card>
      </div>

      <Modal
        open={generateOpen}
        onClose={() => setGenerateOpen(false)}
        title="Générer la facturation de l’année"
        description={generateYear ? `Année scolaire ${generateYear.name}` : 'Sélectionnez une année scolaire précise dans les filtres.'}
        footer={
          <>
            <Button variant="ghost" onClick={() => setGenerateOpen(false)}>
              Annuler
            </Button>
            <Button
              icon={<RefreshCw size={15} />}
              loading={generating}
              disabled={!generateYearId}
              onClick={() => void handleGenerate()}
            >
              Générer la facturation
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-lg border border-line bg-white p-3">
              <p className="text-2xs uppercase tracking-wide text-slate-400">Élèves facturables</p>
              <p className="mt-1 text-xl font-semibold text-navy-900">{formatNumber(overview?.totals.studentCount ?? 0)}</p>
            </div>
            <div className="rounded-lg border border-line bg-white p-3">
              <p className="text-2xs uppercase tracking-wide text-slate-400">Factures existantes</p>
              <p className="mt-1 text-xl font-semibold text-navy-900">{formatNumber(overview?.totals.invoiceCount ?? 0)}</p>
            </div>
          </div>
          <div className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-800">
            La génération crée les factures manquantes à partir des tarifs définis pour l’année. Les factures déjà
            générées ne sont jamais dupliquées.
          </div>
        </div>
      </Modal>
      <PaymentModal open={paymentOpen} onClose={() => setPaymentOpen(false)} onSaved={() => undefined} />
      <InvoiceModal open={invoiceOpen} onClose={() => setInvoiceOpen(false)} onSaved={() => undefined} academicYearId={filters.academicYearId === 'all' ? undefined : filters.academicYearId} />
    </>
  );
}
