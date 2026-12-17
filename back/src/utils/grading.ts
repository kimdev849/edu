import type {
  AttendanceRecord,
  Cycle,
  Database,
  EvaluationType,
  Grade,
  GradingSettings,
  ReportCardData,
  ReportCardEvaluation,
  ReportCardSubjectResult,
  SchoolClass,
  Student,
  Subject,
  Term,
} from '../types';
import { weightedAverage } from '../utils/format';
import { attendanceRate } from '../utils/calculations';
import { createDefaultEvaluationTypes, createDefaultGradingSettings } from '../db/defaults';

/** Pondérations historiques utilisées lorsque le type n'est pas configuré. */
const LEGACY_WEIGHTS: Record<string, number> = {
  devoir: 1,
  composition: 2,
  interrogation: 1,
};

export function gradingSettingsOf(db: Database): GradingSettings {
  return db.gradingSettings ?? createDefaultGradingSettings();
}

export function evaluationTypesOf(db: Database, cycle: Cycle): EvaluationType[] {
  const configured = db.evaluationTypes ?? [];
  const active = configured.filter((type) => type.active && type.cycles.includes(cycle));
  if (active.length > 0) return active;
  // Repli uniquement si aucun type actif n'est configuré pour ce cycle.
  return createDefaultEvaluationTypes().filter((type) => type.cycles.includes(cycle));
}

export function allEvaluationTypes(db: Database): EvaluationType[] {
  const configured = db.evaluationTypes ?? [];
  if (configured.length > 0) return configured;
  return createDefaultEvaluationTypes();
}

export function evaluationWeight(db: Database, typeId: string): number {
  const configured = allEvaluationTypes(db).find((type) => type.id === typeId);
  if (configured && Number(configured.weight) > 0) return Number(configured.weight);
  return LEGACY_WEIGHTS[typeId] ?? 1;
}

export function evaluationLabel(db: Database, typeId: string): string {
  const configured = allEvaluationTypes(db).find((type) => type.id === typeId);
  if (configured?.label) return configured.label;
  const legacy: Record<string, string> = {
    devoir: 'Devoir',
    composition: 'Composition',
    interrogation: 'Interrogation',
  };
  return legacy[typeId] ?? typeId;
}

/**
 * Coefficient applicable à une matière pour une classe, un niveau et une série.
 * Priorité : coefficient de la classe > coefficient niveau + série > coefficient
 * du niveau > coefficient général de la matière. Aucun coefficient n'est codé
 * en dur dans les routes ou l'interface.
 */
export function resolveSubjectCoefficient(
  subject: Subject,
  levelId: string | null | undefined,
  serieId: string | null | undefined,
  classId?: string | null,
): number {
  const entries = subject.coefficients ?? [];
  if (classId) {
    const byClass = entries.find((entry) => entry.classId === classId);
    if (byClass && Number(byClass.coefficient) > 0) return Number(byClass.coefficient);
  }
  if (levelId) {
    if (serieId) {
      const bySerie = entries.find(
        (entry) =>
          entry.levelId === levelId &&
          entry.serieId === serieId &&
          (!entry.classId || entry.classId === null),
      );
      if (bySerie && Number(bySerie.coefficient) > 0) return Number(bySerie.coefficient);
    }
    const byLevel = entries.find(
      (entry) =>
        entry.levelId === levelId &&
        (entry.serieId === null || entry.serieId === undefined) &&
        (!entry.classId || entry.classId === null),
    );
    if (byLevel && Number(byLevel.coefficient) > 0) return Number(byLevel.coefficient);
  }
  return Number(subject.coefficient) > 0 ? Number(subject.coefficient) : 1;
}

export function cycleOfClass(db: Database, schoolClass: SchoolClass | undefined): Cycle {
  const level = db.levels.find((item) => item.id === schoolClass?.levelId);
  return level?.cycle ?? 'college';
}

/** Périodes applicables à un cycle pour une année scolaire. */
export function periodsForCycle(db: Database, yearId: string, cycle: Cycle): Term[] {
  const yearTerms = db.terms
    .filter((term) => term.academicYearId === yearId)
    .sort((a, b) => a.order - b.order || a.startDate.localeCompare(b.startDate));
  const applicable = yearTerms.filter((term) => !term.cycle || term.cycle === cycle);
  if (cycle === 'primaire') {
    const monthly = applicable.filter((term) => term.kind === 'mois');
    if (monthly.length > 0) return monthly;
    return applicable.filter((term) => term.kind !== 'mois');
  }
  return applicable.filter((term) => term.kind !== 'mois');
}

