import { useEffect, useMemo, useState } from 'react';
import { BadgePercent, Download, Gift, Plus, Trash2 } from 'lucide-react';
import type { AcademicYear, Discount, FeeCategory, Student } from '@/types';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, CardBody } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Input } from '@/components/ui/Input';
import { Badge } from '@/components/ui/Badge';
import { Select } from '@/components/ui/Input';
import { SearchInput } from '@/components/ui/SearchInput';
import { StatCard } from '@/components/ui/StatCard';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { useAuth } from '@/hooks/useAuth';
import { useConfirm } from '@/hooks/useConfirm';
import { useDataVersion } from '@/hooks/useDataVersion';
import { useToast } from '@/hooks/useToast';
import { academicsService } from '@/services/academics.service';
import { studentsService } from '@/services/students.service';
import { discountsService, familyDiscountRulesService, type FamilyDiscountRule, feeCategoriesService } from '@/services/finance.service';
import { exportToExcel } from '@/utils/excel';
import { formatCurrency, formatDate, formatNumber } from '@/utils/format';
import { DiscountModal } from '@/modules/finance/DiscountModal';

const DISCOUNT_TYPE_LABELS: Record<Discount['type'], string> = {
  pourcentage: 'Pourcentage',
  montant: 'Montant fixe',
  bourse: 'Bourse',
  exoneration: 'Exonération',
};

function discountValueLabel(row: Discount): string {
  if (row.type === 'pourcentage') return `${formatNumber(row.value)} %`;
  if (row.type === 'montant') return formatCurrency(row.value);
  return DISCOUNT_TYPE_LABELS[row.type];
}

