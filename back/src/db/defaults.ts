import type {
  AcademicYear,
  Cycle,
  EvaluationType,
  GradingSettings,
  Level,
  SchoolClass,
  Subject,
  Term,
} from '../types';
import { uid } from '../utils/format';

/**
 * Référentiel académique par défaut d'un établissement.
 *
 * Un établissement neuf (ou une base réinitialisée) dispose immédiatement :
 * - de l'année scolaire en cours, active ;
 * - de ses trois trimestres ;
 * - des niveaux du primaire, du collège et du lycée ;
 * - des matières usuelles rattachées aux bons niveaux ;
 * - d'une classe par niveau, prête à recevoir des élèves.
 */
export interface AcademicSetup {
  academicYears: AcademicYear[];
  terms: Term[];
  levels: Level[];
  classes: SchoolClass[];
  subjects: Subject[];
}

interface LevelSeed {
  name: string;
  cycle: Cycle;
}

interface SubjectSeed {
  name: string;
  code: string;
  coefficient: number;
  cycles: Cycle[];
}

const ALL_CYCLES: Cycle[] = ['maternelle', 'primaire', 'college', 'lycee'];

export const DEFAULT_LEVELS: LevelSeed[] = [
  { name: 'Petite Section', cycle: 'maternelle' },
  { name: 'Moyenne Section', cycle: 'maternelle' },
  { name: 'Grande Section', cycle: 'maternelle' },
  { name: 'CP1', cycle: 'primaire' },
  { name: 'CP2', cycle: 'primaire' },
  { name: 'CE1', cycle: 'primaire' },
  { name: 'CE2', cycle: 'primaire' },
  { name: 'CM1', cycle: 'primaire' },
  { name: 'CM2', cycle: 'primaire' },
  { name: '6ème', cycle: 'college' },
  { name: '5ème', cycle: 'college' },
  { name: '4ème', cycle: 'college' },
  { name: '3ème', cycle: 'college' },
  { name: '2nde', cycle: 'lycee' },
  { name: '1ère', cycle: 'lycee' },
  { name: 'Terminale', cycle: 'lycee' },
];

export const DEFAULT_SUBJECTS: SubjectSeed[] = [
  { name: 'Français', code: 'FRAN', coefficient: 3, cycles: ALL_CYCLES },
  { name: 'Mathématiques', code: 'MATH', coefficient: 3, cycles: ALL_CYCLES },
  { name: 'Anglais', code: 'ANGL', coefficient: 2, cycles: ALL_CYCLES },
  { name: 'Histoire-Géographie', code: 'HIST', coefficient: 2, cycles: ALL_CYCLES },
  { name: 'Éducation physique et sportive', code: 'EPS', coefficient: 1, cycles: ALL_CYCLES },
  { name: 'Sciences et technologie', code: 'SCT', coefficient: 2, cycles: ['primaire'] },
  { name: 'Éducation civique et morale', code: 'ECM', coefficient: 1, cycles: ['primaire', 'college'] },
  { name: 'Physique-Chimie', code: 'PHCH', coefficient: 2, cycles: ['college', 'lycee'] },
  { name: 'Sciences de la vie et de la Terre', code: 'SVT', coefficient: 2, cycles: ['college', 'lycee'] },
  { name: 'Informatique', code: 'INFO', coefficient: 1, cycles: ['college', 'lycee'] },
  { name: 'Philosophie', code: 'PHIL', coefficient: 2, cycles: ['lycee'] },
  { name: 'Arts plastiques et musique', code: 'ARTS', coefficient: 1, cycles: ['primaire', 'college'] },
];

/** Sections proposées par défaut pour nommer les classes d'un niveau. */
export const DEFAULT_CLASS_SECTIONS = ['A', 'B', 'C', 'D'];

export interface SchoolYearRange {
  name: string;
  startDate: string;
  endDate: string;
}

/**
 * Année scolaire en cours : la rentrée a lieu en septembre, l'année court
 * jusqu'en juin. Avant août, on reste sur l'année commencée l'année civile
 * précédente.
 */
export function currentSchoolYearRange(reference: Date = new Date()): SchoolYearRange {
  const startYear = reference.getMonth() >= 7 ? reference.getFullYear() : reference.getFullYear() - 1;
  return {
    name: `${startYear}-${startYear + 1}`,
    startDate: `${startYear}-09-01`,
    endDate: `${startYear + 1}-06-30`,
  };
}

function buildTerms(year: AcademicYear): Term[] {
  const startYear = Number(year.startDate.slice(0, 4)) || new Date().getFullYear();
  return [
    {
      id: uid('term'),
      name: 'Trimestre 1',
      academicYearId: year.id,
      startDate: year.startDate,
      endDate: `${startYear}-12-15`,
      order: 1,
    },
    {
      id: uid('term'),
      name: 'Trimestre 2',
      academicYearId: year.id,
      startDate: `${startYear}-12-16`,
      endDate: `${startYear + 1}-03-15`,
      order: 2,
    },
    {
      id: uid('term'),
      name: 'Trimestre 3',
      academicYearId: year.id,
      startDate: `${startYear + 1}-03-16`,
      endDate: year.endDate,
      order: 3,
    },
  ];
}

