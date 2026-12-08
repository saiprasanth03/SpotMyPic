import React, { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Building2,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Download,
  Globe,
  HardDrive,
  KeyRound,
  Laptop,
  LogOut,
  Moon,
  ShieldCheck,
  Sun,
  Users,
} from 'lucide-react';
import { STUDIO_PERMISSIONS } from '@spotmypic/permissions';
import { Badge, Button } from '@spotmypic/ui';
import { useBranding } from '../hooks/useBranding';
import { useAuth } from '../hooks/useAuth';

export function AppShell({ children }: { children: React.ReactNode }) {
  const { t, i18n } = useTranslation();
  const branding = useBranding();
  const { actor, logout } = useAuth();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(false);
  const [dark, setDark] = useState(() => {
    return typeof window !== 'undefined' && window.localStorage.getItem('smp_theme') === 'dark';
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    window.localStorage.setItem('smp_theme', dark ? 'dark' : 'light');
  }, [dark]);

  const changeLanguage = (lang: string) => {
    void i18n.changeLanguage(lang);
    window.localStorage.setItem('smp_lang', lang);
  };

  const perms = new Set(actor?.permissions ?? []);

  const navItems =
    actor?.actorType === 'platform_admin'
      ? [
          { to: '/admin', label: t('nav.studios'), icon: ShieldCheck, exact: true },
          { to: '/admin/events', label: t('nav.adminEvents'), icon: Calendar, exact: false },
          { to: '/admin/storage', label: t('nav.adminStorage'), icon: HardDrive, exact: false },
        ]
      : [
          ...(perms.has(STUDIO_PERMISSIONS.STUDIO_READ)
            ? [{ to: '/studio', label: t('nav.studioProfile'), icon: Building2, exact: true }]
            : []),
          ...(perms.has(STUDIO_PERMISSIONS.EVENTS_READ)
            ? [{ to: '/studio/events', label: t('nav.events'), icon: Calendar, exact: false }]
            : []),
          ...(perms.has(STUDIO_PERMISSIONS.DEVICES_READ)
            ? [{ to: '/studio/devices', label: t('nav.devices'), icon: Laptop, exact: false }]
            : []),
          ...(perms.has(STUDIO_PERMISSIONS.STUDIO_READ)
            ? [{ to: '/studio/desktop-app', label: t('nav.desktopApp'), icon: Download, exact: false }]
            : []),
          ...(perms.has(STUDIO_PERMISSIONS.TEAM_READ)
            ? [{ to: '/studio/team', label: t('nav.team'), icon: Users, exact: false }]
            : []),
          ...(perms.has(STUDIO_PERMISSIONS.ROLES_READ)
            ? [{ to: '/studio/roles', label: t('nav.roles'), icon: KeyRound, exact: false }]
            : []),
        ];

  return (
    <div className="flex min-h-screen w-full bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <aside
        className={`flex shrink-0 flex-col overflow-hidden border-r border-slate-200 bg-white md:transition-[width] md:duration-150 dark:border-slate-800 dark:bg-slate-900 ${
          collapsed ? 'w-16' : 'w-16 md:w-64 md:min-w-64'
        }`}
      >
        <div className="flex h-16 items-center justify-between border-b border-slate-200 px-2 md:px-3 dark:border-slate-800">
          <div className="flex items-center gap-2.5 overflow-hidden">
            <span
              className="h-7 w-7 shrink-0 md:h-8 md:w-8"
              dangerouslySetInnerHTML={{ __html: branding.logoSvg }}
            />
            {!collapsed && (
              <span className="hidden truncate text-base font-semibold tracking-tight md:inline">
                {branding.platformName}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label="Toggle sidebar"
            className="rounded-md p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
        </div>

        <nav className="flex-1 space-y-1 p-2">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = item.exact
              ? location.pathname === item.to
              : location.pathname.startsWith(item.to);
            return (
              <Link
                key={item.to}
                to={item.to}
                className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                  active
                    ? 'bg-slate-900 text-white dark:bg-amber-600'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {!collapsed && <span className="hidden md:inline">{item.label}</span>}
              </Link>
            );
          })}
        </nav>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex min-h-16 flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-2 sm:px-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2 sm:gap-3">
            <Badge tone="info" className="shrink-0">
              {actor?.roleSlug?.replace(/_/g, ' ') || 'user'}
            </Badge>
            <span className="max-w-[150px] truncate text-xs text-slate-500 sm:max-w-none sm:text-sm dark:text-slate-400">
              {actor?.email}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-2 py-1 dark:border-slate-700">
              <Globe className="h-4 w-4 text-slate-500" />
              <select
                aria-label={t('app.language')}
                value={i18n.language}
                onChange={(e) => changeLanguage(e.target.value)}
                className="bg-transparent text-xs font-medium focus:outline-none dark:bg-slate-900"
              >
                <option value="en">English</option>
                <option value="te">తెలుగు</option>
                <option value="hi">हिन्दी</option>
              </select>
            </div>

            <Button
              variant="ghost"
              size="sm"
              onClick={() => setDark((d) => !d)}
              aria-label={dark ? t('app.themeLight') : t('app.themeDark')}
            >
              {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>

            <Button variant="outline" size="sm" onClick={() => void logout()}>
              <LogOut className="h-4 w-4" />
              <span className="hidden sm:inline">{t('app.signOut')}</span>
            </Button>
          </div>
        </header>

        <main className="min-w-0 flex-1 p-4 sm:p-6">{children}</main>
      </div>
    </div>
  );
}
