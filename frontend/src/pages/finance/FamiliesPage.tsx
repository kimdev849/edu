import { useEffect, useMemo, useState } from 'react';
import { ReceiptText, Users, Wallet } from 'lucide-react';
import type { AcademicYear, PaymentMethod } from '@/types';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Input, Select } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { SearchInput } from '@/components/ui/SearchInput';
import { StatCard } from '@/components/ui/StatCard';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/useToast';
import { academicsService } from '@/services/academics.service';
import { familiesService, type FamilyAccount } from '@/services/finance.service';
import { PAYMENT_METHOD_LABELS } from '@/config/labels';
import { formatCurrency, formatDate, normalize, todayIso } from '@/utils/format';

export function FamiliesPage() {
  const { can } = useAuth();
  const toast = useToast();
  const canManage = can('finance.manage');
  const [years, setYears] = useState<AcademicYear[]>([]);
  const [yearId, setYearId] = useState('');
  const [families, setFamilies] = useState<FamilyAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [paying, setPaying] = useState<FamilyAccount | null>(null);
  const [selection, setSelection] = useState<Record<string, string>>({});
  const [method, setMethod] = useState<PaymentMethod>('espece');
  const [date, setDate] = useState(todayIso());
  const [reference, setReference] = useState('');
  const [payerName, setPayerName] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    academicsService.listYears().then((list) => {
      if (!active) return;
      setYears(list);
      setYearId((current) => current || list.find((year) => year.isActive)?.id || list[0]?.id || '');
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!yearId) return;
    let active = true;
    setLoading(true);
    familiesService
      .list(yearId)
      .then((rows) => {
        if (active) setFamilies(rows);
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
  }, [yearId, toast]);

  const filtered = useMemo(
    () =>
      families.filter((family) =>
        search
          ? normalize(
              `${family.parentName} ${family.parentPhone} ${family.children
                .map((child) => `${child.student.firstName} ${child.student.lastName} ${child.student.matricule}`)
                .join(' ')}`,
            ).includes(normalize(search))
          : true,
      ),
    [families, search],
  );

  const totals = useMemo(
    () =>
      filtered.reduce(
        (acc, family) => ({
          families: acc.families + 1,
          invoiced: acc.invoiced + family.totals.invoiced,
          paid: acc.paid + family.totals.paid,
          balance: acc.balance + family.totals.balance,
          overdue: acc.overdue + family.totals.overdue,
        }),
        { families: 0, invoiced: 0, paid: 0, balance: 0, overdue: 0 },
      ),
    [filtered],
  );

  const openPayment = (family: FamilyAccount) => {
    setPaying(family);
    setSelection({});
    setMethod('espece');
    setDate(todayIso());
    setReference('');
    setPayerName(family.parentName);
  };

  const paymentTotal = useMemo(
    () => Object.values(selection).reduce((sum, value) => sum + (Number(value) || 0), 0),
    [selection],
  );

  const submitFamilyPayment = async () => {
    if (!paying) return;
    const allocations: Array<{ studentId: string; invoiceId: string; amount: number }> = [];
    let invalid = false;
    for (const [key, value] of Object.entries(selection)) {
      const amount = Math.round(Number(value) || 0);
      if (amount <= 0) continue;
      const [studentId, invoiceId] = key.split('::');
      const child = paying.children.find((item) => item.student.id === studentId);
      const row = child?.account.invoices.find((item) => item.invoice.id === invoiceId);
      if (!row || amount > row.balance) {
        invalid = true;
        break;
      }
      allocations.push({ studentId, invoiceId, amount });
    }
    if (allocations.length === 0) {
      toast.error('Saisissez au moins un montant à encaisser.');
      return;
    }
    if (invalid) {
      toast.error('Un montant dépasse le solde restant d’une facture.');
      return;
    }
    setSaving(true);
    try {
      const result = await familiesService.pay({
        familyKey: paying.key,
        allocations,
        method,
        date,
        note: `Paiement familial — ${paying.parentName}`,
        payerName: payerName.trim() || paying.parentName,
        transactionRef: reference.trim(),
      });
      toast.success(
        `Paiement familial enregistré (${result.payments.length} enfant(s), ${formatCurrency(paymentTotal)}). Chaque reçu reste affecté au bon élève.`,
      );
      setPaying(null);
      const rows = await familiesService.list(yearId);
      setFamilies(rows);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Paiement familial impossible.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <PageHeader
        eyebrow="Finance"
        title="Comptes familiaux"
        subtitle="Regroupez les enfants d’un même responsable, visualisez leurs soldes respectifs et encaissez un paiement commun sans jamais mélanger les soldes."
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Familles" value={String(totals.families)} icon={<Users size={15} />} />
        <StatCard label="Facturé net" value={formatCurrency(totals.invoiced)} icon={<ReceiptText size={15} />} tone="royal" />
        <StatCard label="Encaissé" value={formatCurrency(totals.paid)} icon={<Wallet size={15} />} tone="emerald" />
        <StatCard label="Restant dû" value={formatCurrency(totals.balance)} icon={<Users size={15} />} tone="amber" />
      </div>

      <Card className="my-4">
        <CardBody className="flex flex-wrap items-end gap-3">
          <div className="min-w-[220px] flex-1">
            <SearchInput value={search} onChange={setSearch} placeholder="Parent, téléphone, enfant, matricule…" />
          </div>
          <div className="min-w-[180px]">
            <Select label="Année scolaire" value={yearId} onChange={(event) => setYearId(event.target.value)}>
              {years.map((year) => (
                <option key={year.id} value={year.id}>
                  {year.name}
                </option>
              ))}
            </Select>
          </div>
        </CardBody>
      </Card>

      {loading ? (
        <Card>
          <CardBody className="text-xs text-slate-400">Chargement…</CardBody>
        </Card>
      ) : filtered.length === 0 ? (
        <Card>
          <CardBody className="py-8 text-center text-xs text-slate-400">Aucune famille trouvée.</CardBody>
        </Card>
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">
          {filtered.map((family) => (
            <Card key={family.key}>
              <CardHeader
                title={family.parentName}
                subtitle={`${family.parentPhone || 'Téléphone non renseigné'}${family.parentEmail ? ` · ${family.parentEmail}` : ''} · ${family.children.length} enfant(s)`}
                action={
                  canManage && family.totals.balance > 0 ? (
                    <Button size="sm" icon={<Wallet size={14} />} onClick={() => openPayment(family)}>
                      Encaisser la famille
                    </Button>
                  ) : null
                }
              />
              <CardBody className="space-y-3">
                {family.totals.balance > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    <Badge tone="royal">Facturé {formatCurrency(family.totals.invoiced)}</Badge>
                    <Badge tone="success">Payé {formatCurrency(family.totals.paid)}</Badge>
                    <Badge tone={family.totals.overdue > 0 ? 'danger' : 'warning'}>
                      Solde {formatCurrency(family.totals.balance)}
                    </Badge>
                    {family.totals.overdue > 0 ? (
                      <Badge tone="danger">Retard {formatCurrency(family.totals.overdue)}</Badge>
                    ) : null}
                  </div>
                ) : (
                  <Badge tone="success">Solde soldé</Badge>
                )}
                <div className="divide-y divide-slate-100 rounded-lg border border-line">
                  {family.children.map((child) => (
                    <div key={child.student.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-slate-800">
                          {child.student.lastName} {child.student.firstName}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          {child.student.matricule} · {child.className}
                        </p>
                      </div>
                      <div className="text-right text-[11px]">
                        <p className="text-slate-500">
                          Payé <strong className="text-emerald-600">{formatCurrency(child.account.summary.paid)}</strong>
                        </p>
                        <p className="text-slate-500">
                          Dû{' '}
                          <strong className={child.account.summary.balance > 0 ? 'text-rose-600' : 'text-emerald-600'}>
                            {formatCurrency(child.account.summary.balance)}
                          </strong>
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </CardBody>
            </Card>
          ))}
        </div>
      )}

      <Modal
        open={Boolean(paying)}
        onClose={() => setPaying(null)}
        title={paying ? `Paiement famille ${paying.parentName}` : 'Paiement familial'}
        description="Chaque montant est affecté à la facture de l’enfant concerné ; les soldes individuels restent distincts."
        size="lg"
        footer={
          <>
            <div className="mr-auto text-xs text-slate-500">
              Total encaissé : <span className="font-semibold text-navy-900">{formatCurrency(paymentTotal)}</span>
            </div>
            <Button variant="ghost" onClick={() => setPaying(null)}>
              Annuler
            </Button>
            <Button icon={<Wallet size={15} />} loading={saving} onClick={() => void submitFamilyPayment()}>
              Encaisser
            </Button>
          </>
        }
      >
        {paying ? (
          <div className="space-y-4">
            {paying.children.map((child) => {
              const openInvoices = child.account.invoices.filter((row) => row.balance > 0);
              return (
                <div key={child.student.id} className="rounded-lg border border-line">
                  <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/60 px-3 py-2">
                    <p className="text-xs font-semibold text-slate-700">
                      {child.student.lastName} {child.student.firstName} — {child.className}
                    </p>
                    <Badge tone="neutral">Solde {formatCurrency(child.account.summary.balance)}</Badge>
                  </div>
                  {openInvoices.length === 0 ? (
                    <p className="px-3 py-2 text-[11px] text-slate-400">Aucune facture ouverte pour cet enfant.</p>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {openInvoices.map((row) => {
                        const key = `${child.student.id}::${row.invoice.id}`;
                        const checked = selection[key] !== undefined;
                        return (
                          <div key={key} className="flex flex-wrap items-center gap-3 px-3 py-2">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setSelection((current) => {
                                  const next = { ...current };
                                  if (next[key] !== undefined) delete next[key];
                                  else next[key] = String(row.balance);
                                  return next;
                                })
                              }
                              className="h-4 w-4 rounded border-slate-300 text-royal-600"
                              aria-label={`Régler ${row.invoice.label} de ${child.student.firstName}`}
                            />
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-medium text-slate-800">{row.invoice.label}</p>
                              <p className="text-[11px] text-slate-400">
                                Échéance {formatDate(row.invoice.dueDate)} · reste {formatCurrency(row.balance)}
                              </p>
                            </div>
                            <input
                              type="number"
                              min={0}
                              max={row.balance}
                              disabled={!checked}
                              value={selection[key] ?? ''}
                              onChange={(event) =>
                                setSelection((current) => ({ ...current, [key]: event.target.value }))
                              }
                              className="h-8 w-28 rounded-md border border-line px-2 text-right text-xs disabled:bg-slate-50"
                              aria-label={`Montant pour ${row.invoice.label}`}
                            />
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
            <div className="grid gap-3 sm:grid-cols-2">
              <Select label="Mode de paiement" value={method} onChange={(event) => setMethod(event.target.value as PaymentMethod)}>
                {Object.entries(PAYMENT_METHOD_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
              <Input label="Date" type="date" value={date} onChange={(event) => setDate(event.target.value)} />
              <Input label="Payeur" value={payerName} onChange={(event) => setPayerName(event.target.value)} />
              <Input
                label="Référence de transaction"
                value={reference}
                onChange={(event) => setReference(event.target.value)}
                placeholder="Ex. MoMo 123456"
              />
            </div>
          </div>
        ) : null}
      </Modal>
    </>
  );
}
