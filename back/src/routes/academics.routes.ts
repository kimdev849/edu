import { Router } from 'express';
import type { Response } from 'express';
import type {
  AcademicYear,
  AppreciationBand,
  Cycle,
  EvaluationType,
  GradeType,
  GradingSettings,
  Level,
  PeriodKind,
  ReportCardCoefficientOverride,
  ReportCardSnapshot,
  SchoolClass,
  Serie,
  Subject,
  SubjectCoefficient,
  Term,
} from '../types';
import { getDb, saveDb } from '../db/store';
import { currentUser, requireAuth, requirePermission } from '../middleware/auth';
import { asyncHandler, assert } from '../middleware/http';
import { logActivity } from '../services/activity';
import { allEvaluationTypes, buildReportCard, computeClassRankingForTerm, gradingSettingsOf, resolveSubjectCoefficient, subjectsForClass } from '../utils/grading';
import { missingPrimaryMonthlyTerms } from '../db/defaults';
import { syncClassFeeStructures } from '../utils/finance';
import { todayIso, uid } from '../utils/format';

export const academicsRouter = Router();

academicsRouter.use(requireAuth);

const CYCLES: Cycle[] = ['maternelle', 'primaire', 'college', 'lycee'];
const PERIOD_KINDS: PeriodKind[] = ['mois', 'trimestre', 'semestre', 'personnalise'];
const LEGACY_GRADE_TYPES = ['devoir', 'composition'];

// ---------------------------------------------------------------------------
// Portée de l'enseignant
// ---------------------------------------------------------------------------

interface TeacherScope {
  classIds: Set<string>;
  subjectIds: Set<string>;
}

function teacherScope(db: ReturnType<typeof getDb>, res: Response): TeacherScope | null {
  const session = currentUser(res);
  if (session.role !== 'teacher') return null;
  const account = db.users.find((user) => user.id === session.id);
  const staff = account?.staffId ? db.staff.find((member) => member.id === account.staffId) : undefined;
  return {
    classIds: new Set(staff?.classIds ?? []),
    subjectIds: new Set(staff?.subjectIds ?? []),
  };
}

function assertClassAllowed(db: ReturnType<typeof getDb>, res: Response, classId: string): void {
  const scope = teacherScope(db, res);
  if (!scope) return;
  assert(scope.classIds.has(classId), 403, 'Cette classe ne fait pas partie de vos classes affectées.');
}

function assertSubjectAllowed(db: ReturnType<typeof getDb>, res: Response, subjectId: string): void {
  const scope = teacherScope(db, res);
  if (!scope) return;
  assert(scope.subjectIds.has(subjectId), 403, 'Cette matière ne fait pas partie de vos matières affectées.');
}

// ---------------------------------------------------------------------------
// Validation des périodes et entrées
// ---------------------------------------------------------------------------

function validateTermPayload(input: Partial<Term>, academicYearId: string, order: number): void {
  assert(typeof input.name === 'string' && input.name.trim(), 400, 'Le nom de la période est obligatoire.');
  assert(academicYearId, 400, 'L’année scolaire est obligatoire.');
  assert(typeof input.startDate === 'string' && input.startDate, 400, 'La date de début est obligatoire.');
  assert(typeof input.endDate === 'string' && input.endDate, 400, 'La date de fin est obligatoire.');
  assert(input.startDate <= input.endDate, 400, 'La date de fin doit être postérieure ou égale à la date de début.');
  if (input.kind !== undefined) {
    assert(PERIOD_KINDS.includes(input.kind), 400, 'Type de période invalide.');
  }
  if (input.cycle !== undefined && input.cycle !== null) {
    assert(CYCLES.includes(input.cycle), 400, 'Cycle invalide.');
  }
  if (input.kind === 'mois') {
    assert(typeof input.month === 'string' && /^\d{4}-\d{2}$/.test(input.month), 400, 'Le mois (AAAA-MM) est obligatoire pour une période mensuelle.');
  }
  if (input.weight !== undefined) {
    assert(Number.isFinite(Number(input.weight)) && Number(input.weight) > 0, 400, 'Le poids de la période doit être supérieur à 0.');
  }
  assert(Number.isFinite(order) && order >= 0, 400, 'Ordre de période invalide.');
}

function normalizeCoefficients(value: unknown, db: ReturnType<typeof getDb>): SubjectCoefficient[] {
  if (value === undefined) return [];
  assert(Array.isArray(value), 400, 'Les coefficients doivent être une liste.');
  const seen = new Set<string>();
  const result: SubjectCoefficient[] = [];
  value.forEach((raw) => {
    const entry = raw as Partial<SubjectCoefficient>;
    assert(typeof entry.levelId === 'string' && db.levels.some((level) => level.id === entry.levelId), 400, 'Niveau de coefficient introuvable.');
    const serieId = entry.serieId ?? null;
    if (serieId) {
      assert(db.series.some((serie) => serie.id === serieId), 400, 'Série de coefficient introuvable.');
    }
    const classId = entry.classId ?? null;
    if (classId) {
      const schoolClass = db.classes.find((item) => item.id === classId);
      assert(schoolClass, 400, 'Classe de coefficient introuvable.');
      assert(schoolClass.levelId === entry.levelId, 400, 'Le coefficient de classe doit correspondre au niveau de la classe.');
    }
    const coefficient = Number(entry.coefficient);
    assert(Number.isFinite(coefficient) && coefficient > 0, 400, 'Le coefficient doit être supérieur à 0.');
    const key = classId ? `class::${classId}` : `${entry.levelId}::${serieId ?? ''}`;
    if (seen.has(key)) return;
    seen.add(key);
    result.push({ levelId: entry.levelId, serieId, classId, coefficient });
  });
  return result;
}

academicsRouter.get(
  '/overview',
  requireAuth,
  asyncHandler(async (_req, res) => {
    const db = getDb();
    const scope = teacherScope(db, res);
    const classes = scope
      ? db.classes.filter((schoolClass) => scope.classIds.has(schoolClass.id))
      : db.classes;
    res.json({
      years: db.academicYears,
      terms: db.terms,
      levels: db.levels,
      classes,
      subjects: db.subjects,
      series: db.series ?? [],
      evaluationTypes: allEvaluationTypes(db),
      gradingSettings: gradingSettingsOf(db),
    });
  }),
);

// ---------------------------------------------------------------------------
// Années scolaires
// ---------------------------------------------------------------------------

academicsRouter.get(
  '/years',
  requireAuth,
  asyncHandler(async (_req, res) => {
    res.json(getDb().academicYears);
  }),
);

academicsRouter.post(
  '/years',
  requirePermission('academics.manage'),
  asyncHandler(async (req, res) => {
    const input = (req.body ?? {}) as Partial<AcademicYear>;
    assert(typeof input.name === 'string' && input.name.trim(), 400, 'Le nom de l’année est obligatoire.');
    assert(typeof input.startDate === 'string' && input.startDate, 400, 'La date de début est obligatoire.');
    assert(typeof input.endDate === 'string' && input.endDate, 400, 'La date de fin est obligatoire.');

    const db = getDb();
    const payload = input as Partial<AcademicYear> & { copyFromYearId?: string };
    if (input.isActive) db.academicYears = db.academicYears.map((year) => ({ ...year, isActive: false }));
    const year: AcademicYear = {
      id: uid('year'),
      name: input.name,
      startDate: input.startDate,
      endDate: input.endDate,
      isActive: Boolean(input.isActive),
    };
    db.academicYears.unshift(year);
    let copiedClasses = 0;
    if (payload.copyFromYearId) {
      const source = db.academicYears.find((item) => item.id === payload.copyFromYearId);
      if (source) {
        copiedClasses = copyClassesFromYear(db, source.id, year.id, currentUser(res).name);
      }
    }
    await saveDb(db);
    res.status(201).json({ ...year, copiedClasses });
  }),
);

academicsRouter.put(
  '/years/:id',
  requirePermission('academics.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const id = req.params.id;
    assert(db.academicYears.some((year) => year.id === id), 404, 'Année scolaire introuvable.');
    const input = (req.body ?? {}) as Partial<AcademicYear>;
    if (input.isActive) db.academicYears = db.academicYears.map((year) => ({ ...year, isActive: false }));
    db.academicYears = db.academicYears.map((year) => (year.id === id ? { ...year, ...input, id } : year));
    await saveDb(db);
    res.json(db.academicYears.find((year) => year.id === id));
  }),
);

