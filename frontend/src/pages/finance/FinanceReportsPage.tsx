import { useEffect, useMemo, useState } from 'react';
import { Banknote, Download, PiggyBank, Printer, Receipt, Wallet } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { AcademicYear, FeeCategory, Level, SchoolClass, Term } from '@/types';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Input';
import { StatCard } from '@/components/ui/StatCard';
import { Badge } from '@/components/ui/Badge';
import { DataTable } from '@/components/ui/DataTable';
import { useDataVersion } from '@/hooks/useDataVersion';
import { useToast } from '@/hooks/useToast';
import { academicsService } from '@/services/academics.service';
import {
  detailedReportsService,
  feeCategoriesService,
  financeOverviewService,
  type DetailedFinanceReport,
  type FinanceOverview,
} from '@/services/finance.service';
import { INVOICE_STATUS_LABELS, INVOICE_STATUS_TONES, PAYMENT_METHOD_LABELS } from '@/config/labels';
import { exportToExcel } from '@/utils/excel';
import { formatCompactCurrency, formatCurrency, formatDate, formatNumber } from '@/utils/format';

export function FinanceReportsPage() {
  const version = useDataVersion();
  const toast = useToast();
  const [years, setYears] = useState<AcademicYear[]>([]);
  const [terms, setTerms] = useState<Term[]>([]);
  const [levels, setLevels] = useState<Level[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [categories, setCategories] = useState<FeeCategory[]>([]);
  const [report, setReport] = useState<FinanceOverview | null>(null);
  const [detailed, setDetailed] = useState<DetailedFinanceReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState({
    academicYearId: '',
    termId: '',
    month: '',
    levelId: '',
    classId: '',
    categoryId: '',
  });

  useEffect(() => {
    let active = true;
    Promise.all([
      academicsService.listYears(),
      academicsService.overview(),
      feeCategoriesService.list(true),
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
          current.academicYearId || yearList.find((year) => year.isActive)?.id || yearList[0]?.id || '',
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
      .reports({
        academicYearId: filters.academicYearId || undefined,
        termId: filters.termId || undefined,
        month: filters.month || undefined,
        levelId: filters.levelId || undefined,
        classId: filters.classId || undefined,
        categoryId: filters.categoryId || undefined,
      })
      .then((data) => {
        if (active) setReport(data);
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

  useEffect(() => {
    let active = true;
    detailedReportsService
      .get({
        academicYearId: filters.academicYearId || undefined,
        levelId: filters.levelId || undefined,
        classId: filters.classId || undefined,
        categoryId: filters.categoryId || undefined,
      })
      .then((data) => {
        if (active) setDetailed(data);
      })
      .catch(() => {
        if (active) setDetailed(null);
      });
    return () => {
      active = false;
    };
  }, [filters.academicYearId, filters.levelId, filters.classId, filters.categoryId, version]);

  const periodLabel = useMemo(() => {
    if (report?.scope.month) {
      return new Date(`${report.scope.month}-01`).toLocaleDateString('fr-FR', {
        month: 'long',
        year: 'numeric',
      });
    }
    const term = terms.find((item) => item.id === filters.termId);
    return term ? term.name : report?.scope.academicYearName || 'Toutes les années';
  }, [report, terms, filters.termId]);

  const totals = report?.totals;

  return (
    <>
      <PageHeader
        title="Rapports financiers"
        subtitle="Synthèse de facturation, recouvrement et trésorerie sur une période et un périmètre donnés."
        actions={
          <>
            <Button variant="secondary" icon={<Printer size={15} />} onClick={() => window.print()}>
              Imprimer
            </Button>
            <Button
              variant="secondary"
              icon={<Download size={15} />}
              disabled={!report}
              onClick={() => {
                if (!report) return;
                const rows = [
                  { Indicateur: 'Facturé net', Valeur: report.totals.invoiced },
                  { Indicateur: 'Réductions', Valeur: report.totals.discounts },
                  { Indicateur: 'Encaissé', Valeur: report.totals.paid },
                  { Indicateur: 'Restant dû', Valeur: report.totals.outstanding },
                  { Indicateur: 'Dont échu', Valeur: report.totals.overdue },
                  { Indicateur: 'Taux de recouvrement (%)', Valeur: report.totals.recoveryRate },
                  { Indicateur: 'Dépenses', Valeur: report.totals.expenses },
                  { Indicateur: 'Solde', Valeur: report.totals.balance },
                  { Indicateur: 'Factures', Valeur: report.totals.invoiceCount },
                  { Indicateur: 'Élèves', Valeur: report.totals.studentCount },
                ];
                exportToExcel(rows, `rapport-financier-${filters.month || report.scope.academicYearId || 'global'}`, 'Synthèse');
              }}
            >
              Exporter
            </Button>
          </>
        }
      />

      <Card className="mb-4 print:hidden">
        <CardBody className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          <Select label="Année" value={filters.academicYearId} onChange={(event) => setFilters((f) => ({ ...f, academicYearId: event.target.value }))}>
            <option value="all">Toutes</option>
            {years.map((year) => (
              <option key={year.id} value={year.id}>
                {year.name}
              </option>
            ))}
          </Select>
          <Select label="Trimestre" value={filters.termId} onChange={(event) => setFilters((f) => ({ ...f, termId: event.target.value, month: '' }))}>
            <option value="">Toute l’année</option>
            {terms.map((term) => (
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
            <option value="">Tous</option>
            {levels.map((level) => (
              <option key={level.id} value={level.id}>
                {level.name}
              </option>
            ))}
          </Select>
          <Select label="Classe" value={filters.classId} onChange={(event) => setFilters((f) => ({ ...f, classId: event.target.value }))}>
            <option value="">Toutes</option>
            {classes
              .filter((schoolClass) => !filters.levelId || schoolClass.levelId === filters.levelId)
              .map((schoolClass) => (
                <option key={schoolClass.id} value={schoolClass.id}>
                  {schoolClass.name}
                </option>
              ))}
          </Select>
          <Select label="Catégorie" value={filters.categoryId} onChange={(event) => setFilters((f) => ({ ...f, categoryId: event.target.value }))}>
            <option value="">Toutes</option>
            {categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </Select>
        </CardBody>
      </Card>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-navy-900">Période : {periodLabel}</h2>
          <p className="text-2xs text-slate-500">
            Du {formatDate(report?.scope.from)} au {formatDate(report?.scope.to)}
          </p>
        </div>
        <Badge tone="royal">{report?.scope.academicYearName ?? '—'}</Badge>
      </div>

      <div className={`grid gap-4 sm:grid-cols-2 xl:grid-cols-4 ${loading ? 'opacity-60' : ''}`}>
        <StatCard label="Facturé net" value={formatCurrency(totals?.invoiced ?? 0)} icon={<Receipt size={15} />} hint={`${formatNumber(totals?.invoiceCount ?? 0)} facture(s)`} />
        <StatCard label="Encaissé" value={formatCurrency(totals?.paid ?? 0)} icon={<Banknote size={15} />} tone="emerald" hint={`${totals?.recoveryRate ?? 0} % du facturé`} />
        <StatCard label="Restant dû" value={formatCurrency(totals?.outstanding ?? 0)} icon={<PiggyBank size={15} />} tone="amber" hint={`Dont échu ${formatCurrency(totals?.overdue ?? 0)}`} />
        <StatCard label="Solde de trésorerie" value={formatCurrency(totals?.balance ?? 0)} icon={<Wallet size={15} />} tone="royal" hint={`Dépenses ${formatCurrency(totals?.expenses ?? 0)}`} />
      </div>

      <Card className="mt-4">
        <CardHeader title="Recettes et dépenses" subtitle="Mois de la période" />
        <CardBody className="h-72">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={report?.series ?? []} margin={{ top: 4, right: 8, left: -12, bottom: 0 }}>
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

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader title="Facturation par catégorie" />
          <CardBody className="p-0">
            <DataTable
              columns={[
                { key: 'name', header: 'Catégorie' },
                { key: 'invoiced', header: 'Facturé', align: 'right', render: (row) => formatCurrency(row.invoiced) },
                { key: 'paid', header: 'Encaissé', align: 'right', render: (row) => formatCurrency(row.paid) },
                { key: 'balance', header: 'Restant', align: 'right', render: (row) => formatCurrency(row.balance) },
              ]}
              data={report?.byCategory ?? []}
              rowKey={(row) => row.id}
              compact
              emptyTitle="Aucune donnée"
            />
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Facturation par classe" />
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
              data={report?.byClass ?? []}
              rowKey={(row) => row.id}
              compact
              emptyTitle="Aucune donnée"
            />
          </CardBody>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Card>
          <CardHeader title="Statuts des factures" />
          <CardBody className="p-0">
            <DataTable
              columns={[
                {
                  key: 'status',
                  header: 'Statut',
                  render: (row) => (
                    <Badge tone={INVOICE_STATUS_TONES[row.status]}>{INVOICE_STATUS_LABELS[row.status]}</Badge>
                  ),
                },
                { key: 'count', header: 'Nombre', align: 'right', render: (row) => formatNumber(row.count) },
                { key: 'balance', header: 'Solde', align: 'right', render: (row) => formatCurrency(row.balance) },
              ]}
              data={report?.statusSplit ?? []}
              rowKey={(row) => row.status}
              compact
              emptyTitle="Aucune facture"
            />
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Modes de paiement" />
          <CardBody className="p-0">
            <DataTable
              columns={[
                { key: 'name', header: 'Mode' },
                { key: 'value', header: 'Montant', align: 'right', render: (row) => formatCurrency(row.value) },
              ]}
              data={report?.byMethod ?? []}
              rowKey={(row) => row.name}
              compact
              emptyTitle="Aucun encaissement"
            />
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Dépenses par catégorie" />
          <CardBody className="p-0">
            <DataTable
              columns={[
                { key: 'name', header: 'Catégorie' },
                { key: 'value', header: 'Montant', align: 'right', render: (row) => formatCurrency(row.value) },
              ]}
              data={report?.expensesByCategory ?? []}
              rowKey={(row) => row.name}
              compact
              emptyTitle="Aucune dépense"
            />
          </CardBody>
        </Card>
      </div>

      <div className="mt-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-navy-900">Rapports détaillés</h2>
            <p className="text-2xs text-slate-500">
              Montants facturés distingués des montants réellement encaissés · échéances réglées, impayées et en retard.
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            icon={<Download size={14} />}
            disabled={!detailed}
            onClick={() => {
              if (!detailed) return;
              exportToExcel(
                detailed.byStudent.map((row) => ({
                  Élève: row.studentName,
                  Matricule: row.matricule,
                  Classe: row.className,
                  Facturé: row.invoiced,
                  Réductions: row.discounts,
                  Encaissé: row.paid,
                  Solde: row.balance,
                  'Dont en retard': row.overdue,
                })),
                'situation-financiere-eleves',
                'Élèves',
              );
              toast.success('Export Excel détaillé généré (une feuille par élève et situation).');
            }}
          >
            Exporter les situations (Excel)
          </Button>
        </div>

        <div className="grid gap-4 xl:grid-cols-2">
          <Card>
            <CardHeader
              title={`Situation par élève (${detailed?.byStudent.length ?? 0})`}
              subtitle="Facturé, réductions, encaissé, solde et retard par élève"
            />
            <CardBody className="p-0">
              <DataTable
                columns={[
                  {
                    key: 'student',
                    header: 'Élève',
                    render: (row) => (
                      <div>
                        <p className="text-xs font-medium text-slate-800">{row.studentName}</p>
                        <p className="text-[10px] text-slate-400">{row.matricule} · {row.className}</p>
                      </div>
                    ),
                  },
                  { key: 'invoiced', header: 'Facturé', align: 'right', render: (row) => formatCurrency(row.invoiced) },
                  { key: 'paid', header: 'Encaissé', align: 'right', render: (row) => formatCurrency(row.paid) },
                  { key: 'balance', header: 'Solde', align: 'right', render: (row) => formatCurrency(row.balance) },
                  {
                    key: 'overdue',
                    header: 'Retard',
                    align: 'right',
                    render: (row) =>
                      row.overdue > 0 ? <span className="text-xs font-semibold text-rose-600">{formatCurrency(row.overdue)}</span> : <span className="text-xs text-slate-400">—</span>,
                  },
                ]}
                data={detailed?.byStudent ?? []}
                rowKey={(row) => row.studentId}
                compact
                emptyTitle="Aucune situation"
              />
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title={`Situation des familles (${detailed?.families.length ?? 0})`}
              subtitle="Regroupement par responsable : soldes individuels non mélangés"
            />
            <CardBody className="p-0">
              <DataTable
                columns={[
                  {
                    key: 'family',
                    header: 'Responsable',
                    render: (row) => (
                      <div>
                        <p className="text-xs font-medium text-slate-800">{row.parentName}</p>
                        <p className="text-[10px] text-slate-400">
                          {row.children.length} enfant(s) · {row.parentPhone || '—'}
                        </p>
                      </div>
                    ),
                  },
                  { key: 'invoiced', header: 'Facturé', align: 'right', render: (row) => formatCurrency(row.totals.invoiced) },
                  { key: 'paid', header: 'Encaissé', align: 'right', render: (row) => formatCurrency(row.totals.paid) },
                  { key: 'balance', header: 'Solde', align: 'right', render: (row) => formatCurrency(row.totals.balance) },
                ]}
                data={detailed?.families ?? []}
                rowKey={(row) => row.key}
                compact
                emptyTitle="Aucune famille"
              />
            </CardBody>
          </Card>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <Card>
            <CardBody>
              <p className="text-2xs font-semibold uppercase tracking-wide text-slate-400">Échéances réglées</p>
              <p className="mt-1 text-lg font-semibold text-emerald-600">{detailed?.paidInstallments.length ?? 0}</p>
              <p className="text-[11px] text-slate-500">
                {formatCurrency((detailed?.paidInstallments ?? []).reduce((sum, item) => sum + item.amount, 0))}
              </p>
            </CardBody>
          </Card>
          <Card>
            <CardBody>
              <p className="text-2xs font-semibold uppercase tracking-wide text-slate-400">Échéances impayées</p>
              <p className="mt-1 text-lg font-semibold text-amber-600">{detailed?.unpaidInstallments.length ?? 0}</p>
              <p className="text-[11px] text-slate-500">
                {formatCurrency((detailed?.unpaidInstallments ?? []).reduce((sum, item) => sum + item.balance, 0))}
              </p>
            </CardBody>
          </Card>
          <Card>
            <CardBody>
              <p className="text-2xs font-semibold uppercase tracking-wide text-slate-400">Échéances en retard</p>
              <p className="mt-1 text-lg font-semibold text-rose-600">{detailed?.overdueInstallments.length ?? 0}</p>
              <p className="text-[11px] text-slate-500">
                {formatCurrency((detailed?.overdueInstallments ?? []).reduce((sum, item) => sum + item.balance, 0))}
              </p>
            </CardBody>
          </Card>
        </div>

        <Card>
          <CardHeader title="Recettes par mode de paiement" />
          <CardBody className="p-0">
            <DataTable
              columns={[
                { key: 'name', header: 'Mode' },
                { key: 'count', header: 'Nombre', align: 'right', render: (row) => formatNumber(row.count) },
                { key: 'amount', header: 'Montant encaissé', align: 'right', render: (row) => formatCurrency(row.amount) },
              ]}
              data={detailed?.byMethod ?? []}
              rowKey={(row) => row.name}
              compact
              emptyTitle="Aucun encaissement"
            />
          </CardBody>
        </Card>
      </div>

      <p className="mt-4 text-2xs text-slate-400">
        {Object.values(PAYMENT_METHOD_LABELS).length} modes de paiement suivis · devise FCFA ·
        rapport généré le {formatDate(new Date())}
      </p>
    </>
  );
}
