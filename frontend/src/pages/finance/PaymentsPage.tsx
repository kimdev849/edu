import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Ban, CalendarDays, CheckCircle2, Download, Printer, Wallet } from 'lucide-react';
import type { AcademicYear, PaymentMethod } from '@/types';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, CardBody } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Select, Input } from '@/components/ui/Input';
import { SearchInput } from '@/components/ui/SearchInput';
import { StatCard } from '@/components/ui/StatCard';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { useAuth } from '@/hooks/useAuth';
import { useDataVersion } from '@/hooks/useDataVersion';
import { useSchoolSettings } from '@/hooks/useSchoolSettings';
import { useToast } from '@/hooks/useToast';
import { academicsService } from '@/services/academics.service';
import { paymentsService, type PaymentRowModel } from '@/services/finance.service';
import { PAYMENT_METHOD_LABELS } from '@/config/labels';
import { buildReceiptHtml, openPrintWindow } from '@/utils/finance-docs';
import { exportToExcel } from '@/utils/excel';
import { formatCurrency, formatDate, formatNumber } from '@/utils/format';
import { PaymentModal } from '@/modules/finance/PaymentModal';
import { CancelReasonModal } from '@/modules/finance/CancelReasonModal';

const METHOD_OPTIONS = Object.entries(PAYMENT_METHOD_LABELS) as Array<[PaymentMethod, string]>;