academicsRouter.delete(
  '/years/:id',
  requirePermission('academics.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const id = req.params.id;
    const year = db.academicYears.find((item) => item.id === id);
    assert(year, 404, 'Année scolaire introuvable.');
    assert(!year.isActive, 400, 'Impossible de supprimer l’année scolaire active.');
    assert(
      !db.classes.some((schoolClass) => schoolClass.academicYearId === id),
      400,
      'Des classes sont rattachées à cette année scolaire.',
    );
    assert(
      !db.feeStructures.some((fee) => fee.academicYearId === id),
      400,
      'Des frais scolaires sont rattachés à cette année scolaire.',
    );
    assert(
      !db.invoices.some((invoice) => invoice.academicYearId === id),
      400,
      'Des factures sont rattachées à cette année scolaire.',
    );
    const termIds = new Set(db.terms.filter((term) => term.academicYearId === id).map((term) => term.id));
    assert(
      !db.grades.some((grade) => termIds.has(grade.termId)),
      400,
      'Des notes sont rattachées à cette année scolaire.',
    );
    assert(
      !(db.reportCardSnapshots ?? []).some((snapshot) => snapshot.academicYearId === id),
      400,
      'Des bulletins archivés sont rattachés à cette année scolaire.',
    );
    db.academicYears = db.academicYears.filter((item) => item.id !== id);
    db.terms = db.terms.filter((term) => term.academicYearId !== id);
    await saveDb(db);
    res.status(204).end();
  }),
);

// ---------------------------------------------------------------------------
// Périodes (mois, trimestres, semestres, personnalisées)
// ---------------------------------------------------------------------------

academicsRouter.get(
  '/terms',
  requireAuth,
  asyncHandler(async (req, res) => {
    const yearId = typeof req.query.yearId === 'string' ? req.query.yearId : undefined;
    const terms = getDb().terms.filter((term) => !yearId || term.academicYearId === yearId);
    res.json([...terms].sort((a, b) => a.order - b.order));
  }),
);

academicsRouter.post(
  '/terms',
  requirePermission('academics.manage'),
  asyncHandler(async (req, res) => {
    const input = (req.body ?? {}) as Partial<Term>;
    assert(typeof input.academicYearId === 'string' && input.academicYearId, 400, 'L’année scolaire est obligatoire.');
    const db = getDb();
    assert(db.academicYears.some((year) => year.id === input.academicYearId), 400, 'Année scolaire introuvable.');
    const order = Number(input.order ?? db.terms.filter((term) => term.academicYearId === input.academicYearId).length + 1);
    validateTermPayload(input, input.academicYearId, order);

    const term: Term = {
      id: uid('term'),
      name: (input.name as string).trim(),
      academicYearId: input.academicYearId,
      startDate: input.startDate as string,
      endDate: input.endDate as string,
      order,
      kind: input.kind ?? 'trimestre',
      cycle: input.cycle ?? null,
      ...(input.kind === 'mois' ? { month: input.month } : {}),
      weight: Number(input.weight ?? 1),
      closed: false,
    };
    db.terms.push(term);
    await saveDb(db);
    res.status(201).json(term);
  }),
);

academicsRouter.post(
  '/terms/monthly',
  requirePermission('academics.manage'),
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as { academicYearId?: string };
    const db = getDb();
    const year = db.academicYears.find((item) => item.id === body.academicYearId);
    assert(year, 404, 'Année scolaire introuvable.');
    const created = missingPrimaryMonthlyTerms(year, db.terms);
    db.terms.push(...created);
    await saveDb(db);
    res.status(201).json({ created: created.length, terms: created });
  }),
);

academicsRouter.put(
  '/terms/:id',
  requirePermission('academics.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const id = req.params.id;
    const existing = db.terms.find((term) => term.id === id);
    assert(existing, 404, 'Période introuvable.');
    assert(!existing.closed, 400, 'Cette période est clôturée : réouvrez-la avant de la modifier.');
    const input = (req.body ?? {}) as Partial<Term>;
    const academicYearId = input.academicYearId ?? existing.academicYearId;
    assert(db.academicYears.some((year) => year.id === academicYearId), 400, 'Année scolaire introuvable.');
    const order = input.order !== undefined ? Number(input.order) : existing.order;
    const merged = { ...existing, ...input };
    validateTermPayload(merged, academicYearId, order);
    db.terms = db.terms.map((term) =>
      term.id === id
        ? {
            ...term,
            ...input,
            id,
            academicYearId,
            order,
            name: (merged.name as string).trim(),
            kind: merged.kind ?? 'trimestre',
            cycle: merged.cycle ?? null,
            weight: Number(merged.weight ?? 1),
          }
        : term,
    );
    await saveDb(db);
    res.json(db.terms.find((term) => term.id === id));
  }),
);

academicsRouter.delete(
  '/terms/:id',
  requirePermission('academics.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const id = req.params.id;
    const existing = db.terms.find((term) => term.id === id);
    assert(existing, 404, 'Période introuvable.');
    assert(!existing.closed, 400, 'Impossible de supprimer une période clôturée.');
    assert(!db.grades.some((grade) => grade.termId === id), 400, 'Des notes sont associées à cette période.');
    db.terms = db.terms.filter((term) => term.id !== id);
    db.gradeExemptions = (db.gradeExemptions ?? []).filter((entry) => entry.termId !== id);
    await saveDb(db);
    res.status(204).end();
  }),
);

academicsRouter.post(
  '/terms/:id/close',
  requirePermission('academics.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const term = db.terms.find((item) => item.id === req.params.id);
    assert(term, 404, 'Période introuvable.');
    assert(!term.closed, 400, 'Cette période est déjà clôturée.');
    term.closed = true;
    term.closedAt = new Date().toISOString();
    term.closedBy = currentUser(res).name;

    // Archive les bulletins de tous les élèves concernés avec les règles et
    // coefficients appliqués à cet instant : une modification ultérieure des
    // coefficients ne change pas ces bulletins.
    const snapshots: ReportCardSnapshot[] = [];
    const students = db.students.filter((student) => student.status === 'actif' && student.classId);
    students.forEach((student) => {
      const schoolClass = db.classes.find((item) => item.id === student.classId);
      if (!schoolClass) return;
      const level = db.levels.find((item) => item.id === schoolClass.levelId);
      const cycle = level?.cycle ?? 'college';
      if (term.cycle && term.cycle !== cycle) return;
      if (!term.cycle && db.classes.filter((item) => item.id === schoolClass.id).length === 0) return;
      try {
        const data = buildReportCard(db, student, term);
        snapshots.push({
          id: uid('rc'),
          studentId: student.id,
          classId: schoolClass.id,
          termId: term.id,
          academicYearId: term.academicYearId,
          createdAt: new Date().toISOString(),
          createdBy: currentUser(res).name,
          reason: 'cloture',
          data,
        });
      } catch {
        // Un élève sans classe ou données incomplètes n'empêche pas la clôture.
      }
    });
    db.reportCardSnapshots = [...(db.reportCardSnapshots ?? []), ...snapshots];
    logActivity(db, {
      type: 'grade',
      title: 'Période clôturée',
      description: `${term.name} clôturée · ${snapshots.length} bulletin(s) archivé(s)`,
      actor: currentUser(res).name,
    });
    await saveDb(db);
    res.json({ term, snapshots: snapshots.length });
  }),
);

academicsRouter.post(
  '/terms/:id/reopen',
  requirePermission('academics.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const term = db.terms.find((item) => item.id === req.params.id);
    assert(term, 404, 'Période introuvable.');
    assert(term.closed, 400, 'Cette période n’est pas clôturée.');
    term.closed = false;
    delete term.closedAt;
    delete term.closedBy;
    logActivity(db, {
      type: 'grade',
      title: 'Période réouverte',
      description: `${term.name} réouverte par ${currentUser(res).name}`,
      actor: currentUser(res).name,
    });
    await saveDb(db);
    res.json(term);
  }),
);

// ---------------------------------------------------------------------------
// Niveaux
// ---------------------------------------------------------------------------

academicsRouter.get(
  '/levels',
  requireAuth,
  asyncHandler(async (_req, res) => {
    res.json(getDb().levels);
  }),
);

// Les niveaux sont prédéfinis dans EDUFLOW : le directeur les active ou les
// désactive, sans jamais en créer ni en supprimer.
academicsRouter.post(
  '/levels',
  requirePermission('academics.manage'),
  asyncHandler(async (_req, _res) => {
    assert(false, 403, 'Les niveaux sont prédéfinis dans EDUFLOW : activez ou désactivez un niveau existant.');
  }),
);

academicsRouter.put(
  '/levels/:id',
  requirePermission('academics.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const id = req.params.id;
    const level = db.levels.find((item) => item.id === id);
    assert(level, 404, 'Niveau introuvable.');
    const input = (req.body ?? {}) as Partial<Level>;
    if (input.active !== undefined) {
      level.active = Boolean(input.active);
    }
    if (input.order !== undefined && Number.isFinite(Number(input.order))) {
      level.order = Number(input.order);
    }
    db.levels = db.levels.map((item) => (item.id === id ? level : item)).sort((a, b) => a.order - b.order);
    logActivity(db, {
      type: 'system',
      title: 'Niveau ' + (level.active ? 'activé' : 'désactivé'),
      description: `${level.name} — les classes et données historiques de ce niveau sont conservées`,
      actor: currentUser(res).name,
    });
    await saveDb(db);
    res.json(level);
  }),
);

academicsRouter.delete(
  '/levels/:id',
  requirePermission('academics.manage'),
  asyncHandler(async (_req, _res) => {
    assert(false, 403, 'Les niveaux prédéfinis ne peuvent pas être supprimés : désactivez-les.');
  }),
);

// ---------------------------------------------------------------------------
// Séries (lycée et autres sections)
// ---------------------------------------------------------------------------

