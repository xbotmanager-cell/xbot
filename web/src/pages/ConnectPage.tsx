import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  CheckCircle2,
  Copy,
  Globe,
  KeyRound,
  Loader2,
  QrCode,
  RefreshCw,
  Smartphone,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { Button, GlassCard, StatusText } from '../components/ui/Glass';
import {
  apiRequest,
  copyToClipboard,
  formatPhone,
  sessionStatusInfo,
} from '../lib/api';
import { inspectInternationalPhone } from '../lib/phoneCountries';
import type { LiveSessionInfo } from '../types';

export type PairMode = 'choose' | 'pairing' | 'qr';

interface PairingState {
  id: string;
  method: 'pairing' | 'qr';
  phone: string | null;
  status: string;
  pairingCode: string | null;
  qr: string | null;
  qrSeq: number;
  qrUpdatedAt: number | null;
  error: string | null;
}

const CONNECTED_STATUSES = ['connected', 'open', 'active', 'paired', 'online', 'ready'];
const FAILED_STATUSES = ['failed', 'error', 'logged_out', 'closed', 'expired'];

export function ConnectPage({ mode = 'choose' }: { mode?: PairMode }) {
  const navigate = useNavigate();
  const { account, meta, toast, refreshMe, refreshNotifications, refreshEvents } = useApp();

  const activeMethod: 'pairing' | 'qr' = mode === 'qr' ? 'qr' : 'pairing';
  const [phoneInput, setPhoneInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [qrLoading, setQrLoading] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [pairing, setPairing] = useState<PairingState | null>(null);
  const [qrAgeSec, setQrAgeSec] = useState(0);

  const pollRef = useRef<number | null>(null);
  const qrInFlightRef = useRef(false);
  const mountedRef = useRef(true);
  const autoStartedForRef = useRef<string | null>(null);
  const qrRetriesRef = useRef(0);

  const detected = useMemo(() => inspectInternationalPhone(phoneInput), [phoneInput]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (pollRef.current) window.clearInterval(pollRef.current);
    };
  }, []);

  // Track how many seconds old the active QR is (purely visual cue for auto-rotation)
  useEffect(() => {
    if (!pairing || pairing.method !== 'qr' || !pairing.qrUpdatedAt || CONNECTED_STATUSES.includes(pairing.status.toLowerCase())) {
      setQrAgeSec(0);
      return;
    }
    const tick = () => {
      setQrAgeSec(Math.max(0, Math.floor((Date.now() - (pairing.qrUpdatedAt || Date.now())) / 1000)));
    };
    tick();
    const t = window.setInterval(tick, 1000);
    return () => window.clearInterval(t);
  }, [pairing?.qrUpdatedAt, pairing?.status, pairing?.method]);

  const stopPolling = useCallback(() => {
    if (pollRef.current) {
      window.clearInterval(pollRef.current);
      pollRef.current = null;
    }
  }, []);

  const requestQrSession = useCallback(async (isAutoRetry = false) => {
    if (!account?.id || qrInFlightRef.current) return;
    if (account.trial_state === 'expired') {
      setFormError('Muda umeisha.');
      return;
    }
    qrInFlightRef.current = true;
    stopPolling();
    setQrLoading(true);
    setFormError(null);
    if (!isAutoRetry) {
      setPairing(prev => (prev?.method === 'qr' ? prev : null));
    }
    try {
      const data = await apiRequest<{
        session?: {
          id: string;
          status: string;
          number: string | null;
          qr?: string | null;
          qr_seq?: number;
          qr_updated_at?: number | null;
          pairing_error?: string | null;
        };
        status?: string;
        qr?: string | null;
        qr_seq?: number;
        qr_updated_at?: number | null;
        pairing_error?: string | null;
      }>('/api/sessions', {
        method: 'POST',
        body: {
          accountId: account.id,
          method: 'qr',
        },
      });
      if (!mountedRef.current) return;
      const s = data.session;
      if (!s?.id) throw new Error('Haikuweza kuanzisha muunganiko wa QR.');
      const qrVal = s.qr || data.qr || null;
      setPairing({
        id: s.id,
        method: 'qr',
        phone: s.number || null,
        status: s.status || data.status || 'pairing',
        pairingCode: null,
        qr: qrVal,
        qrSeq: s.qr_seq || data.qr_seq || (qrVal ? 1 : 0),
        qrUpdatedAt: s.qr_updated_at || data.qr_updated_at || (qrVal ? Date.now() : null),
        error: s.pairing_error || data.pairing_error || null,
      });
      startPolling(s.id, 'qr');
      refreshEvents();
    } catch (err) {
      if (!mountedRef.current) return;
      setFormError(err instanceof Error ? err.message : 'Imeshindikana kutengeneza QR Code.');
      setPairing(prev => (prev ? { ...prev, status: 'failed', error: err instanceof Error ? err.message : 'Imeshindikana.' } : null));
    } finally {
      qrInFlightRef.current = false;
      if (mountedRef.current) setQrLoading(false);
    }
  }, [account?.id, account?.trial_state, stopPolling, refreshEvents]);

  const startPolling = useCallback((sessionId: string, method: 'pairing' | 'qr') => {
    stopPolling();
    let tries = 0;
    pollRef.current = window.setInterval(async () => {
      if (!mountedRef.current) {
        stopPolling();
        return;
      }
      tries += 1;
      // For QR mode, if the socket stays unpaired too long, auto-refresh a fresh QR session (up to 4 cycles)
      if (tries > 36) {
        stopPolling();
        if (method === 'qr' && qrRetriesRef.current < 4) {
          qrRetriesRef.current += 1;
          requestQrSession(true);
          return;
        }
        setPairing(prev =>
          prev
            ? {
                ...prev,
                status: 'failed',
                error: 'Muda umeisha kabla muunganiko haujakamilika. Jaribu tena.',
              }
            : null,
        );
        return;
      }
      try {
        const res = await apiRequest<LiveSessionInfo & { session?: LiveSessionInfo }>(
          `/api/session/${encodeURIComponent(sessionId)}`,
        );
        if (!mountedRef.current) return;
        const s = res.session || res;
        const status = String(s.status || '').toLowerCase();
        setPairing(prev => {
          if (!prev || prev.id !== sessionId) return prev;
          const nextQr = s.qr || prev.qr;
          const nextSeq = s.qr_seq ?? prev.qrSeq;
          const qrRotated = Boolean(s.qr && (nextSeq !== prev.qrSeq || s.qr !== prev.qr));
          return {
            ...prev,
            phone: s.number || prev.phone,
            status: s.status || prev.status,
            qr: CONNECTED_STATUSES.includes(status) ? null : nextQr,
            qrSeq: nextSeq,
            qrUpdatedAt: qrRotated ? (s.qr_updated_at || Date.now()) : prev.qrUpdatedAt,
            pairingCode: s.pairing_code || s.pairingCode || prev.pairingCode,
            error: s.pairing_error || s.error || null,
          };
        });
        if (CONNECTED_STATUSES.includes(status)) {
          stopPolling();
          qrRetriesRef.current = 0;
          toast('Imeunganishwa ✅');
          await Promise.all([refreshMe(), refreshNotifications(), refreshEvents()]);
        } else if (FAILED_STATUSES.includes(status)) {
          stopPolling();
          if (method === 'qr' && qrRetriesRef.current < 4) {
            qrRetriesRef.current += 1;
            requestQrSession(true);
          } else {
            await Promise.all([refreshMe(), refreshEvents()]);
          }
        }
      } catch {
        // retry on transient network error
      }
    }, 2500);
  }, [stopPolling, requestQrSession, toast, refreshMe, refreshNotifications, refreshEvents]);

  // Automatically request a real QR code as soon as the user opens /pair/qr (no phone required!)
  useEffect(() => {
    if (mode !== 'qr') {
      autoStartedForRef.current = null;
      return;
    }
    if (!account?.id || meta?.feature_qr === false) return;
    if (pairing?.method === 'qr' && !FAILED_STATUSES.includes(pairing.status.toLowerCase())) {
      return;
    }
    if (autoStartedForRef.current === account.id) return;
    autoStartedForRef.current = account.id;
    qrRetriesRef.current = 0;
    requestQrSession(false);
  }, [mode, account?.id, meta?.feature_qr, pairing?.method, pairing?.status, requestQrSession]);

  const handlePairingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!account?.id) {
      setFormError('Subiri kidogo kisha jaribu tena.');
      return;
    }
    if (!detected.digits || !detected.valid) {
      setFormError(
        detected.ambiguous
          ? 'Weka +code ya nchi.'
          : 'Namba si sahihi.',
      );
      return;
    }

    stopPolling();
    setSubmitting(true);
    setPairing(null);

    try {
      const data = await apiRequest<{
        session?: {
          id: string;
          status: string;
          number: string | null;
          pairing_code?: string | null;
          pairingCode?: string | null;
          pairing_error?: string | null;
        };
        status?: string;
        pairing_code?: string | null;
        pairingCode?: string | null;
        pairing_error?: string | null;
      }>('/api/sessions', {
        method: 'POST',
        body: {
          accountId: account.id,
          phone: detected.digits,
          method: 'pairing',
        },
      });
      const s = data.session;
      if (!s?.id) throw new Error('Haikuweza kuanzisha muunganiko.');
      setPairing({
        id: s.id,
        method: 'pairing',
        phone: s.number || detected.digits,
        status: s.status || data.status || 'pairing',
        pairingCode: s.pairing_code || s.pairingCode || data.pairing_code || data.pairingCode || null,
        qr: null,
        qrSeq: 0,
        qrUpdatedAt: null,
        error: s.pairing_error || data.pairing_error || null,
      });
      startPolling(s.id, 'pairing');
      refreshEvents();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Imeshindikana kuunganisha.');
    } finally {
      setSubmitting(false);
    }
  };

  const switchMethod = (target: 'pairing' | 'qr') => {
    setFormError(null);
    stopPolling();
    setPairing(null);
    autoStartedForRef.current = null;
    navigate(target === 'qr' ? '/pair/qr' : '/pair/code');
  };

  const statusMeta = pairing ? sessionStatusInfo(pairing.status) : null;
  const isConnected = Boolean(pairing && CONNECTED_STATUSES.includes(pairing.status.toLowerCase()));
  const prettyCode = pairing?.pairingCode
    ? pairing.pairingCode.replace(/(.{4})(?=.)/g, '$1-')
    : null;

  const qrEnabled = meta?.feature_qr !== false;
  const codeEnabled = meta?.feature_pairing_code !== false;

  // Clean /pair hub showing both connection methods prominently (QR always immediately accessible!)
  if (mode === 'choose') {
    return (
      <div className="space-y-6">
        <div className="space-y-1">
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--ink)]">
            Chagua njia ya kuunganisha
          </h2>
        </div>

        {account && account.trial_state === 'expired' && (
          <GlassCard className="border-red-500/30 bg-red-500/5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="text-sm font-medium text-red-700 dark:text-red-400">
              Muda umeisha.
            </div>
            <Link
              to="/bundles"
              className="inline-flex items-center justify-center rounded-xl bg-[var(--invert-bg)] px-4 py-2 text-sm font-semibold text-[var(--invert-ink)] whitespace-nowrap"
            >
              Lipia
            </Link>
          </GlassCard>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {codeEnabled && (
            <Link to="/pair/code" className="group block">
              <GlassCard className="xm-glow-card h-full flex flex-col justify-between gap-6 border-t-2 border-t-cyan-500/70">
                <div className="space-y-4">
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-cyan-500/12 text-cyan-600 dark:text-cyan-400 border border-cyan-500/20">
                    <KeyRound className="h-6 w-6" />
                  </div>
                  <div className="space-y-1.5">
                    <h3 className="text-xl font-bold text-[var(--ink)]">Pairing Code</h3>
                  </div>
                </div>
                <div className="flex items-center justify-between pt-4 border-t border-[var(--border)] text-sm font-semibold text-cyan-600 dark:text-cyan-400">
                  <span>Anza</span>
                  <span className="transition-transform group-hover:translate-x-1">→</span>
                </div>
              </GlassCard>
            </Link>
          )}

          {qrEnabled && (
            <Link to="/pair/qr" className="group block">
              <GlassCard className="xm-glow-card h-full flex flex-col justify-between gap-6 border-t-2 border-t-violet-500/70">
                <div className="space-y-4">
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-violet-500/12 text-violet-600 dark:text-violet-400 border border-violet-500/20">
                    <QrCode className="h-6 w-6" />
                  </div>
                  <div className="space-y-1.5">
                    <h3 className="text-xl font-bold text-[var(--ink)]">QR Code</h3>
                  </div>
                </div>
                <div className="flex items-center justify-between pt-4 border-t border-[var(--border)] text-sm font-semibold text-violet-600 dark:text-violet-400">
                  <span>Anza</span>
                  <span className="transition-transform group-hover:translate-x-1">→</span>
                </div>
              </GlassCard>
            </Link>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Clean method switcher (URL-backed) */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--surface-subtle)] p-1 border border-[var(--border)] w-fit">
          {codeEnabled && (
            <button
              type="button"
              onClick={() => switchMethod('pairing')}
              className={`flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-all cursor-pointer whitespace-nowrap ${
                activeMethod === 'pairing'
                  ? 'bg-[var(--surface-solid)] text-[var(--ink)] shadow-sm'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              <KeyRound className="h-4 w-4 text-cyan-500" />
              Pairing Code
            </button>
          )}
          {qrEnabled && (
            <button
              type="button"
              onClick={() => switchMethod('qr')}
              className={`flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-all cursor-pointer whitespace-nowrap ${
                activeMethod === 'qr'
                  ? 'bg-[var(--surface-solid)] text-[var(--ink)] shadow-sm'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              <QrCode className="h-4 w-4 text-violet-500" />
              QR Code
            </button>
          )}
        </div>
      </div>

      {account && account.trial_state === 'expired' && (
        <GlassCard className="border-red-500/30 bg-red-500/5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="text-sm font-medium text-red-700 dark:text-red-400">
            Muda umeisha.
          </div>
          <Link
            to="/bundles"
            className="inline-flex items-center justify-center rounded-xl bg-[var(--invert-bg)] px-4 py-2 text-sm font-semibold text-[var(--invert-ink)] whitespace-nowrap"
          >
            Lipia
          </Link>
        </GlassCard>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left instructions / form card */}
        <GlassCard className="lg:col-span-6 space-y-6 flex flex-col justify-between">
          {activeMethod === 'pairing' ? (
            <form onSubmit={handlePairingSubmit} className="space-y-5">
              <div className="space-y-1">
                <h2 className="text-xl font-bold text-[var(--ink)]">Pairing Code</h2>
              </div>

              <div className="space-y-2">
                <label htmlFor="intl-phone" className="block text-sm font-medium text-[var(--ink)]">
                  Namba
                </label>
                <div className="relative">
                  <div className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 flex items-center justify-center w-6">
                    {detected.country && !detected.country.shared ? (
                      <span className="text-lg leading-none" role="img" aria-label={detected.country.name}>
                        {detected.country.flag}
                      </span>
                    ) : (
                      <Globe className="h-4 w-4 text-[var(--ink-faint)]" />
                    )}
                  </div>
                  <input
                    id="intl-phone"
                    type="tel"
                    inputMode="tel"
                    value={phoneInput}
                    onChange={e => {
                      setPhoneInput(e.target.value);
                      if (formError) setFormError(null);
                    }}
                    placeholder="+255 712 345 678"
                    className="xm-input font-mono pl-11 pr-4 py-3 text-base"
                    autoComplete="tel"
                    required
                  />
                </div>

                {/* Live Automatic Country Detection Feedback */}
                {phoneInput.trim().length > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs px-1">
                    {detected.country ? (
                      <span className="inline-flex items-center gap-1.5 text-[var(--ink)] font-medium">
                        {!detected.country.shared && <span>{detected.country.flag}</span>}
                        <span>{detected.country.name}</span>
                        <span className="font-mono text-[var(--ink-faint)]">+{detected.country.code}</span>
                      </span>
                    ) : detected.ambiguous ? (
                      <span className="text-amber-600 dark:text-amber-400">
                        Weka +code ya nchi
                      </span>
                    ) : (
                      <span className="text-[var(--ink-muted)]"></span>
                    )}

                    {detected.digits && (
                      <span className={`font-mono tabular-nums ${detected.valid ? 'text-emerald-600 dark:text-emerald-400' : 'text-[var(--ink-faint)]'}`}>
                        {detected.display}
                      </span>
                    )}
                  </div>
                )}
              </div>

              {formError && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-500/25 bg-red-500/10 px-4 py-3 text-sm text-red-700 dark:text-red-400"
                >
                  {formError}
                </div>
              )}

              <Button type="submit" variant="accent" size="lg" className="w-full" disabled={submitting}>
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Subiri…
                  </>
                ) : (
                  <>
                    <KeyRound className="h-4 w-4" />
                    Tengeneza Code
                  </>
                )}
              </Button>
            </form>
          ) : (
            <div className="space-y-5">
              <div className="space-y-1">
                <h2 className="text-xl font-bold text-[var(--ink)]">QR Code</h2>
              </div>
{formError && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-500/25 bg-red-500/10 px-4 py-3 text-sm text-red-700 dark:text-red-400"
                >
                  {formError}
                </div>
              )}

              <Button
                variant="secondary"
                size="md"
                className="w-full"
                disabled={qrLoading || isConnected}
                onClick={() => {
                  qrRetriesRef.current = 0;
                  requestQrSession(false);
                }}
              >
                <RefreshCw className={`h-4 w-4 ${qrLoading ? 'animate-spin' : ''}`} />
                {qrLoading ? 'Subiri…' : 'QR mpya'}
              </Button>
            </div>
          )}

          {/* Steps — vertical, numbered */}
          <ol className="relative space-y-0 pt-2">
            {(activeMethod === 'pairing'
              ? ['Fungua WhatsApp', 'Vifaa vilivyounganishwa', 'Unganisha kifaa', 'Weka code']
              : ['Fungua WhatsApp', 'Vifaa vilivyounganishwa', 'Scan QR']
            ).map((step, i, arr) => (
              <li key={step} className="relative flex items-start gap-3 pb-5 last:pb-0">
                {i < arr.length - 1 && (
                  <span aria-hidden className="absolute left-[15px] top-8 bottom-0 w-px bg-gradient-to-b from-cyan-500/50 to-violet-500/20" />
                )}
                <span className="relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-cyan-500 to-violet-600 text-sm font-bold text-white shadow-md shadow-cyan-500/25 ring-4 ring-[var(--surface-solid)]">
                  {i + 1}
                </span>
                <span className="pt-1.5 text-sm font-medium text-[var(--ink)]">{step}</span>
              </li>
            ))}
          </ol>
        </GlassCard>

        {/* Right live stage */}
        <GlassCard className="lg:col-span-6 flex flex-col items-center justify-center text-center min-h-[380px] gap-5">
          {isConnected && pairing ? (
            <div className="space-y-4 max-w-sm animate-modal-in">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30">
                <CheckCircle2 className="h-8 w-8" />
              </div>
              <div>
                <StatusText label="Imeunganishwa" tone="ok" />
                <h2 className="mt-2 text-xl font-bold text-[var(--ink)]">
                  Imeunganishwa ✅
                </h2>
                <p className="mt-1 text-sm text-[var(--ink-muted)] tabular-nums">
                  {pairing.phone ? formatPhone(pairing.phone) : 'Namba yako'}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                <Link
                  to={`/bots/${encodeURIComponent(pairing.id)}`}
                  className="inline-flex items-center justify-center rounded-xl bg-[var(--invert-bg)] px-5 py-2.5 text-sm font-semibold text-[var(--invert-ink)]"
                >
                  Simamia Bot
                </Link>
                <Link
                  to="/"
                  className="inline-flex items-center justify-center rounded-xl border border-[var(--border-strong)] px-4 py-2.5 text-sm font-medium text-[var(--ink)]"
                >
                  Dashibodi
                </Link>
              </div>
            </div>
          ) : activeMethod === 'qr' ? (
            <div className="w-full flex flex-col items-center gap-4">
              {pairing?.qr ? (
                <>
                  <div className="flex items-center justify-between w-full border-b border-[var(--border)] pb-3 text-xs">
                    <span className="font-mono text-[var(--ink-muted)]">
                      QR #{pairing.qrSeq || 1}
                    </span>
                    <StatusText label="Inasubiri ku-scan" tone="warn" />
                  </div>
                  <div className="rounded-3xl bg-white p-4 shadow-xl border border-[var(--border)] animate-modal-in">
                    <img
                      key={`${pairing.id}-${pairing.qrSeq}-${pairing.qrUpdatedAt}`}
                      src={
                        pairing.qr.startsWith('data:') || pairing.qr.startsWith('http')
                          ? pairing.qr
                          : `data:image/png;base64,${pairing.qr}`
                      }
                      alt="QR Code ya kuunganisha WhatsApp"
                      className="h-60 w-60 object-contain"
                    />
                  </div>
                  <div className="flex items-center gap-2 text-xs text-[var(--ink-muted)]">
                    <RefreshCw className="h-3.5 w-3.5 animate-spin text-violet-500" />
                    <span>
                      Scan WhatsApp ({qrAgeSec}s)
                    </span>
                  </div>
                </>
              ) : qrLoading ? (
                <div className="space-y-3 py-10">
                  <Loader2 className="h-10 w-10 mx-auto animate-spin text-violet-500" />
                  <h3 className="text-base font-bold text-[var(--ink)]">Subiri…</h3>
                </div>
              ) : (
                <div className="space-y-3 max-w-xs py-6">
                  <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-violet-500/12 text-violet-600 dark:text-violet-400 border border-violet-500/20">
                    <QrCode className="h-7 w-7" />
                  </div>
                  <h3 className="text-base font-bold text-[var(--ink)]">Hakuna QR</h3>
                  <p className="text-xs text-[var(--ink-muted)]">
                    {pairing?.error || formError || 'QR mpya.'}
                  </p>
                </div>
              )}
            </div>
          ) : !pairing ? (
            <div className="space-y-3 max-w-xs">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-cyan-500/15 via-blue-500/15 to-violet-500/15 text-cyan-600 dark:text-cyan-400 border border-[var(--border)]">
                <Smartphone className="h-7 w-7" />
              </div>
            </div>
          ) : (
            <div className="w-full space-y-5 animate-modal-in">
              <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
                <span className="text-xs font-mono text-[var(--ink-muted)] tabular-nums">
                  {pairing.phone ? formatPhone(pairing.phone) : 'WhatsApp'}
                </span>
                {statusMeta && <StatusText label={statusMeta.label} tone={statusMeta.tone} />}
              </div>

              {prettyCode && (
                <div className="rounded-2xl bg-gradient-to-br from-[#0b0d14] via-[#111524] to-[#121024] text-white p-7 space-y-4 border border-white/10 shadow-xl">
                  <div className="text-xs text-cyan-300 font-medium">Pairing Code</div>
                  <div className="font-mono text-3xl sm:text-4xl font-bold tracking-[0.18em] tabular-nums break-all">
                    {prettyCode}
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={async () => {
                      const ok = await copyToClipboard(pairing.pairingCode || '');
                      toast(ok ? 'Pairing code imenakiliwa.' : 'Imeshindikana kunakili.');
                    }}
                    className="!border-white/25 !text-white hover:!bg-white/10"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    Nakili code
                  </Button>
                </div>
              )}

              {pairing.error && (
                <div className="rounded-xl border border-red-500/25 bg-red-500/10 px-4 py-3 text-sm text-red-700 dark:text-red-400 text-left">
                  {pairing.error}
                </div>
              )}

              <div className="flex items-center justify-center gap-2 text-xs text-[var(--ink-muted)]">
                {statusMeta?.tone === 'warn' && <RefreshCw className="h-3.5 w-3.5 animate-spin text-cyan-500" />}
                <span>
                  {statusMeta?.tone === 'warn'
                    ? 'Inasubiri uthibitisho kwenye WhatsApp…'
                    : 'Jaribu tena kutengeneza code mpya.'}
                </span>
              </div>
            </div>
          )}
        </GlassCard>
      </div>
    </div>
  );
}
