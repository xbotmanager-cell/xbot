import { useState } from 'react';
import {
  Award,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Gift,
  Link2,
  RefreshCw,
  Share2,
  Sparkles,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { Button, EmptyState, GlassCard, StatusText } from '../components/ui/Glass';
import { copyToClipboard, formatDateShort } from '../lib/api';

const JOURNEY_STEPS = [
  { step: 1, title: 'Alika rafiki', desc: 'Tuma link yako binafsi ya mwaliko.', icon: Link2, tone: 'text-cyan-500 bg-cyan-500/12 border-cyan-500/20' },
  { step: 2, title: 'Anajiunga', desc: 'Rafiki anafungua XBOT kupitia link yako.', icon: UserPlus, tone: 'text-blue-500 bg-blue-500/12 border-blue-500/20' },
  { step: 3, title: 'Analipia kifurushi', desc: 'Uthibitisho wa malipo ya kwanza.', icon: Wallet, tone: 'text-violet-500 bg-violet-500/12 border-violet-500/20' },
  { step: 4, title: 'Unapata zawadi', desc: 'Siku za bure zinaongezwa moja kwa moja.', icon: Gift, tone: 'text-emerald-500 bg-emerald-500/12 border-emerald-500/20' },
];

const MILESTONES = [5, 10, 25];

export function ReferralPage() {
  const { account, referral, meta, refreshReferral, toast } = useApp();
  const [copied, setCopied] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const code = referral?.code || account?.referral_code || '';
  const link = code ? `${window.location.origin}/?ref=${encodeURIComponent(code)}` : '';
  const rewardDays = referral?.reward_days ?? meta?.referral_reward_days ?? 7;
  const campaignEnabled = referral?.campaign_enabled !== false && meta?.referral_enabled !== false;
  const maxRewards = referral?.max_rewards ?? meta?.referral_max_rewards ?? 0;

  const invited = referral?.invited ?? 0;
  const rewarded = referral?.rewarded ?? 0;
  const pending = referral?.pending ?? Math.max(0, invited - rewarded);
  const earnedDays = referral?.earned_days ?? rewarded * rewardDays;
  const history = referral?.referrals || [];

  const nextMilestone = MILESTONES.find(m => rewarded < m) || MILESTONES[MILESTONES.length - 1];
  const progressPct = Math.min(100, Math.round((rewarded / nextMilestone) * 100));

  const shareText = `Jiunge na ${meta?.bot_name || 'XBOT'} — unganisha bot yako ya WhatsApp kwa urahisi: ${link}`;
  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(shareText)}`;

  const handleCopy = async () => {
    if (!link) return;
    const ok = await copyToClipboard(link);
    if (ok) {
      setCopied(true);
      toast('Link ya mwaliko imenakiliwa.');
      window.setTimeout(() => setCopied(false), 2200);
    } else {
      toast('Imeshindikana kunakili.', 'error');
    }
  };

  const handleShare = async () => {
    if (!link) return;
    if (navigator.share) {
      try {
        await navigator.share({
          title: meta?.bot_name || 'XBOT',
          text: `Jiunge na ${meta?.bot_name || 'XBOT'} — unganisha bot yako ya WhatsApp kwa sekunde chache.`,
          url: link,
        });
        return;
      } catch {
        // user cancelled
      }
    }
    handleCopy();
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    await refreshReferral();
    setRefreshing(false);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--ink)]">
              Kituo cha Rufaa
            </h2>
            <StatusText
              label={campaignEnabled ? 'Kampeni Hai' : 'Imesimamishwa'}
              tone={campaignEnabled ? 'ok' : 'warn'}
            />
          </div>
          <p className="text-sm text-[var(--ink-muted)] max-w-2xl">
            {referral?.note ||
              `Kila rafiki anayejiunga kwa link yako na kulipia kifurushi, unapokea siku ${rewardDays} za bure moja kwa moja.`}
            {maxRewards > 0 ? ` (Kikomo cha zawadi: ${maxRewards})` : ''}
          </p>
        </div>

        <Button variant="secondary" size="sm" onClick={handleRefresh} disabled={refreshing}>
          <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
          Sasisha
        </Button>
      </div>

      {/* 4 Overview KPI Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <GlassCard className="xm-glow-card border-t-2 border-t-cyan-500/70">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--ink-muted)]">Jumla ya Mialiko</span>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-cyan-500/12 text-cyan-600 dark:text-cyan-400">
              <UserPlus className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-3 text-3xl font-extrabold font-mono tabular-nums text-[var(--ink)]">
            {invited}
          </div>
          <div className="mt-1 text-xs text-[var(--ink-muted)]">Marafiki waliojiunga</div>
        </GlassCard>

        <GlassCard className="xm-glow-card border-t-2 border-t-amber-500/70">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--ink-muted)]">Zinazosubiri</span>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500/12 text-amber-600 dark:text-amber-400">
              <Clock className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-3 text-3xl font-extrabold font-mono tabular-nums text-[var(--ink)]">
            {pending}
          </div>
          <div className="mt-1 text-xs text-[var(--ink-muted)]">Bado hawajalipia kifurushi</div>
        </GlassCard>

        <GlassCard className="xm-glow-card border-t-2 border-t-violet-500/70">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--ink-muted)]">Zilizofanikiwa</span>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-500/12 text-violet-600 dark:text-violet-400">
              <Award className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-3 text-3xl font-extrabold font-mono tabular-nums text-[var(--ink)]">
            {rewarded}
          </div>
          <div className="mt-1 text-xs text-[var(--ink-muted)]">Zimethibitishwa na kutuzwa</div>
        </GlassCard>

        <GlassCard className="xm-glow-card border-t-2 border-t-emerald-500/70">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--ink-muted)]">Siku za Bure</span>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
              <Gift className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-3 text-3xl font-extrabold font-mono tabular-nums text-[var(--ink)]">
            {earnedDays}
            <span className="ml-1 text-sm font-semibold text-[var(--ink-muted)]">siku</span>
          </div>
          <div className="mt-1 text-xs text-[var(--ink-muted)]">+{rewardDays} siku kwa rafiki</div>
        </GlassCard>
      </section>

      {/* Personal Referral Link Card */}
      <GlassCard className="relative overflow-hidden border-violet-500/25 space-y-5">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-20 -right-20 h-56 w-56 rounded-full bg-gradient-to-br from-cyan-500/15 via-blue-500/10 to-violet-500/20 blur-3xl"
        />

        <div className="relative flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h3 className="text-lg font-bold text-[var(--ink)]">Link yako binafsi ya mwaliko</h3>
            <p className="text-xs text-[var(--ink-muted)] mt-0.5">
              Nakili au shiriki link hii kwa marafiki zako ili kupokea siku za bure.
            </p>
          </div>
          {code && (
            <div className="inline-flex items-center gap-2 rounded-xl bg-[var(--surface-subtle)] border border-[var(--border)] px-3 py-1.5 text-xs">
              <span className="text-[var(--ink-muted)]">Code:</span>
              <span className="font-mono font-bold text-[var(--ink)] tracking-wider">{code}</span>
            </div>
          )}
        </div>

        <div className="relative flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            readOnly
            value={link || 'Inaandaa link yako…'}
            aria-label="Link ya mwaliko"
            className="xm-input font-mono text-sm flex-1"
          />
          <div className="flex items-center gap-2 shrink-0">
            <Button variant="secondary" disabled={!link} onClick={handleCopy}>
              {copied ? (
                <>
                  <Check className="h-4 w-4 text-emerald-500" />
                  Imenakiliwa
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4" />
                  Nakili Link
                </>
              )}
            </Button>
            <Button variant="accent" disabled={!link} onClick={handleShare}>
              <Share2 className="h-4 w-4" />
              Shiriki
            </Button>
          </div>
        </div>

        {link && (
          <div className="relative pt-3 border-t border-[var(--border)] flex flex-wrap items-center justify-between gap-3 text-xs">
            <span className="text-[var(--ink-muted)]">
              Zawadi zinalipwa mara moja rafiki anapolipia kifurushi chake cha kwanza.
            </span>
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noreferrer"
              className="font-semibold text-emerald-600 dark:text-emerald-400 hover:underline underline-offset-4"
            >
              Shiriki moja kwa moja WhatsApp →
            </a>
          </div>
        )}
      </GlassCard>

      {/* Referral Journey + Milestone Progress */}
      <GlassCard className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-violet-500" />
            <h3 className="text-lg font-bold text-[var(--ink)]">Jinsi Rufaa Zinavyofanya Kazi</h3>
          </div>
          <span className="font-mono text-xs font-semibold text-[var(--ink-muted)] tabular-nums">
            {rewarded} / {nextMilestone} waliolipia ({progressPct}%)
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {JOURNEY_STEPS.map(item => {
            const Icon = item.icon;
            return (
              <div
                key={item.step}
                className="rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)]/55 p-4 space-y-2.5"
              >
                <div className="flex items-center justify-between">
                  <span className={`flex h-9 w-9 items-center justify-center rounded-xl border ${item.tone}`}>
                    <Icon className="h-4 w-4" />
                  </span>
                  <span className="font-mono text-[11px] font-bold text-[var(--ink-faint)]">
                    0{item.step}
                  </span>
                </div>
                <div>
                  <div className="text-sm font-bold text-[var(--ink)]">{item.title}</div>
                  <p className="mt-0.5 text-xs text-[var(--ink-muted)] leading-relaxed">{item.desc}</p>
                </div>
              </div>
            );
          })}
        </div>

        <div className="space-y-3 pt-2">
          <div className="h-3 w-full rounded-full bg-[var(--surface-subtle)] border border-[var(--border)] overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-cyan-500 via-blue-500 to-violet-500 transition-all duration-500"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <div className="grid grid-cols-3 gap-3">
            {MILESTONES.map(m => {
              const reached = rewarded >= m;
              return (
                <div
                  key={m}
                  className={`rounded-xl border px-3 py-2.5 text-center transition-colors ${
                    reached
                      ? 'border-emerald-500/35 bg-emerald-500/10'
                      : 'border-[var(--border)] bg-[var(--surface-subtle)]/45'
                  }`}
                >
                  <div className="inline-flex items-center gap-1 font-mono text-sm font-bold text-[var(--ink)] tabular-nums">
                    {reached && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />}
                    <span>{m} Marafiki</span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                    +{m * rewardDays} siku za bure
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </GlassCard>

      {/* Referral Activity Cards (no basic HTML table) */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-bold text-[var(--ink)]">Shughuli za Rufaa</h3>
          <span className="text-xs font-mono text-[var(--ink-muted)]">{history.length} jumla</span>
        </div>

        {history.length === 0 ? (
          <EmptyState
            icon={<Users className="h-6 w-6 text-violet-500" />}
            title="Bado hakuna mialiko"
            description="Shiriki link yako binafsi ya mwaliko. Kila rafiki anayejiunga na kulipia ataonekana hapa."
            action={
              link && (
                <Button variant="accent" size="sm" onClick={handleCopy}>
                  <Copy className="h-4 w-4" />
                  Nakili Link Yangu
                </Button>
              )
            }
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {history.map(item => {
              const paid = item.payment_status === 'paid' || item.rewarded;
              const daysEarned = item.reward_days ?? (item.rewarded ? rewardDays : 0);
              return (
                <GlassCard key={String(item.id)} className="xm-glow-card p-4 sm:p-5 space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-500/15 to-violet-500/20 border border-[var(--border)] text-xs font-mono font-bold text-[var(--ink)] shrink-0">
                        XB
                      </span>
                      <div className="min-w-0">
                        <div className="font-mono text-sm font-bold text-[var(--ink)] truncate">
                          {item.referee_short}
                        </div>
                        <div className="text-[11px] text-[var(--ink-faint)]">
                          {formatDateShort(item.created_at)}
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div className={`font-mono text-sm font-extrabold tabular-nums ${item.rewarded ? 'text-emerald-600 dark:text-emerald-400' : 'text-[var(--ink-muted)]'}`}>
                        {item.rewarded ? `+${daysEarned} siku` : '0 siku'}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 pt-3 border-t border-[var(--border)] text-[11px]">
                    <div className="space-y-0.5">
                      <div className="text-[var(--ink-faint)]">Usajili</div>
                      <StatusText label="Amejiunga" tone="cyan" />
                    </div>
                    <div className="space-y-0.5">
                      <div className="text-[var(--ink-faint)]">Malipo</div>
                      <StatusText
                        label={paid ? 'Amelipia' : 'Inasubiri'}
                        tone={paid ? 'ok' : 'warn'}
                      />
                    </div>
                    <div className="space-y-0.5">
                      <div className="text-[var(--ink-faint)]">Zawadi</div>
                      <StatusText
                        label={item.rewarded ? 'Imelipwa' : 'Inasubiri'}
                        tone={item.rewarded ? 'violet' : 'muted'}
                      />
                    </div>
                  </div>
                </GlassCard>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
