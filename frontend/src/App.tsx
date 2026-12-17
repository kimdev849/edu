import { Suspense, lazy, type ReactNode } from 'react';
import { Link, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { ShieldX } from 'lucide-react';
import type { PermissionKey } from '@/types';
import { useAuth } from '@/hooks/useAuth';
import { AppLayout } from '@/layouts/AppLayout';

const LoginPage = lazy(() => import('@/pages/auth/LoginPage').then((module) => ({ default: module.LoginPage })));
const DashboardPage = lazy(() => import('@/pages/dashboard/DashboardPage').then((module) => ({ default: module.DashboardPage })));
const StudentsPage = lazy(() => import('@/pages/students/StudentsPage').then((module) => ({ default: module.StudentsPage })));
const StudentDetailPage = lazy(() => import('@/pages/students/StudentDetailPage').then((module) => ({ default: module.StudentDetailPage })));
const StaffPage = lazy(() => import('@/pages/staff/StaffPage').then((module) => ({ default: module.StaffPage })));
const AcademicsPage = lazy(() => import('@/pages/academics/AcademicsPage').then((module) => ({ default: module.AcademicsPage })));
const GradesPage = lazy(() => import('@/pages/academics/GradesPage').then((module) => ({ default: module.GradesPage })));
const BulletinEntryPage = lazy(() => import('@/pages/academics/BulletinEntryPage').then((module) => ({ default: module.BulletinEntryPage })));
const RankingsPage = lazy(() => import('@/pages/academics/RankingsPage').then((module) => ({ default: module.RankingsPage })));
const ReportCardsPage = lazy(() => import('@/pages/academics/ReportCardsPage').then((module) => ({ default: module.ReportCardsPage })));
const GradingSettingsPage = lazy(() => import('@/pages/academics/GradingSettingsPage').then((module) => ({ default: module.GradingSettingsPage })));
const CoefficientsPage = lazy(() => import('@/pages/academics/CoefficientsPage').then((module) => ({ default: module.CoefficientsPage })));
const AttendancePage = lazy(() => import('@/pages/attendance/AttendancePage').then((module) => ({ default: module.AttendancePage })));
const TimetablePage = lazy(() => import('@/pages/timetable/TimetablePage').then((module) => ({ default: module.TimetablePage })));
const DisciplinePage = lazy(() => import('@/pages/discipline/DisciplinePage').then((module) => ({ default: module.DisciplinePage })));
const FinancePage = lazy(() => import('@/pages/finance/FinancePage').then((module) => ({ default: module.FinancePage })));
const BillingPage = lazy(() => import('@/pages/finance/BillingPage').then((module) => ({ default: module.BillingPage })));
const ReceiptsPage = lazy(() => import('@/pages/finance/ReceiptsPage').then((module) => ({ default: module.ReceiptsPage })));
const PricingPage = lazy(() => import('@/pages/finance/PricingPage').then((module) => ({ default: module.PricingPage })));
const InstallmentsPage = lazy(() => import('@/pages/finance/InstallmentsPage').then((module) => ({ default: module.InstallmentsPage })));
const DiscountsPage = lazy(() => import('@/pages/finance/DiscountsPage').then((module) => ({ default: module.DiscountsPage })));
const PaymentsPage = lazy(() => import('@/pages/finance/PaymentsPage').then((module) => ({ default: module.PaymentsPage })));
const DebtsPage = lazy(() => import('@/pages/finance/DebtsPage').then((module) => ({ default: module.DebtsPage })));
const ExpensesPage = lazy(() => import('@/pages/finance/ExpensesPage').then((module) => ({ default: module.ExpensesPage })));
const CashPage = lazy(() => import('@/pages/finance/CashPage').then((module) => ({ default: module.CashPage })));
const FinanceReportsPage = lazy(() => import('@/pages/finance/FinanceReportsPage').then((module) => ({ default: module.FinanceReportsPage })));
const PaymentPoliciesPage = lazy(() => import('@/pages/finance/PaymentPoliciesPage').then((module) => ({ default: module.PaymentPoliciesPage })));
const FamiliesPage = lazy(() => import('@/pages/finance/FamiliesPage').then((module) => ({ default: module.FamiliesPage })));
const DocumentsPage = lazy(() => import('@/pages/documents/DocumentsPage').then((module) => ({ default: module.DocumentsPage })));
const SettingsPage = lazy(() => import('@/pages/settings/SettingsPage').then((module) => ({ default: module.SettingsPage })));
const UsersPage = lazy(() => import('@/pages/settings/UsersPage').then((module) => ({ default: module.UsersPage })));
const RolesPage = lazy(() => import('@/pages/settings/RolesPage').then((module) => ({ default: module.RolesPage })));
const PrintingPage = lazy(() => import('@/pages/settings/PrintingPage').then((module) => ({ default: module.PrintingPage })));
const EstablishmentsPage = lazy(() => import('@/pages/platform/EstablishmentsPage').then((module) => ({ default: module.EstablishmentsPage })));
const NotFoundPage = lazy(() => import('@/pages/NotFoundPage').then((module) => ({ default: module.NotFoundPage })));

function RequireAuth() {
  const { user } = useAuth();
  const location = useLocation();

  if (!user) {
    return <Navigate to="/login" replace state={{ from: `${location.pathname}${location.search}` }} />;
  }

  return <Outlet />;
}

function RequireSuperAdmin({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  if (user?.role !== 'superadmin') return <Navigate to="/" replace />;
  return <>{children}</>;
}

function HomePage() {
  const { user } = useAuth();
  if (user?.role === 'superadmin') return <Navigate to="/etablissements" replace />;
  return (
    <RequirePermission permission="dashboard.view">
      <DashboardPage />
    </RequirePermission>
  );
}

function RequirePermission({ permission, children }: { permission: PermissionKey; children: ReactNode }) {
  const { can } = useAuth();

  if (!can(permission)) {
    return (
      <div className="mx-auto flex max-w-lg flex-col items-center justify-center rounded-lg border border-line bg-white px-6 py-12 text-center shadow-card">
        <span className="mb-4 flex h-11 w-11 items-center justify-center rounded-md bg-rose-50 text-rose-600">
          <ShieldX size={20} />
        </span>
        <h1 className="text-base font-semibold text-navy-900">Accès non autorisé</h1>
        <p className="mt-1.5 text-sm leading-relaxed text-slate-500">
          Votre rôle ne dispose pas des droits nécessaires pour consulter cette page. Contactez un administrateur si
          vous pensez qu’il s’agit d’une erreur.
        </p>
        <Link
          to="/"
          className="mt-5 inline-flex h-9 items-center justify-center rounded-md bg-royal-600 px-3.5 text-[13px] font-medium text-white transition-colors hover:bg-royal-700"
        >
          Retour au tableau de bord
        </Link>
      </div>
    );
  }

  return <>{children}</>;
}

export function App() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[60vh] items-center justify-center" role="status" aria-label="Chargement de la page">
          <span className="h-8 w-8 animate-spin rounded-full border-2 border-slate-200 border-t-royal-600" />
        </div>
      }
    >
      <Routes>
      <Route path="/login" element={<LoginPage />} />

      <Route element={<RequireAuth />}>
        <Route element={<AppLayout />}>
          <Route index element={<HomePage />} />
          <Route
            path="etablissements"
            element={
              <RequireSuperAdmin>
                <EstablishmentsPage />
              </RequireSuperAdmin>
            }
          />
          <Route
            path="students"
            element={
              <RequirePermission permission="students.view">
                <StudentsPage />
              </RequirePermission>
            }
          />
          <Route
            path="students/:id"
            element={
              <RequirePermission permission="students.view">
                <StudentDetailPage />
              </RequirePermission>
            }
          />
          <Route
            path="staff"
            element={
              <RequirePermission permission="staff.view">
                <StaffPage />
              </RequirePermission>
            }
          />
          <Route
            path="academics"
            element={
              <RequirePermission permission="academics.view">
                <AcademicsPage />
              </RequirePermission>
            }
          />
          <Route
            path="academics/grades"
            element={
              <RequirePermission permission="grades.manage">
                <GradesPage />
              </RequirePermission>
            }
          />
          <Route
            path="academics/bulletin-entry"
            element={
              <RequirePermission permission="grades.manage">
                <BulletinEntryPage />
              </RequirePermission>
            }
          />
          <Route
            path="academics/rankings"
            element={
              <RequirePermission permission="academics.view">
                <RankingsPage />
              </RequirePermission>
            }
          />
          <Route
            path="academics/report-cards"
            element={
              <RequirePermission permission="academics.view">
                <ReportCardsPage />
              </RequirePermission>
            }
          />
          <Route
            path="academics/rules"
            element={
              <RequirePermission permission="academics.manage">
                <GradingSettingsPage />
              </RequirePermission>
            }
          />
          <Route
            path="academics/coefficients"
            element={
              <RequirePermission permission="academics.view">
                <CoefficientsPage />
              </RequirePermission>
            }
          />
          <Route
            path="attendance"
            element={
              <RequirePermission permission="attendance.view">
                <AttendancePage />
              </RequirePermission>
            }
          />
          <Route
            path="timetable"
            element={
              <RequirePermission permission="timetable.view">
                <TimetablePage />
              </RequirePermission>
            }
          />
          <Route
            path="discipline"
            element={
              <RequirePermission permission="discipline.view">
                <DisciplinePage />
              </RequirePermission>
            }
          />
          <Route
            path="finance"
            element={
              <RequirePermission permission="finance.view">
                <FinancePage />
              </RequirePermission>
            }
          />
          <Route
            path="finance/facturation"
            element={
              <RequirePermission permission="finance.view">
                <BillingPage />
              </RequirePermission>
            }
          />
          <Route
            path="finance/recus"
            element={
              <RequirePermission permission="finance.view">
                <ReceiptsPage />
              </RequirePermission>
            }
          />
          <Route
            path="finance/tarification"
            element={
              <RequirePermission permission="finance.view">
                <PricingPage />
              </RequirePermission>
            }
          />
          <Route
            path="finance/echeanciers"
            element={
              <RequirePermission permission="finance.view">
                <InstallmentsPage />
              </RequirePermission>
            }
          />
          <Route
            path="finance/reductions"
            element={
              <RequirePermission permission="finance.view">
                <DiscountsPage />
              </RequirePermission>
            }
          />
          <Route
            path="finance/paiements"
            element={
              <RequirePermission permission="finance.view">
                <PaymentsPage />
              </RequirePermission>
            }
          />
          <Route
            path="finance/dettes"
            element={
              <RequirePermission permission="finance.view">
                <DebtsPage />
              </RequirePermission>
            }
          />
          <Route
            path="finance/depenses"
            element={
              <RequirePermission permission="finance.view">
                <ExpensesPage />
              </RequirePermission>
            }
          />
          <Route
            path="finance/caisse"
            element={
              <RequirePermission permission="finance.view">
                <CashPage />
              </RequirePermission>
            }
          />
          <Route
            path="finance/rapports"
            element={
              <RequirePermission permission="finance.view">
                <FinanceReportsPage />
              </RequirePermission>
            }
          />
          <Route
            path="finance/politiques"
            element={
              <RequirePermission permission="finance.view">
                <PaymentPoliciesPage />
              </RequirePermission>
            }
          />
          <Route
            path="finance/familles"
            element={
              <RequirePermission permission="finance.view">
                <FamiliesPage />
              </RequirePermission>
            }
          />
          <Route
            path="documents"
            element={
              <RequirePermission permission="documents.view">
                <DocumentsPage />
              </RequirePermission>
            }
          />
          <Route
            path="settings"
            element={
              <RequirePermission permission="settings.view">
                <SettingsPage />
              </RequirePermission>
            }
          />
          <Route
            path="settings/utilisateurs"
            element={
              <RequirePermission permission="users.manage">
                <UsersPage />
              </RequirePermission>
            }
          />
          <Route
            path="settings/roles"
            element={
              <RequirePermission permission="settings.manage">
                <RolesPage />
              </RequirePermission>
            }
          />
          <Route
            path="settings/impression"
            element={
              <RequirePermission permission="settings.view">
                <PrintingPage />
              </RequirePermission>
            }
          />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Route>

      <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </Suspense>
  );
}
