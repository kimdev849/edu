// ---------------------------------------------------------------------------
// EDUFLOW — Types métier partagés
// Ces types décrivent le contrat de données de l'API EDUFLOW.
// ---------------------------------------------------------------------------

export type Role = 'superadmin' | 'admin' | 'director' | 'secretary' | 'accountant' | 'teacher';

export type Gender = 'M' | 'F';

export type Cycle = 'maternelle' | 'primaire' | 'college' | 'lycee';

export type StudentStatus = 'actif' | 'inactif' | 'transfere' | 'diplome';

export type StaffRole =
  | 'teacher'
  | 'director'
  | 'secretary'
  | 'accountant'
  | 'supervisor'
  | 'librarian'
  | 'other';

export type AttendanceStatus = 'present' | 'absent' | 'retard' | 'justifie';

export type PaymentMethod = 'espece' | 'mtn_momo' | 'airtel_money' | 'mobile' | 'virement' | 'cheque' | 'autre';

export type DisciplineType = 'incident' | 'sanction' | 'observation';

export type DisciplineSeverity = 'faible' | 'moyenne' | 'elevee';

/**
 * Type d'évaluation. Les valeurs historiques « devoir » et « composition »
 * restent valides ; l'établissement peut définir ses propres types dans
 * `evaluationTypes`.
 */
export type GradeType = string;

export type PeriodKind = 'mois' | 'trimestre' | 'semestre' | 'personnalise';

export type PermissionKey =
  | 'dashboard.view'
  | 'students.view'
  | 'students.manage'
  | 'staff.view'
  | 'staff.manage'
  | 'academics.view'
  | 'academics.manage'
  | 'grades.manage'
  | 'attendance.view'
  | 'attendance.manage'
  | 'finance.view'
  | 'finance.manage'
  | 'timetable.view'
  | 'timetable.manage'
  | 'discipline.view'
  | 'discipline.manage'
  | 'documents.view'
  | 'settings.view'
  | 'settings.manage'
  | 'users.manage';

// ---------------------------------------------------------------------------
// Référentiel académique
// ---------------------------------------------------------------------------

export interface AcademicYear {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  isActive: boolean;
}

export interface Term {
  id: string;
  name: string;
  academicYearId: string;
  startDate: string;
  endDate: string;
  order: number;
  /** Nature de la période (mois au primaire, trimestre, semestre, personnalisée). */
  kind?: PeriodKind;
  /** Cycle concerné ; absent ou null = tous les cycles. */
  cycle?: Cycle | null;
  /** Mois concerné (AAAA-MM), renseigné pour les périodes mensuelles. */
  month?: string;
  /** Poids de la période dans la moyenne annuelle (1 par défaut). */
  weight?: number;
  /** Période clôturée : les notes ne peuvent plus être modifiées sans réouverture. */
  closed?: boolean;
  closedAt?: string;
  closedBy?: string;
}

export interface Level {
  id: string;
  name: string;
  cycle: Cycle;
  order: number;
  /** Niveau actif : seuls les niveaux actifs sont proposés aux classes et inscriptions. */
  active: boolean;
  /** Niveau prédéfini par EDUFLOW (non créé par le directeur). */
  preset?: boolean;
}

export interface SchoolClass {
  id: string;
  name: string;
  levelId: string;
  academicYearId: string;
  mainTeacherId: string | null;
  room: string;
  /** Effectif maximal, facultatif (0 = non défini). */
  capacity: number;
  /** Frais d'inscription applicables à un nouvel élève de cette classe. */
  registrationFee: number;
  /** Frais de réinscription applicables à un ancien élève de cette classe. */
  reRegistrationFee: number;
  /** Frais de scolarité annuels de la classe. */
  tuitionFee: number;
  /** Statut actif ou inactif de la classe. */
  active: boolean;
  archivedAt?: string;
  archivedBy?: string;
  /** Série (lycée) ou section ; facultatif. */
  serieId?: string | null;
  /** Matières enseignées dans cette classe (coefficients définis par classe). */
  subjectIds?: string[];
}

/** Série ou section d'un niveau (ex. séries A, C, D au lycée). */
export interface Serie {
  id: string;
  name: string;
  /** Niveaux du cycle où la série s'applique. */
  levelIds: string[];
}

/**
 * Coefficient spécifique d'une matière.
 * Priorité de résolution : classe > niveau + série > niveau > coefficient général.
 * `classId` est facultatif (rétrocompatible avec les anciens coefficients).
 */
export interface SubjectCoefficient {
  levelId: string;
  serieId: string | null;
  classId?: string | null;
  coefficient: number;
}