academicsRouter.get(
  '/series',
  requireAuth,
  asyncHandler(async (_req, res) => {
    res.json(getDb().series ?? []);
  }),
);

academicsRouter.post(
  '/series',
  requirePermission('academics.manage'),
  asyncHandler(async (req, res) => {
    const input = (req.body ?? {}) as Partial<Serie>;
    assert(typeof input.name === 'string' && input.name.trim(), 400, 'Le nom de la série est obligatoire.');
    const db = getDb();
    assert(
      !(db.series ?? []).some((serie) => serie.name.toLowerCase() === input.name!.trim().toLowerCase()),
      409,
      'Une série porte déjà ce nom.',
    );
    const levelIds = Array.isArray(input.levelIds) ? input.levelIds : [];
    assert(levelIds.every((id) => db.levels.some((level) => level.id === id)), 400, 'Niveau de série introuvable.');
    const serie: Serie = { id: uid('ser'), name: input.name.trim(), levelIds };
    db.series = [...(db.series ?? []), serie];
    await saveDb(db);
    res.status(201).json(serie);
  }),
);

academicsRouter.put(
  '/series/:id',
  requirePermission('academics.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const id = req.params.id;
    const existing = (db.series ?? []).find((serie) => serie.id === id);
    assert(existing, 404, 'Série introuvable.');
    const input = (req.body ?? {}) as Partial<Serie>;
    if (input.name !== undefined) assert(typeof input.name === 'string' && input.name.trim(), 400, 'Le nom de la série est obligatoire.');
    if (input.levelIds !== undefined) {
      assert(Array.isArray(input.levelIds) && input.levelIds.every((lid) => db.levels.some((level) => level.id === lid)), 400, 'Niveau de série introuvable.');
    }
    db.series = (db.series ?? []).map((serie) =>
      serie.id === id
        ? {
            ...serie,
            ...(input.name !== undefined ? { name: (input.name as string).trim() } : {}),
            ...(input.levelIds !== undefined ? { levelIds: input.levelIds as string[] } : {}),
            id,
          }
        : serie,
    );
    await saveDb(db);
    res.json((db.series ?? []).find((serie) => serie.id === id));
  }),
);

academicsRouter.delete(
  '/series/:id',
  requirePermission('academics.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const id = req.params.id;
    assert((db.series ?? []).some((serie) => serie.id === id), 404, 'Série introuvable.');
    assert(!db.classes.some((schoolClass) => schoolClass.serieId === id), 400, 'Des classes utilisent encore cette série.');
    db.series = (db.series ?? []).filter((serie) => serie.id !== id);
    db.subjects = db.subjects.map((subject) => ({
      ...subject,
      coefficients: (subject.coefficients ?? []).filter((entry) => entry.serieId !== id),
    }));
    await saveDb(db);
    res.status(204).end();
  }),
);

// ---------------------------------------------------------------------------
// Classes
// ---------------------------------------------------------------------------

academicsRouter.get(
  '/classes',
  requireAuth,
  asyncHandler(async (_req, res) => {
    const db = getDb();
    const scope = teacherScope(db, res);
    res.json(scope ? db.classes.filter((schoolClass) => scope.classIds.has(schoolClass.id)) : db.classes);
  }),
);

type ClassSubjectInput = { subjectId?: string; coefficient?: number };
type ClassFeeInput = Partial<Omit<SchoolClass, 'subjectIds'>> & {
  inscriptionFee?: number;
  reinscriptionFee?: number;
  subjects?: ClassSubjectInput[];
  subjectIds?: string[];
};

function parseClassFees(input: ClassFeeInput, fallback?: SchoolClass) {
  const registrationFee = Math.max(
    0,
    Math.round(Number(input.registrationFee ?? input.inscriptionFee ?? fallback?.registrationFee ?? 0) || 0),
  );
  const reRegistrationFee = Math.max(
    0,
    Math.round(Number(input.reRegistrationFee ?? input.reinscriptionFee ?? fallback?.reRegistrationFee ?? 0) || 0),
  );
  const tuitionFee = Math.max(0, Math.round(Number(input.tuitionFee ?? fallback?.tuitionFee ?? 0) || 0));
  return { registrationFee, reRegistrationFee, tuitionFee };
}

function parseClassSubjects(
  db: ReturnType<typeof getDb>,
  input: ClassFeeInput,
  levelId: string,
): Array<{ subjectId: string; coefficient: number }> | undefined {
  if (input.subjects === undefined && input.subjectIds === undefined) return undefined;
  const raw: ClassSubjectInput[] = Array.isArray(input.subjects)
    ? input.subjects
    : (Array.isArray(input.subjectIds) ? input.subjectIds : []).map((subjectId) => ({ subjectId }));
  const seen = new Set<string>();
  const result: Array<{ subjectId: string; coefficient: number }> = [];
  raw.forEach((entry) => {
    assert(typeof entry.subjectId === 'string' && entry.subjectId, 400, 'Matière de classe invalide.');
    if (seen.has(entry.subjectId)) return;
    seen.add(entry.subjectId);
    const subject = db.subjects.find((item) => item.id === entry.subjectId);
    assert(subject, 404, 'Matière introuvable.');
    assert(
      subject.levelIds.length === 0 || subject.levelIds.includes(levelId),
      400,
      `La matière « ${subject.name} » n’est pas rattachée au niveau de cette classe.`,
    );
    const fallbackCoef = resolveSubjectCoefficient(subject, levelId, null, null);
    const coefficient = entry.coefficient === undefined ? fallbackCoef : Number(entry.coefficient);
    assert(Number.isFinite(coefficient) && coefficient > 0, 400, 'Le coefficient d’une matière doit être supérieur à 0.');
    result.push({ subjectId: entry.subjectId, coefficient });
  });
  return result;
}

function syncClassSubjects(
  db: ReturnType<typeof getDb>,
  schoolClass: SchoolClass,
  entries: Array<{ subjectId: string; coefficient: number }>,
  actor: string,
): void {
  const classId = schoolClass.id;
  const selected = new Map(entries.map((entry) => [entry.subjectId, entry.coefficient]));
  db.subjects = db.subjects.map((subject) => {
    const withoutClass = (subject.coefficients ?? []).filter((entry) => entry.classId !== classId);
    const coefficient = selected.get(subject.id);
    if (coefficient === undefined) {
      return { ...subject, coefficients: withoutClass };
    }
    return {
      ...subject,
      coefficients: [
        ...withoutClass,
        {
          levelId: schoolClass.levelId,
          serieId: schoolClass.serieId ?? null,
          classId,
          coefficient,
        },
      ],
    };
  });
  schoolClass.subjectIds = entries.map((entry) => entry.subjectId);
  logActivity(db, {
    type: 'grade',
    title: 'Matières de la classe configurées',
    description: `${schoolClass.name} — ${entries.length} matière(s) et coefficients enregistrés`,
    actor,
  });
}

function copyClassesFromYear(
  db: ReturnType<typeof getDb>,
  sourceYearId: string,
  targetYearId: string,
  actor: string,
  overrides: Array<{ sourceClassId?: string; name?: string; registrationFee?: number; reRegistrationFee?: number; tuitionFee?: number; capacity?: number; room?: string }> = [],
): number {
  const sourceClasses = db.classes.filter((item) => item.academicYearId === sourceYearId && !item.archivedAt);
  const overrideBySource = new Map(
    overrides
      .filter((entry) => entry && typeof entry.sourceClassId === 'string')
      .map((entry) => [entry.sourceClassId as string, entry]),
  );
  let copied = 0;
  for (const source of sourceClasses) {
    const override = overrideBySource.get(source.id);
    const level = db.levels.find((item) => item.id === source.levelId);
    if (!level || level.active === false) continue;
    const baseName = (override?.name ?? source.name).trim();
    if (!baseName) continue;
    let name = baseName;
    let suffix = 2;
    while (
      db.classes.some(
        (item) =>
          item.academicYearId === targetYearId &&
          item.name.trim().toLowerCase() === name.trim().toLowerCase(),
      )
    ) {
      name = `${baseName} (${suffix})`;
      suffix += 1;
    }
    const fees = parseClassFees(override ?? {}, source);
    const target: SchoolClass = {
      id: uid('cls'),
      name,
      levelId: source.levelId,
      academicYearId: targetYearId,
      mainTeacherId: null,
      room: override?.room ?? source.room ?? '',
      capacity: Math.max(0, Math.round(Number(override?.capacity ?? source.capacity ?? 0) || 0)),
      registrationFee: fees.registrationFee,
      reRegistrationFee: fees.reRegistrationFee,
      tuitionFee: fees.tuitionFee,
      active: true,
      serieId: source.serieId ?? null,
    };
    const sourceSubjects = subjectsForClass(db, source).map((subject) => ({
      subjectId: subject.id,
      coefficient: resolveSubjectCoefficient(
        subject,
        source.levelId,
        source.serieId ?? null,
        source.id,
      ),
    }));
    if (sourceSubjects.length > 0) {
      target.subjectIds = sourceSubjects.map((entry) => entry.subjectId);
    }
    db.classes.push(target);
    if (sourceSubjects.length > 0) {
      db.subjects = db.subjects.map((subject) => {
        const entry = sourceSubjects.find((item) => item.subjectId === subject.id);
        if (!entry) return subject;
        return {
          ...subject,
          coefficients: [
            ...(subject.coefficients ?? []).filter((item) => item.classId !== target.id),
            {
              levelId: target.levelId,
              serieId: target.serieId ?? null,
              classId: target.id,
              coefficient: entry.coefficient,
            },
          ],
        };
      });
    }
    syncClassFeeStructures(db, target, actor);
    copied += 1;
  }
  if (copied > 0) {
    logActivity(db, {
      type: 'system',
      title: 'Classes reprises pour la nouvelle année',
      description: `${copied} classe(s) reprise(s) avec leurs tarifs, modifiables pour la nouvelle année`,
      actor,
    });
  }
  return copied;
}

