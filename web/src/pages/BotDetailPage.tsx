import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Activity, ArrowLeft, Bot, QrCode, RefreshCw, Trash2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { Button, EmptyState, GlassCard, StatusText } from '../components/ui/Glass';
import {
  apiRequest,
  formatDateShort,
  formatDateTime,
  formatPhone,
  sessionStatusInfo,
} from '../lib/api';

export function BotDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { account, sessions, events, refreshMe, refreshEvents, toast } = useApp();
  const [confirming, setConfirming] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const session = sessions.find(s => s.id === id) || null;
  const botEvents = session
    ? events.filter(ev => ev.session_id === session.id || (session.number && ev.number === session.number))
    : [];

  const handleRefresh = async () => {
    setRefreshing(true);
    await Promise.all([refreshMe(), refreshEvents()]);
    setRefreshing(false);
  };

  const handleDisconnect = async () => {
    if (!account?.id || !session) return;
    setRemoving(true);
    try {
      await apiRequest(
        `/api/sessions/${encodeURIComponent(session.id)}?account_id=${encodeURIComponent(account.id)}`,
        { method: 'DELETE' },
      );
      toast('Bot imetenganishwa.');
      await Promise.all([refreshMe(), refreshEvents()]);
      navigate('/bots');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Imeshindikana kutenganisha.', 'error');
    } finally {
      setRemoving(false);
    }
  };

  if (!session) {
    return (
      <div className="space-y-4">
        <Link to="/bots" className="inline-flex items-center gap-1.5 text-sm text-[var(--ink-muted)] hover:text-[var(--ink)]">
          <ArrowLeft className="h-4 w-4" />
          Rudi kwenye Bot Zangu
        </Link>
        <EmptyState
          icon={<Bot className="h-6 w-6" />}
          title="Bot haikupatikana"
          description="Session hii haipo au imeshatenganishwa kwenye akaunti yako."
          action={
            <Link
              to="/bots"
              className="inline-flex items-center rounded-xl bg-[var(--invert-bg)] px-5 py-2.5 text-sm font-semibold text-[var(--invert-ink)]"
            >
              Ona Bot Zangu
            </Link>
          }
        />
      </div>
    );
  }

  const st = sessionStatusInfo(session.live?.status || session.status);
  const subExpiry =
    account?.trial_state === 'paid'
      ? account.paid_until
      : account?.trial_state === 'trial'
        ? account.trial_ends_at
        : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link to="/bots" className="inline-flex items-center gap-1.5 text-sm text-[var(--ink-muted)] hover:text-[var(--ink)]">
          <ArrowLeft className="h-4 w-4" />
          Bot Zangu
        </Link>
        <Button variant="secondary" size="sm" onClick={handleRefresh} disabled={refreshing}>
          <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
          Sasisha
        </Button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <GlassCard className="lg:col-span-5 space-y-5">
          <div className="flex items-start gap-4">
            <span
              className={`inline-flex h-12 w-12 items-center justify-center rounded-2xl shrink-0 ${
                st.tone === 'ok'
                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                  : st.tone === 'warn'
                    ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                    : 'bg-[var(--surface-subtle)] text-[var(--ink-muted)]'
              }`}
            >
              <Bot className="h-6 w-6" />
            </span>
            <div className="min-w-0">
              <h2 className="text-xl font-bold font-mono tabular-nums text-[var(--ink)] truncate">
                {session.number ? formatPhone(session.number) : 'Bot mpya'}
              </h2>
              <StatusText label={st.label} tone={st.tone} />
            </div>
          </div>

          <dl className="divide-y divide-[var(--border)] text-sm">
            <div className="py-3 flex items-center justify-between gap-3">
              <dt className="text-[var(--ink-muted)]">Ilianzishwa</dt>
              <dd className="font-mono text-xs tabular-nums">{formatDateTime(session.created_at)}</dd>
            </div>
            <div className="py-3 flex items-center justify-between gap-3">
              <dt className="text-[var(--ink-muted)]">Mwisho wa kifurushi</dt>
              <dd className="font-mono text-xs tabular-nums">
                {subExpiry ? formatDateShort(subExpiry) : '—'}
              </dd>
            </div>
            <div className="py-3 flex items-center justify-between gap-3">
              <dt className="text-[var(--ink-muted)]">Hali ya sasa</dt>
              <dd><StatusText label={st.label} tone={st.tone} /></dd>
            </div>
          </dl>

          <div className="pt-3 border-t border-[var(--border)] space-y-2">
            <Link
              to="/pair/qr"
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--border-strong)] px-4 py-2.5 text-sm font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
            >
              <QrCode className="h-4 w-4 text-violet-500" />
              Unganisha tena
            </Link>

            {confirming ? (
              <div className="rounded-xl border border-red-500/25 bg-red-500/10 p-3 flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-red-700 dark:text-red-400">
                  Thibitisha kutenganisha bot?
                </span>
                <div className="flex items-center gap-1.5">
                  <Button variant="ghost" size="sm" onClick={() => setConfirming(false)}>
                    Ghairi
                  </Button>
                  <Button variant="danger" size="sm" disabled={removing} onClick={handleDisconnect}>
                    {removing ? 'Inafuta…' : 'Ndiyo, tenganisha'}
                  </Button>
                </div>
              </div>
            ) : (
              <Button variant="danger" size="md" className="w-full" onClick={() => setConfirming(true)}>
                <Trash2 className="h-4 w-4" />
                Tenganisha Bot
              </Button>
            )}
          </div>
        </GlassCard>

        <GlassCard className="lg:col-span-7 space-y-4">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-cyan-500" />
            <h3 className="text-lg font-bold text-[var(--ink)]">Historia ya Shughuli</h3>
          </div>

          {botEvents.length === 0 ? (
            <div className="py-12 text-center text-sm text-[var(--ink-muted)]">
              Hakuna matukio yaliyorekodiwa bado kwa bot hii.
            </div>
          ) : (
            <div className="divide-y divide-[var(--border)]">
              {botEvents.map(ev => (
                <div key={ev.id} className="py-3.5 space-y-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[var(--ink)]">{ev.title}</span>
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
      </div>
    </div>
  );
}