export const DEFAULT_EVALUATION_TYPES: EvaluationType[] = [
  { id: 'composition', label: 'Composition', weight: 2, cycles: ['primaire', 'college', 'lycee'], active: true },
  { id: 'devoir', label: 'Devoir', weight: 1, cycles: ['college', 'lycee'], active: true },
  { id: 'interrogation', label: 'Interrogation', weight: 1, cycles: ['college', 'lycee'], active: true },
];

export function createDefaultEvaluationTypes(): EvaluationType[] {
  return DEFAULT_EVALUATION_TYPES.map((type) => ({ ...type, cycles: [...type.cycles] }));
}

export function createDefaultGradingSettings(): GradingSettings {
  return {
    showRanking: true,
    showClassAverage: true,
    maxScore: 20,
    passThreshold: 10,
    yearlyRule: 'moyenne_des_periodes',
    appreciations: [
      { id: 'appr_insuffisant', min: 0, label: 'Insuffisant', comment: 'Résultats insuffisants. Un accompagnement et un suivi renforcé sont nécessaires.', decision: 'Doit poursuivre ses efforts' },
      { id: 'appr_passable', min: 10, label: 'Passable', comment: 'Résultats moyens. Un travail plus régulier est attendu.', decision: 'Admis(e)' },
      { id: 'appr_assez_bien', min: 12, label: 'Assez bien', comment: 'Résultats satisfaisants. Des progrès sont encore possibles.', decision: 'Admis(e)' },
      { id: 'appr_bien', min: 14, label: 'Bien', comment: 'Très bon travail d’ensemble. Continuez sur cette dynamique.', decision: 'Admis(e)' },
      { id: 'appr_tres_bien', min: 16, label: 'Très bien', comment: 'Excellent travail. Félicitations et poursuivez cet effort remarquable.', decision: 'Admis(e) avec mention' },
    ],
  };
}

const MONTH_NAMES = [
  'Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin',
  'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre',
];

function lastDayOfMonth(year: number, monthIndex: number): number {
  return new Date(year, monthIndex + 1, 0).getDate();
}

/** Périodes mensuelles du primaire (septembre à juin) pour une année scolaire. */
export function buildPrimaryMonthlyTerms(year: AcademicYear): Term[] {
  const startYear = Number(year.startDate.slice(0, 4)) || new Date().getFullYear();
  const sequence: Array<{ year: number; monthIndex: number }> = [];
  for (let index = 8; index <= 11; index += 1) sequence.push({ year: startYear, monthIndex: index });
  for (let index = 0; index <= 5; index += 1) sequence.push({ year: startYear + 1, monthIndex: index });
  return sequence.map(({ year: y, monthIndex }, index) => ({
    id: uid('term'),
    name: MONTH_NAMES[monthIndex],
    academicYearId: year.id,
    startDate: `${y}-${String(monthIndex + 1).padStart(2, '0')}-01`,
    endDate: `${y}-${String(monthIndex + 1).padStart(2, '0')}-${String(lastDayOfMonth(y, monthIndex)).padStart(2, '0')}`,
    order: 100 + index,
    kind: 'mois',
    cycle: 'primaire',
    month: `${y}-${String(monthIndex + 1).padStart(2, '0')}`,
    weight: 1,
  }));
}

/**
 * Ajoute les périodes mensuelles manquantes d'une année scolaire du primaire.
 * Les périodes déjà existantes (y compris les trimestres historiques) sont
 * conservées intactes.
 */
export function missingPrimaryMonthlyTerms(year: AcademicYear, existing: Term[]): Term[] {
  const alreadyMonthly = existing.some(
    (term) => term.academicYearId === year.id && term.kind === 'mois' && (term.cycle ?? 'primaire') === 'primaire',
  );
  if (alreadyMonthly) return [];
  const takenOrders = new Set(existing.filter((term) => term.academicYearId === year.id).map((term) => term.order));
  return buildPrimaryMonthlyTerms(year).map((term, index) => {
    let order = term.order;
    while (takenOrders.has(order)) order += 1;
    takenOrders.add(order);
    return {
      ...term,
      id: uid('term'),
      order,
    };
  });
}

export function createDefaultAcademicSetup(): AcademicSetup {
  const range = currentSchoolYearRange();
  const academicYear: AcademicYear = {
    id: uid('year'),
    ...range,
    isActive: true,
  };

  const levels: Level[] = DEFAULT_LEVELS.map((seed, index) => ({
    id: uid('lvl'),
    name: seed.name,
    cycle: seed.cycle,
    order: index + 1,
    active: true,
    preset: true,
  }));

  const subjects: Subject[] = DEFAULT_SUBJECTS.map((seed) => ({
    id: uid('sub'),
    name: seed.name,
    code: seed.code,
    coefficient: seed.coefficient,
    levelIds: levels.filter((level) => seed.cycles.includes(level.cycle)).map((level) => level.id),
  }));

  const classes: SchoolClass[] = levels.map((level) => ({
    id: uid('cls'),
    name: `${level.name} A`,
    levelId: level.id,
    academicYearId: academicYear.id,
    mainTeacherId: null,
    room: '',
    capacity: 30,
    registrationFee: 0,
    reRegistrationFee: 0,
    tuitionFee: 0,
    active: true,
  }));

  return {
    academicYears: [academicYear],
    terms: [...buildTerms(academicYear), ...buildPrimaryMonthlyTerms(academicYear)],
    levels,
    classes,
    subjects,
  };
}
