import { useEffect, useRef, useState } from 'react';
import { Check, Loader2, Lock, Phone, X } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { Button } from '../ui/Glass';
import type { MirrorPack, MirrorUnlocks } from './types';

const fmtTzs = (n: number) => `TZS ${n.toLocaleString('en-US')}`;
const fmtExpiry = (iso: string | null) => iso
  ? new Date(iso).toLocaleDateString('sw-TZ', { day: 'numeric', month: 'short' })
  : '';

// Click a locked item -> this pack sheet. Pay by USSD prompt (gateway name
// never shown); poll until paid, then the unlock opens (7 days, or
// forever for the send-messages pack).
export function UnlockModal({ number, token, packs, initialPackId, onClose, onUnlocked }: {
  number: string;
  token: string;
  packs: MirrorPack[];
  initialPackId: string;
  onClose: () => void;
  onUnlocked: (unlocks: MirrorUnlocks) => void;
}) {
  const [packId, setPackId] = useState(initialPackId);
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => { alive.current = false; window.removeEventListener('keydown', onKey); };
  }, [onClose]);

  const pack = packs.find(p => p.id === packId) || packs[0];

  const pay = async () => {
    if (!pack || busy || waiting) return;
    setError('');
    setBusy(true);
    try {
      const data = await apiRequest<{ payment: { id: string }; message: string }>(
        `/api/wa-mirror/${number}/pay`,
        { method: 'POST', adminToken: token, body: { pack_id: pack.id, phone } });
      setWaiting(true);
      const paymentId = data.payment.id;
      for (let i = 0; i < 40 && alive.current; i += 1) {
        await new Promise(r => setTimeout(r, 3000));
        const st = await apiRequest<{ payment: { status: string }; unlocks: MirrorUnlocks }>(
          `/api/wa-mirror/${number}/pay/${paymentId}`, { adminToken: token }).catch(() => null);
        if (!alive.current) return;
        if (st?.payment.status === 'paid') {
          setDone(true);
          setWaiting(false);
          onUnlocked(st.unlocks);
          setTimeout(() => { if (alive.current) onClose(); }, 1200);
          return;
        }
        if (st?.payment.status === 'failed') {
          setWaiting(false);
          setError('Malipo yameshindikana. Jaribu tena.');
          return;
        }
      }
      if (alive.current) {
        setWaiting(false);
        setError('Bado hatujapata uthibitisho. Kama umelipa, subiri kidogo kisha fungua tena.');
      }
    } catch (err) {
      if (alive.current) setError(err instanceof Error ? err.message : 'Imeshindikana. Jaribu tena.');
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog" aria-modal="true" aria-label="Fungua Xmirror"
      onClick={onClose}
    >
      <div
        className="animate-modal-in xm-glass-elevated max-h-[92vh] w-full max-w-md overflow-y-auto rounded-t-3xl p-5 sm:rounded-3xl sm:p-6"
        onClick={e => e.stopPropagation()}
      >
        <div className="mb-1 flex items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-bold tracking-tight text-[var(--ink)]">
              <Lock className="h-5 w-5 text-cyan-600 dark:text-cyan-400" /> Fungua Xmirror
            </h2>
            <p className="mt-0.5 text-xs text-[var(--ink-muted)]">Vifurushi vya kuona ni siku 7. Kutuma messages ni milele.</p>
          </div>
          <button
            type="button" onClick={onClose} aria-label="Funga"
            className="rounded-xl border border-[var(--border-strong)] p-1.5 text-[var(--ink-muted)] hover:text-[var(--ink)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-2">
          {packs.map(p => {
            const selected = p.id === packId;
            return (
              <button
                key={p.id} type="button" onClick={() => setPackId(p.id)}
                aria-pressed={selected}
                className={`flex w-full items-center gap-3 rounded-2xl border px-4 py-3 text-left transition-all ${
                  selected
                    ? 'border-cyan-500/60 bg-cyan-500/10 shadow-sm'
                    : 'border-[var(--border)] bg-[var(--surface-subtle)]/60 hover:border-[var(--border-strong)]'
                }`}
              >
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2 text-sm font-bold text-[var(--ink)]">
                    {p.label}
                    {p.unlocked && (
                      <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
                        {p.forever ? 'Wazi milele' : `Wazi hadi ${fmtExpiry(p.expires_at)}`}
                      </span>
                    )}
                  </span>
                  <span className="mt-0.5 block truncate text-xs text-[var(--ink-muted)]">{p.blurb}</span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="block font-mono text-sm font-extrabold tabular-nums text-[var(--ink)]">{fmtTzs(p.price_tzs)}</span>
                  <span className="block text-[10px] text-[var(--ink-faint)]">{p.forever ? 'milele' : `siku ${p.days}`}</span>
                </span>
                {selected && <Check className="h-4 w-4 shrink-0 text-cyan-600 dark:text-cyan-400" />}
              </button>
            );
          })}
        </div>

        {done ? (
          <p className="mt-5 flex items-center justify-center gap-2 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm font-semibold text-emerald-700 dark:text-emerald-400">
            <Check className="h-5 w-5" /> {pack?.forever ? 'Imefunguka milele!' : 'Imefunguka kwa siku 7!'}
          </p>
        ) : (
          <>
            <label className="mt-5 block">
              <span className="mb-1.5 block text-xs font-semibold text-[var(--ink-muted)]">Namba ya kulipia (Tanzania)</span>
              <span className="relative block">
                <Phone className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--ink-faint)]" />
                <input
                  value={phone} onChange={e => setPhone(e.target.value)}
                  inputMode="tel" autoComplete="tel" placeholder="0712 345 678"
                  aria-label="Namba ya kulipia"
                  className="xm-input pl-9 font-mono tabular-nums"
                />
              </span>
            </label>
            {error && (
              <p role="alert" className="mt-3 rounded-xl border border-red-500/25 bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-400">
                {error}
              </p>
            )}
            {waiting && (
              <p className="mt-3 flex items-center gap-2 text-xs font-medium text-cyan-700 dark:text-cyan-400">
                <Loader2 className="h-4 w-4 animate-spin" />
                Ombi limetumwa. Angalia simu yako, thibitisha kwa PIN…
              </p>
            )}
            <Button
              variant="accent" size="lg" className="mt-4 w-full"
              onClick={pay} disabled={busy || waiting || !phone.trim()}
            >
              {busy || waiting
                ? <><Loader2 className="h-4 w-4 animate-spin" /> Inasubiri malipo…</>
                : <>Lipa {pack ? fmtTzs(pack.price_tzs) : ''} · {pack?.forever ? 'milele' : 'siku 7'}</>}
            </Button>
            <p className="mt-3 text-center text-[11px] text-[var(--ink-faint)]">
              Utapata ombi la malipo kwenye simu yako. Thibitisha kwa PIN.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
