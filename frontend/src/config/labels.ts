import type { BadgeTone as Tone } from '@/components/ui/Badge';
import type {
  AttendanceStatus,
  Cycle,
  DisciplineSeverity,
  DisciplineType,
  PaymentMethod,
  StaffRole,
  StudentStatus,
} from '@/types';

export const STUDENT_STATUS_LABELS: Record<StudentStatus, string> = {
  actif: 'Actif',
  inactif: 'Inactif',
  transfere: 'Transféré',
  diplome: 'Diplômé',
};

export const STUDENT_STATUS_TONES: Record<StudentStatus, Tone> = {
  actif: 'success',
  inactif: 'neutral',
  transfere: 'warning',
  diplome: 'royal',
};

export const GENDER_LABELS = { M: 'Masculin', F: 'Féminin' } as const;

export const ATTENDANCE_LABELS: Record<AttendanceStatus, string> = {
  present: 'Présent',
  absent: 'Absent',
  retard: 'Retard',
  justifie: 'Justifié',
};

export const ATTENDANCE_TONES: Record<AttendanceStatus, Tone> = {
  present: 'success',
  absent: 'danger',
  retard: 'warning',
  justifie: 'royal',
};

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  espece: 'Espèces',
  mtn_momo: 'MTN Mobile Money',
  airtel_money: 'Airtel Money',
  mobile: 'Mobile money',
  virement: 'Virement bancaire',
  cheque: 'Chèque',
  autre: 'Autre moyen',
};

export const DISCIPLINE_TYPE_LABELS: Record<DisciplineType, string> = {
  incident: 'Incident',
  sanction: 'Sanction',
  observation: 'Observation',
};

export const DISCIPLINE_TYPE_TONES: Record<DisciplineType, Tone> = {
  incident: 'danger',
  sanction: 'warning',
  observation: 'info',
};

export const DISCIPLINE_SEVERITY_LABELS: Record<DisciplineSeverity, string> = {
  faible: 'Faible',
  moyenne: 'Moyenne',
  elevee: 'Élevée',
};

export const DISCIPLINE_SEVERITY_TONES: Record<DisciplineSeverity, Tone> = {
  faible: 'neutral',
  moyenne: 'warning',
  elevee: 'danger',
};

export const STAFF_ROLE_LABELS: Record<StaffRole, string> = {
  teacher: 'Enseignant',
  director: 'Directeur',
  secretary: 'Secrétaire',
  accountant: 'Comptable',
  supervisor: 'Surveillant',
  librarian: 'Bibliothécaire',
  other: 'Autre',
};

export const CYCLE_LABELS: Record<Cycle, string> = {
  maternelle: 'Maternelle',
  primaire: 'Primaire',
  college: 'Collège',
  lycee: 'Lycée',
};

export const GRADE_TYPE_LABELS: Record<string, string> = {
  devoir: 'Devoir',
  composition: 'Composition',
  interrogation: 'Interrogation',
};

export const PERIOD_KIND_LABELS: Record<string, string> = {
  mois: 'Mois',
  trimestre: 'Trimestre',
  semestre: 'Semestre',
  personnalise: 'Période personnalisée',
};

export const SCHOOL_DAYS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi'] as const;

export const INVOICE_STATUS_LABELS = {
  brouillon: 'Brouillon',
  emise: 'Émise',
  partielle: 'Partiellement payée',
  payee: 'Payée',
  retard: 'En retard',
  annulee: 'Annulée',
} as const;

export const INVOICE_STATUS_TONES = {
  brouillon: 'neutral',
  emise: 'info',
  partielle: 'warning',
  payee: 'success',
  retard: 'danger',
  annulee: 'violet',
} as const;

export const FEE_PERIODICITY_LABELS: Record<string, string> = {
  unique: 'Paiement unique',
  mensuel: 'Mensuel',
  trimestriel: 'Trimestriel',
  annuel: 'Annuel',
};

export const FINANCE_PERIODICITY_OPTIONS = [
  { value: 'unique', label: 'Paiement unique' },
  { value: 'mensuel', label: 'Mensuel' },
  { value: 'trimestriel', label: 'Trimestriel' },
  { value: 'annuel', label: 'Annuel' },
] as const;

export const REMINDER_CHANNEL_LABELS: Record<string, string> = {
  appel: 'Appel téléphonique',
  sms: 'SMS',
  email: 'E-mail',
  courrier: 'Courrier',
  whatsapp: 'WhatsApp',
};
