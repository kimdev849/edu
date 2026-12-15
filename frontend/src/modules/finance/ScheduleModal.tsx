import { useEffect, useMemo, useState } from 'react';
import { CalendarClock } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Input, Select } from '@/components/ui/Input';
import { Badge } from '@/components/ui/Badge';
import { useToast } from '@/hooks/useToast';
import {
  installmentsService,
  studentAccountService,
} from '@/services/finance.service';
import { formatCurrency, formatDate, todayIso } from '@/utils/format';

export interface ScheduleModalProps {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
  studentId: string;
  academicYearId?: string;
  /** Échéancier actif à réviser ; absent = création pour le solde global. */
  revisePlan?: { id: string; label: string } | null;
}

interface Row {
  amount: string;
  dueDate: string;
}

function addMonths(iso: string, months: number): string {
  const date = new Date(`${iso}T00:00:00`);
  const day = date.getDate();
  date.setDate(1);
  date.setMonth(date.getMonth() + months);
  const lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  date.setDate(Math.min(day, lastDay));
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function buildRows(total: number, count: number, firstDate: string): Row[] {
  const base = Math.floor(total / count);
  const rows: Row[] = [];
  for (let index = 0; index < count; index += 1) {
    const amount = index === count - 1 ? total - base * (count - 1) : base;
    rows.push({ amount: String(amount), dueDate: addMonths(firstDate, index) });
  }
  return rows;
}

export function ScheduleModal({ open, onClose, onSaved, studentId, academicYearId, revisePlan }: ScheduleModalProps) {
  const toast = useToast();
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [remaining, setRemaining] = useState(0);
  const [initialBalance, setInitialBalance] = useState(0);
  const [mode, setMode] = useState<'1' | '2' | '3' | '4' | 'custom'>('4');
  const [firstDate, setFirstDate] = useState(todayIso());
  const [rows, setRows] = useState<Row[]>([]);
  const [label, setLabel] = useState('');
  const [reason, setReason] = useState('');
  const [frequency, setFrequency] = useState('1');

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true);
    setMode('4');
    setFirstDate(todayIso());
    setReason('');
    setLabel('');
    setRows([]);
    studentAccountService
      .get(studentId, academicYearId)
      .then((account) => {
        if (!active) return;
        let balance = account.summary.balance;
        if (revisePlan) {
          const planRows = account.installments.filter((item) => item.planId === revisePlan.id);
          balance = planRows.reduce((sum, item) => sum + item.balance, 0);
        }
        const total = Math.max(0, balance);
        setRemaining(total);
        setInitialBalance(total);
        setRows(buildRows(total, 4, todayIso()));
      })
      .catch((error) => {
        if (active) toast.error(error instanceof Error ? error.message : 'Chargement du solde impossible.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, studentId, academicYearId, revisePlan]);

  const regenerated = useMemo(() => {
    if (!initialBalance) return 0;
    return rows.reduce((sum, row) => sum + (Number(row.amount) || 0), 0);
  }, [rows, initialBalance]);

  const applyPreset = (nextMode: typeof mode) => {
    setMode(nextMode);
    if (nextMode === 'custom') return;
    setRows(buildRows(initialBalance, Number(nextMode), firstDate));
  };

  const updateRow = (index: number, patch: Partial<Row>) => {
    setRows((current) => current.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  };

  const addRow = () => {
    setRows((current) => [
      ...current,
      {
        amount: '0',
        dueDate: addMonths(firstDate, current.length * (Number(frequency) || 1)),
      },
    ]);
    setMode('custom');
  };

  const removeRow = (index: number) => {
    setRows((current) => current.filter((_, i) => i !== index));
    setMode('custom');
  };

  const submit = async () => {
    if (remaining <= 0) {
      toast.error('Aucun solde ouvert à échelonner pour cet élève.');
      return;
    }
    if (rows.length === 0) {
      toast.error('Ajoutez au moins une échéance.');
      return;
    }
    const installments = rows.map((row) => ({
      amount: Math.round(Number(row.amount) || 0),
      dueDate: row.dueDate,
    }));
    if (installments.some((item) => !(item.amount > 0))) {
      toast.error('Chaque échéance doit avoir un montant positif.');
      return;
    }
    if (installments.some((item) => !/^\d{4}-\d{2}-\d{2}$/.test(item.dueDate))) {
      toast.error('Chaque échéance doit avoir une date valide.');
      return;
    }
    const total = installments.reduce((sum, item) => sum + item.amount, 0);
    if (total !== remaining) {
      toast.error(
        `La somme des échéances (${formatCurrency(total)}) doit correspondre exactement au solde restant (${formatCurrency(remaining)}).`,
      );
      return;
    }
    if (revisePlan && !reason.trim()) {
      toast.error('Le motif de la modification est obligatoire.');
      return;
    }
    setSaving(true);
    try {
      if (revisePlan) {
        await installmentsService.revise(revisePlan.id, {
          installments,
          reason: reason.trim(),
          label: label.trim() || undefined,
        });
        toast.success('Échéancier révisé. L’ancien plan et les paiements reçus sont conservés.');
      } else {
        await installmentsService.schedule(studentId, {
          academicYearId,
          installments,
          label: label.trim() || undefined,
          note: 'Échéancier personnalisé',
        });
        toast.success('Échéancier créé : le solde restant est réparti sur les échéances définies.');
      }
      onSaved();
      onClose();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Enregistrement impossible.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={revisePlan ? `Réviser l’échéancier — ${revisePlan.label}` : 'Nouvel échéancier personnalisé'}
      description={
        revisePlan
          ? 'Les tranches déjà payées sont conservées ; le solde restant est réparti sur les nouvelles échéances.'
          : 'Répartissez le solde restant de l’élève. La somme des échéances doit correspondre exactement au solde.'
      }
      size="lg"
      footer={
        <>
          <div className="mr-auto text-xs text-slate-500">
            Solde à échelonner : <span className="font-semibold text-navy-900">{formatCurrency(remaining)}</span>
            {regenerated > 0 && regenerated !== remaining ? (
              <span className="ml-2 text-rose-600">Écart : {formatCurrency(regenerated - remaining)}</span>
            ) : null}
          </div>
          <Button variant="ghost" onClick={onClose}>
            Annuler
          </Button>
          <Button icon={<CalendarClock size={15} />} loading={saving} disabled={loading} onClick={() => void submit()}>
            {revisePlan ? 'Enregistrer la révision' : 'Créer l’échéancier'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {loading ? <p className="text-xs text-slate-400">Chargement du solde…</p> : null}
        <div className="grid gap-3 sm:grid-cols-3">
          <Select
            label="Répartition"
            value={mode}
            onChange={(event) => applyPreset(event.target.value as typeof mode)}
          >
            <option value="1">Régler en une fois</option>
            <option value="2">Régler en deux fois</option>
            <option value="3">Régler en trois fois</option>
            <option value="4">Régler en quatre fois</option>
            <option value="custom">Personnaliser les échéances</option>
          </Select>
          <Input
            label="Première échéance"
            type="date"
            value={firstDate}
            onChange={(event) => setFirstDate(event.target.value)}
            hint="Utilisée lors du choix d’un nombre de tranches."
          />
          <Input
            label="Écart en mois"
            type="number"
            min={1}
            max={12}
            value={frequency}
            onChange={(event) => setFrequency(event.target.value)}
            hint="Pour les tranches ajoutées manuellement."
          />
        </div>

        {mode !== 'custom' ? (
          <div className="rounded-lg border border-line bg-slate-50/60 p-3">
            <p className="text-xs font-semibold text-slate-600">Récapitulatif de la proposition automatique</p>
            <div className="mt-2 grid gap-1 text-[11px] text-slate-500 sm:grid-cols-2">
              {rows.map((row, index) => (
                <p key={index}>
                  Tranche {index + 1} : <strong className="text-slate-700">{formatCurrency(Number(row.amount))}</strong> —{' '}
                  {formatDate(row.dueDate)}
                </p>
              ))}
            </div>
          </div>
        ) : null}

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-slate-700">Échéances</p>
            <button type="button" className="text-xs font-medium text-royal-700 hover:underline" onClick={addRow}>
              + Ajouter une tranche
            </button>
          </div>
          {rows.map((row, index) => (
            <div key={index} className="flex flex-wrap items-end gap-2 rounded-lg border border-line p-2.5">
              <Badge tone="neutral">Tranche {index + 1}</Badge>
              <div className="min-w-[120px] flex-1">
                <Input
                  label="Montant (entier)"
                  type="number"
                  min={0}
                  step={1}
                  value={row.amount}
                  onChange={(event) => updateRow(index, { amount: event.target.value })}
                />
              </div>
              <div className="min-w-[140px]">
                <Input
                  label="Date limite"
                  type="date"
                  value={row.dueDate}
                  onChange={(event) => updateRow(index, { dueDate: event.target.value })}
                />
              </div>
              {rows.length > 1 ? (
                <Button variant="ghost" size="sm" onClick={() => removeRow(index)}>
                  Retirer
                </Button>
              ) : null}
            </div>
          ))}
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            label="Libellé de l’échéancier"
            value={label}
            onChange={(event) => setLabel(event.target.value)}
            placeholder={revisePlan ? 'Échéancier révisé' : 'Échéancier personnalisé'}
          />
          {revisePlan ? (
            <Input
              label="Motif de la modification"
              required
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="Ex. Demande du parent, difficultés financières"
            />
          ) : null}
        </div>
        {revisePlan ? (
          <p className="text-[11px] text-slate-400">
            L’ancien échéancier et les paiements déjà reçus restent conservés dans l’historique.
          </p>
        ) : null}
      </div>
    </Modal>
  );
}
