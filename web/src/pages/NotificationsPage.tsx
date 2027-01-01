import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Bot,
  CheckCheck,
  Clock,
  CreditCard,
  Gift,
  Info,
  RefreshCw,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { Button, EmptyState, GlassCard, PageHeader, StatusText } from '../components/ui/Glass';
import { formatDateTime } from '../lib/api';
import type { NotificationItem } from '../types';

type FilterTab = 'all' | 'unread';

function notifMeta(type: NotificationItem['type']): {
  icon: React.ComponentType<{ className?: string }>;
  iconWrap: string;
  label: string;
  tone: 'ok' | 'warn' | 'err' | 'cyan' | 'violet' | 'muted';
} {
  switch (type) {
    case 'bot_connected':
      return {
        icon: Wifi,
        iconWrap: 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 border-emerald-500/20',
        label: 'Bot Hewani',
        tone: 'ok',
      };
    case 'bot_disconnected':
      return {
        icon: WifiOff,
        iconWrap: 'bg-red-500/12 text-red-600 dark:text-red-400 border-red-500/20',
        label: 'Bot Imekatika',
        tone: 'err',
      };
    case 'trial_started':
      return {
        icon: Bot,
        iconWrap: 'bg-cyan-500/12 text-cyan-600 dark:text-cyan-400 border-cyan-500/20',
        label: 'Majaribio',
        tone: 'cyan',
      };
    case 'subscription_expiring':
      return {
        icon: Clock,
        iconWrap: 'bg-amber-500/12 text-amber-600 dark:text-amber-400 border-amber-500/20',
        label: 'Muda wa Kifurushi',
        tone: 'warn',
      };
    case 'payment_paid':
      return {
        icon: CreditCard,
        iconWrap: 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 border-emerald-500/20',
        label: 'Malipo',
        tone: 'ok',
      };
    case 'payment_failed':
      return {
        icon: AlertTriangle,
        iconWrap: 'bg-red-500/12 text-red-600 dark:text-red-400 border-red-500/20',
        label: 'Malipo',
        tone: 'err',
      };
    case 'referral_reward':
      return {
        icon: Gift,
        iconWrap: 'bg-violet-500/12 text-violet-600 dark:text-violet-400 border-violet-500/20',
        label: 'Zawadi ya Rufaa',
        tone: 'violet',
      };
    default:
      return {
        icon: Info,
        iconWrap: 'bg-blue-500/12 text-blue-600 dark:text-blue-400 border-blue-500/20',
        label: 'Taarifa',
        tone: 'muted',
      };
  }
}

export function NotificationsPage() {
  const {
    notifications,
    unreadCount,
    refreshNotifications,
    markAllNotificationsRead,
    markNotificationRead,
    toast,
  } = useApp();
  const [filter, setFilter] = useState<FilterTab>('all');
  const [refreshing, setRefreshing] = useState(false);

  const visible = useMemo(() => {
    if (filter === 'unread') return notifications.filter(n => !n.read);
    return notifications;
  }, [notifications, filter]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await refreshNotifications();
    } finally {
      setRefreshing(false);
    }
  };

  const handleMarkAll = async () => {
    await markAllNotificationsRead();
    toast('Arifa zote zimetiwa alama kuwa zimesomwa.');
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Kituo cha Arifa"
        description="Fuatilia matukio muhimu ya bot zako, malipo, muda wa kifurushi na zawadi za rufaa."
        actions={
          <div className="flex items-center gap-2">
            {unreadCount > 0 && (
              <Button variant="secondary" size="sm" onClick={handleMarkAll}>
                <CheckCheck className="h-4 w-4" />
                Soma zote
              </Button>
            )}
            <Button variant="secondary" size="sm" onClick={handleRefresh} disabled={refreshing}>
              <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
              Sasisha
            </Button>
          </div>
        }
      />

      {/* Filter bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 rounded-xl p-1 bg-[var(--surface-subtle)] border border-[var(--border)]">
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
              filter === 'all'
                ? 'bg-[var(--surface-solid)] text-[var(--ink)] shadow-sm'
                : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            Zote ({notifications.length})
          </button>
          <button
            type="button"
            onClick={() => setFilter('unread')}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
              filter === 'unread'
                ? 'bg-[var(--surface-solid)] text-[var(--ink)] shadow-sm'
                : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            Hazijasomwa ({unreadCount})
          </button>
        </div>

        <StatusText
          label={unreadCount > 0 ? `Arifa ${unreadCount} mpya` : 'Zote zimesomwa'}
          tone={unreadCount > 0 ? 'cyan' : 'ok'}
        />
      </div>

      {/* List */}
      {visible.length === 0 ? (
        <EmptyState
          icon={<Bell className="h-5 w-5" />}
          title={filter === 'unread' ? 'Hakuna arifa mpya' : 'Bado huna arifa'}
          description={
            filter === 'unread'
              ? 'Arifa zako zote zimesomwa. Endelea kutumia bot zako kwa amani.'
              : 'Matukio ya muunganisho wa bot, uthibitisho wa malipo na zawadi za rufaa yataonekana hapa.'
          }
          action={
            filter === 'unread' ? (
              <Button variant="secondary" size="sm" onClick={() => setFilter('all')}>
                Onyesha arifa zote
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="space-y-3">
          {visible.map(item => {
            const meta = notifMeta(item.type);
            const Icon = meta.icon;
            return (
              <GlassCard
                key={item.id}
                role="button"
                tabIndex={0}
                onClick={() => {
                  if (!item.read) markNotificationRead(item.id);
                }}
                onKeyDown={e => {
                  if ((e.key === 'Enter' || e.key === ' ') && !item.read) {
                    e.preventDefault();
                    markNotificationRead(item.id);
                  }
                }}
                className={`xm-glow-card p-4 sm:p-5 flex items-start gap-4 transition-all ${
                  !item.read
                    ? 'cursor-pointer border-cyan-500/35 bg-[var(--surface-strong)]'
                    : 'opacity-85 hover:opacity-100'
                }`}
              >
                <div
                  className={`flex h-10 w-10 items-center justify-center rounded-xl border shrink-0 ${meta.iconWrap}`}
                >
                  <Icon className="h-4 w-4" />
                </div>

                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      {!item.read && (
                        <span
                          aria-label="Haijasomwa"
                          className="h-2 w-2 rounded-full bg-cyan-500 shrink-0"
                        />
                      )}
                      <h3 className="text-sm font-semibold text-[var(--ink)] truncate">
                        {item.title}
                      </h3>
                    </div>
                    <span className="font-mono text-[11px] text-[var(--ink-faint)] whitespace-nowrap">
                      {formatDateTime(item.created_at)}
                    </span>
                  </div>

                  <p className="text-sm text-[var(--ink-muted)] leading-relaxed">
                    {item.message}
                  </p>

                  <div className="pt-1 flex items-center justify-between gap-2">
                    <StatusText label={meta.label} tone={meta.tone} />
                    {!item.read && (
                      <span className="text-xs font-medium text-cyan-600 dark:text-cyan-400">
                        Bonyeza kuweka imesomwa
                      </span>
                    )}
                  </div>
                </div>
              </GlassCard>
            );
          })}
        </div>
      )}
    </div>
  );
}