academicsRouter.post(
  '/years/:id/copy-classes',
  requirePermission('academics.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const targetYear = db.academicYears.find((item) => item.id === req.params.id);
    assert(targetYear, 404, 'Année scolaire introuvable.');
    const input = (req.body ?? {}) as {
      fromYearId?: string;
      classes?: Array<{ sourceClassId?: string; name?: string; registrationFee?: number; reRegistrationFee?: number; tuitionFee?: number; capacity?: number; room?: string }>;
    };
    assert(typeof input.fromYearId === 'string' && input.fromYearId, 400, 'L’année source est obligatoire.');
    const sourceYear = db.academicYears.find((item) => item.id === input.fromYearId);
    assert(sourceYear, 404, 'Année source introuvable.');
    assert(sourceYear.id !== targetYear.id, 400, 'Choisissez une année source différente de l’année de destination.');
    const copied = copyClassesFromYear(db, sourceYear.id, targetYear.id, currentUser(res).name, input.classes ?? []);
    await saveDb(db);
    res.status(201).json({ copied, classes: db.classes.filter((item) => item.academicYearId === targetYear.id) });
  }),
);

academicsRouter.post(
  '/classes',
  requirePermission('academics.manage'),
  asyncHandler(async (req, res) => {
    const input = (req.body ?? {}) as ClassFeeInput;
    assert(typeof input.name === 'string' && input.name.trim(), 400, 'Le nom de la classe est obligatoire.');
    assert(typeof input.levelId === 'string' && input.levelId, 400, 'Le niveau est obligatoire.');
    assert(
      typeof input.academicYearId === 'string' && input.academicYearId,
      400,
      'L’année scolaire est obligatoire.',
    );
    const db = getDb();
    assert(db.academicYears.some((year) => year.id === input.academicYearId), 400, 'Année scolaire introuvable.');
    const level = db.levels.find((item) => item.id === input.levelId);
    assert(level, 400, 'Niveau introuvable.');
    assert(level.active !== false, 400, 'Ce niveau est désactivé : activez-le avant de créer une classe.');
    if (input.serieId) assert((db.series ?? []).some((serie) => serie.id === input.serieId), 400, 'Série introuvable.');
    assert(
      !db.classes.some(
        (schoolClass) =>
          schoolClass.academicYearId === input.academicYearId &&
          schoolClass.name.trim().toLowerCase() === input.name!.trim().toLowerCase(),
      ),
      409,
      'Une classe porte déjà ce nom pour cette année scolaire.',
    );
    const fees = parseClassFees(input);
    const classSubjects = parseClassSubjects(db, input, input.levelId);
    const schoolClass: SchoolClass = {
      id: uid('cls'),
      name: input.name.trim(),
      levelId: input.levelId,
      academicYearId: input.academicYearId,
      mainTeacherId: input.mainTeacherId ?? null,
      room: input.room ?? '',
      capacity: Math.max(0, Math.round(Number(input.capacity ?? 0) || 0)),
      registrationFee: fees.registrationFee,
      reRegistrationFee: fees.reRegistrationFee,
      tuitionFee: fees.tuitionFee,
      active: input.active !== false,
      serieId: input.serieId ?? null,
      ...(classSubjects && classSubjects.length > 0
        ? { subjectIds: classSubjects.map((entry) => entry.subjectId) }
        : {}),
    };
    db.classes.push(schoolClass);
    if (classSubjects !== undefined) {
      syncClassSubjects(db, schoolClass, classSubjects, currentUser(res).name);
    }
    syncClassFeeStructures(db, schoolClass, currentUser(res).name);
    logActivity(db, {
      type: 'system',
      title: 'Classe créée',
      description: `${schoolClass.name} — inscription ${schoolClass.registrationFee.toLocaleString('fr-FR')}, réinscription ${schoolClass.reRegistrationFee.toLocaleString('fr-FR')}, scolarité ${schoolClass.tuitionFee.toLocaleString('fr-FR')} FCFA`,
      actor: currentUser(res).name,
    });
    await saveDb(db);
    res.status(201).json(schoolClass);
  }),
);

academicsRouter.put(
  '/classes/:id',
  requirePermission('academics.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const id = req.params.id;
    const existing = db.classes.find((schoolClass) => schoolClass.id === id);
    assert(existing, 404, 'Classe introuvable.');
    const input = (req.body ?? {}) as ClassFeeInput;
    if (input.levelId && input.levelId !== existing.levelId) {
      const level = db.levels.find((item) => item.id === input.levelId);
      assert(level, 400, 'Niveau introuvable.');
      assert(level.active !== false, 400, 'Ce niveau est désactivé : activez-le avant d’y rattacher une classe.');
    }
    if (input.academicYearId && input.academicYearId !== existing.academicYearId) {
      assert(db.academicYears.some((year) => year.id === input.academicYearId), 400, 'Année scolaire introuvable.');
    }
    if (input.name !== undefined) {
      assert(typeof input.name === 'string' && input.name.trim(), 400, 'Le nom de la classe est obligatoire.');
      const nextYearId = input.academicYearId ?? existing.academicYearId;
      assert(
        !db.classes.some(
          (schoolClass) =>
            schoolClass.id !== id &&
            schoolClass.academicYearId === nextYearId &&
            schoolClass.name.trim().toLowerCase() === input.name!.trim().toLowerCase(),
        ),
        409,
        'Une classe porte déjà ce nom pour cette année scolaire.',
      );
    }
    if (input.serieId) assert((db.series ?? []).some((serie) => serie.id === input.serieId), 400, 'Série introuvable.');
    const fees = parseClassFees(input, existing);
    const nextLevelId = input.levelId ?? existing.levelId;
    const classSubjects = parseClassSubjects(db, input, nextLevelId);
    const updated: SchoolClass = {
      ...existing,
      ...(input.name !== undefined ? { name: String(input.name).trim() } : {}),
      ...(input.levelId ? { levelId: input.levelId } : {}),
      ...(input.academicYearId ? { academicYearId: input.academicYearId } : {}),
      ...(input.mainTeacherId !== undefined ? { mainTeacherId: input.mainTeacherId ?? null } : {}),
      ...(input.room !== undefined ? { room: input.room ?? '' } : {}),
      ...(input.capacity !== undefined ? { capacity: Math.max(0, Math.round(Number(input.capacity) || 0)) } : {}),
      ...fees,
      ...(input.active !== undefined ? { active: Boolean(input.active) } : {}),
      ...(input.serieId !== undefined ? { serieId: input.serieId ?? null } : {}),
      id,
    };
    db.classes = db.classes.map((schoolClass) => (schoolClass.id === id ? updated : schoolClass));
    if (classSubjects !== undefined) {
      syncClassSubjects(db, updated, classSubjects, currentUser(res).name);
    }
    // Les tarifs de la classe sont synchronisés pour son année ; les factures
    // déjà émises et les tarifs individuels existants restent inchangés.
    syncClassFeeStructures(db, updated, currentUser(res).name);
    logActivity(db, {
      type: 'system',
      title: 'Classe modifiée',
      description: `${updated.name} — tarifs : inscription ${updated.registrationFee.toLocaleString('fr-FR')}, réinscription ${updated.reRegistrationFee.toLocaleString('fr-FR')}, scolarité ${updated.tuitionFee.toLocaleString('fr-FR')} FCFA`,
      actor: currentUser(res).name,
    });
    await saveDb(db);
    res.json(updated);
  }),
);

academicsRouter.delete(
  '/classes/:id',
  requirePermission('academics.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const id = req.params.id;
    const existing = db.classes.find((schoolClass) => schoolClass.id === id);
    assert(existing, 404, 'Classe introuvable.');
    // Archivage : la classe devient inactive mais toutes les données
    // historiques (élèves, notes, factures, paiements) restent intactes.
    existing.active = false;
    existing.archivedAt = new Date().toISOString();
    existing.archivedBy = currentUser(res).name;
    logActivity(db, {
      type: 'system',
      title: 'Classe archivée',
      description: `${existing.name} — les données historiques sont conservées`,
      actor: currentUser(res).name,
    });
    await saveDb(db);
    res.status(204).end();
  }),
);

// ---------------------------------------------------------------------------
// Matières
// ---------------------------------------------------------------------------

