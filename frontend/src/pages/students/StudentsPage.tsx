import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowRightLeft,
  Download,
  Eye,
  Filter,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import type { Gender, Level, SchoolClass, Student, StudentStatus } from '@/types';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, CardBody } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Avatar } from '@/components/ui/Avatar';
import { SearchInput } from '@/components/ui/SearchInput';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { Pagination } from '@/components/ui/Pagination';
import { useAuth } from '@/hooks/useAuth';
import { useDataVersion } from '@/hooks/useDataVersion';
import { useConfirm } from '@/hooks/useConfirm';
import { useToast } from '@/hooks/useToast';
import { studentsService } from '@/services/students.service';
import { academicsService } from '@/services/academics.service';
import { StudentFormModal } from '@/modules/students/StudentFormModal';
import { StudentImportModal } from '@/modules/students/StudentImportModal';
import { StudentTransferModal } from '@/modules/students/StudentTransferModal';
import {
  GENDER_LABELS,
  STUDENT_STATUS_LABELS,
  STUDENT_STATUS_TONES,
} from '@/config/labels';
import { exportToExcel } from '@/utils/excel';
import { formatDate, normalize } from '@/utils/format';

export function StudentsPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { can } = useAuth();
  const confirm = useConfirm();
  const toast = useToast();
  const version = useDataVersion();
  const [students, setStudents] = useState<Student[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [levels, setLevels] = useState<Level[]>([]);
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);
  const [search, setSearch] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [classFilter, setClassFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<StudentStatus | ''>('');
  const [genderFilter, setGenderFilter] = useState<Gender | ''>('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [formOpen, setFormOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [editing, setEditing] = useState<Student | null>(null);
  const [transferring, setTransferring] = useState<Student | null>(null);

  const canManage = can('students.manage');

  useEffect(() => {
    if (!canManage || searchParams.get('new') !== '1') return;
    setEditing(null);
    setFormOpen(true);
    const next = new URLSearchParams(searchParams);
    next.delete('new');
    setSearchParams(next, { replace: true });
  }, [canManage, searchParams, setSearchParams]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all([studentsService.list(), academicsService.overview()])
      .then(([studentList, overview]) => {
        if (!active) return;
        setStudents(studentList.sort((a, b) => a.lastName.localeCompare(b.lastName)));
        setClasses(overview.classes);
        setLevels(overview.levels);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [version, reloadKey]);

  useEffect(() => {
    setPage(1);
  }, [search, classFilter, statusFilter, genderFilter, pageSize]);

  const classNames = useMemo(() => new Map(classes.map((item) => [item.id, item.name])), [classes]);

  const filtered = useMemo(
    () =>
      students.filter((student) => {
        if (classFilter && student.classId !== classFilter) return false;
        if (statusFilter && student.status !== statusFilter) return false;
        if (genderFilter && student.gender !== genderFilter) return false;
        if (search) {
          const haystack = normalize(
            `${student.firstName} ${student.lastName} ${student.matricule} ${student.parentName} ${student.parentPhone}`,
          );
          if (!haystack.includes(normalize(search))) return false;
        }
        return true;
      }),
    [students, classFilter, statusFilter, genderFilter, search],
  );

  const paged = filtered.slice((page - 1) * pageSize, page * pageSize);
  const activeCount = students.filter((student) => student.status === 'actif').length;
  const girlsCount = students.filter((student) => student.gender === 'F').length;
  const activeFilters = [classFilter, statusFilter, genderFilter].filter(Boolean).length;

  const refresh = () => setReloadKey((key) => key + 1);

  const handleDelete = async (student: Student) => {
    const confirmed = await confirm({
      title: 'Supprimer le dossier ?',
      message: `Le dossier de ${student.firstName} ${student.lastName} (${student.matricule}) sera supprimé, ainsi que ses notes, présences et faits disciplinaires. L’historique financier (factures, paiements, reçus) est conservé. Cette action est irréversible.`,
      confirmLabel: 'Supprimer',
      danger: true,
    });
    if (!confirmed) return;
    try {
      await studentsService.remove(student.id);
      toast.success('Le dossier élève a été supprimé.');
      refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Suppression impossible.');
    }
  };

  const handleExport = () => {
    if (filtered.length === 0) {
      toast.error('Aucun élève à exporter avec les filtres actuels.');
      return;
    }
    exportToExcel(
      filtered.map((student) => ({
        Matricule: student.matricule,
        Nom: student.lastName,
        Prénom: student.firstName,
        Sexe: GENDER_LABELS[student.gender],
        'Date de naissance': formatDate(student.birthDate),
        Classe: classNames.get(student.classId ?? '') ?? 'Non affecté',
        Statut: STUDENT_STATUS_LABELS[student.status],
        'Parent / tuteur': student.parentName,
        Téléphone: student.parentPhone,
        Inscription: formatDate(student.enrollmentDate),
      })),
      'eleves-eduflow.xlsx',
      'Élèves',
    );
    toast.success(`${filtered.length} élève(s) exporté(s) vers Excel.`);
  };

  const columns: Array<Column<Student>> = [
    {
      key: 'student',
      header: 'Élève',
      render: (student) => (
        <div className="flex items-center gap-2.5">
          <Avatar firstName={student.firstName} lastName={student.lastName} size="md" />
          <div className="min-w-0">
            <p className="truncate font-medium text-slate-800">
              {student.lastName} {student.firstName}
            </p>
            <p className="text-[11px] text-slate-400">
              {student.matricule} · {GENDER_LABELS[student.gender]}
            </p>
          </div>
        </div>
      ),
    },
    {
      key: 'class',
      header: 'Classe',
      render: (student) => (
        <span className="text-sm text-slate-600">{classNames.get(student.classId ?? '') ?? 'Non affecté'}</span>
      ),
    },
    {
      key: 'parent',
      header: 'Parent / tuteur',
      render: (student) => (
        <div className="min-w-0">
          <p className="truncate text-xs font-medium text-slate-700">{student.parentName || '—'}</p>
          <p className="text-[11px] text-slate-400">{student.parentPhone || '—'}</p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Statut',
      render: (student) => (
        <Badge tone={STUDENT_STATUS_TONES[student.status]} dot>
          {STUDENT_STATUS_LABELS[student.status]}
        </Badge>
      ),
    },
    {
      key: 'enrollment',
      header: 'Inscription',
      render: (student) => <span className="text-xs text-slate-500">{formatDate(student.enrollmentDate)}</span>,
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (student) => (
        <div className="flex flex-col items-end gap-1.5" onClick={(event) => event.stopPropagation()}>
          <button
            type="button"
            onClick={() => navigate(`/students/${student.id}`)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-white px-2.5 py-1.5 text-[11px] font-semibold text-royal-700 transition hover:border-royal-200 hover:bg-royal-50"
            aria-label={`Voir la fiche de ${student.firstName} ${student.lastName}`}
          >
            <Eye size={14} /> Voir la fiche
          </button>
          {canManage ? (
            <details className="w-full max-w-[132px] text-left">
              <summary className="flex cursor-pointer list-none items-center justify-end gap-1 rounded-lg px-1.5 py-1 text-[10px] font-medium text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 [&::-webkit-details-marker]:hidden">
                <MoreHorizontal size={14} /> Plus d’actions
              </summary>
              <div className="mt-1 space-y-0.5 rounded-lg border border-line bg-white p-1 shadow-card">
                <button
                  type="button"
                  onClick={() => setTransferring(student)}
                  className="flex w-full items-center gap-1.5 rounded px-2 py-1.5 text-left text-[10px] font-medium text-slate-600 transition hover:bg-slate-50"
                >
                  <ArrowRightLeft size={12} /> Changer de classe
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditing(student);
                    setFormOpen(true);
                  }}
                  className="flex w-full items-center gap-1.5 rounded px-2 py-1.5 text-left text-[10px] font-medium text-slate-600 transition hover:bg-slate-50"
                >
                  <Pencil size={12} /> Modifier le dossier
                </button>
                <button
                  type="button"
                  onClick={() => void handleDelete(student)}
                  className="flex w-full items-center gap-1.5 rounded px-2 py-1.5 text-left text-[10px] font-medium text-rose-600 transition hover:bg-rose-50"
                >
                  <Trash2 size={12} /> Supprimer
                </button>
              </div>
            </details>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        eyebrow="Scolarité"
        title="Gestion des élèves"
        subtitle="Inscrivez, recherchez et suivez les dossiers des élèves de l’établissement."
        actions={
          <>
            {canManage ? (
              <Button
                icon={<Plus size={15} />}
                onClick={() => {
                  setEditing(null);
                  setFormOpen(true);
                }}
              >
                Inscrire un élève
              </Button>
            ) : null}
            <Button variant="outline" icon={<Download size={15} />} onClick={handleExport}>
              Exporter
            </Button>
            {canManage ? (
              <Button variant="outline" icon={<Upload size={15} />} onClick={() => setImportOpen(true)}>
                Importer
              </Button>
            ) : null}
          </>
        }
      />

      <Card>
        <CardBody className="border-b border-slate-100">
          <div className="flex flex-wrap items-center gap-2">
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Rechercher par nom, matricule, parent ou téléphone…"
              className="min-w-[220px] flex-1"
            />
            <Button
              variant={filtersOpen || activeFilters > 0 ? 'secondary' : 'outline'}
              icon={<Filter size={15} />}
              onClick={() => setFiltersOpen((current) => !current)}
              aria-expanded={filtersOpen}
            >
              Filtres{activeFilters > 0 ? ` (${activeFilters})` : ''}
            </Button>
            <Button
              variant="ghost"
              icon={<RefreshCw size={14} className={loading ? 'animate-spin' : ''} />}
              onClick={refresh}
              aria-label="Actualiser la liste des élèves"
            >
              Actualiser
            </Button>
          </div>

          {filtersOpen ? (
            <div className="mt-3 grid gap-2.5 border-t border-line/70 pt-3 sm:grid-cols-3">
              <select
                value={classFilter}
                onChange={(event) => setClassFilter(event.target.value)}
                aria-label="Filtrer par classe"
                className="h-10 rounded-lg border border-line bg-white px-3 text-sm text-slate-600 focus:border-royal-400 focus:outline-none focus:ring-4 focus:ring-royal-100"
              >
                <option value="">Toutes les classes</option>
                {classes.map((schoolClass) => (
                  <option key={schoolClass.id} value={schoolClass.id}>
                    {schoolClass.name}
                  </option>
                ))}
              </select>
              <select
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value as StudentStatus | '')}
                aria-label="Filtrer par statut"
                className="h-10 rounded-lg border border-line bg-white px-3 text-sm text-slate-600 focus:border-royal-400 focus:outline-none focus:ring-4 focus:ring-royal-100"
              >
                <option value="">Tous les statuts</option>
                {Object.entries(STUDENT_STATUS_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
              <select
                value={genderFilter}
                onChange={(event) => setGenderFilter(event.target.value as Gender | '')}
                aria-label="Filtrer par sexe"
                className="h-10 rounded-lg border border-line bg-white px-3 text-sm text-slate-600 focus:border-royal-400 focus:outline-none focus:ring-4 focus:ring-royal-100"
              >
                <option value="">Tous les sexes</option>
                <option value="M">Masculin</option>
                <option value="F">Féminin</option>
              </select>
            </div>
          ) : null}

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Badge tone="royal">
              <Users size={11} /> {filtered.length} élève{filtered.length > 1 ? 's' : ''}
            </Badge>
            <span className="text-[11px] text-slate-400">sur {students.length} dossier{students.length > 1 ? 's' : ''}</span>
            <Badge tone="success" dot>
              {activeCount} actifs
            </Badge>
            <Badge tone="teal">{girlsCount} filles</Badge>
          </div>
        </CardBody>

        <DataTable
          columns={columns}
          data={paged}
          rowKey={(student) => student.id}
          loading={loading}
          onRowClick={(student) => navigate(`/students/${student.id}`)}
          emptyTitle="Aucun élève trouvé"
          emptyDescription={
            students.length === 0
              ? 'Commencez par inscrire un élève ou importez votre liste depuis Excel.'
              : 'Modifiez vos filtres pour retrouver un élève.'
          }
          footer={<Pagination page={page} pageSize={pageSize} total={filtered.length} onPageChange={setPage} onPageSizeChange={setPageSize} />}
        />
      </Card>

      <StudentFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        student={editing}
        classes={classes}
        levels={levels}
        onSaved={refresh}
      />
      <StudentImportModal open={importOpen} onClose={() => setImportOpen(false)} onImported={refresh} />
      <StudentTransferModal
        open={Boolean(transferring)}
        onClose={() => setTransferring(null)}
        student={transferring}
        classes={classes}
        onSaved={refresh}
      />
    </>
  );
}