function subjectApplicable(
  subject: Subject,
  levelId: string | undefined,
  hasGrade: boolean,
  allowedSubjectIds?: Set<string> | null,
): boolean {
  if (hasGrade) return true;
  if (allowedSubjectIds && allowedSubjectIds.size > 0) return allowedSubjectIds.has(subject.id);
  return Boolean(levelId && subject.levelIds.includes(levelId));
}

export function subjectsForClass(db: Database, schoolClass: SchoolClass): Subject[] {
  if (Array.isArray(schoolClass.subjectIds) && schoolClass.subjectIds.length > 0) {
    const selected = new Set(schoolClass.subjectIds);
    return db.subjects.filter((subject) => selected.has(subject.id));
  }
  return db.subjects.filter((subject) => subject.levelIds.includes(schoolClass.levelId));
}

function computeSubjectResult(
  db: Database,
  studentId: string,
  subject: Subject,
  termId: string,
  levelId: string | undefined,
  serieId: string | null | undefined,
  evaluationTypes: EvaluationType[],
  classId?: string | null,
  allowedSubjectIds?: Set<string> | null,
): ReportCardSubjectResult | null {
  const exempted = (db.gradeExemptions ?? []).some(
    (entry) => entry.studentId === studentId && entry.subjectId === subject.id && entry.termId === termId,
  );
  const subjectGrades = db.grades.filter(
    (grade) => grade.studentId === studentId && grade.subjectId === subject.id && grade.termId === termId,
  );
  if (!subjectApplicable(subject, levelId, subjectGrades.length > 0, allowedSubjectIds)) return null;

  const override = (db.reportCardCoefficients ?? []).find(
    (entry) =>
      entry.studentId === studentId &&
      entry.termId === termId &&
      entry.subjectId === subject.id &&
      Number(entry.coefficient) > 0,
  );
  const coefficient = override
    ? Number(override.coefficient)
    : resolveSubjectCoefficient(subject, levelId, serieId, classId);
  if (exempted) {
    return {
      subject,
      subjectId: subject.id,
      subjectName: subject.name,
      coefficient,
      average: null,
      hasGrades: false,
      exempted: true,
      evaluations: [],
      weightedTotal: null,
    };
  }

  const typeIds: string[] = [];
  evaluationTypes.forEach((type) => {
    if (!typeIds.includes(type.id)) typeIds.push(type.id);
  });
  subjectGrades.forEach((grade) => {
    if (!typeIds.includes(grade.type)) typeIds.push(grade.type);
  });

  const evaluations: ReportCardEvaluation[] = typeIds.map((typeId) => {
    const matching = subjectGrades.filter((grade) => grade.type === typeId);
    const score =
      matching.length === 0
        ? null
        : matching.reduce((sum, grade) => sum + Number(grade.score), 0) / matching.length;
    return {
      typeId,
      label: evaluationLabel(db, typeId),
      weight: evaluationWeight(db, typeId),
      score,
    };
  });

  const graded = subjectGrades.filter((grade) => Number.isFinite(Number(grade.score)));
  if (graded.length === 0) {
    return {
      subject,
      subjectId: subject.id,
      subjectName: subject.name,
      coefficient,
      average: null,
      hasGrades: false,
      exempted: false,
      evaluations,
      weightedTotal: null,
    };
  }

  const average = weightedAverage(
    graded.map((grade: Grade) => ({ score: Number(grade.score), coefficient: evaluationWeight(db, grade.type) })),
  );
  return {
    subject,
    subjectId: subject.id,
    subjectName: subject.name,
    coefficient,
    average,
    hasGrades: true,
    exempted: false,
    evaluations,
    weightedTotal: average * coefficient,
  };
}

export interface StudentComputation {
  results: ReportCardSubjectResult[];
  average: number;
  totalCoefficients: number;
  hasGrades: boolean;
}