/** Historique des modifications de coefficients (jamais tronqué). */
export interface CoefficientHistoryEntry {
  id: string;
  subjectId: string;
  subjectName: string;
  date: string;
  actor: string;
  reason: string;
  before: { coefficient: number; coefficients: SubjectCoefficient[] };
  after: { coefficient: number; coefficients: SubjectCoefficient[] };
}

/** Type d'évaluation configurable (interrogation, devoir, composition…). */
export interface EvaluationType {
  id: string;
  label: string;
  /** Pondération relative dans la moyenne de la matière. */
  weight: number;
  cycles: Cycle[];
  active: boolean;
}

/** Plusieurs notes d'un même type pour la même matière restent additionnées par pondération. */
export interface GradeExemption {
  id: string;
  studentId: string;
  subjectId: string;
  termId: string;
  reason: string;
  createdAt: string;
}

export interface AppreciationBand {
  id: string;
  min: number;
  label: string;
  comment: string;
  decision: string;
}

export interface GradingSettings {
  /** Afficher le classement sur les bulletins et l'écran classements. */
  showRanking: boolean;
  /** Afficher la moyenne de la classe. */
  showClassAverage: boolean;
  /** Barème des notes (20 par défaut). */
  maxScore: number;
  /** Seuil de réussite pour la décision générale. */
  passThreshold: number;
  /** Règle de la moyenne annuelle. */
  yearlyRule: 'moyenne_des_periodes' | 'moyenne_generale';
  appreciations: AppreciationBand[];
}

export interface Subject {
  id: string;
  name: string;
  code: string;
  /** Coefficient par défaut, utilisé lorsqu'aucun coefficient spécifique n'est défini. */
  coefficient: number;
  levelIds: string[];
  /** Coefficients par niveau et par série (facultatif, rétrocompatible). */
  coefficients?: SubjectCoefficient[];
}

export interface Grade {
  id: string;
  studentId: string;
  subjectId: string;
  classId: string;
  termId: string;
  type: GradeType;
  score: number;
  date: string;
}

/** Bulletin archivé : conserve les règles et coefficients utilisés à sa validation. */
export interface ReportCardSnapshot {
  id: string;
  studentId: string;
  classId: string;
  termId: string;
  academicYearId: string | null;
  createdAt: string;
  createdBy: string;
  reason: 'cloture' | 'validation' | 'generation';
  reopenedAt?: string;
  reopenedBy?: string;
  reopenReason?: string;
  /** Publication du bulletin validé (statut Brouillon / Validé / Publié). */
  publishedAt?: string;
  publishedBy?: string;
  data: ReportCardData;
}

/** Coefficient spécifique à un bulletin (élève + période + matière), sans modifier le coefficient par défaut. */
export interface ReportCardCoefficientOverride {
  id: string;
  studentId: string;
  termId: string;
  subjectId: string;
  coefficient: number;
  updatedAt: string;
  updatedBy: string;
}

export interface ReportCardEvaluation {
  typeId: string;
  label: string;
  weight: number;
  score: number | null;
}

export interface ReportCardSubjectResult {
  subject: Subject;
  subjectId: string;
  subjectName: string;
  coefficient: number;
  /** null si aucune note n'a été saisie ou si la matière est dispensée. */
  average: number | null;
  hasGrades: boolean;
  exempted: boolean;
  evaluations: ReportCardEvaluation[];
  weightedTotal: number | null;
}

export interface ReportCardData {
  student: Student;
  schoolClass: SchoolClass;
  term: Term;
  year: AcademicYear | null;
  level: Level | null;
  cycle: Cycle;
  serie: Serie | null;
  results: ReportCardSubjectResult[];
  average: number;
  totalCoefficients: number;
  hasGrades: boolean;
  /** Nombre de matières de la classe sans note (hors dispense). */
  missingSubjects?: number;
  /** Toutes les matières de la classe sont évaluées : moyenne et rang définitifs. */
  complete?: boolean;
  rank: number;
  classSize: number;
  classAverage: number | null;
  attendance: {
    present: number;
    absent: number;
    late: number;
    justified: number;
    total: number;
    rate: number;
  };
  teacherComment: string;
  decision: string;
  mention: string;
  mainTeacher: string;
  evaluationTypes: EvaluationType[];
  settings: {
    showRanking: boolean;
    showClassAverage: boolean;
    maxScore: number;
    passThreshold: number;
  };
  annual: {
    average: number | null;
    hasGrades: boolean;
    periods: Array<{ termId: string; name: string; average: number | null; hasGrades: boolean }>;
  };
  generatedAt: string;
}

