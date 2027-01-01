import React, { useState } from 'react';
import {
  Bell,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { Button, GlassCard, PageHeader, StatusText } from '../components/ui/Glass';
import {
  apiRequest,
  copyToClipboard,
  formatDateTime,
  formatPhone,
  normalizePhoneClient,
} from '../lib/api';
import type { Account, NotificationPreferences } from '../types';

const PREF_ITEMS: Array<{
  key: keyof NotificationPreferences;
  title: string;
  description: string;
}> = [
  {
    key: 'bot_events',
    title: 'Matukio ya Bot',
    description: 'Taarifa bot inapounganishwa, inapokata mawasiliano au muda wa majaribio unapoanza.',
  },
  {
    key: 'payment_alerts',
    title: 'Arifa za Malipo',
    description: 'Uthibitisho wa malipo, risiti mpya au muamala ulioshindikana.',
  },
  {
    key: 'expiry_reminders',
    title: 'Vikumbusho vya Kifurushi',
    description: 'Ukumbusho kabla muda wa kifurushi chako haujaisha.',
  },
  {
    key: 'referral_alerts',
    title: 'Zawadi za Rufaa',
    description: 'Taarifa rafiki yako anapolipia na unapopokea siku za bure.',
  },
];

export function AccountPage() {
  const {
    account,
    recoveryCode,
    preferences,
    savePreferences,
    setRecoveredAccount,
    toast,
  } = useApp();

  const [showCode, setShowCode] = useState(false);
  const [inputCode, setInputCode] = useState('');
  const [inputPhone, setInputPhone] = useState('');
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<{ text: string; tone: 'ok' | 'err' } | null>(null);

  const trialStatus = (() => {
    switch (account?.trial_state) {
      case 'paid':
        return { label: 'Kifurushi Hai', tone: 'ok' as const };
      case 'trial':
        return { label: 'Majaribio Hai', tone: 'cyan' as const };
      case 'expired':
        return { label: 'Muda Umeisha', tone: 'err' as const };
      default:
        return { label: 'Haijaanza', tone: 'violet' as const };
    }
  })();

  const handleRecover = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    const cleanCode = inputCode.trim();
    const cleanPhone = inputPhone.trim();

    if (!cleanCode && !cleanPhone) {
      setMsg({
        text: 'Weka code ya kurejesha akaunti au namba ya simu uliyounganisha.',
        tone: 'err',
      });
      return;
    }

    let payloadCode = cleanCode;
    if (!payloadCode && cleanPhone) {
      const normalized = normalizePhoneClient(cleanPhone);
      if (!normalized) {
        setMsg({ text: 'Namba hiyo si sahihi. Hakikisha umeweka code ya nchi.', tone: 'err' });
        return;
      }
      payloadCode = normalized;
    }

    setLoading(true);
    try {
      const data = await apiRequest<{ account: Account }>('/api/account/recover', {
        method: 'POST',
        body: { code: payloadCode, recoveryCode: cleanCode || undefined, phone: cleanPhone || undefined },
      });
      if (!data.account?.id) throw new Error('Akaunti haikupatikana.');
      await setRecoveredAccount(data.account, cleanCode || undefined);
      setInputCode('');
      setInputPhone('');
      setMsg({ text: 'Karibu tena! Akaunti yako imerudishwa kikamilifu.', tone: 'ok' });
      toast('Akaunti imerudishwa.');
    } catch (err) {
      setMsg({
        text: err instanceof Error ? err.message : 'Akaunti haikupatikana.',
        tone: 'err',
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Akaunti & Usalama"
        description="Simamia usalama wa akaunti yako, kurejesha ufikiaji kwenye kifaa kipya, na mapendeleo yako ya arifa."
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Account Overview & Hidden Recovery Key */}
        <GlassCard className="lg:col-span-6 space-y-5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-[var(--ink)]">Hali ya Akaunti</h2>
                <p className="text-xs text-[var(--ink-muted)]">Muhtasari wa ulinzi na kifurushi</p>
              </div>
            </div>
            <StatusText label={trialStatus.label} tone={trialStatus.tone} />
          </div>

          <dl className="divide-y divide-[var(--border)] text-sm">
            <div className="py-3 flex items-center justify-between gap-4">
              <dt className="text-[var(--ink-muted)]">Namba iliyohifadhiwa</dt>
              <dd className="font-mono tabular-nums text-[var(--ink)]">
                {account?.paid_number ? formatPhone(account.paid_number) : 'Haijawekwa bado'}
              </dd>
            </div>
            <div className="py-3 flex items-center justify-between gap-4">
              <dt className="text-[var(--ink-muted)]">Nafasi za namba</dt>
              <dd className="font-mono tabular-nums font-semibold text-[var(--ink)]">
                {account?.allowed_numbers ?? 1}
              </dd>
            </div>
            <div className="py-3 flex items-center justify-between gap-4">
              <dt className="text-[var(--ink-muted)]">Muda wa majaribio</dt>
              <dd className="font-mono tabular-nums text-xs text-[var(--ink)]">
                {account?.trial_ends_at
                  ? formatDateTime(account.trial_ends_at)
                  : 'Haujaanza bado'}
              </dd>
            </div>
            <div className="py-3 flex items-center justify-between gap-4">
              <dt className="text-[var(--ink-muted)]">Mwisho wa kifurushi</dt>
              <dd className="font-mono tabular-nums text-xs text-[var(--ink)]">
                {account?.paid_until ? formatDateTime(account.paid_until) : 'Bado hujalipia'}
              </dd>
            </div>
          </dl>

          {/* Deliberately hidden Recovery Code */}
          <div className="pt-4 border-t border-[var(--border)] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--ink)]">
                <KeyRound className="h-3.5 w-3.5 text-violet-600 dark:text-violet-400" />
                Ufunguo wa Kurejesha Akaunti
              </div>
              {recoveryCode && (
                <button
                  type="button"
                  onClick={() => setShowCode(v => !v)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-cyan-600 dark:text-cyan-400 hover:opacity-80 cursor-pointer"
                >
                  {showCode ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  {showCode ? 'Ficha' : 'Onyesha'}
                </button>
              )}
            </div>

            {recoveryCode ? (
              showCode ? (
                <>
                  <div className="flex items-center justify-between gap-3 rounded-xl bg-[var(--surface-subtle)] border border-violet-500/25 px-4 py-3">
                    <span className="font-mono text-base font-bold tracking-wider text-[var(--ink)] select-all">
                      {recoveryCode}
                    </span>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={async () => {
                        const ok = await copyToClipboard(recoveryCode);
                        toast(ok ? 'Code imenakiliwa.' : 'Imeshindikana kunakili.');
                      }}
                    >
                      <Copy className="h-3.5 w-3.5" />
                      Nakili
                    </Button>
                  </div>
                  <p className="text-xs text-[var(--ink-muted)] flex items-start gap-2">
                    <ShieldAlert className="h-3.5 w-3.5 mt-0.5 shrink-0 text-amber-500" />
                    <span>
                      Ihifadhi mahali salama na usimpe mtu yeyote code hii.
                    </span>
                  </p>
                </>
              ) : (
                <div className="rounded-xl bg-[var(--surface-subtle)] border border-[var(--border)] px-4 py-3.5 flex items-center justify-between gap-3">
                  <span className="font-mono text-sm tracking-[0.25em] text-[var(--ink-muted)]">
                    ••••-••••-••••
                  </span>
                  <Button variant="secondary" size="sm" onClick={() => setShowCode(true)}>
                    <Eye className="h-3.5 w-3.5" />
                    Onyesha Code
                  </Button>
                </div>
              )
            ) : (
              <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
                Kwa sababu za kiusalama, code yako ya kurejesha haiwezi kuonyeshwa tena kwenye kifaa hiki.
                Ukihamia kifaa kipya, tumia code uliyohifadhi au namba ya simu uliyolipa.
              </p>
            )}
          </div>
        </GlassCard>

        {/* Recover Account Form */}
        <GlassCard className="lg:col-span-6 space-y-5">
          <div>
            <h2 className="text-lg font-bold text-[var(--ink)]">Rudisha akaunti kwenye kifaa kipya</h2>
            <p className="text-sm text-[var(--ink-muted)] mt-1">
              Weka code yako ya kurejesha au namba ya WhatsApp / malipo ili kurudisha kifurushi na bot zako.
            </p>
          </div>

          <form onSubmit={handleRecover} className="space-y-4">
            <div>
              <label htmlFor="recover-code" className="block text-sm font-medium mb-1.5">
                Code ya kurejesha
              </label>
              <input
                id="recover-code"
                type="text"
                value={inputCode}
                onChange={e => setInputCode(e.target.value)}
                placeholder="Mfano: ABCD-EF12-3456"
                className="xm-input font-mono uppercase"
              />
            </div>

            <div className="flex items-center gap-3 text-xs text-[var(--ink-faint)]">
              <span className="h-px flex-1 bg-[var(--border)]" />
              <span>au</span>
              <span className="h-px flex-1 bg-[var(--border)]" />
            </div>

            <div>
              <label htmlFor="recover-phone" className="block text-sm font-medium mb-1.5">
                Namba ya WhatsApp / malipo
              </label>
              <input
                id="recover-phone"
                type="tel"
                inputMode="tel"
                value={inputPhone}
                onChange={e => setInputPhone(e.target.value)}
                placeholder="Mfano: 0712 345 678"
                className="xm-input font-mono"
              />
            </div>

            {msg && (
              <div
                role="status"
                className={`rounded-xl px-4 py-3 text-sm ${
                  msg.tone === 'err'
                    ? 'border border-red-600/20 bg-red-600/10 text-red-700 dark:text-red-400'
                    : 'border border-emerald-600/20 bg-emerald-600/10 text-emerald-700 dark:text-emerald-400'
                }`}
              >
                {msg.text}
              </div>
            )}

            <Button type="submit" size="lg" className="w-full" disabled={loading}>
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Inatafuta akaunti…
                </>
              ) : (
                <>
                  <UserCheck className="h-4 w-4" />
                  Rudisha akaunti
                </>
              )}
            </Button>
          </form>
        </GlassCard>
      </div>

      {/* Notification Preferences */}
      <GlassCard className="space-y-5">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-500/12 text-cyan-600 dark:text-cyan-400 border border-cyan-500/20">
            <Bell className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-[var(--ink)]">Mapendeleo ya Arifa</h2>
            <p className="text-xs text-[var(--ink-muted)]">
              Chagua aina za taarifa unazotaka kuzipokea kwenye Kituo cha Arifa.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {PREF_ITEMS.map(item => {
            const enabled = Boolean(preferences[item.key]);
            return (
              <div
                key={item.key}
                className="flex items-start justify-between gap-4 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)]/60 p-4"
              >
                <div className="min-w-0 space-y-1">
                  <div className="text-sm font-semibold text-[var(--ink)]">{item.title}</div>
                  <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
                    {item.description}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={enabled}
                  aria-label={item.title}
                  onClick={() => savePreferences({ [item.key]: !enabled })}
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                    enabled
                      ? 'bg-cyan-600 border-cyan-500'
                      : 'bg-zinc-300 dark:bg-zinc-700 border-[var(--border-strong)]'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${
                      enabled ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
            );
          })}
        </div>
      </GlassCard>
    </div>
  );
}
