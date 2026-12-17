import { useEffect, useMemo, useState } from 'react';
import { Printer, Wallet } from 'lucide-react';
import type { PaymentMethod, Student } from '@/types';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Input, Select, Textarea } from '@/components/ui/Input';
import { Badge } from '@/components/ui/Badge';
import { SearchInput } from '@/components/ui/SearchInput';
import { useToast } from '@/hooks/useToast';
import { useSchoolSettings } from '@/hooks/useSchoolSettings';
import { studentsService } from '@/services/students.service';
import {
  invoicesService,
  paymentsService,
  type InvoiceRowModel,
  type PaymentImpact,
  type PaymentRowModel,
} from '@/services/finance.service';
import { PAYMENT_METHOD_LABELS } from '@/config/labels';
import { buildReceiptHtml, openPrintWindow } from '@/utils/finance-docs';
import { formatCurrency, formatDate, normalize, todayIso } from '@/utils/format';

interface PaymentModalProps {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
  studentId?: string;
  invoiceIds?: string[];
}

export function PaymentModal({ open, onClose, onSaved, studentId, invoiceIds }: PaymentModalProps) {
  const toast = useToast();
  const settings = useSchoolSettings();
  const [students, setStudents] = useState<Student[]>([]);
  const [invoices, setInvoices] = useState<InvoiceRowModel[]>([]);
  const [selectedStudent, setSelectedStudent] = useState('');
  const [studentSearch, setStudentSearch] = useState('');
  const [selection, setSelection] = useState<Record<string, string>>({});
  const [method, setMethod] = useState<PaymentMethod>('espece');
  const [methodLabel, setMethodLabel] = useState('');
  const [date, setDate] = useState(todayIso());
  const [note, setNote] = useState('');
  const [payerName, setPayerName] = useState('');
  const [transactionRef, setTransactionRef] = useState('');
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<{
    amount: number;
    impact?: PaymentImpact;
    payment?: PaymentRowModel;
    paidBefore?: number;
    remainingBalance?: number;
    totalDue?: number;
    yearName?: string;
  } | null>(null);
  const [loadingInvoices, setLoadingInvoices] = useState(false);

  useEffect(() => {
    if (!open) return;
    let active = true;
    studentsService.list({ status: 'actif' }).then((list) => {
      if (!active) return;
      const sorted = list.slice().sort((a, b) => a.lastName.localeCompare(b.lastName));
      setStudents(sorted);
      setSelectedStudent(studentId ?? sorted[0]?.id ?? '');
    });
    setSelection({});
    setStudentSearch('');
    setMethod('espece');
    setMethodLabel('');
    setDate(todayIso());
    setNote('');
    setPayerName('');
    setTransactionRef('');
    setResult(null);
    return () => {
      active = false;
    };
  }, [open, studentId]);

  useEffect(() => {
    if (!open || !selectedStudent) {
      setInvoices([]);
      return;
    }
    let active = true;
    setLoadingInvoices(true);
    invoicesService
      .open({ studentId: selectedStudent })
      .then((rows) => {
        if (!active) return;
        setInvoices(rows);
        const initial: Record<string, string> = {};
        if (invoiceIds && invoiceIds.length > 0) {
          rows.forEach((row) => {
            if (invoiceIds.includes(row.invoice.id)) initial[row.invoice.id] = String(row.balance);
          });
        }
        setSelection(initial);
      })
      .finally(() => {
        if (active) setLoadingInvoices(false);
      });
    return () => {
      active = false;
    };
  }, [open, selectedStudent, invoiceIds]);

  const total = useMemo(
    () =>
      Object.values(selection).reduce((sum, value) => sum + (Number(value) || 0), 0),
    [selection],
  );

  const filteredStudents = useMemo(
    () =>
      students.filter((student) =>
        normalize(`${student.lastName} ${student.firstName} ${student.matricule}`).includes(
          normalize(studentSearch),
        ),
      ),
    [students, studentSearch],
  );

  const selectedStudentInfo = students.find((student) => student.id === selectedStudent);
  const totalDue = invoices.reduce((sum, row) => sum + row.balance, 0);

  const toggle = (row: InvoiceRowModel) => {
    setSelection((current) => {
      const next = { ...current };
      if (next[row.invoice.id] !== undefined) delete next[row.invoice.id];
      else next[row.invoice.id] = String(row.balance);
      return next;
    });
  };

  const selectAll = () => {
    const next: Record<string, string> = {};
    invoices.forEach((row) => {
      next[row.invoice.id] = String(row.balance);
    });
    setSelection(next);
  };

  const handleSubmit = async () => {
    if (!selectedStudent) {
      toast.error('Sélectionnez un élève.');
      return;
    }
    const allocations = Object.entries(selection)
      .map(([invoiceId, value]) => ({ invoiceId, amount: Math.round(Number(value) || 0) }))
      .filter((allocation) => allocation.amount > 0);
    if (allocations.length === 0) {
      toast.error('Sélectionnez au moins une facture à régler.');
      return;
    }
    const invalid = allocations.find((allocation) => {
      const row = invoices.find((item) => item.invoice.id === allocation.invoiceId);
      return !row || allocation.amount > row.balance;
    });
    if (invalid) {
      toast.error('Un montant dépasse le solde restant d’une facture.');
      return;
    }
    if (!date) {
      toast.error('La date du paiement est obligatoire.');
      return;
    }
    if (method === 'autre' && !methodLabel.trim()) {
      toast.error('Précisez le moyen de paiement personnalisé.');
      return;
    }
    setSaving(true);
    try {
      const response = await paymentsService.record({
        studentId: selectedStudent,
        amount: total,
        method,
        methodLabel: method === 'autre' ? methodLabel.trim() : undefined,
        date,
        note: note.trim(),
        payerName: payerName.trim() || undefined,
        transactionRef: transactionRef.trim() || undefined,
        allocations,
      });
      toast.success('Paiement encaissé, reçu numéroté et factures mises à jour.');
      if (response.impact) {
        setResult({
          amount: total,
          impact: response.impact,
          payment: response,
          paidBefore: response.paidBefore,
          remainingBalance: response.remainingBalance,
          totalDue: response.totalDue,
          yearName: response.yearName,
        });
        // Justificatif généré immédiatement après validation de l'encaissement.
        if (settings) {
          const html = buildReceiptHtml(response, settings, response.yearName ?? '', response.remainingBalance, {
            paidBefore: response.paidBefore,
            totalDue: response.totalDue,
          });
          window.setTimeout(() => openPrintWindow(`Reçu ${response.receiptNumber}`, html), 120);
        }
      } else {
        onSaved();
        onClose();
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Encaissement impossible.');
    } finally {
      setSaving(false);
    }
  };

  const closeResult = () => {
    setResult(null);
    onSaved();
    onClose();
  };

  const printResultReceipt = () => {
    if (!result?.payment) return;
    if (!settings) {
      toast.error('Paramètres de l’établissement indisponibles.');
      return;
    }
    const html = buildReceiptHtml(result.payment, settings, result.yearName ?? '', result.remainingBalance, {
      paidBefore: result.paidBefore,
      totalDue: result.totalDue,
    });
    openPrintWindow(`Reçu ${result.payment.receiptNumber}`, html);
  };

  return (
    <Modal
      open={open}
      onClose={result ? closeResult : onClose}
      title={result ? 'Paiement enregistré' : 'Encaisser un paiement'}
      description={
        result
          ? 'Situation financière actualisée après encaissement.'
          : 'Un reçu unique est généré ; le règlement peut couvrir plusieurs factures.'
      }
      size="lg"
      footer={
        result ? (
          <>
            <Button
              variant="outline"
              icon={<Printer size={15} />}
              disabled={!result.payment}
              onClick={printResultReceipt}
            >
              Imprimer / télécharger le justificatif
            </Button>
            <Button onClick={closeResult}>Terminer</Button>
          </>
        ) : (
          <>
            <div className="mr-auto text-xs text-slate-500">
              Total à encaisser : <span className="font-semibold text-navy-900">{formatCurrency(total)}</span>
            </div>
            <Button variant="ghost" onClick={onClose}>
              Annuler
            </Button>
            <Button icon={<Wallet size={15} />} loading={saving} onClick={() => void handleSubmit()}>
              Encaisser
            </Button>
          </>
        )
      }
    >
      {result ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={(result.remainingBalance ?? 0) > 0 ? 'warning' : 'success'}>
              {(result.remainingBalance ?? 0) > 0 ? 'Paiement partiel' : 'Paiement intégral'}
            </Badge>
            {result.payment ? (
              <span className="text-xs text-slate-500">
                Justificatif <strong className="text-navy-900">{result.payment.receiptNumber}</strong> généré automatiquement.
              </span>
            ) : null}
          </div>
          <div className="grid gap-3 sm:grid-cols-4">
            <div className="rounded-lg border border-slate-100 p-3">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Montant reçu</p>
              <p className="mt-1 text-lg font-semibold text-navy-900">{formatCurrency(result.amount)}</p>
            </div>
            <div className="rounded-lg border border-slate-100 p-3">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Déjà payé avant</p>
              <p className="mt-1 text-lg font-semibold text-slate-700">
                {formatCurrency(result.paidBefore ?? 0)}
              </p>
            </div>
            <div className="rounded-lg border border-slate-100 p-3">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Total payé</p>
              <p className="mt-1 text-lg font-semibold text-emerald-600">
                {formatCurrency(result.impact?.totalPaid ?? 0)}
              </p>
            </div>
            <div className="rounded-lg border border-slate-100 p-3">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Nouveau solde</p>
              <p className="mt-1 text-lg font-semibold text-rose-600">
                {formatCurrency(result.impact?.newBalance ?? 0)}
              </p>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-lg border border-emerald-100 bg-emerald-50/50 p-3">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-emerald-700">
                Échéances soldées ({result.impact?.settledInstallments.length ?? 0})
              </p>
              <ul className="mt-1 space-y-1 text-[11px] text-slate-600">
                {(result.impact?.settledInstallments ?? []).map((item) => (
                  <li key={item.id}>{item.label} — {formatCurrency(item.amount)}</li>
                ))}
                {(result.impact?.settledInstallments.length ?? 0) === 0 ? <li className="text-slate-400">Aucune</li> : null}
              </ul>
            </div>
            <div className="rounded-lg border border-amber-100 bg-amber-50/50 p-3">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-amber-700">
                Partiellement payées ({result.impact?.partialInstallments.length ?? 0})
              </p>
              <ul className="mt-1 space-y-1 text-[11px] text-slate-600">
                {(result.impact?.partialInstallments ?? []).map((item) => (
                  <li key={item.id}>{item.label} — reste {formatCurrency(item.balance)}</li>
                ))}
                {(result.impact?.partialInstallments.length ?? 0) === 0 ? <li className="text-slate-400">Aucune</li> : null}
              </ul>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-600">
                Échéances restantes ({result.impact?.remainingInstallments.length ?? 0})
              </p>
              <ul className="mt-1 space-y-1 text-[11px] text-slate-600">
                {(result.impact?.remainingInstallments ?? []).map((item) => (
                  <li key={item.id}>{item.label} — reste {formatCurrency(item.balance)}</li>
                ))}
                {(result.impact?.remainingInstallments.length ?? 0) === 0 ? <li className="text-slate-400">Aucune</li> : null}
              </ul>
            </div>
          </div>
        </div>
      ) : (
      <div className="space-y-4">
        <div className="rounded-xl border border-line bg-slate-50/60 p-3.5">
          <p className="text-xs font-semibold text-slate-700">1. Retrouver l’élève</p>
          <p className="mt-0.5 text-[11px] text-slate-400">
            Recherchez par nom, prénom ou matricule, puis sélectionnez l’élève à encaisser.
          </p>
          <div className="mt-2.5 space-y-2.5">
            <SearchInput
              value={studentSearch}
              onChange={setStudentSearch}
              placeholder="Rechercher un élève…"
              ariaLabel="Rechercher un élève à encaisser"
            />
            <Select
              label="Élève à encaisser"
              required
              value={selectedStudent}
              onChange={(event) => {
                setSelectedStudent(event.target.value);
                setSelection({});
              }}
            >
              {filteredStudents.length === 0 ? <option value="">Aucun élève trouvé</option> : null}
              {filteredStudents.map((student) => (
                <option key={student.id} value={student.id}>
                  {student.lastName} {student.firstName} — {student.matricule}
                </option>
              ))}
            </Select>
          </div>
          {selectedStudentInfo ? (
            <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[11px]">
              <Badge tone="royal">{selectedStudentInfo.matricule}</Badge>
              <span className="text-slate-500">
                Solde total des factures ouvertes :{' '}
                <strong className="text-slate-700">{formatCurrency(totalDue)}</strong>
              </span>
            </div>
          ) : null}
        </div>

        <div>
          <p className="mb-2 text-xs font-semibold text-slate-700">2. Choisir les factures et les montants</p>
          <div className="mb-2 flex items-center justify-between gap-3">
            <p className="text-xs font-medium text-slate-600">Factures ouvertes</p>
            {invoices.length > 0 ? (
              <button type="button" className="text-xs font-medium text-royal-700 hover:underline" onClick={selectAll}>
                Tout régler
              </button>
            ) : null}
          </div>
          <div className="max-h-64 space-y-2 overflow-y-auto rounded-lg border border-line p-2">
            {loadingInvoices ? <p className="px-2 py-3 text-xs text-slate-500">Chargement…</p> : null}
            {!loadingInvoices && selectedStudent && invoices.length === 0 ? (
              <p className="px-2 py-3 text-xs text-slate-500">Aucune facture ouverte pour cet élève.</p>
            ) : null}
            {invoices.map((row) => {
              const checked = selection[row.invoice.id] !== undefined;
              return (
                <div
                  key={row.invoice.id}
                  className="flex flex-wrap items-center gap-3 rounded-md border border-line px-2.5 py-2"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggle(row)}
                    className="h-4 w-4 rounded border-slate-300 text-royal-600"
                    aria-label={`Régler ${row.invoice.label}`}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-medium text-navy-900">{row.invoice.label}</p>
                    <p className="text-2xs text-slate-500">
                      Échéance {formatDate(row.invoice.dueDate)} · facturé {formatCurrency(row.invoice.amount)} · déjà payé{' '}
                      {formatCurrency(row.paid)} · reste {formatCurrency(row.balance)}
                    </p>
                  </div>
                  {row.overdue ? <Badge tone="danger">En retard</Badge> : null}
                  <input
                    type="number"
                    min={0}
                    max={row.balance}
                    value={selection[row.invoice.id] ?? ''}
                    disabled={!checked}
                    onChange={(event) =>
                      setSelection((current) => ({ ...current, [row.invoice.id]: event.target.value }))
                    }
                    className="h-8 w-28 rounded-md border border-line px-2 text-right text-[13px] tabular disabled:bg-slate-50 disabled:text-slate-400"
                    aria-label={`Montant pour ${row.invoice.label}`}
                  />
                </div>
              );
            })}
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <p className="text-xs font-semibold text-slate-700 sm:col-span-2">3. Enregistrer le règlement</p>
          <Select
            label="Mode de paiement"
            value={method}
            onChange={(event) => setMethod(event.target.value as PaymentMethod)}
          >
            {Object.entries(PAYMENT_METHOD_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
          {method === 'autre' ? (
            <Input
              label="Précisez le moyen"
              required
              value={methodLabel}
              onChange={(event) => setMethodLabel(event.target.value)}
              placeholder="Ex. Carte bancaire"
            />
          ) : null}
          <Input
            label="Date du paiement"
            type="date"
            required
            value={date}
            onChange={(event) => setDate(event.target.value)}
          />
          <Input
            label="Payeur (identité si différente de l’élève)"
            value={payerName}
            onChange={(event) => setPayerName(event.target.value)}
            placeholder="Ex. M. Koffi Adjovi"
          />
          <Input
            label="Référence de transaction"
            value={transactionRef}
            onChange={(event) => setTransactionRef(event.target.value)}
            placeholder="Mobile money, chèque, virement…"
          />
          <Textarea
            label="Note"
            fieldClassName="sm:col-span-2"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="Référence, précision sur le versement…"
          />
        </div>
      </div>
      )}
    </Modal>
  );
}