export function computeStudentResult(
  db: Database,
  student: Student,
  schoolClass: SchoolClass,
  term: Term,
): StudentComputation {
  const cycle = cycleOfClass(db, schoolClass);
  const evaluationTypes = evaluationTypesOf(db, cycle);
  const allowedSubjectIds =
    Array.isArray(schoolClass.subjectIds) && schoolClass.subjectIds.length > 0
      ? new Set(schoolClass.subjectIds)
      : null;
  const results = db.subjects
    .map((subject) =>
      computeSubjectResult(
        db,
        student.id,
        subject,
        term.id,
        schoolClass.levelId,
        schoolClass.serieId ?? null,
        evaluationTypes,
        schoolClass.id,
        allowedSubjectIds,
      ),
    )
    .filter((result): result is ReportCardSubjectResult => result !== null);

  const graded = results.filter(
    (result) => result.hasGrades && !result.exempted && result.average !== null && result.coefficient > 0,
  );
  const overall = weightedAverage(
    graded.map((result) => ({ score: result.average as number, coefficient: result.coefficient })),
  );
  const hasGrades = graded.length > 0;
  return {
    results,
    average: hasGrades ? overall : 0,
    totalCoefficients: graded.reduce((sum, result) => sum + result.coefficient, 0),
    hasGrades,
  };
}

export interface RankedRow {
  student: Student;
  average: number;
  rank: number;
  hasGrades: boolean;
}

export function computeClassRankingForTerm(
  db: Database,
  classId: string,
  termId: string,
): RankedRow[] {
  const term = db.terms.find((item) => item.id === termId);
  const schoolClass = db.classes.find((item) => item.id === classId);
  if (!term || !schoolClass) return [];
  const students = db.students.filter(
    (student) => student.classId === classId && student.status === 'actif',
  );
  const rows = students
    .map((student) => {
      const result = computeStudentResult(db, student, schoolClass, term);
      return { student, average: result.average, hasGrades: result.hasGrades };
    })
    .filter((row) => row.hasGrades)
    .sort((a, b) => b.average - a.average || a.student.lastName.localeCompare(b.student.lastName));

  let lastAverage = Number.NaN;
  let lastRank = 0;
  return rows.map((row, index) => {
    const rounded = Math.round(row.average * 100) / 100;
    const rank = rounded === lastAverage ? lastRank : index + 1;
    lastAverage = rounded;
    lastRank = rank;
    return { ...row, rank };
  });
}

function appreciationFor(average: number, hasGrades: boolean, settings: GradingSettings) {
  if (!hasGrades) {
    return {
      label: 'Non évalué',
      comment: 'Non évalué — aucune note enregistrée pour cette période.',
      decision: 'Non évalué',
    };
  }
  const bands = [...(settings.appreciations ?? [])].sort((a, b) => b.min - a.min);
  const band = bands.find((item) => average >= item.min);
  if (band) return { label: band.label, comment: band.comment, decision: band.decision };
  return {
    label: 'Non évalué',
    comment: '',
    decision: 'Non évalué',
  };
}

export function computeAnnualAverage(
  db: Database,
  student: Student,
  schoolClass: SchoolClass,
  yearId: string,
): ReportCardData['annual'] {
  const cycle = cycleOfClass(db, schoolClass);
  const settings = gradingSettingsOf(db);
  const periods = periodsForCycle(db, yearId, cycle);
  const rows = periods.map((term) => {
    const result = computeStudentResult(db, student, schoolClass, term);
    return {
      term,
      average: result.hasGrades ? result.average : null,
      hasGrades: result.hasGrades,
    };
  });
  const graded = rows.filter((row) => row.average !== null);
  let average: number | null = null;
  if (graded.length > 0) {
    if (settings.yearlyRule === 'moyenne_generale') {
      const evaluationTypes = evaluationTypesOf(db, cycle);
      const subjectAverages: Array<{ subject: Subject; average: number }> = [];
      const allowedSubjectIds =
        Array.isArray(schoolClass.subjectIds) && schoolClass.subjectIds.length > 0
          ? new Set(schoolClass.subjectIds)
          : null;
      db.subjects.forEach((subject) => {
        if (allowedSubjectIds) {
          if (!allowedSubjectIds.has(subject.id)) return;
        } else if (!subject.levelIds.includes(schoolClass.levelId)) {
          return;
        }
        const grades = db.grades.filter(
          (grade) =>
            grade.studentId === student.id &&
            grade.subjectId === subject.id &&
            periods.some((term) => term.id === grade.termId) &&
            !(db.gradeExemptions ?? []).some(
              (entry) =>
                entry.studentId === student.id &&
                entry.subjectId === subject.id &&
                entry.termId === grade.termId,
            ),
        );
        if (grades.length === 0) return;
        const value = weightedAverage(
          grades.map((grade) => ({ score: Number(grade.score), coefficient: evaluationWeight(db, grade.type) })),
        );
        void evaluationTypes;
        subjectAverages.push({ subject, average: value });
      });
      average =
        subjectAverages.length > 0
          ? weightedAverage(
              subjectAverages.map((item) => ({
                score: item.average,
                coefficient: resolveSubjectCoefficient(item.subject, schoolClass.levelId, schoolClass.serieId ?? null, schoolClass.id),
              })),
            )
          : null;
    } else {
      average = weightedAverage(
        graded.map((row) => ({ score: row.average as number, coefficient: Number(row.term.weight) > 0 ? Number(row.term.weight) : 1 })),
      );
    }
  }
  return {
    average,
    hasGrades: average !== null,
    periods: rows.map((row) => ({
      termId: row.term.id,
      name: row.term.name,
      average: row.average,
      hasGrades: row.hasGrades,
    })),
  };
}

