import { useEffect, useMemo, useState } from 'react';
import { Ban, CalendarClock, CalendarPlus, Eye, Plus } from 'lucide-react';
import type { AcademicYear, InstallmentStatus, SchoolClass, Student } from '@/types';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, CardBody } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Input, Select } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { SearchInput } from '@/components/ui/SearchInput';
import { StatCard } from '@/components/ui/StatCard';
import { Tabs } from '@/components/ui/Tabs';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { useAuth } from '@/hooks/useAuth';
import { useDataVersion } from '@/hooks/useDataVersion';
import { useToast } from '@/hooks/useToast';
import { academicsService } from '@/services/academics.service';
import { studentsService } from '@/services/students.service';
import {
  installmentsService,
  type InstallmentPlanRow,
  type InstallmentRowModel,
} from '@/services/finance.service';
import { INVOICE_STATUS_LABELS, INVOICE_STATUS_TONES } from '@/config/labels';
import { formatCurrency, formatDate, formatNumber, todayIso } from '@/utils/format';
import { InstallmentModal } from '@/modules/finance/InstallmentModal';
import { CancelReasonModal } from '@/modules/finance/CancelReasonModal';

const STATUS_LABELS: Record<InstallmentStatus, string> = {
  a_venir: 'À venir',
  partielle: 'Partiellement payée',
  payee: 'Payée',
  retard: 'En retard',
  reportee: 'Reportée',
  annulee: 'Annulée',
};

const STATUS_TONES: Record<InstallmentStatus, 'neutral' | 'warning' | 'success' | 'danger' | 'info'> = {
  a_venir: 'neutral',
  partielle: 'warning',
  payee: 'success',
  retard: 'danger',
  reportee: 'info',
  annulee: 'neutral',
};