export function PaymentsPage() {
  const { can } = useAuth();
  const version = useDataVersion();
  const toast = useToast();
  const settings = useSchoolSettings();
  const canManage = can('finance.manage');

  const [rows, setRows] = useState<PaymentRowModel[]>([]);
  const [years, setYears] = useState<AcademicYear[]>([]);
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState({ search: '', method: '', from: '', to: '' });
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [cancelling, setCancelling] = useState<PaymentRowModel | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();

  // Raccourci « Encaisser un paiement » : ouvre directement le formulaire.
  useEffect(() => {
    if (searchParams.get('new') !== '1') return;
    if (canManage) setPaymentOpen(true);
    const next = new URLSearchParams(searchParams);
    next.delete('new');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams, canManage]);

  useEffect(() => {
    let active = true;
    academicsService.listYears().then((list) => {
      if (active) setYears(list);
    }).catch(() => undefined);
    return () => {
      active = false;
    };
  }, [version]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    paymentsService
      .list({
        search: filters.search || undefined,
        method: filters.method || undefined,
        from: filters.from || undefined,
        to: filters.to || undefined,
      })
      .then((list) => {
        if (active) setRows(list);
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

  const totals = useMemo(() => {
    const valid = rows.filter((row) => row.status !== 'annule');
    return {
      count: valid.length,
      amount: valid.reduce((sum, row) => sum + row.amount, 0),
      today: valid
        .filter((row) => new Date(row.date).toDateString() === new Date().toDateString())
        .reduce((sum, row) => sum + row.amount, 0),
      cancelled: rows.filter((row) => row.status === 'annule').length,
    };
  }, [rows]);

  const printReceipt = (row: PaymentRowModel) => {
    if (!settings) {
      toast.error('Paramètres de l’établissement indisponibles.');
      return;
    }
    if (row.status === 'annule') {
      toast.error('Un reçu annulé ne peut pas être réimprimé comme valide.');
      return;
    }
    openPrintWindow(
      `Reçu ${row.receiptNumber}`,
      buildReceiptHtml(row, settings, years.find((year) => year.isActive)?.name ?? ''),
    );
  };

  const columns: Array<Column<PaymentRowModel>> = [
    {
      key: 'receipt',
      header: 'Reçu',
      render: (row) => (
        <div>
          <p className="font-medium text-navy-900">{row.receiptNumber}</p>
          {row.status === 'annule' ? <Badge tone="danger">Annulé</Badge> : null}
        </div>
      ),
    },
    { key: 'date', header: 'Date', render: (row) => formatDate(row.date) },
    {
      key: 'student',
      header: 'Élève',
      render: (row) => (
        <div>
          <p className="font-medium text-navy-900">{row.studentName}</p>
          <p className="text-2xs text-slate-500">
            {row.matricule} · {row.className}
          </p>
        </div>
      ),
    },
    {
      key: 'invoices',
      header: 'Imputation',
      render: (row) =>
        row.allocationsDetailed.length > 0 ? (
          <div className="space-y-0.5">
            {row.allocationsDetailed.map((allocation) => (
              <p key={allocation.invoiceId} className="max-w-[220px] truncate text-2xs text-slate-600">
                {allocation.label} · {formatCurrency(allocation.amount)}
              </p>
            ))}
          </div>
        ) : (
          <span className="text-2xs text-slate-400">{row.invoiceLabel || '—'}</span>
        ),
    },
    { key: 'method', header: 'Mode', render: (row) => row.methodLabel },
    {
      key: 'amount',
      header: 'Montant',
      align: 'right',
      render: (row) => (
        <span className={row.status === 'annule' ? 'text-slate-400 line-through' : 'font-semibold text-navy-900'}>
          {formatCurrency(row.amount)}
        </span>
      ),
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (row) => (
        <div className="flex items-center justify-end gap-1">
          <Button variant="ghost" size="icon" title="Imprimer le reçu" onClick={() => printReceipt(row)}>
            <Printer size={14} />
          </Button>
          {canManage && row.status !== 'annule' ? (
            <Button variant="ghost" size="icon" title="Annuler le paiement" onClick={() => setCancelling(row)}>
              <Ban size={14} />
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Paiements et encaissements"
        subtitle="Chaque paiement est imputé aux factures, conserve un reçu et ne peut jamais être supprimé."
        actions={
          <>
            <Button
              variant="secondary"
              icon={<Download size={15} />}
              disabled={rows.length === 0}
              onClick={() =>
                exportToExcel(
                  rows.map((row) => ({
                    Reçu: row.receiptNumber,
                    Date: row.date,
                    Élève: row.studentName,
                    Matricule: row.matricule,
                    Classe: row.className,
                    Imputation: row.allocationsDetailed.map((a) => `${a.label} (${a.amount})`).join(' | '),
                    Mode: row.methodLabel,
                    Montant: row.amount,
                    Statut: row.status,
                    Motif: row.cancelReason ?? '',
                  })),
                  'paiements-eduflow',
                  'Paiements',
                )
              }
            >
              Exporter
            </Button>
            <Button icon={<Wallet size={15} />} onClick={() => setPaymentOpen(true)} disabled={!canManage}>
              Encaisser un paiement
            </Button>
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Paiements valides" value={formatNumber(totals.count)} icon={<Wallet size={15} />} />
        <StatCard label="Total encaissé" value={formatCurrency(totals.amount)} icon={<CheckCircle2 size={15} />} tone="emerald" />
        <StatCard label="Encaissé aujourd’hui" value={formatCurrency(totals.today)} icon={<CalendarDays size={15} />} tone="teal" />
        <StatCard label="Paiements annulés" value={formatNumber(totals.cancelled)} icon={<Ban size={15} />} tone="rose" hint="Conservés pour audit" />
      </div>

      <Card className="my-4">
        <CardBody className="grid gap-3 lg:grid-cols-[minmax(220px,1fr)_minmax(150px,0.6fr)_minmax(150px,0.5fr)_minmax(150px,0.5fr)]">
          <SearchInput value={filters.search} onChange={(value) => setFilters((f) => ({ ...f, search: value }))} placeholder="Élève, reçu, matricule…" />
          <Select label="Mode" value={filters.method} onChange={(event) => setFilters((f) => ({ ...f, method: event.target.value }))}>
            <option value="">Tous les modes</option>
            {METHOD_OPTIONS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
          <Input label="Du" type="date" value={filters.from} onChange={(event) => setFilters((f) => ({ ...f, from: event.target.value }))} />
          <Input label="Au" type="date" value={filters.to} onChange={(event) => setFilters((f) => ({ ...f, to: event.target.value }))} />
        </CardBody>
      </Card>

      <Card>
        <CardBody className="p-0">
          <DataTable
            columns={columns}
            data={rows}
            rowKey={(row) => row.id}
            loading={loading}
            emptyTitle="Aucun paiement"
            emptyDescription="Les encaissements enregistrés apparaîtront ici avec leur reçu."
          />
        </CardBody>
      </Card>

      <PaymentModal open={paymentOpen} onClose={() => setPaymentOpen(false)} onSaved={() => undefined} />
      <CancelReasonModal
        open={Boolean(cancelling)}
        title="Annuler le paiement"
        description={cancelling ? `Reçu ${cancelling.receiptNumber} — ${cancelling.studentName} (${formatCurrency(cancelling.amount)})` : undefined}
        confirmLabel="Annuler le paiement"
        onClose={() => setCancelling(null)}
        onConfirm={async (reason) => {
          if (!cancelling) return;
          try {
            await paymentsService.cancel(cancelling.id, reason);
            toast.success('Paiement annulé. Les soldes des factures ont été recalculés.');
          } catch (error) {
            toast.error(error instanceof Error ? error.message : 'Annulation impossible.');
            throw error;
          }
        }}
      />
    </>
  );
}
