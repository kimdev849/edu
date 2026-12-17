import {
  AlertTriangle,
  Award,
  BadgeCheck,
  BadgePercent,
  Banknote,
  BarChart3,
  BookOpen,
  Building2,
  CalendarDays,
  CalendarRange,
  ClipboardCheck,
  Clock,
  CreditCard,
  FileText,
  GraduationCap,
  Layers,
  LayoutDashboard,
  Receipt,
  Settings,
  ShieldAlert,
  SlidersHorizontal,
  Tags,
  UserCog,
  Users,
  Wallet,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { PermissionKey } from '@/types';

export interface NavItem {
  label: string;
  path: string;
  icon: LucideIcon;
  permission: PermissionKey | null;
  superadminOnly?: boolean;
  end?: boolean;
  children?: NavItem[];
}

export interface NavGroup {
  title: string;
  items: NavItem[];
}

/**
 * Navigation principale réorganisée par métier, sans supprimer de fonctionnalité.
 * Les chemins restent ceux de l'application : aucune route métier n'est remplacée.
 */
export const NAV_GROUPS: NavGroup[] = [
  {
    title: 'Tableau de bord',
    items: [
      {
        label: 'Vue d’ensemble',
        path: '/',
        icon: LayoutDashboard,
        permission: 'dashboard.view',
        end: true,
      },
    ],
  },
  {
    title: 'Scolarité',
    items: [
      {
        label: 'Élèves',
        path: '/students',
        icon: Users,
        permission: 'students.view',
      },
      {
        label: 'Personnel',
        path: '/staff',
        icon: UserCog,
        permission: 'staff.view',
      },
      {
        label: 'Structure académique',
        path: '/academics',
        icon: GraduationCap,
        permission: 'academics.view',
        children: [
          {
            label: 'Classes',
            path: '/academics?tab=classes',
            icon: BookOpen,
            permission: 'academics.view',
          },
          {
            label: 'Niveaux',
            path: '/academics?tab=levels',
            icon: Layers,
            permission: 'academics.view',
          },
          {
            label: 'Matières',
            path: '/academics?tab=subjects',
            icon: BookOpen,
            permission: 'academics.view',
          },
          {
            label: 'Années & périodes',
            path: '/academics?tab=years',
            icon: CalendarRange,
            permission: 'academics.view',
          },
          {
            label: 'Emploi du temps',
            path: '/timetable',
            icon: CalendarDays,
            permission: 'timetable.view',
          },
        ],
      },
      {
        label: 'Pédagogie',
        path: '/academics/grades',
        icon: ClipboardCheck,
        permission: 'grades.manage',
        children: [
          {
            label: 'Saisie des notes',
            path: '/academics/grades',
            icon: ClipboardCheck,
            permission: 'grades.manage',
            end: true,
          },
          {
            label: 'Saisie simplifiée bulletins',
            path: '/academics/bulletin-entry',
            icon: ClipboardCheck,
            permission: 'grades.manage',
          },
          {
            label: 'Règles pédagogiques',
            path: '/academics/rules',
            icon: SlidersHorizontal,
            permission: 'academics.manage',
          },
          {
            label: 'Coefficients par classe',
            path: '/academics/coefficients',
            icon: Layers,
            permission: 'academics.view',
          },
          {
            label: 'Bulletins scolaires',
            path: '/academics/report-cards',
            icon: FileText,
            permission: 'academics.view',
          },
          {
            label: 'Classements',
            path: '/academics/rankings',
            icon: Award,
            permission: 'academics.view',
          },
        ],
      },
      {
        label: 'Vie scolaire',
        path: '/attendance',
        icon: Clock,
        permission: 'attendance.view',
        children: [
          {
            label: 'Présences',
            path: '/attendance',
            icon: Clock,
            permission: 'attendance.view',
          },
          {
            label: 'Discipline',
            path: '/discipline',
            icon: ShieldAlert,
            permission: 'discipline.view',
          },
        ],
      },
    ],
  },
  {
    title: 'Finances',
    items: [
      {
        label: 'Tableau de bord financier',
        path: '/finance',
        icon: Wallet,
        permission: 'finance.view',
        end: true,
      },
      {
        label: 'Encaisser un paiement',
        path: '/finance/paiements',
        icon: CreditCard,
        permission: 'finance.view',
      },
      {
        label: 'Facturation',
        path: '/finance/facturation',
        icon: Receipt,
        permission: 'finance.view',
      },
      {
        label: 'Impayés à recouvrer',
        path: '/finance/dettes',
        icon: AlertTriangle,
        permission: 'finance.view',
      },
      {
        label: 'Comptes familiaux',
        path: '/finance/familles',
        icon: Users,
        permission: 'finance.view',
      },
      {
        label: 'Politique de paiement',
        path: '/finance/politiques',
        icon: SlidersHorizontal,
        permission: 'finance.view',
      },
      {
        label: 'Gestion avancée',
        path: '/finance/gestion-avancee',
        icon: SlidersHorizontal,
        permission: 'finance.view',
        children: [
          {
            label: 'Reçus',
            path: '/finance/recus',
            icon: FileText,
            permission: 'finance.view',
          },
          {
            label: 'Tarification',
            path: '/finance/tarification',
            icon: Tags,
            permission: 'finance.view',
          },
          {
            label: 'Échéanciers',
            path: '/finance/echeanciers',
            icon: CalendarDays,
            permission: 'finance.view',
          },
          {
            label: 'Réductions',
            path: '/finance/reductions',
            icon: BadgePercent,
            permission: 'finance.view',
          },
          {
            label: 'Dépenses',
            path: '/finance/depenses',
            icon: Banknote,
            permission: 'finance.view',
          },
          {
            label: 'Caisse',
            path: '/finance/caisse',
            icon: Wallet,
            permission: 'finance.view',
          },
          {
            label: 'Rapports financiers',
            path: '/finance/rapports',
            icon: BarChart3,
            permission: 'finance.view',
          },
        ],
      },
    ],
  },
  {
    title: 'Gestion',
    items: [
      {
        label: 'Documents & impressions',
        path: '/documents',
        icon: FileText,
        permission: 'documents.view',
      },
      {
        label: 'Paramètres',
        path: '/settings',
        icon: Settings,
        permission: 'settings.view',
        children: [
          {
            label: 'Établissement',
            path: '/settings?section=etablissement',
            icon: BadgeCheck,
            permission: 'settings.view',
          },
          {
            label: 'Utilisateurs',
            path: '/settings/utilisateurs',
            icon: Users,
            permission: 'users.manage',
          },
          {
            label: 'Rôles & permissions',
            path: '/settings/roles',
            icon: SlidersHorizontal,
            permission: 'settings.manage',
          },
          {
            label: 'Impression',
            path: '/settings/impression',
            icon: FileText,
            permission: 'settings.view',
          },
          {
            label: 'Sauvegarde & restauration',
            path: '/settings?section=sauvegarde',
            icon: Wallet,
            permission: 'users.manage',
          },
        ],
      },
      {
        label: 'Établissements',
        path: '/etablissements',
        icon: Building2,
        permission: null,
        superadminOnly: true,
        end: true,
      },
    ],
  },
];