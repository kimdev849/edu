import type {
  AcademicYear,
  CoefficientHistoryEntry,
  EvaluationType,
  Grade,
  GradeExemption,
  GradeType,
  GradingSettings,
  Level,
  ReportCardData,
  ReportCardSnapshot,
  SchoolClass,
  Serie,
  Subject,
  Term,
} from '@/types';
import type { RankedStudent } from '@/utils/calculations';
import { apiMutate, apiRequest, queryString } from '@/services/api';

export type { ReportCardData, ReportCardSnapshot, RankedStudent };

export type YearInput = Omit<AcademicYear, 'id'>;
export type TermInput = Omit<Term, 'id'>;
export type LevelInput = Omit<Level, 'id'>;
export type ClassInput = Omit<SchoolClass, 'id'> & {
  subjects?: Array<{ subjectId: string; coefficient: number }>;
};
export type SubjectInput = Omit<Subject, 'id'>;
export type SerieInput = Omit<Serie, 'id'>;
export type EvaluationTypeInput = Omit<EvaluationType, 'id'>;

export interface AcademicsOverview {
  years: AcademicYear[];
  terms: Term[];
  levels: Level[];
  classes: SchoolClass[];
  subjects: Subject[];
  series: Serie[];
  evaluationTypes: EvaluationType[];
  gradingSettings: GradingSettings;
}

export interface GradingConfig {
  settings: GradingSettings;
  evaluationTypes: EvaluationType[];
  series: Serie[];
  periods: Term[];
}

