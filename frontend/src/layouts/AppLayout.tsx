import { useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { WifiOff } from 'lucide-react';
import { cn } from '@/utils/format';
import { Sidebar, type SidebarMode } from '@/layouts/Sidebar';
import { Topbar } from '@/layouts/Topbar';
import { useServerStatus } from '@/hooks/useServerStatus';

/** Titre d'onglet par section. Les chemins les plus spécifiques passent en premier. */
const PAGE_TITLES: Array<[string, string]> = [
  ['/students', 'Élèves'],
  ['/staff', 'Personnel'],
  ['/academics/grades', 'Notes'],
  ['/academics/rankings', 'Classements'],
  ['/academics/report-cards', 'Bulletins'],
  ['/academics/rules', 'Règles pédagogiques'],
  ['/academics', 'Scolarité'],
  ['/attendance', 'Présences'],
  ['/timetable', 'Emploi du temps'],
  ['/discipline', 'Discipline'],
  ['/finance/facturation', 'Facturation'],
  ['/finance/recus', 'Reçus'],
  ['/finance/tarification', 'Tarification'],
  ['/finance/echeanciers', 'Échéanciers'],
  ['/finance/reductions', 'Réductions'],
  ['/finance/paiements', 'Paiements'],
  ['/finance/dettes', 'Dettes'],
  ['/finance/depenses', 'Dépenses'],
  ['/finance/caisse', 'Caisse'],
  ['/finance/rapports', 'Rapports financiers'],
  ['/finance', 'Finances'],
  ['/documents', 'Documents'],
  ['/settings/utilisateurs', 'Utilisateurs'],
  ['/settings/roles', 'Rôles et permissions'],
  ['/settings/impression', 'Impression'],
  ['/settings', 'Paramètres'],
  ['/etablissements', 'Établissements'],
];

export function AppLayout() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [sidebarMode, setSidebarMode] = useState<SidebarMode>(() => {
    const stored = typeof window !== 'undefined' ? window.localStorage.getItem('eduflow.sidebar.mode') : null;
    return stored === 'collapsed' || stored === 'hidden' ? stored : 'expanded';
  });
  useEffect(() => {
    if (typeof window !== 'undefined') window.localStorage.setItem('eduflow.sidebar.mode', sidebarMode);
  }, [sidebarMode]);
  const { status } = useServerStatus();
  const location = useLocation();

  useEffect(() => {
    const match = PAGE_TITLES.find(
      ([path]) => location.pathname === path || location.pathname.startsWith(`${path}/`),
    );
    document.title = `${match?.[1] ?? 'Tableau de bord'} · EDUFLOW`;
  }, [location.pathname]);

  useEffect(() => {
    if (!mobileOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [mobileOpen]);

  return (
    <div className="min-h-screen bg-surface">
      <Sidebar mobileOpen={mobileOpen} onClose={() => setMobileOpen(false)} mode={sidebarMode} onModeChange={setSidebarMode} />
      <div
        className={cn(
          'transition-[padding] duration-200',
          sidebarMode === 'expanded' && 'lg:pl-[268px]',
          sidebarMode === 'collapsed' && 'lg:pl-[72px]',
          sidebarMode === 'hidden' && 'lg:pl-0',
        )}
      >
        <Topbar onMenu={() => setMobileOpen(true)} onToggleSidebar={() => setSidebarMode(sidebarMode === 'hidden' ? 'expanded' : 'hidden')} sidebarHidden={sidebarMode === 'hidden'} />
        {status.mode === 'offline' ? (
          <div className="flex items-center gap-2 border-b border-rose-200 bg-rose-50 px-4 py-2 text-xs font-medium text-rose-700 print:hidden sm:px-6 lg:px-8">
            <WifiOff size={14} />
            Serveur EDUFLOW injoignable. Les modifications sont indisponibles jusqu’au rétablissement de la connexion.
          </div>
        ) : null}
        <main className="mx-auto w-full max-w-[1480px] px-4 py-6 sm:px-6 lg:px-8 lg:py-7">
          <Outlet />
        </main>
        <footer className="mx-auto flex w-full max-w-[1480px] flex-wrap items-center justify-between gap-2 border-t border-line/80 px-4 py-5 text-[11px] text-slate-400 sm:px-6 lg:px-8 print:hidden">
          <span>EDUFLOW · Plateforme de gestion scolaire multi-établissements.</span>
          <span className="text-slate-400">Données internes — usage administratif.</span>
        </footer>
      </div>
    </div>
  );
}
