// ---------------------------------------------------------------------------
// EDUFLOW — Types métier partagés
// Ces types décrivent le contrat de données de l'API EDUFLOW (back/src/types.ts).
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

/** Type d'évaluation : « devoir » et « composition » historiques ou type configuré. */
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
  kind?: PeriodKind;
  cycle?: Cycle | null;
  month?: string;
  weight?: number;
  closed?: boolean;
  closedAt?: string;
  closedBy?: string;
}

export interface Level {
  id: string;
  name: string;
  cycle: Cycle;
  order: number;
  active: boolean;
  preset?: boolean;
}

export interface SchoolClass {
  id: string;
  name: string;
  levelId: string;
  academicYearId: string;
  mainTeacherId: string | null;
  room: string;
  capacity: number;
  registrationFee: number;
  reRegistrationFee: number;
  tuitionFee: number;
  active: boolean;
  archivedAt?: string;
  archivedBy?: string;
  serieId?: string | null;
  subjectIds?: string[];
}

export interface Serie {
  id: string;
  name: string;
  levelIds: string[];
}

export interface SubjectCoefficient {
  levelId: string;
  serieId: string | null;
  classId?: string | null;
  coefficient: number;
}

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

export interface EvaluationType {
  id: string;
  label: string;
  weight: number;
  cycles: Cycle[];
  active: boolean;
}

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
  showRanking: boolean;
  showClassAverage: boolean;
  maxScore: number;
  passThreshold: number;
  yearlyRule: 'moyenne_des_periodes' | 'moyenne_generale';
  appreciations: AppreciationBand[];
}

export interface Subject {
  id: string;
  name: string;
  code: string;
  coefficient: number;
  levelIds: string[];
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
  missingSubjects?: number;
  complete?: boolean;
  rank: number;
  classSize: number;
  classAverage: number | null;
  attendance: { present: number; absent: number; late: number; justified: number; total: number; rate: number };
  teacherComment: string;
  decision: string;
  mention: string;
  mainTeacher: string;
  evaluationTypes: EvaluationType[];
  settings: { showRanking: boolean; showClassAverage: boolean; maxScore: number; passThreshold: number };
  annual: {
    average: number | null;
    hasGrades: boolean;
    periods: Array<{ termId: string; name: string; average: number | null; hasGrades: boolean }>;
  };
  generatedAt: string;
}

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
  publishedAt?: string;
  publishedBy?: string;
  data: ReportCardData;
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

export type FeeKind = 'inscription' | 'reinscription' | 'scolarite' | 'autre';

export type InvoiceLifecycle = 'brouillon' | 'emise' | 'annulee';

export type ComputedInvoiceStatus =
  | 'brouillon'
  | 'emise'
  | 'partielle'
  | 'payee'
  | 'retard'
  | 'annulee';

export interface FeeCategory {
  id: string;
  name: string;
  description: string;
  defaultPeriodicity: FeePeriodicity;
  active: boolean;
  createdAt: string;
  systemKind?: FeeKind;
}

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
  feeKind?: FeeKind;
}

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
  originalAmount?: number;
  overrideReason?: string;
  overrideBy?: string;
  overrideAt?: string;
  overrideHistory?: Array<{ date: string; actor: string; fromAmount: number; toAmount: number; reason: string }>;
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
  previousPlanId?: string | null;
  replacedByPlanId?: string | null;
  replacedAt?: string;
  replacedBy?: string;
  replaceReason?: string;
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

export interface PaymentPolicy {
  id: string;
  academicYearId: string;
  levelId: string | null;
  classId: string | null;
  minInitialType: 'montant' | 'pourcentage';
  minInitialValue: number;
  defaultInstallments: number;
  frequencyMonths: number;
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
  studentName: string;
  matricule: string;
  academicYearId: string;
  categoryId: string | null;
  feeStructureId: string | null;
  planId: string | null;
  installmentId: string | null;
  label: string;
  lines: InvoiceLine[];
  grossAmount: number;
  discountAmount: number;
  amount: number;
  periodicity: FeePeriodicity;
  feeKind?: FeeKind;
  periodLabel: string;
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
  payerName?: string;
  transactionRef?: string;
  idempotencyKey?: string;
  operationId?: string;
  overpaymentAmount?: number;
  overpaymentReason?: string;
}

export interface Reminder {
  id: string;
  studentId: string;
  invoiceIds: string[];
  channel: 'appel' | 'sms' | 'email' | 'courrier' | 'whatsapp';
  message: string;
  date: string;
  sentBy: string;
}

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

/** Paramètres d'identité utilisés dans les documents imprimés (sans les permissions). */
export type SchoolIdentity = Omit<SchoolSettings, 'rolePermissions'>;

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

export interface EstablishmentStats {
  students: number;
  staff: number;
  classes: number;
  users: number;
}

export interface EstablishmentWithStats extends Establishment {
  stats: EstablishmentStats;
  admins: Array<Omit<UserAccount, 'password'>>;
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
