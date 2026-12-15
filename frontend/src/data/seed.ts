import type { Database, SchoolSettings } from '@/types';
import { DEFAULT_ROLE_PERMISSIONS } from '@/config/permissions';
import { createDefaultAcademicSetup } from '@/data/defaults';
import { currentSchoolYearRange } from '@/utils/academic';

function defaultSettings(): SchoolSettings {
  return {
    // La raison sociale appartient à l'établissement : EDUFLOW est le logiciel.
    name: '',
    shortName: '',
    type: '',
    address: '',
    city: '',
    country: '',
    phone: '',
    email: '',
    website: '',
    director: '',
    logo: '',
    currency: 'FCFA',
    motto: '',
    dateFormat: 'dd/MM/yyyy',
    printHeader: '',
    printFooter: '',
    paperSize: 'A4',
    showLogoOnDocuments: true,
    rolePermissions: JSON.parse(JSON.stringify(DEFAULT_ROLE_PERMISSIONS)) as SchoolSettings['rolePermissions'],
  };
}

/**
 * Jeu de démarrage local minimal : aucun établissement et aucun compte
 * métier. Le compte super-administrateur est créé par le serveur.
 */
export function seedDatabase(): Database {
  const setup = createDefaultAcademicSetup(currentSchoolYearRange());
  return {
    version: 3,
    establishments: [],
    academicYears: setup.academicYears,
    terms: setup.terms,
    levels: setup.levels,
    classes: setup.classes,
    series: [],
    subjects: setup.subjects,
    evaluationTypes: [
      { id: 'composition', label: 'Composition', weight: 2, cycles: ['primaire', 'college', 'lycee'], active: true },
      { id: 'devoir', label: 'Devoir', weight: 1, cycles: ['college', 'lycee'], active: true },
      { id: 'interrogation', label: 'Interrogation', weight: 1, cycles: ['college', 'lycee'], active: true },
    ],
    gradeExemptions: [],
    gradingSettings: {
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
    },
    reportCardSnapshots: [],
    students: [],
    staff: [],
    users: [],
    grades: [],
    attendance: [],
    feeCategories: [],
    feeStructures: [],
    paymentPolicies: [],
    coefficientHistory: [],
    studentFees: [],
    invoices: [],
    payments: [],
    discounts: [],
    installmentPlans: [],
    installments: [],
    reminders: [],
    financialActivities: [],
    expenses: [],
    timetable: [],
    discipline: [],
    activities: [],
    settings: defaultSettings(),
  };
}