export function DiscountsPage() {
  const { can } = useAuth();
  const confirm = useConfirm();
  const toast = useToast();
  const version = useDataVersion();
  const canManage = can('finance.manage');

  const [years, setYears] = useState<AcademicYear[]>([]);
  const [categories, setCategories] = useState<FeeCategory[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [rows, setRows] = useState<Discount[]>([]);
  const [loading, setLoading] = useState(true);
  const [yearId, setYearId] = useState('');
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [familyRules, setFamilyRules] = useState<FamilyDiscountRule[]>([]);
  const [familyModalOpen, setFamilyModalOpen] = useState(false);
  const [familySaving, setFamilySaving] = useState(false);
  const [familyForm, setFamilyForm] = useState({
    academicYearId: '',
    fromChildRank: '2',
    type: 'pourcentage' as 'pourcentage' | 'montant',
    value: '10',
    scope: 'scolarite' as 'scolarite' | 'toutes',
  });

  useEffect(() => {
    let active = true;
    Promise.all([
      academicsService.listYears(),
      feeCategoriesService.list(true),
      studentsService.list(),
    ]).then(([yearList, categoryList, studentList]) => {
      if (!active) return;
      setYears(yearList);
      setCategories(categoryList);
      setStudents(studentList);
      setYearId((current) => current || yearList.find((year) => year.isActive)?.id || yearList[0]?.id || '');
    });
    return () => {
      active = false;
    };
  }, [version]);

  useEffect(() => {
    let active = true;
    familyDiscountRulesService
      .list({ academicYearId: yearId === 'all' ? undefined : yearId })
      .then((list) => {
        if (active) setFamilyRules(list);
      })
      .catch(() => undefined);
    setLoading(true);
    discountsService
      .list({ academicYearId: yearId || undefined })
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
  }, [yearId, version]);

  const studentName = (id: string) => {
    const student = students.find((item) => item.id === id);
    return student ? `${student.lastName} ${student.firstName}` : 'Élève supprimé';
  };
  const studentMatricule = (id: string) => students.find((item) => item.id === id)?.matricule ?? '—';
  const categoryName = (id: string | null) =>
    categories.find((category) => category.id === id)?.name ?? 'Toutes catégories';

  const filtered = useMemo(
    () =>
      rows.filter((row) =>
        search
          ? `${studentName(row.studentId)} ${studentMatricule(row.studentId)} ${row.reason}`
              .toLowerCase()
              .includes(search.toLowerCase())
          : true,
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, search, students],
  );

  const totals = useMemo(
    () => ({
      count: filtered.length,
      percentages: filtered.filter((row) => row.type === 'pourcentage').length,
      full: filtered.filter((row) => row.type === 'bourse' || row.type === 'exoneration').length,
      amount: filtered
        .filter((row) => row.type === 'montant')
        .reduce((sum, row) => sum + row.value, 0),
    }),
    [filtered],
  );

  const handleDelete = async (row: Discount) => {
    const ok = await confirm({
      title: 'Supprimer la réduction ?',
      message: `« ${row.reason} » — ${studentName(row.studentId)}. Les factures déjà émises ne sont pas recalculées.`,
      confirmLabel: 'Supprimer',
      danger: true,
    });
    if (!ok) return;
    try {
      await discountsService.remove(row.id);
      toast.success('Réduction supprimée.');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Suppression impossible.');
    }
  };

  const columns: Array<Column<Discount>> = [
    {
      key: 'student',
      header: 'Élève',
      render: (row) => (
        <div>
          <p className="font-medium text-navy-900">{studentName(row.studentId)}</p>
          <p className="text-2xs text-slate-500">{studentMatricule(row.studentId)}</p>
        </div>
      ),
    },
    {
      key: 'type',
      header: 'Type',
      render: (row) => (
        <Badge
          tone={
            row.type === 'bourse' || row.type === 'exoneration'
              ? 'success'
              : row.type === 'pourcentage'
                ? 'info'
                : 'neutral'
          }
        >
          {DISCOUNT_TYPE_LABELS[row.type]}
        </Badge>
      ),
    },
    { key: 'value', header: 'Valeur', render: (row) => discountValueLabel(row) },
    { key: 'scope', header: 'Portée', render: (row) => categoryName(row.categoryId) },
    { key: 'reason', header: 'Motif', render: (row) => <p className="max-w-xs whitespace-pre-line text-2xs text-slate-600">{row.reason}</p> },
    { key: 'validity', header: 'Validité', render: (row) => `${formatDate(row.validFrom)}${row.validTo ? ` → ${formatDate(row.validTo)}` : ''}` },
    { key: 'grantedBy', header: 'Accordée par', render: (row) => row.grantedBy },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (row) => (
        <Button variant="ghost" size="icon" title="Supprimer" disabled={!canManage} onClick={() => void handleDelete(row)}>
          <Trash2 size={14} />
        </Button>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Réductions et bourses"
        subtitle="Réductions accordées, bourses et exonérations, avec motif tracé et période de validité."
        actions={
          <>
            <Button
              variant="secondary"
              icon={<Download size={15} />}
              disabled={filtered.length === 0}
              onClick={() =>
                exportToExcel(
                  filtered.map((row) => ({
                    Élève: studentName(row.studentId),
                    Matricule: studentMatricule(row.studentId),
                    Type: DISCOUNT_TYPE_LABELS[row.type],
                    Valeur: discountValueLabel(row),
                    Catégorie: categoryName(row.categoryId),
                    Motif: row.reason,
                    Du: row.validFrom,
                    Au: row.validTo,
                    Accordée_par: row.grantedBy,
                  })),
                  'reductions-eduflow',
                  'Réductions',
                )
              }
            >
              Exporter
            </Button>
            <Button icon={<Plus size={15} />} onClick={() => setModalOpen(true)} disabled={!canManage}>
              Accorder une réduction
            </Button>
            <Button variant="secondary" onClick={() => setFamilyModalOpen(true)} disabled={!canManage}>
              Règles familiales
            </Button>
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Réductions accordées" value={formatNumber(totals.count)} icon={<BadgePercent size={15} />} />
        <StatCard label="Réductions en pourcentage" value={formatNumber(totals.percentages)} icon={<BadgePercent size={15} />} tone="royal" />
        <StatCard label="Bourses / exonérations" value={formatNumber(totals.full)} icon={<Gift size={15} />} tone="emerald" />
        <StatCard label="Réductions en montant" value={formatCurrency(totals.amount)} icon={<Gift size={15} />} tone="violet" />
      </div>

      <Card className="my-4">
        <CardBody className="grid gap-3 sm:grid-cols-[minmax(240px,1fr)_minmax(180px,0.4fr)]">
          <SearchInput value={search} onChange={setSearch} placeholder="Élève, matricule, motif…" />
          <Select label="Année scolaire" value={yearId} onChange={(event) => setYearId(event.target.value)}>
            <option value="all">Toutes les années</option>
            {years.map((year) => (
              <option key={year.id} value={year.id}>
                {year.name}
              </option>
            ))}
          </Select>
        </CardBody>
      </Card>

      <Card>
        <CardBody className="p-0">
          <DataTable
            columns={columns}
            data={filtered}
            rowKey={(row) => row.id}
            loading={loading}
            emptyTitle="Aucune réduction"
            emptyDescription="Accordez une bourse, une exonération ou une réduction à un élève."
          />
        </CardBody>
      </Card>

      <DiscountModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        onSaved={() => setModalOpen(false)}
        students={students}
        years={years}
        categories={categories}
        defaultYearId={yearId === 'all' ? undefined : yearId}
      />

      <Modal
        open={familyModalOpen}
        onClose={() => setFamilyModalOpen(false)}
        title="Règles de réduction familiale automatique"
        description="Appliquées automatiquement à l'inscription selon le rang de l'enfant dans la fratrie."
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setFamilyModalOpen(false)}>
              Fermer
            </Button>
            <Button
              loading={familySaving}
              onClick={async () => {
                setFamilySaving(true);
                try {
                  await familyDiscountRulesService.create({
                    academicYearId: familyForm.academicYearId || null,
                    fromChildRank: Number(familyForm.fromChildRank) || 2,
                    type: familyForm.type,
                    value: Number(familyForm.value) || 0,
                    scope: familyForm.scope,
                    categoryIds: [],
                    active: true,
                  });
                  toast.success('Règle enregistrée.');
                  const list = await familyDiscountRulesService.list({
                    academicYearId: yearId === 'all' ? undefined : yearId,
                  });
                  setFamilyRules(list);
                } catch (error) {
                  toast.error(error instanceof Error ? error.message : 'Enregistrement impossible.');
                } finally {
                  setFamilySaving(false);
                }
              }}
            >
              Ajouter la règle
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Select
              label="Année scolaire (vide = toutes)"
              value={familyForm.academicYearId}
              onChange={(event) => setFamilyForm((current) => ({ ...current, academicYearId: event.target.value }))}
            >
              <option value="">Toutes les années</option>
              {years.map((year) => (
                <option key={year.id} value={year.id}>
                  {year.name}
                </option>
              ))}
            </Select>
            <Input
              label="À partir du (rang)"
              type="number"
              min={2}
              value={familyForm.fromChildRank}
              onChange={(event) => setFamilyForm((current) => ({ ...current, fromChildRank: event.target.value }))}
            />
            <Select
              label="Type"
              value={familyForm.type}
              onChange={(event) => setFamilyForm((current) => ({ ...current, type: event.target.value as 'pourcentage' | 'montant' }))}
            >
              <option value="pourcentage">Pourcentage</option>
              <option value="montant">Montant fixe</option>
            </Select>
            <Input
              label={familyForm.type === 'pourcentage' ? 'Pourcentage (%)' : 'Montant (FCFA)'}
              type="number"
              min={0}
              value={familyForm.value}
              onChange={(event) => setFamilyForm((current) => ({ ...current, value: event.target.value }))}
            />
            <Select
              label="Portée"
              value={familyForm.scope}
              onChange={(event) => setFamilyForm((current) => ({ ...current, scope: event.target.value as 'scolarite' | 'toutes' }))}
            >
              <option value="scolarite">Scolarité uniquement</option>
              <option value="toutes">Toutes les catégories</option>
            </Select>
          </div>
          <div className="divide-y divide-slate-100 rounded-lg border border-line">
            {familyRules.length === 0 ? (
              <p className="px-3 py-4 text-xs text-slate-400">Aucune règle configurée.</p>
            ) : (
              familyRules.map((rule) => (
                <div key={rule.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
                  <div className="text-xs">
                    <p className="font-medium text-slate-800">
                      À partir du {rule.fromChildRank}e enfant — {rule.type === 'pourcentage' ? `${rule.value} %` : formatCurrency(rule.value)}
                    </p>
                    <p className="text-slate-400">
                      {rule.scope === 'scolarite' ? 'Scolarité' : 'Toutes catégories'} · {rule.academicYearId ? 'Année spécifique' : 'Toutes années'}
                    </p>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    title="Supprimer"
                    disabled={!canManage}
                    onClick={async () => {
                      try {
                        await familyDiscountRulesService.remove(rule.id);
                        setFamilyRules((current) => current.filter((item) => item.id !== rule.id));
                        toast.success('Règle supprimée.');
                      } catch (error) {
                        toast.error(error instanceof Error ? error.message : 'Suppression impossible.');
                      }
                    }}
                  >
                    <Trash2 size={14} />
                  </Button>
                </div>
              ))
            )}
          </div>
        </div>
      </Modal>
    </>
  );
}
