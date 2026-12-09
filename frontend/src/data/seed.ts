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
    subjects: setup.subjects,
    students: [],
    staff: [],
    users: [],
    grades: [],
    attendance: [],
    feeCategories: [],
    feeStructures: [],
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
