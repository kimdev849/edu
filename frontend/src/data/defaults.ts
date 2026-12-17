import type { AcademicYear, Cycle, Level, SchoolClass, Subject, Term } from '@/types';
import { uid } from '@/utils/format';

/**
 * Référentiel académique par défaut, identique à celui du backend
 * (`back/src/db/defaults.ts`) pour le mode hors ligne.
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

export const DEFAULT_CLASS_SECTIONS = ['A', 'B', 'C', 'D'];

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

export function createDefaultAcademicSetup(range: { name: string; startDate: string; endDate: string }): AcademicSetup {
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
    terms: buildTerms(academicYear),
    levels,
    classes,
    subjects,
  };
}