// ---------------------------------------------------------------------------
// Personnes
// ---------------------------------------------------------------------------

export interface StudentHistoryEntry {
  academicYear: string;
  className: string;
  average: number | null;
  decision: string;
}

export interface Student {
  id: string;
  matricule: string;
  firstName: string;
  lastName: string;
  gender: Gender;
  birthDate: string;
  birthPlace: string;
  classId: string | null;
  status: StudentStatus;
  enrollmentDate: string;
  address: string;
  parentName: string;
  parentRelation: string;
  parentPhone: string;
  parentEmail: string;
  parentAddress: string;
  bloodType: string;
  allergies: string;
  notes: string;
  history: StudentHistoryEntry[];
  createdAt: string;
}

export interface Staff {
  id: string;
  matricule: string;
  firstName: string;
  lastName: string;
  gender: Gender;
  role: StaffRole;
  email: string;
  phone: string;
  address: string;
  hireDate: string;
  contractType: 'CDI' | 'CDD' | 'Vacataire';
  qualification: string;
  salary: number;
  subjectIds: string[];
  classIds: string[];
  status: 'actif' | 'inactif';
}

export interface UserAccount {
  id: string;
  name: string;
  username: string;
  email: string;
  password: string;
  role: Role;
  phone: string;
  active: boolean;
  createdAt: string;
  staffId?: string | null;
  /** null pour le super-administrateur de la plateforme. */
  establishmentId: string | null;
}

// ---------------------------------------------------------------------------
// Présences
// ---------------------------------------------------------------------------

export interface AttendanceRecord {
  id: string;
  studentId: string;
  classId: string;
  date: string;
  status: AttendanceStatus;
  minutesLate: number;
  justification: string;
  justifiedBy: string;
}

// ---------------------------------------------------------------------------
// Finances
// ---------------------------------------------------------------------------

export type FeePeriodicity = 'unique' | 'mensuel' | 'trimestriel' | 'annuel';

/** Nature d'un frais : inscription, réinscription, scolarité ou autre. */
export type FeeKind = 'inscription' | 'reinscription' | 'scolarite' | 'autre';

export type InvoiceLifecycle = 'brouillon' | 'emise' | 'annulee';

export type ComputedInvoiceStatus =
  | 'brouillon'
  | 'emise'
  | 'partielle'
  | 'payee'
  | 'retard'
  | 'annulee';

/** Catégorie de frais librement créée par l'établissement. */
export interface FeeCategory {
  id: string;
  name: string;
  description: string;
  defaultPeriodicity: FeePeriodicity;
  active: boolean;
  createdAt: string;
  /** Pour les catégories système générées par le paramétrage des classes. */
  systemKind?: FeeKind;
}

/**
 * Modèle tarifaire applicable à un niveau, une classe ou tout l'établissement.
 * Les factures réellement dues par un élève sont des `StudentFee`.
 */
export interface FeeStructure {
  id: string;
  categoryId: string;
  academicYearId: string;
  levelId: string | null;
  classId: string | null;
  label: string;
  amount: number;
  periodicity: FeePeriodicity;
  installments: number;
  firstDueDate: string;
  mandatory: boolean;
  active: boolean;
  createdAt: string;
  /** Nature du frais ; absent pour les anciens tarifs génériques. */
  feeKind?: FeeKind;
}

/** Tarification individuelle d'un élève pour une année scolaire (instantané). */
export interface StudentFee {
  id: string;
  studentId: string;
  academicYearId: string;
  feeStructureId: string | null;
  categoryId: string;
  label: string;
  amount: number;
  periodicity: FeePeriodicity;
  installments: number;
  firstDueDate: string;
  mandatory: boolean;
  createdAt: string;
  updatedAt: string;
  updatedBy: string;
  feeKind?: FeeKind;
  /** Montant initial avant ajustement exceptionnel. */
  originalAmount?: number;
  overrideReason?: string;
  overrideBy?: string;
  overrideAt?: string;
  overrideHistory?: Array<{ date: string; actor: string; fromAmount: number; toAmount: number; reason: string }>;
}

/** Réduction, bourse ou exonération accordée à un élève. */
export interface FamilyDiscountRule {
  id: string;
  academicYearId: string | null;
  /** Rang à partir duquel la réduction s'applique (2 = à partir du 2e enfant). */
  fromChildRank: number;
  type: 'pourcentage' | 'montant';
  value: number;
  /** Portée : scolarité uniquement ou toutes les catégories. */
  scope: 'scolarite' | 'toutes';
  categoryIds: string[];
  active: boolean;
  createdAt: string;
  createdBy: string;
}