export const academicsService = {
  overview: () => apiRequest<AcademicsOverview>('/academics/overview'),

  listYears: () => apiRequest<AcademicYear[]>('/academics/years'),

  createYear: (input: YearInput & { copyFromYearId?: string }) =>
    apiMutate<AcademicYear & { copiedClasses?: number }>('/academics/years', { method: 'POST', body: JSON.stringify(input) }),

  copyClassesToYear: (
    yearId: string,
    input: {
      fromYearId: string;
      classes?: Array<{
        sourceClassId?: string;
        name?: string;
        registrationFee?: number;
        reRegistrationFee?: number;
        tuitionFee?: number;
        capacity?: number;
        room?: string;
      }>;
    },
  ) =>
    apiMutate<{ copied: number; classes: SchoolClass[] }>(
      `/academics/years/${encodeURIComponent(yearId)}/copy-classes`,
      { method: 'POST', body: JSON.stringify(input) },
    ),

  updateYear: async (id: string, input: Partial<YearInput>) => {
    await apiMutate<AcademicYear>(`/academics/years/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(input),
    });
  },

  removeYear: async (id: string) => {
    await apiMutate<void>(`/academics/years/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  listTerms: (yearId?: string) => apiRequest<Term[]>(`/academics/terms${queryString({ yearId })}`),

  createTerm: async (input: TermInput) => {
    await apiMutate<Term>('/academics/terms', { method: 'POST', body: JSON.stringify(input) });
  },

  updateTerm: async (id: string, input: Partial<TermInput>) => {
    await apiMutate<Term>(`/academics/terms/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(input),
    });
  },

  removeTerm: async (id: string) => {
    await apiMutate<void>(`/academics/terms/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  closeTerm: (id: string) =>
    apiMutate<{ term: Term; snapshots: number }>(`/academics/terms/${encodeURIComponent(id)}/close`, {
      method: 'POST',
    }),

  reopenTerm: (id: string) =>
    apiMutate<Term>(`/academics/terms/${encodeURIComponent(id)}/reopen`, { method: 'POST' }),

  createMonthlyTerms: (academicYearId: string) =>
    apiMutate<{ created: number; terms: Term[] }>('/academics/terms/monthly', {
      method: 'POST',
      body: JSON.stringify({ academicYearId }),
    }),

  listClasses: () => apiRequest<SchoolClass[]>('/academics/classes'),

  createClass: async (input: ClassInput) => {
    await apiMutate<SchoolClass>('/academics/classes', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  updateClass: async (id: string, input: Partial<ClassInput>) => {
    await apiMutate<SchoolClass>(`/academics/classes/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(input),
    });
  },

  removeClass: async (id: string) => {
    await apiMutate<void>(`/academics/classes/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  createLevel: async (input: LevelInput) => {
    await apiMutate<Level>('/academics/levels', { method: 'POST', body: JSON.stringify(input) });
  },

  updateLevel: async (id: string, input: Partial<LevelInput>) => {
    await apiMutate<Level>(`/academics/levels/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(input),
    });
  },

  removeLevel: async (id: string) => {
    await apiMutate<void>(`/academics/levels/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  listSeries: () => apiRequest<Serie[]>('/academics/series'),

  createSerie: (input: SerieInput) =>
    apiMutate<Serie>('/academics/series', { method: 'POST', body: JSON.stringify(input) }),

  updateSerie: (id: string, input: Partial<SerieInput>) =>
    apiMutate<Serie>(`/academics/series/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(input),
    }),

  removeSerie: async (id: string) => {
    await apiMutate<void>(`/academics/series/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  createSubject: async (input: SubjectInput) => {
    await apiMutate<Subject>('/academics/subjects', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  updateSubject: async (id: string, input: Partial<SubjectInput>) => {
    await apiMutate<Subject>(`/academics/subjects/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(input),
    });
  },

  removeSubject: async (id: string) => {
    await apiMutate<void>(`/academics/subjects/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  listEvaluationTypes: () => apiRequest<EvaluationType[]>('/academics/evaluation-types'),

  createEvaluationType: (input: EvaluationTypeInput) =>
    apiMutate<EvaluationType>('/academics/evaluation-types', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  updateEvaluationType: (id: string, input: Partial<EvaluationTypeInput>) =>
    apiMutate<EvaluationType>(`/academics/evaluation-types/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(input),
    }),

  removeEvaluationType: async (id: string) => {
    await apiMutate<void>(`/academics/evaluation-types/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  gradingConfig: () => apiRequest<GradingConfig>('/academics/grading-settings'),

  updateGradingSettings: (input: Partial<GradingSettings>) =>
    apiMutate<GradingSettings>('/academics/grading-settings', {
      method: 'PUT',
      body: JSON.stringify(input),
    }),

  listGrades: (filters: { classId?: string; termId?: string; subjectId?: string }) =>
    apiRequest<Grade[]>(
      `/academics/grades${queryString({
        classId: filters.classId,
        termId: filters.termId,
        subjectId: filters.subjectId,
      })}`,
    ),

  saveGrades: (input: {
    classId: string;
    subjectId: string;
    termId: string;
    entries: Array<{ studentId: string; type: GradeType; score: number | null }>;
  }) => apiMutate<number>('/academics/grades', { method: 'POST', body: JSON.stringify(input) }),

  listExemptions: (filters: { classId?: string; termId?: string }) =>
    apiRequest<GradeExemption[]>(`/academics/grade-exemptions${queryString(filters)}`),

  setExemption: (input: {
    studentId: string;
    subjectId: string;
    termId: string;
    exempted: boolean;
    reason?: string;
  }) =>
    apiMutate<{ exempted: boolean }>('/academics/grade-exemptions', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  rankings: (classId: string, termId: string) =>
    apiRequest<RankedStudent[]>(`/academics/rankings${queryString({ classId, termId })}`),

  reportCards: (classId: string, termId: string) =>
    apiRequest<ReportCardData[]>(`/academics/report-cards${queryString({ classId, termId })}`),

  reportCard: (studentId: string, termId: string) =>
    apiRequest<ReportCardData>(
      `/academics/report-cards/${encodeURIComponent(studentId)}${queryString({ termId })}`,
    ),

  listSnapshots: (filters: { studentId?: string; classId?: string; termId?: string }) =>
    apiRequest<ReportCardSnapshot[]>(`/academics/report-card-snapshots${queryString(filters)}`),

  validateReportCard: (studentId: string, termId: string) =>
    apiMutate<ReportCardSnapshot>(`/academics/report-cards/${encodeURIComponent(studentId)}/validate`, {
      method: 'POST',
      body: JSON.stringify({ termId }),
    }),

  publishSnapshot: (snapshotId: string) =>
    apiMutate<ReportCardSnapshot>(
      `/academics/report-card-snapshots/${encodeURIComponent(snapshotId)}/publish`,
      { method: 'POST' },
    ),

  setReportCardCoefficient: (
    studentId: string,
    input: { termId: string; subjectId: string; coefficient: number | null; reason?: string },
  ) =>
    apiMutate<ReportCardData>(
      `/academics/report-cards/${encodeURIComponent(studentId)}/coefficients`,
      { method: 'PUT', body: JSON.stringify(input) },
    ),

  generateReportCards: (input: { classId: string; termId: string; studentIds?: string[] }) =>
    apiMutate<{ created: number; skipped: number; snapshots: ReportCardSnapshot[] }>(
      '/academics/report-cards/generate',
      { method: 'POST', body: JSON.stringify(input) },
    ),

  reopenSnapshot: (snapshotId: string, reason: string) =>
    apiMutate<ReportCardSnapshot>(
      `/academics/report-card-snapshots/${encodeURIComponent(snapshotId)}/reopen`,
      { method: 'POST', body: JSON.stringify({ reason }) },
    ),

  coefficientHistory: (subjectId?: string) =>
    apiRequest<CoefficientHistoryEntry[]>(
      `/academics/coefficients/history${queryString({ subjectId, limit: 200 })}`,
    ),

  saveClassCoefficients: (
    classId: string,
    entries: Array<{ subjectId: string; coefficient: number | null }>,
    reason?: string,
  ) =>
    apiMutate<{ classId: string; updated: number; subjects: Subject[] }>(
      `/academics/coefficients/class/${encodeURIComponent(classId)}`,
      { method: 'PUT', body: JSON.stringify({ entries, reason }) },
    ),

  copyCoefficients: (input: {
    fromClassId: string;
    toClassIds?: string[];
    toLevelId?: string;
    reason?: string;
  }) =>
    apiMutate<{ fromClassId: string; toClassIds: string[]; subjectsUpdated: number }>(
      '/academics/coefficients/copy',
      { method: 'POST', body: JSON.stringify(input) },
    ),
};
