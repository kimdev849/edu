import { useEffect, useMemo, useState } from 'react';
import { Pencil, Plus, Save, Trash2 } from 'lucide-react';
import type { AcademicYear, Level, PaymentPolicy, SchoolClass } from '@/types';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Input, Select } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Toggle } from '@/components/ui/Toggle';
import { useAuth } from '@/hooks/useAuth';
import { useConfirm } from '@/hooks/useConfirm';
import { useToast } from '@/hooks/useToast';
import { academicsService } from '@/services/academics.service';
import { paymentPoliciesService } from '@/services/finance.service';
import { formatCurrency, formatDateTime } from '@/utils/format';

interface PolicyForm {
  id: string;
  academicYearId: string;
  levelId: string;
  classId: string;
  minInitialType: 'montant' | 'pourcentage';
  minInitialValue: string;
  defaultInstallments: string;
  frequencyMonths: string;
  defaultDueDates: string;
  allowFreePayment: boolean;
  allowInstallments: boolean;
  allowDeferral: boolean;
  allowScheduleEdit: boolean;
  allowEnrollWithoutPayment: boolean;
}

const emptyForm = (yearId: string): PolicyForm => ({
  id: '',
  academicYearId: yearId,
  levelId: '',
  classId: '',
  minInitialType: 'montant',
  minInitialValue: '0',
  defaultInstallments: '3',
  frequencyMonths: '1',
  defaultDueDates: '',
  allowFreePayment: true,
  allowInstallments: true,
  allowDeferral: true,
  allowScheduleEdit: true,
  allowEnrollWithoutPayment: true,
});

