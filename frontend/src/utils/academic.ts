import type { AcademicYear, Cycle, EvaluationType, Level, SchoolClass, Subject, Term } from '@/types';

export interface SchoolYearRange {
  name: string;
  startDate: string;
  endDate: string;
}

function isoDate(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Année scolaire en cours : rentrée en septembre, fin en juin. */
export function currentSchoolYearRange(reference: Date = new Date()): SchoolYearRange {
  const startYear = reference.getMonth() >= 7 ? reference.getFullYear() : reference.getFullYear() - 1;
  return {
    name: `${startYear}-${startYear + 1}`,
    startDate: `${startYear}-09-01`,
    endDate: `${startYear + 1}-06-30`,
  };
}

export function isAcademicYearInProgress(year: AcademicYear, reference: Date = new Date()): boolean {
  const today = isoDate(reference);
  return year.startDate <= today && today <= year.endDate;
}

/**
 * Année à sélectionner par défaut : celle qui couvre la date du jour, sinon
 * l'année marquée active, sinon la première de la liste.
 */
export function findCurrentAcademicYear<T extends AcademicYear>(
  years: T[],
  reference: Date = new Date(),
): T | null {
  if (years.length === 0) return null;
  return (
    years.find((year) => isAcademicYearInProgress(year, reference)) ??
    years.find((year) => year.isActive) ??
    years[0]
  );
}

export function cycleOfClass(levels: Level[], schoolClass: SchoolClass | undefined): Cycle {
  return levels.find((level) => level.id === schoolClass?.levelId)?.cycle ?? 'college';
}

export function cycleLabel(cycle: Cycle): string {
  return cycle === 'maternelle' ? 'Maternelle' : cycle === 'primaire' ? 'Primaire' : cycle === 'college' ? 'Collège' : 'Lycée';
}

/**
 * Périodes proposées pour une classe : les mois au primaire lorsqu'ils
 * existent, sinon les trimestres / semestres du cycle.
 */
export function periodsForClass(terms: Term[], schoolClass: SchoolClass | undefined, cycle: Cycle): Term[] {
  if (!schoolClass) return [];
  const yearTerms = terms
    .filter((term) => term.academicYearId === schoolClass.academicYearId)
    .sort((a, b) => a.order - b.order || a.startDate.localeCompare(b.startDate));
  const applicable = yearTerms.filter((term) => !term.cycle || term.cycle === cycle);
  if (cycle === 'primaire') {
    const monthly = applicable.filter((term) => term.kind === 'mois');
    if (monthly.length > 0) return monthly;
    return applicable.filter((term) => term.kind !== 'mois');
  }
  return applicable.filter((term) => term.kind !== 'mois');
}

export function evaluationTypesForCycle(
  types: EvaluationType[],
  cycle: Cycle,
): EvaluationType[] {
  const active = types.filter((type) => type.active && type.cycles.includes(cycle));
  if (active.length > 0) return active;
  const fallback: EvaluationType[] = [
    { id: 'composition', label: 'Composition', weight: 2, cycles: ['primaire', 'college', 'lycee'], active: true },
    { id: 'devoir', label: 'Devoir', weight: 1, cycles: ['college', 'lycee'], active: true },
  ];
  return cycle === 'primaire' ? fallback.filter((type) => type.id === 'composition') : fallback;
}

/** Coefficient effectif d'une matière pour un niveau et une série. */
export function resolveCoefficient(
  subject: Subject,
  levelId: string | undefined,
  serieId: string | null | undefined,
  classId?: string | null,
): number {
  const entries = subject.coefficients ?? [];
  if (classId) {
    const byClass = entries.find((entry) => entry.classId === classId && entry.coefficient > 0);
    if (byClass) return byClass.coefficient;
  }
  if (levelId) {
    const genericEntries = entries.filter((entry) => !entry.classId);
    if (serieId) {
      const bySerie = genericEntries.find((entry) => entry.levelId === levelId && entry.serieId === serieId);
      if (bySerie && bySerie.coefficient > 0) return bySerie.coefficient;
    }
    const byLevel = genericEntries.find(
      (entry) => entry.levelId === levelId && (entry.serieId === null || entry.serieId === undefined),
    );
    if (byLevel && byLevel.coefficient > 0) return byLevel.coefficient;
  }
  return subject.coefficient > 0 ? subject.coefficient : 1;
}