export interface Discount {
  id: string;
  studentId: string;
  academicYearId: string;
  categoryId: string | null;
  feeStructureId: string | null;
  type: 'pourcentage' | 'montant' | 'bourse' | 'exoneration';
  value: number;
  amount: number;
  reason: string;
  grantedBy: string;
  validFrom: string;
  validTo: string;
  createdAt: string;
}

/** Échéancier de règlement d'une dette existante. */
export interface InstallmentPlan {
  id: string;
  studentId: string;
  academicYearId: string;
  label: string;
  totalAmount: number;
  installments: number;
  createdBy: string;
  note: string;
  createdAt: string;
  status: 'actif' | 'termine' | 'annule' | 'remplace';
  cancelledAt?: string;
  cancelledBy?: string;
  cancelReason?: string;
  /** Échéancier précédent remplacé par une révision (historique conservé). */
  previousPlanId?: string | null;
  /** Plan qui remplace celui-ci le cas échéant. */
  replacedByPlanId?: string | null;
  replacedAt?: string;
  replacedBy?: string;
  replaceReason?: string;
  /** Journal des modifications du plan (report, révision…). */
  history?: Array<{ date: string; actor: string; action: string; note: string }>;
}

export interface Installment {
  id: string;
  planId: string;
  studentId: string;
  academicYearId: string;
  number: number;
  label: string;
  amount: number;
  dueDate: string;
  invoiceId: string;
  /** Date d'échéance initiale avant report. */
  originalDueDate?: string;
  deferredAt?: string;
  deferredBy?: string;
  deferReason?: string;
}

export type InstallmentStatus =
  | 'a_venir'
  | 'partielle'
  | 'payee'
  | 'retard'
  | 'reportee'
  | 'annulee';

/** Politique de paiement paramétrable par année, niveau ou classe. */
export interface PaymentPolicy {
  id: string;
  academicYearId: string;
  levelId: string | null;
  classId: string | null;
  /** Minimum à verser à l'inscription : montant fixe ou pourcentage du net. */
  minInitialType: 'montant' | 'pourcentage';
  minInitialValue: number;
  /** Nombre de tranches proposé par défaut. */
  defaultInstallments: number;
  /** Écart en mois entre deux échéances. */
  frequencyMonths: number;
  /** Dates d'échéance proposées par défaut (AAAA-MM-JJ). */
  defaultDueDates: string[];
  allowFreePayment: boolean;
  allowInstallments: boolean;
  allowDeferral: boolean;
  allowScheduleEdit: boolean;
  allowEnrollWithoutPayment: boolean;
  createdAt: string;
  updatedAt: string;
  updatedBy: string;
}

export interface InvoiceLine {
  label: string;
  amount: number;
}

export interface Invoice {
  id: string;
  studentId: string;
  /** Instantané : l'historique reste lisible après suppression de l'élève. */
  studentName: string;
  matricule: string;
  academicYearId: string;
  categoryId: string | null;
  feeStructureId: string | null;
  planId: string | null;
  installmentId: string | null;
  label: string;
  lines: InvoiceLine[];
  /** Montant brut avant réductions. */
  grossAmount: number;
  discountAmount: number;
  /** Montant net réellement dû. */
  amount: number;
  periodicity: FeePeriodicity;
  /** Nature du frais facturé (inscription, réinscription, scolarité, autre). */
  feeKind?: FeeKind;
  periodLabel: string;
  /** Clé de déduplication (frais + période). */
  periodKey: string;
  dueDate: string;
  lifecycle: InvoiceLifecycle;
  issuedAt: string;
  createdAt: string;
  cancelledAt?: string;
  cancelledBy?: string;
  cancelReason?: string;
}

export interface PaymentAllocation {
  invoiceId: string;
  amount: number;
}

export interface Payment {
  id: string;
  studentId: string;
  studentName: string;
  matricule: string;
  /** Première facture réglée : conservé pour la compatibilité d'affichage. */
  invoiceId: string;
  amount: number;
  date: string;
  method: PaymentMethod;
  methodLabel: string;
  receiptNumber: string;
  recordedBy: string;
  note: string;
  allocations: PaymentAllocation[];
  status: 'valide' | 'annule';
  cancelledAt?: string;
  cancelledBy?: string;
  cancelReason?: string;
  /** Identité du payeur si différente de l'élève. */
  payerName?: string;
  /** Référence de transaction (mobile money, chèque, virement…). */
  transactionRef?: string;
  /** Clé d'idempotence pour empêcher les doublons. */
  idempotencyKey?: string;
  /** Opération groupée (paiement familial multi-enfants). */
  operationId?: string;
  /** Trop-perçu explicitement autorisé et justifié. */
  overpaymentAmount?: number;
  overpaymentReason?: string;
}