academicsRouter.get(
  '/subjects',
  requireAuth,
  asyncHandler(async (_req, res) => {
    res.json(getDb().subjects);
  }),
);

academicsRouter.post(
  '/subjects',
  requirePermission('academics.manage'),
  asyncHandler(async (req, res) => {
    const input = (req.body ?? {}) as Partial<Subject>;
    assert(typeof input.name === 'string' && input.name.trim(), 400, 'Le nom de la matière est obligatoire.');
    assert(typeof input.code === 'string' && input.code.trim(), 400, 'Le code matière est obligatoire.');
    const db = getDb();
    assert(
      !db.subjects.some((subject) => subject.code.toLowerCase() === input.code!.toLowerCase()),
      409,
      'Ce code matière est déjà utilisé.',
    );
    const levelIds = Array.isArray(input.levelIds) ? input.levelIds : [];
    assert(levelIds.every((id) => db.levels.some((level) => level.id === id)), 400, 'Niveau de matière introuvable.');
    const subject: Subject = {
      id: uid('sub'),
      name: input.name.trim(),
      code: input.code.trim(),
      coefficient: Number(input.coefficient) > 0 ? Number(input.coefficient) : 1,
      levelIds,
      coefficients: normalizeCoefficients(input.coefficients, db),
    };
    db.subjects.push(subject);
    await saveDb(db);
    res.status(201).json(subject);
  }),
);

academicsRouter.put(
  '/subjects/:id',
  requirePermission('academics.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const id = req.params.id;
    assert(db.subjects.some((subject) => subject.id === id), 404, 'Matière introuvable.');
    const input = (req.body ?? {}) as Partial<Subject>;
    if (input.levelIds !== undefined) {
      assert(Array.isArray(input.levelIds) && input.levelIds.every((lid) => db.levels.some((level) => level.id === lid)), 400, 'Niveau de matière introuvable.');
    }
    if (input.coefficient !== undefined) {
      assert(Number.isFinite(Number(input.coefficient)) && Number(input.coefficient) > 0, 400, 'Le coefficient doit être supérieur à 0.');
    }
    const coefficients = input.coefficients !== undefined ? normalizeCoefficients(input.coefficients, db) : undefined;
    const existing = db.subjects.find((subject) => subject.id === id)!;
    const nextSubject: Subject = {
      ...existing,
      ...(input.name !== undefined ? { name: String(input.name).trim() } : {}),
      ...(input.code !== undefined ? { code: String(input.code).trim() } : {}),
      ...(input.coefficient !== undefined ? { coefficient: Number(input.coefficient) } : {}),
      ...(input.levelIds !== undefined ? { levelIds: input.levelIds } : {}),
      ...(coefficients !== undefined ? { coefficients } : {}),
      id,
    };
    const coefficientChanged =
      nextSubject.coefficient !== existing.coefficient ||
      JSON.stringify(nextSubject.coefficients ?? []) !== JSON.stringify(existing.coefficients ?? []);
    if (coefficientChanged) {
      db.coefficientHistory = db.coefficientHistory ?? [];
      db.coefficientHistory.unshift({
        id: uid('coef'),
        subjectId: id,
        subjectName: nextSubject.name,
        date: new Date().toISOString(),
        actor: currentUser(res).name,
        reason: (req.body ?? {}).reason ?? 'Modification des coefficients',
        before: { coefficient: Number(existing.coefficient) || 1, coefficients: existing.coefficients ?? [] },
        after: { coefficient: Number(nextSubject.coefficient) || 1, coefficients: nextSubject.coefficients ?? [] },
      });
    }
    db.subjects = db.subjects.map((subject) => (subject.id === id ? nextSubject : subject));
    logActivity(db, {
      type: 'grade',
      title: 'Coefficients modifiés',
      description: `${nextSubject.name} — les bulletins déjà validés conservent leurs coefficients d’origine`,
      actor: currentUser(res).name,
    });
    await saveDb(db);
    res.json(db.subjects.find((subject) => subject.id === id));
  }),
);

academicsRouter.delete(
  '/subjects/:id',
  requirePermission('academics.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const id = req.params.id;
    assert(db.subjects.some((subject) => subject.id === id), 404, 'Matière introuvable.');
    assert(!db.grades.some((grade) => grade.subjectId === id), 400, 'Des notes sont associées à cette matière.');
    assert(!db.timetable.some((slot) => slot.subjectId === id), 400, 'Cette matière figure dans l’emploi du temps.');
    db.subjects = db.subjects.filter((subject) => subject.id !== id);
    db.gradeExemptions = (db.gradeExemptions ?? []).filter((entry) => entry.subjectId !== id);
    db.staff = db.staff.map((member) => ({
      ...member,
      subjectIds: member.subjectIds.filter((subjectId) => subjectId !== id),
    }));
    await saveDb(db);
    res.status(204).end();
  }),
);

// ---------------------------------------------------------------------------
// Gestion des coefficients par classe, copie et historique
// ---------------------------------------------------------------------------

academicsRouter.get(
  '/coefficients/history',
  requireAuth,
  asyncHandler(async (req, res) => {
    const db = getDb();
    const subjectId = typeof req.query.subjectId === 'string' ? req.query.subjectId : undefined;
    const limit = Math.max(1, Math.min(500, Number(req.query.limit) || 100));
    res.json(
      (db.coefficientHistory ?? [])
        .filter((entry) => !subjectId || entry.subjectId === subjectId)
        .slice(0, limit),
    );
  }),
);

academicsRouter.put(
  '/coefficients/class/:classId',
  requirePermission('academics.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const schoolClass = db.classes.find((item) => item.id === req.params.classId);
    assert(schoolClass, 404, 'Classe introuvable.');
    const input = (req.body ?? {}) as {
      entries?: Array<{ subjectId?: string; coefficient?: number | string | null }>;
      reason?: string;
    };
    assert(Array.isArray(input.entries), 400, 'La liste des coefficients est obligatoire.');
    const actor = currentUser(res).name;
    const now = new Date().toISOString();
    db.coefficientHistory = db.coefficientHistory ?? [];
    let updated = 0;
    const subjects = db.subjects.map((subject) => ({ ...subject, coefficients: [...(subject.coefficients ?? [])] }));
    for (const entry of input.entries ?? []) {
      assert(typeof entry.subjectId === 'string', 400, 'Matière de coefficient invalide.');
      const subject = subjects.find((item) => item.id === entry.subjectId);
      if (!subject) continue;
      const raw = entry.coefficient;
      const hasValue = raw !== null && raw !== undefined && String(raw).trim() !== '';
      const coefficient = hasValue ? Number(raw) : null;
      if (hasValue) {
        assert(Number.isFinite(coefficient) && (coefficient as number) > 0, 400, `Le coefficient de ${subject.name} doit être supérieur à 0.`);
      }
      const before = structuredClone(subject.coefficients ?? []);
      const withoutClass = (subject.coefficients ?? []).filter((item) => item.classId !== schoolClass.id);
      const after = hasValue
        ? [
            ...withoutClass,
            {
              levelId: schoolClass.levelId,
              serieId: schoolClass.serieId ?? null,
              classId: schoolClass.id,
              coefficient: coefficient as number,
            },
          ]
        : withoutClass;
      if (JSON.stringify(before) === JSON.stringify(after)) continue;
      subject.coefficients = after;
      db.coefficientHistory.unshift({
        id: uid('coef'),
        subjectId: subject.id,
        subjectName: subject.name,
        date: now,
        actor,
        reason: input.reason?.trim() || `Coefficients de la classe ${schoolClass.name}`,
        before: { coefficient: Number(subject.coefficient) || 1, coefficients: before },
        after: { coefficient: Number(subject.coefficient) || 1, coefficients: after },
      });
      updated += 1;
    }
    db.subjects = subjects;
    logActivity(db, {
      type: 'grade',
      title: 'Coefficients de classe mis à jour',
      description: `${updated} matière(s) modifiée(s) pour ${schoolClass.name} — les bulletins validés restent inchangés`,
      actor,
    });
    await saveDb(db);
    res.json({ classId: schoolClass.id, updated, subjects: db.subjects });
  }),
);