export function PaymentPoliciesPage() {
  const { can } = useAuth();
  const confirm = useConfirm();
  const toast = useToast();
  const canManage = can('finance.manage');
  const [years, setYears] = useState<AcademicYear[]>([]);
  const [levels, setLevels] = useState<Level[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [policies, setPolicies] = useState<PaymentPolicy[]>([]);
  const [yearId, setYearId] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [modal, setModal] = useState<PolicyForm | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([academicsService.listYears(), academicsService.overview()]).then(([yearList, overview]) => {
      if (!active) return;
      setYears(yearList);
      setLevels(overview.levels);
      setClasses(overview.classes);
      setYearId((current) => current || yearList.find((year) => year.isActive)?.id || yearList[0]?.id || '');
    });
    return () => {
      active = false;
    };
  }, []);

  const load = async () => {
    if (!yearId) return;
    setLoading(true);
    try {
      const data = await paymentPoliciesService.list({ academicYearId: yearId });
      setPolicies(data.policies);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Chargement impossible.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [yearId]);

  const yearClasses = useMemo(
    () => classes.filter((item) => item.academicYearId === yearId),
    [classes, yearId],
  );

  const openModal = (policy?: PaymentPolicy) => {
    if (policy) {
      setModal({
        id: policy.id,
        academicYearId: policy.academicYearId,
        levelId: policy.levelId ?? '',
        classId: policy.classId ?? '',
        minInitialType: policy.minInitialType,
        minInitialValue: String(policy.minInitialValue),
        defaultInstallments: String(policy.defaultInstallments),
        frequencyMonths: String(policy.frequencyMonths),
        defaultDueDates: policy.defaultDueDates.join(', '),
        allowFreePayment: policy.allowFreePayment,
        allowInstallments: policy.allowInstallments,
        allowDeferral: policy.allowDeferral,
        allowScheduleEdit: policy.allowScheduleEdit,
        allowEnrollWithoutPayment: policy.allowEnrollWithoutPayment,
      });
    } else {
      setModal(emptyForm(yearId));
    }
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!modal) return;
    setBusy(true);
    try {
      await paymentPoliciesService.save({
        id: modal.id || undefined,
        academicYearId: modal.academicYearId,
        levelId: modal.levelId || null,
        classId: modal.classId || null,
        minInitialType: modal.minInitialType,
        minInitialValue: Number(modal.minInitialValue) || 0,
        defaultInstallments: Number(modal.defaultInstallments) || 1,
        frequencyMonths: Number(modal.frequencyMonths) || 1,
        defaultDueDates: modal.defaultDueDates
          .split(/[,\n;]/)
          .map((value) => value.trim())
          .filter((value) => /^\d{4}-\d{2}-\d{2}$/.test(value)),
        allowFreePayment: modal.allowFreePayment,
        allowInstallments: modal.allowInstallments,
        allowDeferral: modal.allowDeferral,
        allowScheduleEdit: modal.allowScheduleEdit,
        allowEnrollWithoutPayment: modal.allowEnrollWithoutPayment,
      });
      toast.success(modal.id ? 'Politique mise à jour. Les plans existants ne sont pas modifiés.' : 'Politique créée.');
      setModal(null);
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Enregistrement impossible.');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (policy: PaymentPolicy) => {
    const ok = await confirm({
      title: 'Supprimer la politique',
      message: 'Les plans de paiement déjà enregistrés ne seront pas modifiés.',
      confirmLabel: 'Supprimer',
      danger: true,
    });
    if (!ok) return;
    try {
      await paymentPoliciesService.remove(policy.id);
      toast.success('Politique supprimée.');
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Suppression impossible.');
    }
  };

  const scopeLabel = (policy: PaymentPolicy) => {
    if (policy.classId) return `Classe ${classes.find((item) => item.id === policy.classId)?.name ?? '—'}`;
    if (policy.levelId) return `Niveau ${levels.find((item) => item.id === policy.levelId)?.name ?? '—'}`;
    return 'Tout l’établissement';
  };

  const minLabel = (policy: PaymentPolicy) =>
    policy.minInitialType === 'pourcentage'
      ? `${policy.minInitialValue} % du net`
      : formatCurrency(policy.minInitialValue);

  return (
    <>
      <PageHeader
        eyebrow="Paramètres financiers"
        title="Politique de paiement"
        subtitle="Minimum à l’inscription, tranches par défaut, échéances et autorisations. Les modifications n’altèrent jamais les plans déjà enregistrés."
        actions={
          canManage ? (
            <Button icon={<Plus size={15} />} onClick={() => openModal()}>
              Nouvelle politique
            </Button>
          ) : null
        }
      />

      <Card className="mb-4">
        <CardBody className="flex flex-wrap items-end gap-3">
          <div className="min-w-[220px]">
            <Select label="Année scolaire" value={yearId} onChange={(event) => setYearId(event.target.value)}>
              {years.map((year) => (
                <option key={year.id} value={year.id}>
                  {year.name} {year.isActive ? '(active)' : ''}
                </option>
              ))}
            </Select>
          </div>
          <p className="pb-2 text-xs text-slate-500">
            Priorité d’application : classe, puis niveau, puis politique générale de l’établissement.
          </p>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title={`Politiques configurées (${policies.length})`} subtitle="Une politique par périmètre et par année scolaire." />
        {loading ? (
          <CardBody className="text-xs text-slate-400">Chargement…</CardBody>
        ) : policies.length === 0 ? (
          <CardBody className="text-xs text-slate-400">
            Aucune politique : les valeurs par défaut s’appliquent (paiement libre, échéanciers et inscription sans versement autorisés).
          </CardBody>
        ) : (
          <div className="divide-y divide-slate-100">
            {policies.map((policy) => (
              <div key={policy.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-medium text-slate-800">{scopeLabel(policy)}</p>
                    <Badge tone="royal">Min. inscription : {minLabel(policy)}</Badge>
                    <Badge tone="neutral">{policy.defaultInstallments} tranche(s) · tous les {policy.frequencyMonths} mois</Badge>
                    {policy.allowEnrollWithoutPayment ? <Badge tone="success">Sans versement autorisé</Badge> : <Badge tone="warning">Versement obligatoire</Badge>}
                  </div>
                  <p className="mt-1 text-[11px] text-slate-400">
                    {[
                      policy.allowFreePayment ? 'Paiement libre' : null,
                      policy.allowInstallments ? 'Échéanciers' : null,
                      policy.allowDeferral ? 'Reports autorisés' : null,
                      policy.allowScheduleEdit ? 'Modification des échéanciers' : null,
                    ]
                      .filter(Boolean)
                      .join(' · ') || 'Aucune option'}
                    {policy.defaultDueDates.length > 0 ? ` · échéances proposées : ${policy.defaultDueDates.join(', ')}` : ''}
                    {' · '}mise à jour {formatDateTime(policy.updatedAt)} par {policy.updatedBy}
                  </p>
                </div>
                {canManage ? (
                  <div className="flex gap-1.5">
                    <Button variant="ghost" size="sm" icon={<Pencil size={14} />} onClick={() => openModal(policy)}>
                      Modifier
                    </Button>
                    <button
                      type="button"
                      onClick={() => void remove(policy)}
                      className="rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      aria-label="Supprimer la politique"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </Card>

      <Modal
        open={Boolean(modal)}
        onClose={() => setModal(null)}
        title={modal?.id ? 'Modifier la politique de paiement' : 'Nouvelle politique de paiement'}
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setModal(null)}>
              Annuler
            </Button>
            <Button type="submit" form="policy-form" icon={<Save size={15} />} loading={busy}>
              Enregistrer
            </Button>
          </>
        }
      >
        {modal ? (
          <form id="policy-form" onSubmit={submit} className="space-y-4" noValidate>
            <div className="grid gap-3 sm:grid-cols-3">
              <Select
                label="Année scolaire"
                value={modal.academicYearId}
                onChange={(event) => setModal({ ...modal, academicYearId: event.target.value })}
              >
                {years.map((year) => (
                  <option key={year.id} value={year.id}>
                    {year.name}
                  </option>
                ))}
              </Select>
              <Select
                label="Niveau (optionnel)"
                value={modal.levelId}
                onChange={(event) => setModal({ ...modal, levelId: event.target.value, classId: '' })}
              >
                <option value="">Tous les niveaux</option>
                {levels.map((level) => (
                  <option key={level.id} value={level.id}>
                    {level.name}
                  </option>
                ))}
              </Select>
              <Select
                label="Classe (optionnel)"
                value={modal.classId}
                onChange={(event) => setModal({ ...modal, classId: event.target.value })}
              >
                <option value="">Toutes les classes</option>
                {yearClasses
                  .filter((item) => !modal.levelId || item.levelId === modal.levelId)
                  .map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
              </Select>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Select
                label="Type de minimum à l’inscription"
                value={modal.minInitialType}
                onChange={(event) =>
                  setModal({ ...modal, minInitialType: event.target.value as PolicyForm['minInitialType'] })
                }
              >
                <option value="montant">Montant fixe (FCFA)</option>
                <option value="pourcentage">Pourcentage du net (%)</option>
              </Select>
              <Input
                label={modal.minInitialType === 'pourcentage' ? 'Pourcentage minimum' : 'Montant minimum (entier)'}
                type="number"
                min={0}
                step={1}
                value={modal.minInitialValue}
                onChange={(event) => setModal({ ...modal, minInitialValue: event.target.value })}
              />
              <Input
                label="Nombre de tranches proposé par défaut"
                type="number"
                min={1}
                max={24}
                value={modal.defaultInstallments}
                onChange={(event) => setModal({ ...modal, defaultInstallments: event.target.value })}
              />
              <Input
                label="Fréquence (mois entre deux échéances)"
                type="number"
                min={1}
                max={12}
                value={modal.frequencyMonths}
                onChange={(event) => setModal({ ...modal, frequencyMonths: event.target.value })}
              />
              <Input
                label="Dates d’échéance proposées (AAAA-MM-JJ, séparées par des virgules)"
                value={modal.defaultDueDates}
                onChange={(event) => setModal({ ...modal, defaultDueDates: event.target.value })}
                placeholder="2026-11-30, 2026-12-31, 2027-01-31"
                fieldClassName="sm:col-span-2"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Toggle
                checked={modal.allowFreePayment}
                onChange={(checked) => setModal({ ...modal, allowFreePayment: checked })}
                label="Paiement libre / partiel"
                description="Tout montant inférieur ou égal au solde restant."
              />
              <Toggle
                checked={modal.allowInstallments}
                onChange={(checked) => setModal({ ...modal, allowInstallments: checked })}
                label="Échéanciers personnalisés"
              />
              <Toggle
                checked={modal.allowDeferral}
                onChange={(checked) => setModal({ ...modal, allowDeferral: checked })}
                label="Report d’échéance"
              />
              <Toggle
                checked={modal.allowScheduleEdit}
                onChange={(checked) => setModal({ ...modal, allowScheduleEdit: checked })}
                label="Modification des échéanciers"
              />
              <Toggle
                checked={modal.allowEnrollWithoutPayment}
                onChange={(checked) => setModal({ ...modal, allowEnrollWithoutPayment: checked })}
                label="Inscription sans paiement immédiat"
                description="Autorise un versement initial nul."
              />
            </div>
            <p className="text-[11px] text-slate-400">
              Les factures et échéanciers déjà générés restent inchangés lors d’une modification de politique.
            </p>
          </form>
        ) : null}
      </Modal>
    </>
  );
}