/** Relance manuelle adressée aux responsables d'un élève. */
export interface Reminder {
  id: string;
  studentId: string;
  invoiceIds: string[];
  channel: 'appel' | 'sms' | 'email' | 'courrier' | 'whatsapp';
  message: string;
  date: string;
  sentBy: string;
}

/** Journal financier immuable (jamais tronqué). */
export interface FinancialActivity {
  id: string;
  type:
    | 'facture'
    | 'paiement'
    | 'annulation'
    | 'reduction'
    | 'echeancier'
    | 'depense'
    | 'tarif'
    | 'ajustement';
  title: string;
  description: string;
  amount: number;
  date: string;
  actor: string;
  studentId: string | null;
  invoiceId: string | null;
  paymentId: string | null;
}

export interface Expense {
  id: string;
  label: string;
  category: string;
  amount: number;
  date: string;
  method: PaymentMethod;
  methodLabel: string;
  recordedBy: string;
  note: string;
}

// ---------------------------------------------------------------------------
// Vie scolaire
// ---------------------------------------------------------------------------

export interface TimetableSlot {
  id: string;
  classId: string;
  day: number; // 1 = lundi … 5 = vendredi
  start: string; // HH:mm
  end: string;
  subjectId: string;
  teacherId: string;
  room: string;
}

export interface DisciplineRecord {
  id: string;
  studentId: string;
  date: string;
  type: DisciplineType;
  severity: DisciplineSeverity;
  category: string;
  description: string;
  action: string;
  reportedBy: string;
  status: 'ouvert' | 'traite';
}

export interface ActivityLog {
  id: string;
  type: 'student' | 'payment' | 'grade' | 'attendance' | 'discipline' | 'expense' | 'system';
  title: string;
  description: string;
  date: string;
  actor: string;
}

// ---------------------------------------------------------------------------
// Paramètres
// ---------------------------------------------------------------------------

export interface SchoolSettings {
  name: string;
  shortName: string;
  type: string;
  address: string;
  city: string;
  country: string;
  phone: string;
  email: string;
  website: string;
  director: string;
  logo: string;
  currency: string;
  motto: string;
  dateFormat: string;
  printHeader: string;
  printFooter: string;
  paperSize: 'A4' | 'A5';
  showLogoOnDocuments: boolean;
  rolePermissions: Record<Role, PermissionKey[]>;
}

export interface Establishment {
  id: string;
  name: string;
  code: string;
  type: string;
  address: string;
  city: string;
  country: string;
  phone: string;
  email: string;
  director: string;
  active: boolean;
  createdAt: string;
  settings: SchoolSettings;
}

export interface Database {
  version: number;
  establishments: Establishment[];
  academicYears: AcademicYear[];
  terms: Term[];
  levels: Level[];
  classes: SchoolClass[];
  series: Serie[];
  subjects: Subject[];
  evaluationTypes: EvaluationType[];
  gradeExemptions: GradeExemption[];
  gradingSettings: GradingSettings;
  reportCardSnapshots: ReportCardSnapshot[];
  reportCardCoefficients: ReportCardCoefficientOverride[];
  students: Student[];
  staff: Staff[];
  users: UserAccount[];
  grades: Grade[];
  attendance: AttendanceRecord[];
  feeCategories: FeeCategory[];
  feeStructures: FeeStructure[];
  paymentPolicies: PaymentPolicy[];
  coefficientHistory: CoefficientHistoryEntry[];
  studentFees: StudentFee[];
  invoices: Invoice[];
  payments: Payment[];
  discounts: Discount[];
  familyDiscountRules: FamilyDiscountRule[];
  installmentPlans: InstallmentPlan[];
  installments: Installment[];
  reminders: Reminder[];
  financialActivities: FinancialActivity[];
  expenses: Expense[];
  timetable: TimetableSlot[];
  discipline: DisciplineRecord[];
  activities: ActivityLog[];
  settings: SchoolSettings;
}

export interface SessionUser {
  id: string;
  name: string;
  username: string;
  email: string;
  role: Role;
  establishmentId: string | null;
  establishmentName: string | null;
}

export type ServerMode = 'online' | 'local' | 'offline';

export interface ServerStatus {
  mode: ServerMode;
  apiUrl: string;
  latency: number | null;
  lastCheck: string | null;
  checking: boolean;
}
