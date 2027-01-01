import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  Bot,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  Button,
  EmptyState,
  GlassCard,
  SkeletonRows,
  StatusText,
} from '../components/ui/Glass';
import {
  apiRequest,
  formatDateShort,
  formatDateTime,
  formatPhone,
  sessionStatusInfo,
} from '../lib/api';
import type { BotSession } from '../types';

type FilterMode = 'all' | 'connected' | 'pairing' | 'disconnected';

export function BotsPage() {
  const { account, accountLoading, sessions, events, refreshMe, refreshEvents, toast } = useApp();
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FilterMode>('all');
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [activeBot, setActiveBot] = useState<BotSession | null>(null);

  const handleRefresh = async () => {
    setRefreshing(true);
    await Promise.all([refreshMe(), refreshEvents()]);
    setRefreshing(false);
  };

  const handleDisconnect = async (sid: string) => {
    if (!account?.id) return;
    setRemovingId(sid);
    try {
      await apiRequest(
        `/api/sessions/${encodeURIComponent(sid)}?account_id=${encodeURIComponent(account.id)}`,
        { method: 'DELETE' },
      );
      toast('Bot imetenganishwa.');
      setConfirmId(null);
      if (activeBot?.id === sid) setActiveBot(null);
      await Promise.all([refreshMe(), refreshEvents()]);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Imeshindikana kutenganisha.', 'error');
    } finally {
      setRemovingId(null);
    }
  };

  const subExpiry =
    account?.trial_state === 'paid'
      ? account.paid_until
      : account?.trial_state === 'trial'
        ? account.trial_ends_at
        : null;

  const subLabel =
    account?.trial_state === 'paid'
      ? 'Kifurushi Hai'
      : account?.trial_state === 'trial'
        ? 'Majaribio Hai'
        : account?.trial_state === 'not_started'
          ? 'Haijaanza'
          : 'Imeisha';

  const filtered = sessions.filter(s => {
    const raw = String(s.live?.status || s.status || '').toLowerCase();
    const tone = sessionStatusInfo(raw).tone;
    if (filter === 'connected' && tone !== 'ok') return false;
    if (filter === 'pairing' && tone !== 'warn') return false;
    if (filter === 'disconnected' && (tone === 'ok' || tone === 'warn')) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return String(s.number || '').toLowerCase().includes(q) || s.id.toLowerCase().includes(q);
  });

  const activeBotEvents = activeBot
    ? events.filter(ev => ev.session_id === activeBot.id || (activeBot.number && ev.number === activeBot.number))
    : [];

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1.5 rounded-xl bg-[var(--surface-subtle)] p-1 border border-[var(--border)] w-fit">
          {[
            { id: 'all' as FilterMode, label: 'Zote' },
            { id: 'connected' as FilterMode, label: 'Hewani' },
            { id: 'pairing' as FilterMode, label: 'Zinaunganishwa' },
            { id: 'disconnected' as FilterMode, label: 'Zimekatika' },
          ].map(item => (
            <button
              key={item.id}
              type="button"
              onClick={() => setFilter(item.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                filter === item.id
                  ? 'bg-[var(--surface-solid)] text-[var(--ink)] shadow-sm'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1 sm:w-56">
            <Search className="h-4 w-4 text-[var(--ink-faint)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Tafuta namba…"
              className="xm-input pl-9 py-2 text-sm"
            />
          </div>
          <Button variant="secondary" size="sm" onClick={handleRefresh} disabled={refreshing}>
            <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
          </Button>
          <Link
            to="/pair"
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-cyan-600 via-blue-600 to-violet-600 px-4 py-2 text-xs font-semibold text-white whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            Ongeza
          </Link>
        </div>
      </div>

      {accountLoading ? (
        <SkeletonRows rows={3} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<Bot className="h-6 w-6 text-cyan-500" />}
          title={sessions.length === 0 ? 'Bado huna bot' : 'Hakuna bot inayolingana'}
          description={
            sessions.length === 0
              ? 'Unganisha namba yako ya WhatsApp kuanza kutumia huduma.'
              : 'Badilisha utafutaji au chujio kuona bot zako.'
          }
          action={
            sessions.length === 0 && (
              <Link
                to="/pair"
                className="inline-flex items-center gap-2 rounded-xl bg-[var(--invert-bg)] px-5 py-2.5 text-sm font-semibold text-[var(--invert-ink)]"
              >
                <Plus className="h-4 w-4" />
                Unganisha Bot
              </Link>
            )
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map(session => {
            const st = sessionStatusInfo(session.live?.status || session.status);
            const isConfirming = confirmId === session.id;
            return (
              <GlassCard key={session.id} className="xm-glow-card flex flex-col justify-between gap-5">
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={`inline-flex h-11 w-11 items-center justify-center rounded-xl shrink-0 ${
                          st.tone === 'ok'
                            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                            : st.tone === 'warn'
                              ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                              : 'bg-[var(--surface-subtle)] text-[var(--ink-muted)]'
                        }`}
                      >
                        <Bot className="h-5 w-5" />
                      </span>
                      <div className="min-w-0">
                        <h3 className="text-base font-bold font-mono tabular-nums text-[var(--ink)] truncate">
                          {session.number ? formatPhone(session.number) : 'Bot mpya'}
                        </h3>
                        <StatusText label={st.label} tone={st.tone} />
                      </div>
                    </div>
                  </div>

                  <dl className="grid grid-cols-2 gap-3 pt-3 border-t border-[var(--border)] text-xs">
                    <div>
                      <dt className="text-[var(--ink-muted)]">Kifurushi</dt>
                      <dd className="mt-0.5 font-semibold text-[var(--ink)]">{subLabel}</dd>
                    </div>
                    <div>
                      <dt className="text-[var(--ink-muted)]">Mwisho</dt>
                      <dd className="mt-0.5 font-mono tabular-nums text-[var(--ink)]">
                        {subExpiry ? formatDateShort(subExpiry) : '—'}
                      </dd>
                    </div>
                    <div className="col-span-2">
                      <dt className="text-[var(--ink-muted)]">Ilianzishwa</dt>
                      <dd className="mt-0.5 font-mono tabular-nums text-[var(--ink)]">
                        {formatDateTime(session.created_at)}
                      </dd>
                    </div>
                  </dl>
                </div>

                <div className="pt-3 border-t border-[var(--border)] flex flex-wrap items-center justify-between gap-2">
                  {isConfirming ? (
                    <div className="flex items-center justify-between gap-2 w-full">
                      <span className="text-xs font-medium text-red-600 dark:text-red-400">
                        Thibitisha kutenganisha?
                      </span>
                      <div className="flex items-center gap-1.5">
                        <Button variant="ghost" size="sm" onClick={() => setConfirmId(null)}>
                          Ghairi
                        </Button>
                        <Button
                          variant="danger"
                          size="sm"
                          disabled={removingId === session.id}
                          onClick={() => handleDisconnect(session.id)}
                        >
                          {removingId === session.id ? 'Inafuta…' : 'Tenganisha'}
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center gap-1.5">
                        <Link
                          to={`/bots/${encodeURIComponent(session.id)}`}
                          className="inline-flex items-center rounded-xl border border-[var(--border-strong)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
                        >
                          Simamia
                        </Link>
                        <Button variant="ghost" size="sm" onClick={() => setActiveBot(session)}>
                          <Activity className="h-3.5 w-3.5" />
                          Shughuli
                        </Button>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setConfirmId(session.id)}
                        className="text-red-600 dark:text-red-400 hover:bg-red-500/10"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </>
                  )}
                </div>
              </GlassCard>
            );
          })}
        </div>
      )}

      {/* Bot Activity Modal */}
      {activeBot && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-xs"
            onClick={() => setActiveBot(null)}
            aria-hidden="true"
          />
          <div className="animate-modal-in relative z-10 w-full max-w-lg rounded-3xl xm-glass-elevated p-6 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold font-mono tabular-nums">
                  {activeBot.number ? formatPhone(activeBot.number) : 'Shughuli za Bot'}
                </h3>
                <p className="text-xs text-[var(--ink-muted)] mt-0.5">
                  Historia ya matukio ya bot hii
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveBot(null)}
                aria-label="Funga"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg hover:bg-[var(--surface-subtle)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="max-h-72 overflow-y-auto divide-y divide-[var(--border)]">
              {activeBotEvents.length === 0 ? (
                <div className="py-10 text-center text-sm text-[var(--ink-muted)]">
                  Hakuna matukio yaliyorekodiwa bado.
                </div>
              ) : (
                activeBotEvents.map(ev => (
                  <div key={ev.id} className="py-3 space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-[var(--ink)]">{ev.title}</span>
                      <span className="text-[11px] font-mono text-[var(--ink-faint)]">
                        {formatDateTime(ev.created_at)}
                      </span>
                    </div>
                    <p className="text-xs text-[var(--ink-muted)]">{ev.message}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