academicsRouter.post(
  '/coefficients/copy',
  requirePermission('academics.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const input = (req.body ?? {}) as {
      fromClassId?: string;
      toClassIds?: string[];
      toLevelId?: string;
      reason?: string;
    };
    const source = db.classes.find((item) => item.id === input.fromClassId);
    assert(source, 404, 'Classe source introuvable.');
    const targetIds = new Set<string>();
    if (Array.isArray(input.toClassIds)) {
      input.toClassIds.forEach((id) => targetIds.add(id));
    }
    if (input.toLevelId) {
      db.classes
        .filter((item) => item.levelId === input.toLevelId)
        .forEach((item) => targetIds.add(item.id));
    }
    targetIds.delete(source.id);
    assert(targetIds.size > 0, 400, 'Sélectionnez au moins une classe de destination.');
    const targets = db.classes.filter((item) => targetIds.has(item.id));
    assert(targets.length === targetIds.size, 400, 'Classe de destination introuvable.');
    const actor = currentUser(res).name;
    const now = new Date().toISOString();
    db.coefficientHistory = db.coefficientHistory ?? [];
    let changes = 0;
    db.subjects = db.subjects.map((subject) => {
      // Valeur résolue de la classe source (classe > série/niveau > niveau > général).
      const value = resolveSubjectCoefficient(subject, source.levelId, source.serieId ?? null, source.id);
      let coefficients = [...(subject.coefficients ?? [])];
      let changed = false;
      for (const target of targets) {
        if (
          !subject.levelIds.includes(target.levelId) &&
          !coefficients.some((entry) => entry.classId === target.id)
        ) {
          continue;
        }
        const before = coefficients;
        const filtered = coefficients.filter((entry) => entry.classId !== target.id);
        const next = [
          ...filtered,
          { levelId: target.levelId, serieId: target.serieId ?? null, classId: target.id, coefficient: value },
        ];
        if (JSON.stringify(before) !== JSON.stringify(next)) {
          coefficients = next;
          changed = true;
        }
      }
      if (!changed) return subject;
      changes += 1;
      db.coefficientHistory.unshift({
        id: uid('coef'),
        subjectId: subject.id,
        subjectName: subject.name,
        date: now,
        actor,
        reason: input.reason?.trim() || `Copie des coefficients depuis ${source.name}`,
        before: { coefficient: Number(subject.coefficient) || 1, coefficients: subject.coefficients ?? [] },
        after: { coefficient: Number(subject.coefficient) || 1, coefficients },
      });
      return { ...subject, coefficients };
    });
    logActivity(db, {
      type: 'grade',
      title: 'Coefficients copiés',
      description: `${changes} matière(s) copiée(s) de ${source.name} vers ${targets.map((item) => item.name).join(', ')}`,
      actor,
    });
    await saveDb(db);
    res.json({ fromClassId: source.id, toClassIds: [...targetIds], subjectsUpdated: changes });
  }),
);

// ---------------------------------------------------------------------------
// Configuration pédagogique (types d'évaluations, options de calcul)
// ---------------------------------------------------------------------------

academicsRouter.get(
  '/evaluation-types',
  requirePermission('academics.view'),
  asyncHandler(async (_req, res) => {
    res.json(allEvaluationTypes(getDb()));
  }),
);

academicsRouter.post(
  '/evaluation-types',
  requirePermission('academics.manage'),
  asyncHandler(async (req, res) => {
    const input = (req.body ?? {}) as Partial<EvaluationType>;
    assert(typeof input.label === 'string' && input.label.trim(), 400, 'Le libellé du type d’évaluation est obligatoire.');
    const weight = Number(input.weight ?? 1);
    assert(Number.isFinite(weight) && weight > 0, 400, 'La pondération doit être supérieure à 0.');
    const cycles = Array.isArray(input.cycles) ? input.cycles : [];
    assert(cycles.length > 0 && cycles.every((cycle) => CYCLES.includes(cycle)), 400, 'Sélectionnez au moins un cycle.');
    const db = getDb();
    const type: EvaluationType = {
      id: uid('eval'),
      label: input.label.trim(),
      weight,
      cycles,
      active: input.active !== false,
    };
    db.evaluationTypes = [...allEvaluationTypes(db), type];
    await saveDb(db);
    res.status(201).json(type);
  }),
);

academicsRouter.put(
  '/evaluation-types/:id',
  requirePermission('academics.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const id = req.params.id;
    const existing = allEvaluationTypes(db).find((type) => type.id === id);
    assert(existing, 404, 'Type d’évaluation introuvable.');
    const input = (req.body ?? {}) as Partial<EvaluationType>;
    if (input.label !== undefined) assert(typeof input.label === 'string' && input.label.trim(), 400, 'Le libellé est obligatoire.');
    if (input.weight !== undefined) assert(Number.isFinite(Number(input.weight)) && Number(input.weight) > 0, 400, 'La pondération doit être supérieure à 0.');
    if (input.cycles !== undefined) {
      assert(Array.isArray(input.cycles) && input.cycles.length > 0 && input.cycles.every((cycle) => CYCLES.includes(cycle)), 400, 'Sélectionnez au moins un cycle.');
    }
    db.evaluationTypes = allEvaluationTypes(db).map((type) =>
      type.id === id
        ? {
            ...type,
            ...(input.label !== undefined ? { label: input.label.trim() } : {}),
            ...(input.weight !== undefined ? { weight: Number(input.weight) } : {}),
            ...(input.cycles !== undefined ? { cycles: input.cycles } : {}),
            ...(input.active !== undefined ? { active: Boolean(input.active) } : {}),
            id,
          }
        : type,
    );
    await saveDb(db);
    res.json(db.evaluationTypes.find((type) => type.id === id));
  }),
);

academicsRouter.delete(
  '/evaluation-types/:id',
  requirePermission('academics.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const id = req.params.id;
    assert(allEvaluationTypes(db).some((type) => type.id === id), 404, 'Type d’évaluation introuvable.');
    assert(!db.grades.some((grade) => grade.type === id), 400, 'Des notes utilisent déjà ce type d’évaluation.');
    db.evaluationTypes = allEvaluationTypes(db).filter((type) => type.id !== id);
    await saveDb(db);
    res.status(204).end();
  }),
);

academicsRouter.get(
  '/grading-settings',
  requirePermission('academics.view'),
  asyncHandler(async (_req, res) => {
    const db = getDb();
    res.json({
      settings: gradingSettingsOf(db),
      evaluationTypes: allEvaluationTypes(db),
      series: db.series ?? [],
      periods: db.terms,
    });
  }),
);

academicsRouter.put(
  '/grading-settings',
  requirePermission('academics.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const current = gradingSettingsOf(db);
    const input = (req.body ?? {}) as Partial<GradingSettings>;
    const maxScore = input.maxScore !== undefined ? Number(input.maxScore) : current.maxScore;
    assert(Number.isFinite(maxScore) && maxScore > 0 && maxScore <= 100, 400, 'Le barème doit être compris entre 1 et 100.');
    const passThreshold = input.passThreshold !== undefined ? Number(input.passThreshold) : current.passThreshold;
    assert(Number.isFinite(passThreshold) && passThreshold >= 0 && passThreshold <= maxScore, 400, 'Le seuil de réussite est invalide.');
    let appreciations: AppreciationBand[] = current.appreciations;
    if (input.appreciations !== undefined) {
      assert(Array.isArray(input.appreciations) && input.appreciations.length > 0, 400, 'Définissez au moins un palier d’appréciation.');
      appreciations = input.appreciations.map((raw, index) => {
        const band = raw as Partial<AppreciationBand>;
        const min = Number(band.min);
        assert(Number.isFinite(min) && min >= 0 && min <= maxScore, 400, `Le minimum du palier ${index + 1} est invalide.`);
        assert(typeof band.label === 'string' && band.label.trim(), 400, `Le libellé du palier ${index + 1} est obligatoire.`);
        return {
          id: band.id || uid('appr'),
          min,
          label: band.label.trim(),
          comment: typeof band.comment === 'string' ? band.comment : '',
          decision: typeof band.decision === 'string' ? band.decision : '',
        };
      });
    }
    const next: GradingSettings = {
      showRanking: input.showRanking !== undefined ? Boolean(input.showRanking) : current.showRanking,
      showClassAverage: input.showClassAverage !== undefined ? Boolean(input.showClassAverage) : current.showClassAverage,
      maxScore,
      passThreshold,
      yearlyRule: input.yearlyRule === 'moyenne_generale' ? 'moyenne_generale' : input.yearlyRule === 'moyenne_des_periodes' ? 'moyenne_des_periodes' : current.yearlyRule,
      appreciations,
    };
    db.gradingSettings = next;
    logActivity(db, {
      type: 'grade',
      title: 'Règles pédagogiques mises à jour',
      description: 'Paramètres de calcul, barème ou appréciations modifiés',
      actor: currentUser(res).name,
    });
    await saveDb(db);
    res.json(next);
  }),
);

// ---------------------------------------------------------------------------
// Notes, dispenses, classements et bulletins
// ---------------------------------------------------------------------------

academicsRouter.get(
  '/grades',
  requirePermission('academics.view'),
  asyncHandler(async (req, res) => {
    const classId = typeof req.query.classId === 'string' ? req.query.classId : undefined;
    const termId = typeof req.query.termId === 'string' ? req.query.termId : undefined;
    const subjectId = typeof req.query.subjectId === 'string' ? req.query.subjectId : undefined;
    const db = getDb();
    const scope = teacherScope(db, res);
    if (classId) assertClassAllowed(db, res, classId);
    if (subjectId && scope) assertSubjectAllowed(db, res, subjectId);
    res.json(
      db.grades.filter((grade) => {
        if (classId && grade.classId !== classId) return false;
        if (termId && grade.termId !== termId) return false;
        if (subjectId && grade.subjectId !== subjectId) return false;
        if (scope && (!scope.classIds.has(grade.classId) || !scope.subjectIds.has(grade.subjectId))) return false;
        return true;
      }),
    );
  }),
);

