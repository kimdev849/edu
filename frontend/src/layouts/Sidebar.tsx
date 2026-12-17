import { useEffect, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { ChevronDown, Wifi, WifiOff, X, Server, PanelLeftClose, PanelLeftOpen, EyeOff } from 'lucide-react';
import eduflowMarkLight from '@/assets/branding/eduflow-mark-light.png';
import type { NavItem } from '@/config/navigation';
import { NAV_GROUPS } from '@/config/navigation';
import { useAuth } from '@/hooks/useAuth';
import { useServerStatus } from '@/hooks/useServerStatus';
import { useDataVersion } from '@/hooks/useDataVersion';
import { getDb } from '@/services/db';
import { settingsService } from '@/services/settings.service';
import { cn } from '@/utils/format';

export type SidebarMode = 'expanded' | 'collapsed' | 'hidden';

interface SidebarProps {
  mobileOpen: boolean;
  onClose: () => void;
  mode: SidebarMode;
  onModeChange: (mode: SidebarMode) => void;
}

function itemIsActive(item: NavItem, pathname: string, search: string): boolean {
  const [base, query] = item.path.split('?');
  const hasChildren = Boolean(item.children?.length);

  if (hasChildren) {
    if (pathname !== base) return false;
  } else if (item.end) {
    if (pathname !== base) return false;
  } else if (pathname !== base && !pathname.startsWith(`${base}/`)) {
    return false;
  }

  if (query) {
    const expected = new URLSearchParams(query);
    const actual = new URLSearchParams(search);
    for (const [key, value] of expected.entries()) {
      const fallback = key === 'tab' ? 'classes' : key === 'section' ? 'etablissement' : '';
      const current = actual.get(key) ?? fallback;
      if (value !== current) return false;
    }
  }

  return true;
}

function childIsActive(item: NavItem, pathname: string, search: string): boolean {
  if (item.children?.length) {
    return item.children.some((child) => childIsActive(child, pathname, search));
  }
  return itemIsActive(item, pathname, search);
}

interface SidebarContentProps {
  onNavigate?: () => void;
  compact: boolean;
  mode: SidebarMode;
  onModeChange: (mode: SidebarMode) => void;
}

function SidebarContent({ onNavigate, compact, mode, onModeChange }: SidebarContentProps) {
  const { can, user } = useAuth();
  const canSee = (item: NavItem) =>
    item.superadminOnly ? user?.role === 'superadmin' : Boolean(item.permission && can(item.permission));
  const { status } = useServerStatus();
  const version = useDataVersion();
  const location = useLocation();
  const [openSections, setOpenSections] = useState<string[]>([]);
  const [settings, setSettings] = useState(() => getDb().settings);

  useEffect(() => {
    const activeParents = NAV_GROUPS.flatMap((group) =>
      group.items
        .filter((item) => item.children?.length && childIsActive(item, location.pathname, location.search))
        .map((item) => item.path),
    );
    setOpenSections((current) => [...new Set([...current, ...activeParents])]);
  }, [location.pathname, location.search]);

  useEffect(() => {
    let active = true;
    const request = can('settings.view') ? settingsService.get() : settingsService.getPublic();
    request
      .then((value) => {
        if (active) setSettings(value);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [version, user]);

  const modeLabel =
    status.mode === 'online' ? 'Serveur connecté' : status.mode === 'offline' ? 'Hors connexion' : 'Mode local';
  const modeIcon =
    status.mode === 'online' ? <Wifi size={13} /> : status.mode === 'offline' ? <WifiOff size={13} /> : <Server size={13} />;
  const modeColor =
    status.mode === 'online'
      ? 'text-emerald-300'
      : status.mode === 'offline'
        ? 'text-rose-300'
        : 'text-amber-300';

  return (
    <div className="flex h-full flex-col border-r border-navy-800/80 bg-navy-900 text-navy-100">
      <div className={cn('flex items-center gap-3 px-4', compact ? 'h-14 justify-center' : 'h-[68px]')}>
        {!compact ? (
          <>
            <img src={eduflowMarkLight} alt="Logo EDUFLOW" className="h-9 w-auto shrink-0" />
            <div className="min-w-0">
              <p className="text-sm font-bold tracking-[0.14em] text-white">EDUFLOW</p>
              <p className="truncate text-[11px] uppercase tracking-[0.13em] text-navy-200">Gestion scolaire</p>
            </div>
          </>
        ) : (
          <img src={eduflowMarkLight} alt="Logo EDUFLOW" className="h-7 w-auto shrink-0" />
        )}
        <div className={cn('flex items-center gap-1', compact ? 'ml-0' : 'ml-auto')}>
          <button
            type="button"
            onClick={() => onModeChange(mode === 'collapsed' ? 'expanded' : 'collapsed')}
            className="rounded-lg p-1.5 text-navy-200 transition hover:bg-white/10 hover:text-white"
            aria-label={mode === 'collapsed' ? 'Développer la navigation' : 'Réduire la navigation'}
            title={mode === 'collapsed' ? 'Développer' : 'Réduire'}
          >
            {mode === 'collapsed' ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
          </button>
          {!compact ? (
            <button
              type="button"
              onClick={() => onModeChange('hidden')}
              className="rounded-lg p-1.5 text-navy-200 transition hover:bg-white/10 hover:text-white"
              aria-label="Masquer la navigation"
              title="Masquer"
            >
              <EyeOff size={16} />
            </button>
          ) : null}
        </div>
      </div>

      {!compact ? (
        <div className="mx-3 mb-3 rounded-xl border border-white/10 bg-white/[0.045] px-3 py-2.5">
          <p className="truncate text-xs font-semibold text-white">
            {user?.role === 'superadmin'
              ? 'Plateforme EDUFLOW'
              : user?.establishmentName || settings.name || 'Établissement'}
          </p>
          <p className="mt-0.5 truncate text-[11px] text-navy-200">
            {user?.role === 'superadmin' ? 'Super-administrateur' : settings.city || ''}
          </p>
        </div>
      ) : null}

      <nav className="scroll-thin flex-1 space-y-4 overflow-y-auto px-2.5 pb-4" aria-label="Navigation principale">
        {NAV_GROUPS.map((group) => {
          const visibleItems = group.items.filter(canSee);
          if (visibleItems.length === 0) return null;
          return (
            <div key={group.title}>
              {!compact ? (
                <p className="mb-1.5 px-2.5 text-[11px] font-bold uppercase tracking-[0.14em] text-navy-300">
                  {group.title}
                </p>
              ) : null}
              <ul className="space-y-0.5">
                {visibleItems.map((item) => {
                  const Icon = item.icon;
                  const hasChildren = Boolean(item.children && item.children.length > 0);
                  const parentActive = childIsActive(item, location.pathname, location.search);
                  const open = openSections.includes(item.path);

                  if (hasChildren) {
                    const children = item.children?.filter(canSee) ?? [];
                    return (
                      <li key={item.path}>
                        <button
                          type="button"
                          onClick={() => {
                            if (compact) {
                              onModeChange('expanded');
                              setOpenSections((current) => [...new Set([...current, item.path])]);
                              return;
                            }
                            setOpenSections((current) =>
                              current.includes(item.path)
                                ? current.filter((path) => path !== item.path)
                                : [...current, item.path],
                            );
                          }}
                          aria-expanded={open}
                          title={compact ? item.label : undefined}
                          className={cn(
                            'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] font-medium transition-colors',
                            compact && 'justify-center px-0',
                            parentActive
                              ? 'bg-white/[0.08] text-white'
                              : 'text-navy-100 hover:bg-white/[0.055] hover:text-white',
                          )}
                        >
                          <Icon size={17} className={parentActive ? 'text-royal-300' : 'text-navy-200'} />
                          {!compact ? (
                            <>
                              <span className="flex-1">{item.label}</span>
                              <ChevronDown
                                size={14}
                                className={cn('text-navy-300 transition-transform duration-150', open && 'rotate-180')}
                              />
                            </>
                          ) : null}
                        </button>
                        {open && !compact ? (
                          <ul className="mb-1 ml-[20px] mt-1 space-y-0.5 border-l border-white/10 pl-2.5">
                            {children.map((child) => {
                              const ChildIcon = child.icon;
                              const active = itemIsActive(child, location.pathname, location.search);
                              return (
                                <li key={`${child.path}-${child.label}`}>
                                  <NavLink
                                    to={child.path}
                                    end={child.end}
                                    onClick={onNavigate}
                                    aria-current={active ? 'page' : undefined}
                                    className={cn(
                                      'flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs transition-colors',
                                      active
                                        ? 'bg-white/[0.09] font-semibold text-white'
                                        : 'text-navy-200 hover:bg-white/[0.05] hover:text-white',
                                    )}
                                  >
                                    <ChildIcon size={13} className="shrink-0 opacity-75" />
                                    {child.label}
                                  </NavLink>
                                </li>
                              );
                            })}
                          </ul>
                        ) : null}
                      </li>
                    );
                  }

                  return (
                    <li key={item.path}>
                      <NavLink
                        to={item.path}
                        end={item.end}
                        onClick={onNavigate}
                        title={compact ? item.label : undefined}
                        className={({ isActive }) =>
                          cn(
                            'relative flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors',
                            compact && 'justify-center px-0',
                            isActive
                              ? 'bg-white/10 font-semibold text-white'
                              : 'text-navy-100 hover:bg-white/[0.055] hover:text-white',
                          )
                        }
                      >
                        {({ isActive }) => (
                          <>
                            {isActive ? (
                              <span
                                className="absolute -left-2.5 inset-y-1 w-[3px] rounded-r-full bg-royal-300"
                                aria-hidden="true"
                              />
                            ) : null}
                            <Icon size={17} className={cn('shrink-0', isActive ? 'text-white' : 'text-navy-200')} />
                            {!compact ? item.label : null}
                          </>
                        )}
                      </NavLink>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </nav>

      {!compact ? (
        <div className="border-t border-white/10 px-3 py-3">
          <div className={cn('flex items-center gap-2 text-[11px] font-semibold', modeColor)}>
            {modeIcon}
            <span>{modeLabel}</span>
          </div>
          <p className="mt-1 text-[11px] leading-snug text-navy-300">
            {status.mode === 'online' ? 'Données synchronisées avec le serveur.' : 'Serveur EDUFLOW injoignable.'}
          </p>
          {user ? <p className="mt-2 truncate text-[11px] text-navy-300">v1.0 · {version ? `maj ${version}` : 'prêt'}</p> : null}
        </div>
      ) : (
        <div className="border-t border-white/10 px-2 py-3 text-center">
          <div className={cn('flex justify-center text-[11px] font-semibold', modeColor)}>{modeIcon}</div>
        </div>
      )}
    </div>
  );
}

export function Sidebar({ mobileOpen, onClose, mode, onModeChange }: SidebarProps) {
  useEffect(() => {
    if (!mobileOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mobileOpen, onClose]);

  if (mode === 'hidden') {
    return (
      <>
        <button
          type="button"
          onClick={() => onModeChange('expanded')}
          className="fixed left-3 top-20 z-40 hidden rounded-lg border border-line bg-white p-2 text-slate-600 shadow-card transition hover:bg-slate-50 lg:flex"
          aria-label="Afficher la navigation"
          title="Afficher la navigation"
        >
          <PanelLeftOpen size={18} />
        </button>
        {mobileOpen ? (
          <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu principal">
            <div className="absolute inset-0 bg-navy-950/65 backdrop-blur-[2px]" onClick={onClose} aria-hidden="true" />
            <aside className="absolute inset-y-0 left-0 w-[286px] shadow-pop">
              <button
                type="button"
                onClick={onClose}
                className="absolute right-2.5 top-4 z-10 rounded-lg p-2 text-navy-200 hover:bg-white/10 hover:text-white"
                aria-label="Fermer le menu"
              >
                <X size={19} />
              </button>
              <SidebarContent onNavigate={onClose} compact={false} mode="expanded" onModeChange={onModeChange} />
            </aside>
          </div>
        ) : null}
      </>
    );
  }

  const widthClass = mode === 'collapsed' ? 'w-[72px]' : 'w-[268px]';

  return (
    <>
      <aside className={cn('fixed inset-y-0 left-0 z-30 hidden print:hidden lg:block', widthClass)}>
        <SidebarContent compact={mode === 'collapsed'} mode={mode} onModeChange={onModeChange} />
      </aside>
      {mobileOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu principal">
          <div className="absolute inset-0 bg-navy-950/65 backdrop-blur-[2px]" onClick={onClose} aria-hidden="true" />
          <aside className="absolute inset-y-0 left-0 w-[286px] shadow-pop">
            <button
              type="button"
              onClick={onClose}
              className="absolute right-2.5 top-4 z-10 rounded-lg p-2 text-navy-200 hover:bg-white/10 hover:text-white"
              aria-label="Fermer le menu"
            >
              <X size={19} />
            </button>
            <SidebarContent onNavigate={onClose} compact={false} mode="expanded" onModeChange={onModeChange} />
          </aside>
        </div>
      ) : null}
    </>
  );
}