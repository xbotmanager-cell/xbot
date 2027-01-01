import React, { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import {
  AlertTriangle,
  Bell,
  Bot,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Gamepad2,
  LayoutDashboard,
  Lock,
  Menu,
  Moon,
  QrCode,
  Receipt,
  Sun,
  User,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { cn } from './ui/cn';
import { LogoMark } from './ui/Glass';
import { formatDateTime } from '../lib/api';

interface NavEntry {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  end?: boolean;
  aliases?: string[];
  flag?: 'games' | 'referrals' | 'notifications';
}

const BASE_NAV: NavEntry[] = [
  { to: '/', label: 'Dashibodi', icon: LayoutDashboard, end: true },
  { to: '/pair', label: 'Unganisha Bot', icon: QrCode, aliases: ['/unganisha'] },
  { to: '/bots', label: 'Bot Zangu', icon: Bot, aliases: ['/bot-zangu'] },
  { to: '/bundles', label: 'Vifurushi', icon: CreditCard },
  { to: '/payments', label: 'Malipo', icon: Wallet },
  { to: '/receipts', label: 'Risiti', icon: Receipt, aliases: ['/receipt'] },
  { to: '/referrals', label: 'Rufaa', icon: Users, aliases: ['/referral'], flag: 'referrals' },
  { to: '/notifications', label: 'Arifa', icon: Bell, flag: 'notifications' },
  { to: '/games', label: 'Michezo', icon: Gamepad2, flag: 'games' },
  { to: '/account', label: 'Akaunti', icon: User },
];

export function Layout({ children }: { children: React.ReactNode }) {
  const {
    theme,
    toggleTheme,
    notifications,
    unreadCount,
    markAllNotificationsRead,
    account,
    meta,
  } = useApp();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const notifRef = useRef<HTMLDivElement | null>(null);
  const profileRef = useRef<HTMLDivElement | null>(null);
  const location = useLocation();

  const brandName = meta?.bot_name || 'XBOT';
  const brandLogo = meta?.logo_url || '';

  const navItems = BASE_NAV.filter(item => {
    if (item.flag === 'games' && meta?.feature_games === false) return false;
    if (item.flag === 'referrals' && meta?.feature_referrals === false) return false;
    if (item.flag === 'notifications' && meta?.notifications_enabled === false) return false;
    return true;
  });

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) setNotifOpen(false);
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) setProfileOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const isNavActive = (item: NavEntry) => {
    if (item.end) return location.pathname === item.to;
    if (location.pathname.startsWith(item.to)) return true;
    return Boolean(item.aliases?.some(a => location.pathname.startsWith(a)));
  };

  const currentItem = navItems.find(isNavActive) || navItems[0];

  const avatarLabel = account?.paid_number
    ? account.paid_number.slice(-2)
    : brandName.slice(0, 2).toUpperCase();

  return (
    <div className="min-h-screen flex bg-[var(--canvas)] text-[var(--ink)]">
      {/* Desktop Collapsible Sidebar — strictly customer-only navigation */}
      <aside
        className={cn(
          'no-print hidden lg:flex lg:flex-col lg:sticky lg:top-0 lg:h-screen border-r border-[var(--border)] bg-[var(--surface-solid)]/80 backdrop-blur-2xl transition-[width] duration-200 ease-out shrink-0 z-30',
          collapsed ? 'w-[74px]' : 'w-[252px]',
        )}
      >
        <div className="flex h-16 items-center justify-between px-4 border-b border-[var(--border)]">
          <Link
            to="/"
            className="flex items-center gap-2.5 min-w-0 whitespace-nowrap shrink-0"
            aria-label={`${brandName} Dashibodi`}
          >
            <LogoMark size={30} src={brandLogo} />
            {!collapsed && (
              <span className="font-[var(--font-display)] text-base font-extrabold tracking-tight text-[var(--ink)] truncate">
                {brandName}
              </span>
            )}
          </Link>
          <button
            type="button"
            onClick={() => setCollapsed(v => !v)}
            aria-label={collapsed ? 'Panua menyu' : 'Kunja menyu'}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)] transition-colors cursor-pointer"
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1" aria-label="Menyu kuu">
          {navItems.map(item => {
            const Icon = item.icon;
            const active = isNavActive(item);
            return (
              <NavLink
                key={item.to}
                to={item.to}
                title={collapsed ? item.label : undefined}
                className={cn(
                  'relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium whitespace-nowrap transition-all duration-150',
                  active
                    ? 'bg-[var(--invert-bg)] text-[var(--invert-ink)] shadow-sm'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)]',
                  collapsed && 'justify-center px-0',
                )}
              >
                <Icon className="h-[18px] w-[18px] shrink-0" strokeWidth={active ? 2.2 : 1.8} />
                {!collapsed && <span className="truncate flex-1">{item.label}</span>}
                {!collapsed && item.to === '/notifications' && unreadCount > 0 && (
                  <span className="font-mono text-[11px] font-semibold text-cyan-500">
                    {unreadCount}
                  </span>
                )}
              </NavLink>
            );
          })}
        </nav>
      </aside>

      {/* Mobile Drawer — strictly customer-only navigation */}
      {mobileOpen && (
        <div className="no-print fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 flex w-[276px] max-w-[84vw] flex-col bg-[var(--surface-solid)] border-r border-[var(--border)] shadow-2xl h-full">
            <div className="flex h-14 items-center justify-between px-4 border-b border-[var(--border)]">
              <Link
                to="/"
                onClick={() => setMobileOpen(false)}
                className="flex items-center gap-2.5 whitespace-nowrap"
              >
                <LogoMark size={26} src={brandLogo} />
                <span className="font-[var(--font-display)] text-base font-extrabold tracking-tight">
                  {brandName}
                </span>
              </Link>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="Funga menyu"
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
              {navItems.map(item => {
                const Icon = item.icon;
                const active = isNavActive(item);
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    onClick={() => setMobileOpen(false)}
                    className={cn(
                      'flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium whitespace-nowrap transition-colors',
                      active
                        ? 'bg-[var(--invert-bg)] text-[var(--invert-ink)]'
                        : 'text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)]',
                    )}
                  >
                    <Icon className="h-[18px] w-[18px] shrink-0" />
                    <span className="flex-1">{item.label}</span>
                    {item.to === '/notifications' && unreadCount > 0 && (
                      <span className="font-mono text-xs font-semibold text-cyan-500">
                        {unreadCount}
                      </span>
                    )}
                  </Link>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="no-print sticky top-0 z-20 flex h-14 lg:h-16 items-center justify-between gap-4 border-b border-[var(--border)] bg-[var(--canvas)]/82 backdrop-blur-2xl px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Fungua menyu"
              className="lg:hidden inline-flex h-9 w-9 items-center justify-center rounded-xl text-[var(--ink)] hover:bg-[var(--surface-subtle)] shrink-0"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="lg:hidden">
              <LogoMark size={24} src={brandLogo} />
            </div>
            <h1 className="text-sm sm:text-base font-bold text-[var(--ink)] truncate">
              {currentItem.label}
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {meta?.notifications_enabled !== false && (
              <div ref={notifRef} className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setNotifOpen(v => !v);
                    setProfileOpen(false);
                  }}
                  aria-label="Arifa"
                  className="relative inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)] hover:text-[var(--ink)] hover:border-[var(--border-strong)] transition-colors cursor-pointer"
                >
                  <Bell className="h-4 w-4" />
                  {unreadCount > 0 && (
                    <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-cyan-500" />
                  )}
                </button>

                {notifOpen && (
                  <div className="animate-modal-in absolute right-0 mt-2 w-80 max-w-[90vw] rounded-2xl xm-glass-elevated p-3 z-40">
                    <div className="flex items-center justify-between px-2 pb-2 border-b border-[var(--border)]">
                      <span className="text-xs font-semibold text-[var(--ink)]">Arifa</span>
                      {unreadCount > 0 && (
                        <button
                          type="button"
                          onClick={() => markAllNotificationsRead()}
                          className="text-xs font-medium text-cyan-600 dark:text-cyan-400 hover:underline cursor-pointer"
                        >
                          Soma zote
                        </button>
                      )}
                    </div>
                    <div className="max-h-72 overflow-y-auto divide-y divide-[var(--border)]">
                      {notifications.length === 0 ? (
                        <div className="py-6 px-3 text-center text-xs text-[var(--ink-muted)]">
                          Hakuna arifa mpya.
                        </div>
                      ) : (
                        notifications.slice(0, 5).map(n => (
                          <div key={n.id} className="py-2.5 px-2 space-y-0.5">
                            <div className="flex items-start justify-between gap-2">
                              <span className="text-xs font-semibold text-[var(--ink)]">{n.title}</span>
                              {!n.read && (
                                <span className="mt-1 h-1.5 w-1.5 rounded-full bg-cyan-500 shrink-0" />
                              )}
                            </div>
                            <p className="text-xs text-[var(--ink-muted)] leading-snug">{n.message}</p>
                            <div className="text-[11px] font-mono text-[var(--ink-faint)]">
                              {formatDateTime(n.created_at)}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                    <div className="pt-2 border-t border-[var(--border)] text-center">
                      <Link
                        to="/notifications"
                        onClick={() => setNotifOpen(false)}
                        className="text-xs font-semibold text-[var(--ink)] hover:underline"
                      >
                        Fungua kituo cha arifa →
                      </Link>
                    </div>
                  </div>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Washa mwanga' : 'Washa giza'}
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)] hover:text-[var(--ink)] hover:border-[var(--border-strong)] transition-colors cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            <div ref={profileRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setProfileOpen(v => !v);
                  setNotifOpen(false);
                }}
                aria-label="Menyu ya akaunti"
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-500/20 via-blue-500/20 to-violet-500/25 border border-[var(--border-strong)] text-xs font-bold font-mono text-[var(--ink)] hover:opacity-90 transition-opacity cursor-pointer"
              >
                {avatarLabel}
              </button>

              {profileOpen && (
                <div className="animate-modal-in absolute right-0 mt-2 w-52 rounded-2xl xm-glass-elevated p-2 z-40 space-y-0.5 text-sm">
                  <Link
                    to="/account"
                    onClick={() => setProfileOpen(false)}
                    className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
                  >
                    <User className="h-4 w-4 text-[var(--ink-muted)]" />
                    Akaunti Yangu
                  </Link>
                  <Link
                    to="/account/security"
                    onClick={() => setProfileOpen(false)}
                    className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
                  >
                    <Lock className="h-4 w-4 text-[var(--ink-muted)]" />
                    Usalama
                  </Link>
                  <Link
                    to="/payments"
                    onClick={() => setProfileOpen(false)}
                    className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
                  >
                    <Wallet className="h-4 w-4 text-[var(--ink-muted)]" />
                    Malipo Yangu
                  </Link>
                  <Link
                    to="/receipts"
                    onClick={() => setProfileOpen(false)}
                    className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
                  >
                    <Receipt className="h-4 w-4 text-[var(--ink-muted)]" />
                    Risiti Zangu
                  </Link>
                </div>
              )}
            </div>
          </div>
        </header>

        {meta?.maintenance_mode && (
          <div className="no-print bg-amber-500/12 border-b border-amber-500/25 px-4 sm:px-6 lg:px-8 py-2.5 flex items-center gap-2.5 text-xs sm:text-sm text-amber-800 dark:text-amber-300">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{meta.maintenance_message || 'Mfumo upo kwenye matengenezo mafupi.'}</span>
          </div>
        )}

        <main className="flex-1 w-full max-w-[1220px] mx-auto px-4 sm:px-6 lg:px-8 py-6">
          {children}
        </main>
      </div>
    </div>
  );
}