academicsRouter.post(
  '/grades',
  requirePermission('grades.manage'),
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as {
      classId?: string;
      subjectId?: string;
      termId?: string;
      entries?: Array<{ studentId: string; type: GradeType; score: number | null }>;
    };
    assert(typeof body.classId === 'string' && body.classId, 400, 'La classe est obligatoire.');
    assert(typeof body.subjectId === 'string' && body.subjectId, 400, 'La matière est obligatoire.');
    assert(typeof body.termId === 'string' && body.termId, 400, 'La période est obligatoire.');
    assert(Array.isArray(body.entries), 400, 'Le tableau « entries » est obligatoire.');

    const db = getDb();
    const schoolClass = db.classes.find((item) => item.id === body.classId);
    assert(schoolClass, 404, 'Classe introuvable.');
    const subject = db.subjects.find((item) => item.id === body.subjectId);
    assert(subject, 404, 'Matière introuvable.');
    const term = db.terms.find((item) => item.id === body.termId);
    assert(term, 404, 'Période introuvable.');
    const level = db.levels.find((item) => item.id === schoolClass.levelId);
    assert(level, 404, 'Niveau de la classe introuvable.');
    if (subject.levelIds.length > 0) {
      assert(subject.levelIds.includes(level.id), 400, `La matière « ${subject.name} » n’est pas rattachée au niveau ${level.name}.`);
    }
    assertClassAllowed(db, res, body.classId);
    assertSubjectAllowed(db, res, body.subjectId);
    assert(
      !term.closed,
      400,
      `La période « ${term.name} » est clôturée. Demandez à l’administration de la réouvrir pour modifier les notes.`,
    );

    const settings = gradingSettingsOf(db);
    const maxScore = settings.maxScore;
    const configuredTypes = new Set(allEvaluationTypes(db).map((type) => type.id));
    body.entries.forEach((entry) => {
      assert(typeof entry.studentId === 'string' && entry.studentId, 400, 'Élève manquant dans la saisie.');
      assert(typeof entry.type === 'string' && entry.type.trim(), 400, 'Type d’évaluation manquant.');
      const allowed = configuredTypes.size > 0 ? configuredTypes.has(entry.type) : LEGACY_GRADE_TYPES.includes(entry.type);
      assert(allowed, 400, `Type d’évaluation « ${entry.type} » inconnu.`);
      const student = db.students.find((item) => item.id === entry.studentId);
      assert(student, 404, 'Élève introuvable dans la classe.');
      assert(student.classId === body.classId, 400, 'Un élève sélectionné n’appartient pas à cette classe.');
      if (entry.score === null || entry.score === undefined || Number.isNaN(Number(entry.score))) return;
      const score = Number(entry.score);
      assert(
        score >= 0 && score <= maxScore,
        400,
        `Les notes doivent être comprises entre 0 et ${maxScore}. Corrigez la note de ${student.firstName} ${student.lastName}.`,
      );
    });

    const today = todayIso();
    let saved = 0;
    body.entries.forEach((entry) => {
      const existing = db.grades.find(
        (grade) =>
          grade.studentId === entry.studentId &&
          grade.subjectId === body.subjectId &&
          grade.termId === body.termId &&
          grade.type === entry.type,
      );
      if (entry.score === null || entry.score === undefined || Number.isNaN(Number(entry.score))) {
        if (existing) db.grades = db.grades.filter((grade) => grade.id !== existing.id);
        return;
      }
      const score = Number(entry.score);
      if (existing) {
        existing.score = score;
        existing.date = today;
      } else {
        db.grades.push({
          id: uid('grd'),
          studentId: entry.studentId,
          subjectId: body.subjectId!,
          classId: body.classId!,
          termId: body.termId!,
          type: entry.type,
          score,
          date: today,
        });
      }
      saved += 1;
    });

    logActivity(db, {
      type: 'grade',
      title: 'Notes enregistrées',
      description: `${saved} note(s) enregistrée(s) — ${schoolClass.name} · ${subject.name} · ${term.name}`,
      actor: currentUser(res).name,
    });
    await saveDb(db);
    res.json(saved);
  }),
);

academicsRouter.get(
  '/grade-exemptions',
  requirePermission('academics.view'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const termId = typeof req.query.termId === 'string' ? req.query.termId : undefined;
    const classId = typeof req.query.classId === 'string' ? req.query.classId : undefined;
    if (classId) assertClassAllowed(db, res, classId);
    const studentIds = classId
      ? new Set(db.students.filter((student) => student.classId === classId).map((student) => student.id))
      : null;
    res.json(
      (db.gradeExemptions ?? []).filter(
        (entry) =>
          (!termId || entry.termId === termId) && (!studentIds || studentIds.has(entry.studentId)),
      ),
    );
  }),
);

academicsRouter.post(
  '/grade-exemptions',
  requirePermission('grades.manage'),
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as {
      studentId?: string;
      subjectId?: string;
      termId?: string;
      exempted?: boolean;
      reason?: string;
    };
    assert(typeof body.studentId === 'string' && body.studentId, 400, 'L’élève est obligatoire.');
    assert(typeof body.subjectId === 'string' && body.subjectId, 400, 'La matière est obligatoire.');
    assert(typeof body.termId === 'string' && body.termId, 400, 'La période est obligatoire.');
    const db = getDb();
    const student = db.students.find((item) => item.id === body.studentId);
    assert(student, 404, 'Élève introuvable.');
    assert(student.classId, 400, 'Cet élève n’a pas de classe.');
    const term = db.terms.find((item) => item.id === body.termId);
    assert(term, 404, 'Période introuvable.');
    assert(!term.closed, 400, `La période « ${term.name} » est clôturée.`);
    assert(db.subjects.some((item) => item.id === body.subjectId), 404, 'Matière introuvable.');
    assertClassAllowed(db, res, student.classId);
    assertSubjectAllowed(db, res, body.subjectId);

    const existing = (db.gradeExemptions ?? []).find(
      (entry) =>
        entry.studentId === body.studentId &&
        entry.subjectId === body.subjectId &&
        entry.termId === body.termId,
    );
    if (body.exempted) {
      if (!existing) {
        db.gradeExemptions = [
          ...(db.gradeExemptions ?? []),
          {
            id: uid('disp'),
            studentId: body.studentId,
            subjectId: body.subjectId,
            termId: body.termId,
            reason: typeof body.reason === 'string' ? body.reason.trim() : '',
            createdAt: new Date().toISOString(),
          },
        ];
      }
    } else {
      db.gradeExemptions = (db.gradeExemptions ?? []).filter((entry) => entry.id !== existing?.id);
    }
    logActivity(db, {
      type: 'grade',
      title: body.exempted ? 'Élève dispensé' : 'Dispense retirée',
      description: `${student.firstName} ${student.lastName} · ${term.name}`,
      actor: currentUser(res).name,
    });
    await saveDb(db);
    res.json({ exempted: Boolean(body.exempted) });
  }),
);

academicsRouter.get(
  '/rankings',
  requirePermission('academics.view'),
  asyncHandler(async (req, res) => {
    const classId = typeof req.query.classId === 'string' ? req.query.classId : '';
    const termId = typeof req.query.termId === 'string' ? req.query.termId : '';
    assert(classId && termId, 400, 'Les paramètres « classId » et « termId » sont obligatoires.');
    const db = getDb();
    assertClassAllowed(db, res, classId);
    assert(db.terms.some((term) => term.id === termId), 404, 'Période introuvable.');
    res.json(computeClassRankingForTerm(db, classId, termId));
  }),
);

academicsRouter.get(
  '/report-cards',
  requirePermission('academics.view'),
  asyncHandler(async (req, res) => {
    const classId = typeof req.query.classId === 'string' ? req.query.classId : '';
    const termId = typeof req.query.termId === 'string' ? req.query.termId : '';
    assert(classId && termId, 400, 'Les paramètres « classId » et « termId » sont obligatoires.');
    const db = getDb();
    assertClassAllowed(db, res, classId);
    const term = db.terms.find((item) => item.id === termId);
    assert(term, 404, 'Période introuvable.');
    const students = db.students
      .filter((student) => student.classId === classId && student.status === 'actif')
      .sort((a, b) => a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName));
    res.json(students.map((student) => buildReportCard(db, student, term)));
  }),
);