export function buildReportCard(
  db: Database,
  student: Student,
  term: Term,
  generatedAt = new Date().toISOString(),
): ReportCardData {
  const schoolClass = db.classes.find((item) => item.id === student.classId);
  if (!schoolClass) throw new Error('Aucune classe associée à cet élève.');
  const level = db.levels.find((item) => item.id === schoolClass.levelId) ?? null;
  const cycle = level?.cycle ?? 'college';
  const serie = db.series?.find((item) => item.id === schoolClass.serieId) ?? null;
  const year = db.academicYears.find((item) => item.id === term.academicYearId) ?? null;
  const settings = gradingSettingsOf(db);
  const evaluationTypes = evaluationTypesOf(db, cycle);
  const computed = computeStudentResult(db, student, schoolClass, term);
  const ranking = computeClassRankingForTerm(db, schoolClass.id, term.id);
  const rankEntry = ranking.find((entry) => entry.student.id === student.id);
  const classAverage =
    ranking.length > 0 ? ranking.reduce((sum, row) => sum + row.average, 0) / ranking.length : null;

  const records: AttendanceRecord[] = db.attendance.filter(
    (record) =>
      record.studentId === student.id && record.date >= term.startDate && record.date <= term.endDate,
  );
  const count = (status: AttendanceRecord['status']) =>
    records.filter((record) => record.status === status).length;
  const mainTeacher = db.staff.find((member) => member.id === schoolClass.mainTeacherId);
  const appreciation = appreciationFor(computed.average, computed.hasGrades, settings);
  const missingSubjects = computed.results.filter(
    (result) => !result.exempted && !result.hasGrades,
  ).length;

  return {
    student,
    schoolClass,
    term,
    year,
    level,
    cycle,
    serie,
    results: computed.results,
    average: computed.average,
    totalCoefficients: computed.totalCoefficients,
    hasGrades: computed.hasGrades,
    missingSubjects,
    complete: computed.results.length > 0 && missingSubjects === 0,
    rank: rankEntry?.rank ?? 0,
    classSize: db.students.filter(
      (item) => item.classId === schoolClass.id && item.status === 'actif',
    ).length,
    classAverage,
    attendance: {
      present: count('present'),
      absent: count('absent'),
      late: count('retard'),
      justified: count('justifie'),
      total: records.length,
      rate: attendanceRate(records),
    },
    teacherComment: appreciation.comment,
    decision: appreciation.decision,
    mention: appreciation.label,
    mainTeacher: mainTeacher ? `${mainTeacher.firstName} ${mainTeacher.lastName}` : '—',
    evaluationTypes,
    settings: {
      showRanking: settings.showRanking,
      showClassAverage: settings.showClassAverage,
      maxScore: settings.maxScore,
      passThreshold: settings.passThreshold,
    },
    annual: year ? computeAnnualAverage(db, student, schoolClass, year.id) : { average: null, hasGrades: false, periods: [] },
    generatedAt,
  };
}
