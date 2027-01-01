import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  Bot,
  CreditCard,
  Layers,
  QrCode,
  ShieldCheck,
  Smartphone,
  Users,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  GlassCard,
  SkeletonRows,
  SplitCountdown,
  StatusText,
} from '../components/ui/Glass';
import {
  formatDateShort,
  formatDateTime,
  formatPhone,
  sessionStatusInfo,
} from '../lib/api';

export function HomePage() {
  const { account, accountLoading, sessions, referral, events, meta } = useApp();

  const connectedSessions = sessions.filter(s =>
    ['connected', 'open', 'active', 'paired', 'online', 'ready'].includes(
      String(s.live?.status || s.status || '').toLowerCase(),
    ),
  );

  const trialState = account?.trial_state || 'not_started';
  const activeEndIso =
    trialState === 'paid'
      ? account?.paid_until
      : trialState === 'trial'
        ? account?.trial_ends_at
        : null;

  const statusHeading =
    trialState === 'paid'
      ? 'Kifurushi Hai'
      : trialState === 'trial'
        ? 'Majaribio Hai'
        : trialState === 'not_started'
          ? 'Haijaanza'
          : 'Muda Umeisha';

  const statusTone =
    trialState === 'paid'
      ? 'ok'
      : trialState === 'trial'
        ? 'violet'
        : trialState === 'not_started'
          ? 'cyan'
          : 'err';

  const allowedSlots = account?.allowed_numbers ?? 1;
  const freeSlots = Math.max(0, allowedSlots - sessions.length);

  return (
    <div className="space-y-6">
      {/* 6 Overview Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
        {/* 1. Active Bots */}
        <Link to="/bots" className="group block">
          <GlassCard className="xm-glow-card h-full flex flex-col justify-between gap-4 border-t-2 border-t-emerald-500/60">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[var(--ink-muted)]">
                Bot Zinazofanya Kazi
              </span>
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
                <Bot className="h-[18px] w-[18px]" />
              </span>
            </div>
            <div className="flex items-end justify-between gap-2">
              <div className="text-3xl font-extrabold font-mono tabular-nums text-[var(--ink)]">
                {accountLoading ? '—' : connectedSessions.length}
              </div>
              <StatusText
                label={connectedSessions.length > 0 ? 'Hewani' : 'Hakuna hewani'}
                tone={connectedSessions.length > 0 ? 'ok' : 'muted'}
              />
            </div>
          </GlassCard>
        </Link>

        {/* 2. Connected WhatsApp Numbers */}
        <Link to="/bots" className="group block">
          <GlassCard className="xm-glow-card h-full flex flex-col justify-between gap-4 border-t-2 border-t-cyan-500/60">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[var(--ink-muted)]">
                Namba Zilizounganishwa
              </span>
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-cyan-500/12 text-cyan-600 dark:text-cyan-400">
                <Smartphone className="h-[18px] w-[18px]" />
              </span>
            </div>
            <div className="flex items-end justify-between gap-2">
              <div className="text-3xl font-extrabold font-mono tabular-nums text-[var(--ink)]">
                {accountLoading ? '—' : sessions.length}
              </div>
              <span className="text-xs text-[var(--ink-muted)] truncate max-w-[150px] tabular-nums">
                {connectedSessions[0]?.number
                  ? formatPhone(connectedSessions[0].number)
                  : 'Tayari kuunganisha'}
              </span>
            </div>
          </GlassCard>
        </Link>

        {/* 3. Subscription Status */}
        <Link to="/bundles" className="group block">
          <GlassCard className="xm-glow-card h-full flex flex-col justify-between gap-4 border-t-2 border-t-violet-500/60">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[var(--ink-muted)]">
                Hali ya Kifurushi
              </span>
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-violet-500/12 text-violet-600 dark:text-violet-400">
                <CreditCard className="h-[18px] w-[18px]" />
              </span>
            </div>
            <div className="space-y-1">
              <div className="text-xl font-bold text-[var(--ink)]">{statusHeading}</div>
              <div className="text-xs text-[var(--ink-muted)]">
                {trialState === 'not_started'
                  ? `Siku ${meta?.trial_days ?? 3} bure baada ya kuunganisha bot`
                  : activeEndIso
                    ? `Inaisha ${formatDateShort(activeEndIso)}`
                    : 'Chagua kifurushi kuendelea'}
              </div>
            </div>
          </GlassCard>
        </Link>

        {/* 4. Available Number Slots */}
        <Link to="/bundles" className="group block">
          <GlassCard className="xm-glow-card h-full flex flex-col justify-between gap-4 border-t-2 border-t-blue-500/60">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[var(--ink-muted)]">
                Nafasi za Namba Zilizobaki
              </span>
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-blue-500/12 text-blue-600 dark:text-blue-400">
                <Layers className="h-[18px] w-[18px]" />
              </span>
            </div>
            <div className="flex items-end justify-between gap-2">
              <div className="text-3xl font-extrabold font-mono tabular-nums text-[var(--ink)]">
                {accountLoading ? '—' : freeSlots}
              </div>
              <span className="text-xs font-mono text-[var(--ink-muted)] tabular-nums">
                {sessions.length} / {allowedSlots} zinatumika
              </span>
            </div>
          </GlassCard>
        </Link>

        {/* 5. Referral Rewards */}
        <Link to="/referrals" className="group block">
          <GlassCard className="xm-glow-card h-full flex flex-col justify-between gap-4 border-t-2 border-t-amber-500/60">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[var(--ink-muted)]">
                Zawadi za Rufaa
              </span>
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500/12 text-amber-600 dark:text-amber-400">
                <Users className="h-[18px] w-[18px]" />
              </span>
            </div>
            <div className="flex items-end justify-between gap-2">
              <div className="text-3xl font-extrabold font-mono tabular-nums text-[var(--ink)]">
                {referral?.earned_days ?? 0}
                <span className="ml-1 text-sm font-semibold text-[var(--ink-muted)]">siku</span>
              </div>
              <span className="text-xs text-[var(--ink-muted)] tabular-nums">
                Walioalikwa: {referral?.invited ?? 0}
              </span>
            </div>
          </GlassCard>
        </Link>

        {/* 6. Account Security */}
        <Link to="/account/security" className="group block">
          <GlassCard className="xm-glow-card h-full flex flex-col justify-between gap-4 border-t-2 border-t-zinc-500/40">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[var(--ink-muted)]">
                Usalama wa Akaunti
              </span>
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--surface-subtle)] text-[var(--ink)]">
                <ShieldCheck className="h-[18px] w-[18px]" />
              </span>
            </div>
            <div className="flex items-end justify-between gap-2">
              <div className="text-xl font-bold text-[var(--ink)]">
                {account?.paid_number ? 'Imethibitishwa' : 'Imelindwa'}
              </div>
              <span className="text-xs text-[var(--ink-muted)] flex items-center gap-1 group-hover:text-[var(--ink)] transition-colors">
                Simamia <ArrowRight className="h-3 w-3" />
              </span>
            </div>
          </GlassCard>
        </Link>
      </section>

      {/* Connection Status & Live Countdown Panel */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <GlassCard className="lg:col-span-7 flex flex-col justify-between gap-6">
          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2.5">
                <h2 className="text-lg font-bold text-[var(--ink)]">Hali ya Muunganiko</h2>
                <StatusText label={statusHeading} tone={statusTone} />
              </div>
              <p className="text-sm text-[var(--ink-muted)]">
                {trialState === 'not_started'
                  ? 'Unganisha bot yako kuanza kutumia huduma.'
                  : connectedSessions.length > 0
                    ? `Bot ${connectedSessions.length} ipo hewani sasa.`
                    : 'Hakuna bot iliyopo hewani kwa sasa.'}
              </p>
            </div>

            {trialState !== 'not_started' && activeEndIso && (
              <div className="shrink-0">
                <SplitCountdown endIso={activeEndIso} />
              </div>
            )}
          </div>

          {accountLoading ? (
            <SkeletonRows rows={2} />
          ) : sessions.length > 0 ? (
            <div className="divide-y divide-[var(--border)] border-t border-[var(--border)]">
              {sessions.slice(0, 3).map(session => {
                const st = sessionStatusInfo(session.live?.status || session.status);
                return (
                  <div
                    key={session.id}
                    className="py-3 flex items-center justify-between gap-4 text-sm"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--surface-subtle)] text-[var(--ink)] shrink-0">
                        <Bot className="h-4 w-4" />
                      </span>
                      <span className="font-mono font-medium tabular-nums truncate">
                        {session.number ? formatPhone(session.number) : 'Bot mpya'}
                      </span>
                    </div>
                    <StatusText label={st.label} tone={st.tone} />
                  </div>
                );
              })}
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <Link
              to="/pair"
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-600 via-blue-600 to-violet-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:opacity-95 transition-opacity whitespace-nowrap"
            >
              <QrCode className="h-4 w-4" />
              Unganisha Bot
            </Link>
            <Link
              to="/bots"
              className="inline-flex items-center gap-2 rounded-xl border border-[var(--border-strong)] px-4 py-2.5 text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-subtle)] transition-colors whitespace-nowrap"
            >
              Simamia Bot Zangu
            </Link>
          </div>
        </GlassCard>

        {/* Recent Real Bot Activity */}
        <GlassCard className="lg:col-span-5 flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-[var(--ink)]">Matukio ya Hivi Karibuni</h2>
            <Activity className="h-4 w-4 text-cyan-500" />
          </div>

          {events.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-8 gap-2 text-sm text-[var(--ink-muted)]">
              <p>Hakuna matukio bado.</p>
            </div>
          ) : (
            <div className="divide-y divide-[var(--border)] flex-1">
              {events.slice(0, 5).map(ev => (
                <div key={ev.id} className="py-3 first:pt-0 last:pb-0 space-y-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium text-[var(--ink)]">{ev.title}</span>
                    <span className="text-[11px] font-mono text-[var(--ink-faint)] whitespace-nowrap">
                      {formatDateTime(ev.created_at)}
                    </span>
                  </div>
                  <p className="text-xs text-[var(--ink-muted)]">{ev.message}</p>
                </div>
              ))}
            </div>
          )}
        </GlassCard>
      </section>
    </div>
  );
}