academicsRouter.get(
  '/report-card-snapshots',
  requirePermission('academics.view'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const studentId = typeof req.query.studentId === 'string' ? req.query.studentId : undefined;
    const classId = typeof req.query.classId === 'string' ? req.query.classId : undefined;
    const termId = typeof req.query.termId === 'string' ? req.query.termId : undefined;
    const scope = teacherScope(db, res);
    if (classId) assertClassAllowed(db, res, classId);
    const snapshots = (db.reportCardSnapshots ?? [])
      .filter((snapshot) => {
        if (studentId && snapshot.studentId !== studentId) return false;
        if (classId && snapshot.classId !== classId) return false;
        if (termId && snapshot.termId !== termId) return false;
        if (scope && !scope.classIds.has(snapshot.classId)) return false;
        return true;
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    res.json(snapshots);
  }),
);

academicsRouter.post(
  '/report-cards/generate',
  requirePermission('academics.manage'),
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as { classId?: string; termId?: string; studentIds?: string[] };
    assert(typeof body.classId === 'string' && body.classId, 400, 'La classe est obligatoire.');
    assert(typeof body.termId === 'string' && body.termId, 400, 'La période est obligatoire.');
    const db = getDb();
    assertClassAllowed(db, res, body.classId);
    const schoolClass = db.classes.find((item) => item.id === body.classId);
    assert(schoolClass, 404, 'Classe introuvable.');
    const term = db.terms.find((item) => item.id === body.termId);
    assert(term, 404, 'Période introuvable.');

    let students = db.students
      .filter((student) => student.classId === schoolClass.id && student.status === 'actif')
      .sort((a, b) => a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName));
    if (Array.isArray(body.studentIds) && body.studentIds.length > 0) {
      const requested = new Set(body.studentIds);
      students = students.filter((student) => requested.has(student.id));
      assert(students.length > 0, 400, 'Aucun élève valide sélectionné pour la génération.');
    }

    const snapshots: ReportCardSnapshot[] = [];
    const skipped: string[] = [];
    for (const student of students) {
      const alreadyActive = (db.reportCardSnapshots ?? []).some(
        (snapshot) =>
          snapshot.studentId === student.id &&
          snapshot.termId === term.id &&
          !snapshot.reopenedAt,
      );
      if (alreadyActive) {
        skipped.push(student.id);
        continue;
      }
      snapshots.push({
        id: uid('rc'),
        studentId: student.id,
        classId: schoolClass.id,
        termId: term.id,
        academicYearId: term.academicYearId,
        createdAt: new Date().toISOString(),
        createdBy: currentUser(res).name,
        reason: 'generation',
        data: buildReportCard(db, student, term),
      });
    }

    if (snapshots.length > 0) {
      db.reportCardSnapshots = [...(db.reportCardSnapshots ?? []), ...snapshots];
      logActivity(db, {
        type: 'grade',
        title: 'Bulletins générés',
        description: `${schoolClass.name} · ${term.name} · ${snapshots.length} bulletin(s) généré(s)${skipped.length > 0 ? `, ${skipped.length} déjà existant(s)` : ''}`,
        actor: currentUser(res).name,
      });
      await saveDb(db);
    }
    res.status(201).json({ created: snapshots.length, skipped: skipped.length, snapshots });
  }),
);

academicsRouter.post(
  '/report-card-snapshots/:id/reopen',
  requirePermission('academics.manage'),
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as { reason?: string };
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    assert(reason.length >= 3, 400, 'Le motif de réouverture est obligatoire.');
    const db = getDb();
    const snapshot = (db.reportCardSnapshots ?? []).find((item) => item.id === req.params.id);
    assert(snapshot, 404, 'Bulletin archivé introuvable.');
    assertClassAllowed(db, res, snapshot.classId);
    assert(!snapshot.reopenedAt, 400, 'Ce bulletin a déjà été rouvert.');
    snapshot.reopenedAt = new Date().toISOString();
    snapshot.reopenedBy = currentUser(res).name;
    snapshot.reopenReason = reason;
    logActivity(db, {
      type: 'grade',
      title: 'Bulletin rouvert',
      description: `${snapshot.data.student.firstName} ${snapshot.data.student.lastName} · ${snapshot.data.term.name} · Motif : ${reason}`,
      actor: currentUser(res).name,
    });
    await saveDb(db);
    res.json(snapshot);
  }),
);

academicsRouter.post(
  '/report-cards/:studentId/validate',
  requirePermission('academics.manage'),
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as { termId?: string };
    assert(typeof body.termId === 'string' && body.termId, 400, 'La période est obligatoire.');
    const db = getDb();
    const student = db.students.find((item) => item.id === req.params.studentId);
    assert(student, 404, 'Élève introuvable.');
    const term = db.terms.find((item) => item.id === body.termId);
    assert(term, 404, 'Période introuvable.');
    const schoolClass = db.classes.find((item) => item.id === student.classId);
    assert(schoolClass, 400, 'Cet élève n’a pas de classe.');
    const data = buildReportCard(db, student, term);
    const snapshot: ReportCardSnapshot = {
      id: uid('rc'),
      studentId: student.id,
      classId: schoolClass.id,
      termId: term.id,
      academicYearId: term.academicYearId,
      createdAt: new Date().toISOString(),
      createdBy: currentUser(res).name,
      reason: 'validation',
      data,
    };
    db.reportCardSnapshots = [...(db.reportCardSnapshots ?? []), snapshot];
    logActivity(db, {
      type: 'grade',
      title: 'Bulletin validé',
      description: `${student.firstName} ${student.lastName} · ${term.name}`,
      actor: currentUser(res).name,
    });
    await saveDb(db);
    res.status(201).json(snapshot);
  }),
);

academicsRouter.put(
  '/report-cards/:studentId/coefficients',
  requirePermission('grades.manage'),
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as {
      termId?: string;
      subjectId?: string;
      coefficient?: number | null;
      reason?: string;
    };
    assert(typeof body.termId === 'string' && body.termId, 400, 'La période est obligatoire.');
    assert(typeof body.subjectId === 'string' && body.subjectId, 400, 'La matière est obligatoire.');
    const db = getDb();
    const student = db.students.find((item) => item.id === req.params.studentId);
    assert(student, 404, 'Élève introuvable.');
    assert(student.classId, 400, 'Cet élève n’a pas de classe.');
    assertClassAllowed(db, res, student.classId);
    assertSubjectAllowed(db, res, body.subjectId);
    const term = db.terms.find((item) => item.id === body.termId);
    assert(term, 404, 'Période introuvable.');
    const subject = db.subjects.find((item) => item.id === body.subjectId);
    assert(subject, 404, 'Matière introuvable.');
    const hasValidated = (db.reportCardSnapshots ?? []).some(
      (snapshot) =>
        snapshot.studentId === student.id &&
        snapshot.termId === term.id &&
        !snapshot.reopenedAt &&
        snapshot.reason === 'validation',
    );
    if (hasValidated) {
      const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
      assert(reason.length >= 3, 400, 'Un motif est obligatoire pour modifier un bulletin déjà validé.');
    }
    db.reportCardCoefficients = db.reportCardCoefficients ?? [];
    db.reportCardCoefficients = db.reportCardCoefficients.filter(
      (entry) =>
        !(entry.studentId === student.id && entry.termId === term.id && entry.subjectId === subject.id),
    );
    if (body.coefficient !== null && body.coefficient !== undefined) {
      const coefficient = Number(body.coefficient);
      assert(Number.isFinite(coefficient) && coefficient > 0, 400, 'Le coefficient doit être supérieur à 0.');
      const override: ReportCardCoefficientOverride = {
        id: uid('rcc'),
        studentId: student.id,
        termId: term.id,
        subjectId: subject.id,
        coefficient,
        updatedAt: new Date().toISOString(),
        updatedBy: currentUser(res).name,
      };
      db.reportCardCoefficients.push(override);
    }
    logActivity(db, {
      type: 'grade',
      title: 'Coefficient du bulletin ajusté',
      description: `${student.firstName} ${student.lastName} · ${subject.name} · ${term.name} — coefficient ${body.coefficient ?? 'réinitialisé'}${body.reason ? ` (motif : ${body.reason})` : ''} — le coefficient par défaut et les bulletins validés restent inchangés`,
      actor: currentUser(res).name,
    });
    await saveDb(db);
    res.json(buildReportCard(db, student, term));
  }),
);

academicsRouter.post(
  '/report-card-snapshots/:id/publish',
  requirePermission('academics.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const snapshot = (db.reportCardSnapshots ?? []).find((item) => item.id === req.params.id);
    assert(snapshot, 404, 'Bulletin archivé introuvable.');
    assertClassAllowed(db, res, snapshot.classId);
    assert(!snapshot.reopenedAt, 400, 'Ce bulletin a été rouvert : validez une nouvelle version avant publication.');
    assert(snapshot.reason === 'validation', 400, 'Validez le bulletin avant de le publier.');
    snapshot.publishedAt = new Date().toISOString();
    snapshot.publishedBy = currentUser(res).name;
    logActivity(db, {
      type: 'grade',
      title: 'Bulletin publié',
      description: `${snapshot.data.student.firstName} ${snapshot.data.student.lastName} · ${snapshot.data.term.name}`,
      actor: currentUser(res).name,
    });
    await saveDb(db);
    res.json(snapshot);
  }),
);

academicsRouter.get(
  '/report-cards/:studentId',
  requirePermission('academics.view'),
  asyncHandler(async (req, res) => {
    const termId = typeof req.query.termId === 'string' ? req.query.termId : '';
    assert(termId, 400, 'Le paramètre « termId » est obligatoire.');
    const db = getDb();
    const student = db.students.find((item) => item.id === req.params.studentId);
    assert(student, 404, 'Élève introuvable.');
    assert(student.classId, 400, 'Aucune classe associée à cet élève.');
    assertClassAllowed(db, res, student.classId);
    const term = db.terms.find((item) => item.id === termId);
    assert(term, 404, 'Période introuvable.');
    res.json(buildReportCard(db, student, term));
  }),
);