export function InstallmentsPage() {
  const { can } = useAuth();
  const version = useDataVersion();
  const toast = useToast();
  const canManage = can('finance.manage');

  const [tab, setTab] = useState<'rows' | 'plans'>('rows');
  const [years, setYears] = useState<AcademicYear[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [plans, setPlans] = useState<InstallmentPlanRow[]>([]);
  const [rows, setRows] = useState<InstallmentRowModel[]>([]);
  const [loading, setLoading] = useState(true);
  const [yearId, setYearId] = useState('');
  const [planStatus, setPlanStatus] = useState('');
  const [rowStatus, setRowStatus] = useState('');
  const [studentFilter, setStudentFilter] = useState('');
  const [classFilter, setClassFilter] = useState('');
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [detail, setDetail] = useState<InstallmentPlanRow | null>(null);
  const [cancelling, setCancelling] = useState<InstallmentPlanRow | null>(null);
  const [deferring, setDeferring] = useState<InstallmentRowModel | null>(null);
  const [deferDate, setDeferDate] = useState(todayIso());
  const [deferReason, setDeferReason] = useState('');
  const [deferBusy, setDeferBusy] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    Promise.all([academicsService.listYears(), studentsService.list(), academicsService.listClasses()]).then(
      ([yearList, studentList, classList]) => {
        if (!active) return;
        setYears(yearList);
        setStudents(studentList);
        setClasses(classList);
        setYearId((current) => current || yearList.find((year) => year.isActive)?.id || yearList[0]?.id || '');
      },
    );
    return () => {
      active = false;
    };
  }, [version]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    const yearParam = yearId || undefined;
    Promise.all([
      installmentsService.list({
        academicYearId: yearParam,
        status: planStatus || undefined,
      }),
      installmentsService.list({
        academicYearId: yearParam,
        status: rowStatus || undefined,
        classId: classFilter || undefined,
        studentId: studentFilter || undefined,
        search: search || undefined,
      }),
    ])
      .then(([planData, rowData]) => {
        if (!active) return;
        setPlans(planData.plans);
        setRows(rowData.rows ?? []);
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
  }, [yearId, planStatus, rowStatus, classFilter, studentFilter, search, version, reloadKey, toast]);

  const filteredPlans = useMemo(
    () =>
      plans.filter((plan) =>
        search ? `${plan.studentName} ${plan.label} ${plan.createdBy}`.toLowerCase().includes(search.toLowerCase()) : true,
      ),
    [plans, search],
  );

  const totals = useMemo(() => {
    const active = filteredPlans.filter((plan) => plan.status === 'actif');
    return {
      count: active.length,
      amount: active.reduce((sum, plan) => sum + plan.totalAmount, 0),
      paid: active.reduce((sum, plan) => sum + plan.paid, 0),
      balance: active.reduce((sum, plan) => sum + plan.balance, 0),
    };
  }, [filteredPlans]);

  const rowTotals = useMemo(
    () =>
      rows.reduce(
        (acc, row) => ({
          expected: acc.expected + row.amount,
          paid: acc.paid + row.paid,
          balance: acc.balance + row.balance,
          overdue: acc.overdue + (row.status === 'retard' ? row.balance : 0),
        }),
        { expected: 0, paid: 0, balance: 0, overdue: 0 },
      ),
    [rows],
  );

  const openDefer = (row: InstallmentRowModel) => {
    setDeferring(row);
    setDeferDate(todayIso());
    setDeferReason('');
  };

  const submitDefer = async () => {
    if (!deferring) return;
    if (!deferReason.trim()) {
      toast.error('Le motif du report est obligatoire.');
      return;
    }
    if (!deferDate) {
      toast.error('La nouvelle date est obligatoire.');
      return;
    }
    setDeferBusy(true);
    try {
      await installmentsService.defer(deferring.id, { dueDate: deferDate, reason: deferReason.trim() });
      toast.success('Échéance reportée : le motif et l’ancienne date sont conservés dans l’historique.');
      setDeferring(null);
      setReloadKey((key) => key + 1);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Report impossible.');
    } finally {
      setDeferBusy(false);
    }
  };

  const planColumns: Array<Column<InstallmentPlanRow>> = [
    {
      key: 'student',
      header: 'Élève',
      render: (plan) => <span className="font-medium text-navy-900">{plan.studentName}</span>,
    },
    {
      key: 'label',
      header: 'Échéancier',
      render: (plan) => (
        <div>
          <p className="text-[13px] text-slate-700">{plan.label}</p>
          <p className="text-2xs text-slate-500">
            {formatNumber(plan.installments.length)} tranche(s) · créé le {formatDate(plan.createdAt)}
            {plan.previousPlanId ? ' · révision d’un plan précédent' : ''}
          </p>
        </div>
      ),
    },
    { key: 'total', header: 'Total', align: 'right', render: (plan) => formatCurrency(plan.totalAmount) },
    { key: 'paid', header: 'Payé', align: 'right', render: (plan) => formatCurrency(plan.paid) },
    {
      key: 'balance',
      header: 'Solde',
      align: 'right',
      render: (plan) => (
        <span className={plan.balance > 0 ? 'font-semibold text-rose-700' : 'text-slate-500'}>
          {formatCurrency(plan.balance)}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Statut',
      render: (plan) => (
        <Badge
          tone={
            plan.status === 'actif'
              ? 'success'
              : plan.status === 'annule'
                ? 'danger'
                : plan.status === 'remplace'
                  ? 'warning'
                  : 'neutral'
          }
        >
          {plan.status === 'actif' ? 'Actif' : plan.status === 'annule' ? 'Annulé' : plan.status === 'remplace' ? 'Remplacé' : 'Terminé'}
        </Badge>
      ),
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (plan) => (
        <div className="flex justify-end gap-1">
          <Button variant="ghost" size="icon" title="Voir les tranches" onClick={() => setDetail(plan)}>
            <Eye size={14} />
          </Button>
          {canManage && plan.status === 'actif' ? (
            <Button variant="ghost" size="icon" title="Annuler l’échéancier" onClick={() => setCancelling(plan)}>
              <Ban size={14} />
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  const rowColumns: Array<Column<InstallmentRowModel>> = [
    {
      key: 'student',
      header: 'Élève',
      render: (row) => (
        <div>
          <p className="text-xs font-medium text-slate-800">{row.studentName}</p>
          <p className="text-[11px] text-slate-400">{row.matricule}</p>
        </div>
      ),
    },
    { key: 'class', header: 'Classe', render: (row) => <span className="text-xs text-slate-600">{row.className}</span> },
    {
      key: 'tranche',
      header: 'Tranche',
      render: (row) => (
        <div>
          <p className="text-xs text-slate-700">N° {row.number} — {row.planLabel}</p>
          <p className="text-[11px] text-slate-400">{row.label}</p>
        </div>
      ),
    },
    { key: 'amount', header: 'Prévu', align: 'right', render: (row) => <span className="text-xs text-slate-600">{formatCurrency(row.amount)}</span> },
    { key: 'paid', header: 'Payé', align: 'right', render: (row) => <span className="text-xs font-medium text-emerald-600">{formatCurrency(row.paid)}</span> },
    { key: 'balance', header: 'Solde', align: 'right', render: (row) => <span className={row.balance > 0 ? 'text-xs font-semibold text-rose-600' : 'text-xs text-slate-400'}>{formatCurrency(row.balance)}</span> },
    {
      key: 'dueDate',
      header: 'Date limite',
      render: (row) => (
        <div className="text-xs text-slate-600">
          {formatDate(row.dueDate)}
          {row.originalDueDate && row.originalDueDate !== row.dueDate ? (
            <p className="text-[10px] text-amber-600">Initialement {formatDate(row.originalDueDate)}</p>
          ) : null}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Statut',
      render: (row) => (
        <div>
          <Badge tone={STATUS_TONES[row.status]} dot>
            {STATUS_LABELS[row.status]}
          </Badge>
          {row.deferReason ? (
            <p className="mt-1 max-w-[160px] text-[10px] text-slate-400">Motif : {row.deferReason}</p>
          ) : null}
        </div>
      ),
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (row) =>
        canManage && row.status !== 'payee' && row.status !== 'annulee' ? (
          <Button variant="ghost" size="sm" icon={<CalendarPlus size={13} />} onClick={() => openDefer(row)}>
            Reporter
          </Button>
        ) : null,
    },
  ];

  return (
    <>
      <PageHeader
        title="Échéances & échéanciers"
        subtitle="Suivi des tranches par élève (à venir, partielle, payée, en retard, reportée, annulée), reports tracés et plans de paiement personnalisés."
        actions={
          <Button icon={<Plus size={15} />} onClick={() => setModalOpen(true)} disabled={!canManage}>
            Nouvel échéancier
          </Button>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Montant prévu" value={formatCurrency(rowTotals.expected)} icon={<CalendarClock size={15} />} tone="royal" />
        <StatCard label="Déjà payé" value={formatCurrency(rowTotals.paid)} icon={<CalendarClock size={15} />} tone="emerald" />
        <StatCard label="Reste à payer" value={formatCurrency(rowTotals.balance)} icon={<CalendarClock size={15} />} tone="amber" />
        <StatCard label="Dont en retard" value={formatCurrency(rowTotals.overdue)} icon={<CalendarClock size={15} />} tone="rose" />
      </div>

      <Tabs
        className="mt-4"
        items={[
          { key: 'rows', label: `Suivi des échéances (${rows.length})` },
          { key: 'plans', label: `Plans de paiement (${plans.length})` },
        ]}
        value={tab}
        onChange={(key) => setTab(key as 'rows' | 'plans')}
      />

      <Card className="my-4">
        <CardBody className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <SearchInput value={search} onChange={setSearch} placeholder="Élève, matricule, libellé…" />
          <Select label="Année" value={yearId} onChange={(event) => setYearId(event.target.value)}>
            <option value="all">Toutes les années</option>
            {years.map((year) => (
              <option key={year.id} value={year.id}>
                {year.name}
              </option>
            ))}
          </Select>
          {tab === 'rows' ? (
            <>
              <Select label="Classe" value={classFilter} onChange={(event) => setClassFilter(event.target.value)}>
                <option value="">Toutes les classes</option>
                {classes.map((schoolClass) => (
                  <option key={schoolClass.id} value={schoolClass.id}>
                    {schoolClass.name}
                  </option>
                ))}
              </Select>
              <Select label="Élève" value={studentFilter} onChange={(event) => setStudentFilter(event.target.value)}>
                <option value="">Tous les élèves</option>
                {students.map((student) => (
                  <option key={student.id} value={student.id}>
                    {student.lastName} {student.firstName}
                  </option>
                ))}
              </Select>
              <Select label="Statut" value={rowStatus} onChange={(event) => setRowStatus(event.target.value)}>
                <option value="">Tous</option>
                {Object.entries(STATUS_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
            </>
          ) : (
            <Select label="Statut du plan" value={planStatus} onChange={(event) => setPlanStatus(event.target.value)}>
              <option value="">Tous</option>
              <option value="actif">Actif</option>
              <option value="termine">Terminé</option>
              <option value="annule">Annulé</option>
              <option value="remplace">Remplacé</option>
            </Select>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardBody className="p-0">
          {tab === 'rows' ? (
            <DataTable
              columns={rowColumns}
              data={rows}
              rowKey={(row) => row.id}
              loading={loading}
              emptyTitle="Aucune échéance"
              emptyDescription="Créez un échéancier personnalisé depuis la fiche élève ou le bouton Nouvel échéancier."
            />
          ) : (
            <DataTable
              columns={planColumns}
              data={filteredPlans}
              rowKey={(plan) => plan.id}
              loading={loading}
              emptyTitle="Aucun échéancier"
              emptyDescription="Créez un échéancier pour fractionner les dettes d’un élève."
              footer={
                <div className="flex flex-wrap gap-3 px-4 py-2 text-[11px] text-slate-500">
                  <span>{totals.count} plan(s) actif(s)</span>
                  <span>Montant échelonné : {formatCurrency(totals.amount)}</span>
                  <span>Payé : {formatCurrency(totals.paid)}</span>
                  <span>Reste : {formatCurrency(totals.balance)}</span>
                </div>
              }
            />
          )}
        </CardBody>
      </Card>

      <Modal
        open={Boolean(detail)}
        onClose={() => setDetail(null)}
        title={detail ? detail.label : 'Échéancier'}
        description={detail ? `${detail.studentName} · ${formatCurrency(detail.totalAmount)}` : undefined}
        size="lg"
        footer={
          <Button variant="ghost" onClick={() => setDetail(null)}>
            Fermer
          </Button>
        }
      >
        {detail ? (
          <>
            <DataTable
              columns={[
                { key: 'number', header: 'N°', render: (row) => `${row.number}/${detail.installments.length}` },
                { key: 'label', header: 'Tranche', render: (row) => row.label },
                { key: 'dueDate', header: 'Échéance', render: (row) => formatDate(row.dueDate) },
                { key: 'amount', header: 'Montant', align: 'right', render: (row) => formatCurrency(row.amount) },
                { key: 'balance', header: 'Solde', align: 'right', render: (row) => formatCurrency(row.balance) },
                {
                  key: 'status',
                  header: 'Statut',
                  render: (row) => (
                    <Badge tone={INVOICE_STATUS_TONES[row.status]}>{INVOICE_STATUS_LABELS[row.status]}</Badge>
                  ),
                },
              ]}
              data={detail.installments}
              rowKey={(row) => row.id}
              compact
              emptyTitle="Aucune tranche"
            />
            {detail.cancelReason ? (
              <p className="mt-3 rounded-md bg-rose-50 p-2.5 text-2xs text-rose-700">
                Annulé par {detail.cancelledBy} : {detail.cancelReason}
              </p>
            ) : null}
            {detail.replaceReason ? (
              <p className="mt-3 rounded-md bg-amber-50 p-2.5 text-2xs text-amber-700">
                Remplacé par {detail.replacedBy} : {detail.replaceReason}
              </p>
            ) : null}
            {detail.history && detail.history.length > 0 ? (
              <div className="mt-3 rounded-md border border-line p-2.5">
                <p className="text-[11px] font-semibold text-slate-600">Historique du plan</p>
                <ul className="mt-1 space-y-1 text-[11px] text-slate-500">
                  {detail.history.map((entry, index) => (
                    <li key={index}>
                      {formatDate(entry.date)} — {entry.action} ({entry.actor}){entry.note ? ` : ${entry.note}` : ''}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </>
        ) : null}
      </Modal>

      <Modal
        open={Boolean(deferring)}
        onClose={() => setDeferring(null)}
        title={deferring ? `Reporter l’échéance ${deferring.label}` : 'Reporter l’échéance'}
        description={
          deferring
            ? `${deferring.studentName} — actuellement au ${formatDate(deferring.dueDate)}. Le report est tracé avec son motif.`
            : undefined
        }
        size="md"
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeferring(null)}>
              Annuler
            </Button>
            <Button icon={<CalendarPlus size={15} />} loading={deferBusy} onClick={() => void submitDefer()}>
              Reporter
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Input
            label="Nouvelle date limite"
            type="date"
            required
            value={deferDate}
            onChange={(event) => setDeferDate(event.target.value)}
          />
          <Input
            label="Motif du report"
            required
            value={deferReason}
            onChange={(event) => setDeferReason(event.target.value)}
            placeholder="Ex. Demande du parent, difficultés financières"
          />
        </div>
      </Modal>

      <InstallmentModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        onSaved={() => setModalOpen(false)}
        students={students}
        years={years}
        defaultYearId={yearId === 'all' ? undefined : yearId}
      />

      <CancelReasonModal
        open={Boolean(cancelling)}
        title="Annuler l’échéancier"
        description={
          cancelling
            ? `${cancelling.label} — ${cancelling.studentName}. Les tranches non payées seront annulées.`
            : undefined
        }
        onClose={() => setCancelling(null)}
        onConfirm={async (reason) => {
          if (!cancelling) return;
          try {
            await installmentsService.cancel(cancelling.id, reason);
            toast.success('Échéancier annulé.');
          } catch (error) {
            toast.error(error instanceof Error ? error.message : 'Annulation impossible.');
            throw error;
          }
        }}
      />
    </>
  );
}
