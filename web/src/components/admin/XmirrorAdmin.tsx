import { useCallback, useEffect, useMemo, useState } from 'react';
import { Crown, Eye, RefreshCw, Search } from 'lucide-react';
import { Button, GlassCard, StatusText } from '../ui/Glass';
import { apiRequest, formatDateTime, formatPhone } from '../../lib/api';
import type { Bundle } from '../../types';
import type { MirrorFeature, MirrorPack, MirrorUnlocks } from '../mirror/types';

interface AdminMirrorSession {
  id: string;
  number: string | null;
  status: string;
  live_status?: string;
  mirror_enabled: boolean;
  free: boolean;
  account: { id: string; paid_until?: string | null; extra_numbers?: number; trial_state?: string } | null;
  unlocks: MirrorUnlocks;
}
interface Payload { sessions: AdminMirrorSession[]; features: MirrorFeature[]; packs: MirrorPack[]; bundles: Bundle[] }

const FEATURE_LABEL: Record<MirrorFeature, string> = {
  numbers: 'Namba kamili', video: 'Video', audio: 'Sauti', sticker: 'Sticker',
  image: 'Picha', document: 'Document', groups: 'Groups', calls: 'Call logs', send: 'Tuma messages (milele)',
};

// Admin: manually set a user's deployment pack and pick Xmirror accesses
// per session/number. Owner (super admin) session is free everything.
export function XmirrorAdmin({ adminToken, toast }: {
  adminToken: string;
  toast: (msg: string, kind?: 'default' | 'error') => void;
}) {
  const [data, setData] = useState<Payload | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState<MirrorFeature[]>([]);
  const [days, setDays] = useState('7');
  const [bundleId, setBundleId] = useState('');
  const [packDays, setPackDays] = useState('');
  const [extra, setExtra] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await apiRequest<Payload>('/api/admin/xmirror', { adminToken });
      setData(res);
      setSelectedId(prev => prev && res.sessions.some(s => s.id === prev) ? prev : res.sessions[0]?.id || null);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Imeshindikana kupakia Xmirror.', 'error');
    }
  }, [adminToken, toast]);

  useEffect(() => { load(); }, [load]);

  const selected = data?.sessions.find(s => s.id === selectedId) || null;
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.sessions || []).filter(s => !q || JSON.stringify(s).toLowerCase().includes(q));
  }, [data, search]);

  useEffect(() => {
    if (!selected) return;
    setPicked((data?.features || []).filter(f => selected.unlocks.features[f]?.unlocked && !selected.free));
    setExtra(String(selected.account?.extra_numbers ?? 0));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try { await fn(); toast(ok); await load(); }
    catch (err) { toast(err instanceof Error ? err.message : 'Imeshindikana.', 'error'); }
    finally { setBusy(false); }
  };

  const applyAccess = (mode: 'grant' | 'set' | 'revoke') => {
    if (!selected) return;
    run(() => apiRequest('/api/admin/xmirror', {
      method: 'POST', adminToken,
      body: { session_id: selected.id, features: picked, days: Number(days), mode },
    }), mode === 'revoke' ? 'Access imefungwa.' : 'Access imefunguliwa.');
  };

  const applyPack = (pack: MirrorPack) => {
    if (!selected) return;
    run(() => apiRequest('/api/admin/xmirror', {
      method: 'POST', adminToken,
      body: { session_id: selected.id, pack_id: pack.id, days: pack.forever ? undefined : (Number(days) || pack.days || 7), mode: 'grant' },
    }), `Pack ${pack.label} imewashwa.`);
  };

  const applyDeployment = () => {
    if (!selected) return;
    run(() => apiRequest('/api/admin/session-pack', {
      method: 'POST', adminToken,
      body: {
        session_id: selected.id,
        bundle_id: bundleId || undefined,
        days: packDays ? Number(packDays) : undefined,
        extra_numbers: extra ? Number(extra) : undefined,
      },
    }), 'Pack ya deployment imesasishwa.');
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <GlassCard className="lg:col-span-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-base font-bold"><Eye className="h-4 w-4" /> Xmirror sessions</h2>
          <Button variant="ghost" size="sm" onClick={load}><RefreshCw className="h-3.5 w-3.5" /></Button>
        </div>
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--ink-faint)]" />
          <input type="search" value={search} onChange={e => setSearch(e.target.value)}
            placeholder="Tafuta namba au session…" className="xm-input pl-9 py-2 text-sm" />
        </div>
        <div className="space-y-2">
          {filtered.map(s => (
            <button key={s.id} type="button" onClick={() => setSelectedId(s.id)}
              className={`w-full rounded-2xl border p-3 text-left transition-colors ${s.id === selectedId
                ? 'border-[var(--ink)] bg-[var(--surface-subtle)]'
                : 'border-[var(--border)] hover:bg-[var(--surface-subtle)]/60'}`}>
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-sm font-bold tabular-nums">{s.number ? formatPhone(s.number) : '—'}</span>
                {s.free
                  ? <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-bold text-amber-600 dark:text-amber-400"><Crown className="h-3 w-3" /> Owner · Bure</span>
                  : <StatusText label={s.mirror_enabled ? 'Mirror ON' : 'Mirror OFF'} tone={s.mirror_enabled ? 'ok' : 'muted'} />}
              </div>
              <div className="mt-1 truncate font-mono text-[11px] text-[var(--ink-faint)]">{s.id}</div>
              <div className="mt-1 text-[11px] text-[var(--ink-muted)]">
                {s.free ? 'Kila kitu wazi milele'
                  : `${Object.values(s.unlocks.features).filter(f => f.unlocked).length}/9 access wazi`}
                {s.account?.paid_until ? ` · pack mpaka ${formatDateTime(s.account.paid_until)}` : ''}
              </div>
            </button>
          ))}
          {filtered.length === 0 && <p className="py-6 text-center text-xs text-[var(--ink-muted)]">Hakuna sessions.</p>}
        </div>
      </GlassCard>

      <div className="lg:col-span-7 space-y-6">
        {!selected && <GlassCard><p className="text-sm text-[var(--ink-muted)]">Chagua session.</p></GlassCard>}
        {selected && (
          <>
            <GlassCard className="space-y-4">
              <h2 className="text-base font-bold">Pack ya deployment</h2>
              <p className="font-mono text-xs tabular-nums text-[var(--ink-muted)]">
                {selected.number ? formatPhone(selected.number) : selected.id}
                {selected.account?.paid_until ? ` · mpaka ${formatDateTime(selected.account.paid_until)}` : ' · haina pack'}
                {` · extra numbers ${selected.account?.extra_numbers ?? 0}`}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="block text-xs font-semibold text-[var(--ink-muted)]">Kifurushi
                  <select value={bundleId} onChange={e => setBundleId(e.target.value)} className="xm-input mt-1.5">
                    <option value="">— chagua —</option>
                    {(data?.bundles || []).map(b => (
                      <option key={b.id} value={b.id}>{b.label || b.name || b.id} · siku {b.days}</option>
                    ))}
                  </select>
                </label>
                <label className="block text-xs font-semibold text-[var(--ink-muted)]">Au siku (manual)
                  <input type="number" min={0} max={3650} value={packDays} onChange={e => setPackDays(e.target.value)}
                    placeholder="7" className="xm-input mt-1.5 font-mono" />
                </label>
                <label className="block text-xs font-semibold text-[var(--ink-muted)]">Extra numbers
                  <input type="number" min={0} max={100} value={extra} onChange={e => setExtra(e.target.value)}
                    className="xm-input mt-1.5 font-mono" />
                </label>
              </div>
              <Button variant="accent" disabled={busy || selected.free} onClick={applyDeployment}>
                {selected.free ? 'Owner — unlimited' : 'Sasisha pack'}
              </Button>
            </GlassCard>

            <GlassCard className="space-y-4">
              <h2 className="text-base font-bold">Xmirror access</h2>
              {selected.free ? (
                <p className="rounded-xl border border-amber-500/25 bg-amber-500/10 px-4 py-3 text-sm text-amber-700 dark:text-amber-400">
                  👑 Namba ya owner — kila kitu ni bure milele, hakuna kulipia.
                </p>
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {(data?.features || []).map(f => {
                      const st = selected.unlocks.features[f];
                      const on = picked.includes(f);
                      return (
                        <label key={f} className={`flex cursor-pointer items-center gap-3 rounded-2xl border p-3 ${on ? 'border-cyan-500/50 bg-cyan-500/8' : 'border-[var(--border)]'}`}>
                          <input type="checkbox" checked={on} className="h-4 w-4 accent-cyan-600"
                            onChange={e => setPicked(prev => e.target.checked ? [...prev, f] : prev.filter(x => x !== f))} />
                          <span className="min-w-0">
                            <span className="block text-sm font-semibold">{FEATURE_LABEL[f]}</span>
                            <span className="block text-[11px] text-[var(--ink-muted)]">
                              {st?.unlocked ? (st.forever ? 'Wazi milele' : `Wazi mpaka ${formatDateTime(st.expires_at)}`) : 'Imefungwa'}
                            </span>
                          </span>
                        </label>
                      );
                    })}
                  </div>
                  <div className="flex flex-wrap items-end gap-2">
                    <label className="block text-xs font-semibold text-[var(--ink-muted)]">Siku
                      <input type="number" min={1} max={3650} value={days} onChange={e => setDays(e.target.value)}
                        className="xm-input mt-1.5 w-24 font-mono" />
                    </label>
                    <Button variant="accent" disabled={busy || !picked.length} onClick={() => applyAccess('grant')}>Fungua (+siku)</Button>
                    <Button variant="secondary" disabled={busy || !picked.length} onClick={() => applyAccess('set')}>Weka exact</Button>
                    <Button variant="danger" disabled={busy || !picked.length} onClick={() => applyAccess('revoke')}>Funga</Button>
                  </div>
                  <div className="border-t border-[var(--border)] pt-3">
                    <p className="mb-2 text-xs font-semibold text-[var(--ink-muted)]">Au washa pack nzima:</p>
                    <div className="flex flex-wrap gap-2">
                      {(data?.packs || []).map(pack => (
                        <Button key={pack.id} variant="secondary" size="sm" disabled={busy} onClick={() => applyPack(pack)}>
                          {pack.label}
                        </Button>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </GlassCard>
          </>
        )}
      </div>
    </div>
  );
}
