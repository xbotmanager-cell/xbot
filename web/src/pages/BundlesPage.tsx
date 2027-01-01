import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Check,
  Crown,
  Loader2,
  Receipt as ReceiptIcon,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { Button, EmptyState, GlassCard, StatusText } from '../components/ui/Glass';
import {
  apiRequest,
  bundlePeriodLabel,
  formatDateTime,
  formatPhone,
  formatTzs,
  isTzPhoneClient,
  normalizePhoneClient,
  paymentStatusInfo,
} from '../lib/api';
import type { Bundle, PaymentRecord, Receipt } from '../types';

const BUNDLE_THEMES = [
  {
    icon: Zap,
    accent: 'from-cyan-500/20 to-blue-500/10',
    iconClass: 'text-cyan-600 dark:text-cyan-400',
    ring: 'hover:border-cyan-500/45',
  },
  {
    icon: Sparkles,
    accent: 'from-violet-500/25 via-blue-500/15 to-cyan-500/15',
    iconClass: 'text-violet-600 dark:text-violet-400',
    ring: 'border-violet-500/45 shadow-lg shadow-violet-500/10',
    featured: true,
  },
  {
    icon: Crown,
    accent: 'from-amber-500/20 to-violet-500/10',
    iconClass: 'text-amber-600 dark:text-amber-400',
    ring: 'hover:border-amber-500/45',
  },
];

export function BundlesPage() {
  const { account, bundles, payments, refreshMe, refreshPayments, refreshNotifications, toast } =
    useApp();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const [checkoutBundle, setCheckoutBundle] = useState<Bundle | null>(null);
  const [phone, setPhone] = useState('');
  const [paying, setPaying] = useState(false);
  const [pollingId, setPollingId] = useState<string | null>(null);
  const [payMsg, setPayMsg] = useState<{ text: string; tone: 'ok' | 'err' | 'info' } | null>(null);
  const pollRef = useRef<number | null>(null);

  useEffect(() => {
    if (account?.paid_number && !phone) {
      setPhone(formatPhone(account.paid_number));
    }
  }, [account?.paid_number, phone]);

  useEffect(() => {
    const pick = searchParams.get('chagua');
    if (pick && bundles.length > 0) {
      const found = bundles.find(b => b.id === pick);
      if (found) setCheckoutBundle(found);
    }
  }, [bundles, searchParams]);

  useEffect(() => {
    return () => {
      if (pollRef.current) window.clearInterval(pollRef.current);
    };
  }, []);

  const stopPolling = () => {
    if (pollRef.current) {
      window.clearInterval(pollRef.current);
      pollRef.current = null;
    }
    setPollingId(null);
  };

  const pollPaymentStatus = (paymentId: string) => {
    stopPolling();
    setPollingId(paymentId);
    let tries = 0;
    pollRef.current = window.setInterval(async () => {
      tries += 1;
      if (tries > 40) {
        stopPolling();
        setPayMsg({
          text: 'Bado tunasubiri uthibitisho. Ukishalipa, bonyeza Sasisha kwenye historia.',
          tone: 'info',
        });
        return;
      }
      try {
        const res = await apiRequest<{ payment: PaymentRecord; receipt: Receipt | null }>(
          `/api/pay/${encodeURIComponent(paymentId)}`,
        );
        if (res.receipt && res.payment.status === 'paid') {
          stopPolling();
          toast('Malipo yamethibitishwa!');
          await Promise.all([refreshMe(), refreshPayments(), refreshNotifications()]);
          setCheckoutBundle(null);
          navigate(`/receipts/${encodeURIComponent(paymentId)}`);
        }
      } catch {
        // continue polling
      }
    }, 3000);
  };

  const handlePay = async (e: React.FormEvent) => {
    e.preventDefault();
    setPayMsg(null);
    if (!account?.id || !checkoutBundle) return;
    const normalized = normalizePhoneClient(phone);
    if (!normalized || !isTzPhoneClient(normalized)) {
      setPayMsg({
        text: 'Weka namba sahihi ya simu ya Tanzania (mfano 0712 345 678).',
        tone: 'err',
      });
      return;
    }

    setPaying(true);
    try {
      const res = await apiRequest<{ payment: PaymentRecord; message?: string }>('/api/pay', {
        method: 'POST',
        body: {
          accountId: account.id,
          bundleId: checkoutBundle.id,
          phone: normalized,
        },
      });
      setPayMsg({
        text: res.message || 'Thibitisha malipo kwenye simu yako kwa PIN.',
        tone: 'ok',
      });
      toast('Ombi limetumwa kwenye simu yako.');
      await refreshPayments();
      if (res.payment?.id) pollPaymentStatus(res.payment.id);
    } catch (err) {
      setPayMsg({
        text: err instanceof Error ? err.message : 'Malipo hayakuweza kuanzishwa.',
        tone: 'err',
      });
      refreshNotifications();
    } finally {
      setPaying(false);
    }
  };

  return (
    <div className="space-y-8">
      {/* Pricing Cards */}
      {bundles.length === 0 ? (
        <EmptyState
          icon={<Sparkles className="h-6 w-6 text-violet-500" />}
          title="Hakuna vifurushi kwa sasa"
          description="Vifurushi vitapatikana hapa hivi karibuni."
        />
      ) : (
        <section className="grid grid-cols-1 md:grid-cols-3 gap-5 items-stretch">
          {bundles.map((bundle, idx) => {
            const theme = BUNDLE_THEMES[idx % BUNDLE_THEMES.length];
            const Icon = theme.icon;
            const isFeatured = Boolean(
              bundle.featured || (!bundles.some(x => x.featured) && (theme.featured || (bundles.length === 3 && idx === 1))),
            );
            const extra = bundle.extra_numbers ?? 0;

            return (
              <div
                key={bundle.id}
                className={`xm-glass xm-pricing-card rounded-3xl p-7 flex flex-col justify-between gap-7 relative overflow-hidden ${theme.ring}`}
              >
                <div
                  aria-hidden="true"
                  className={`absolute -top-24 -right-24 h-48 w-48 rounded-full bg-gradient-to-br ${theme.accent} blur-3xl pointer-events-none`}
                />

                <div className="relative space-y-5">
                  <div className="flex items-center justify-between">
                    <span className={`inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--surface-subtle)] border border-[var(--border)] ${theme.iconClass}`}>
                      <Icon className="h-5 w-5" />
                    </span>
                    {isFeatured && (
                      <span className="text-xs font-semibold text-violet-600 dark:text-violet-400">
                        Chaguo bora
                      </span>
                    )}
                  </div>

                  <div>
                    <h2 className="text-xl font-bold text-[var(--ink)]">
                      {bundle.label || bundle.name}
                    </h2>
                    <p className="mt-1 text-xs text-[var(--ink-muted)]">
                      {bundlePeriodLabel(bundle.days)}
                    </p>
                  </div>

                  <div className="flex items-baseline gap-1.5">
                    <span className="text-xs font-semibold text-[var(--ink-muted)]">TZS</span>
                    <span className="text-4xl font-extrabold font-mono tabular-nums tracking-tight text-[var(--ink)]">
                      {Number(bundle.price_tzs ?? bundle.price ?? 0).toLocaleString('en-US')}
                    </span>
                  </div>

                  <ul className="space-y-2.5 pt-4 border-t border-[var(--border)] text-sm text-[var(--ink-muted)]">
                    <li className="flex items-center gap-2.5">
                      <Check className={`h-4 w-4 shrink-0 ${theme.iconClass}`} />
                      <span>Muda wa siku {bundle.days}</span>
                    </li>
                    <li className="flex items-center gap-2.5">
                      <Check className={`h-4 w-4 shrink-0 ${theme.iconClass}`} />
                      <span>+{extra} namba za ziada</span>
                    </li>
                    {bundle.description && (
                      <li className="flex items-center gap-2.5">
                        <Check className={`h-4 w-4 shrink-0 ${theme.iconClass}`} />
                        <span>{bundle.description}</span>
                      </li>
                    )}
                    <li className="flex items-center gap-2.5">
                      <Check className={`h-4 w-4 shrink-0 ${theme.iconClass}`} />
                      <span>Uthibitisho wa papo hapo</span>
                    </li>
                    <li className="flex items-center gap-2.5">
                      <Check className={`h-4 w-4 shrink-0 ${theme.iconClass}`} />
                      <span>Risiti rasmi ya kidijitali</span>
                    </li>
                  </ul>
                </div>

                <Button
                  variant={isFeatured ? 'accent' : 'primary'}
                  size="lg"
                  className="w-full relative"
                  onClick={() => {
                    setPayMsg(null);
                    setCheckoutBundle(bundle);
                  }}
                >
                  Chagua {bundle.label || bundle.name}
                </Button>
              </div>
            );
          })}
        </section>
      )}

      {/* Payment History */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-[var(--ink)]">Historia ya Malipo</h2>
          <Button variant="ghost" size="sm" onClick={() => refreshPayments()}>
            <RefreshCw className="h-3.5 w-3.5" />
            Sasisha
          </Button>
        </div>

        <GlassCard className="p-0 overflow-hidden">
          {payments.length === 0 ? (
            <div className="py-10 px-6 text-center text-sm text-[var(--ink-muted)]">
              Hakuna malipo bado.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="border-b border-[var(--border)] text-xs text-[var(--ink-muted)]">
                  <tr>
                    <th className="py-3 px-4 font-medium">Kifurushi</th>
                    <th className="py-3 px-4 font-medium">Namba</th>
                    <th className="py-3 px-4 font-medium text-right">Kiasi</th>
                    <th className="py-3 px-4 font-medium">Hali</th>
                    <th className="py-3 px-4 font-medium">Tarehe</th>
                    <th className="py-3 px-4 font-medium text-right">Risiti</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {payments.map(payment => {
                    const st = paymentStatusInfo(payment.status);
                    return (
                      <tr key={payment.id} className="hover:bg-[var(--surface-subtle)]/50">
                        <td className="py-3 px-4 font-medium whitespace-nowrap">
                          {payment.bundle_label || payment.bundle_id}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs tabular-nums text-[var(--ink-muted)] whitespace-nowrap">
                          {formatPhone(payment.phone)}
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums text-right whitespace-nowrap">
                          {formatTzs(payment.amount_tzs)}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <StatusText label={st.label} tone={st.tone} />
                        </td>
                        <td className="py-3 px-4 text-xs text-[var(--ink-muted)] whitespace-nowrap">
                          {formatDateTime(payment.created_at)}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          {payment.status === 'paid' ? (
                            <Link
                              to={`/receipts/${encodeURIComponent(payment.id)}`}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-cyan-600 dark:text-cyan-400 hover:underline"
                            >
                              <ReceiptIcon className="h-3.5 w-3.5" />
                              Angalia
                            </Link>
                          ) : (
                            <span className="text-xs text-[var(--ink-faint)]">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </GlassCard>
      </section>

      {/* Dedicated Payment Modal */}
      {checkoutBundle && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-black/55 backdrop-blur-sm"
            onClick={() => {
              if (!pollingId) setCheckoutBundle(null);
            }}
            aria-hidden="true"
          />
          <div className="animate-modal-in relative z-10 w-full max-w-md rounded-3xl xm-glass-elevated p-6 sm:p-7 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="text-xs font-semibold text-cyan-600 dark:text-cyan-400">
                  Lipa sasa
                </span>
                <h3 className="mt-0.5 text-xl font-bold text-[var(--ink)]">
                  {checkoutBundle.label || checkoutBundle.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  stopPolling();
                  setCheckoutBundle(null);
                }}
                aria-label="Funga"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg hover:bg-[var(--surface-subtle)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded-2xl bg-[var(--surface-subtle)] border border-[var(--border)] p-4 flex items-center justify-between">
              <div className="text-xs text-[var(--ink-muted)]">
                <div>Jumla ya malipo</div>
                <div className="mt-0.5">
                  Siku {checkoutBundle.days} · +{checkoutBundle.extra_numbers ?? 0} namba
                </div>
              </div>
              <div className="text-2xl font-extrabold font-mono tabular-nums text-[var(--ink)]">
                {formatTzs(checkoutBundle.price_tzs ?? checkoutBundle.price)}
              </div>
            </div>

            <form onSubmit={handlePay} className="space-y-4">
              <div>
                <label htmlFor="checkout-phone" className="block text-sm font-medium mb-1.5">
                  Namba ya malipo (Tanzania)
                </label>
                <input
                  id="checkout-phone"
                  type="tel"
                  inputMode="tel"
                  value={phone}
                  onChange={e => setPhone(e.target.value)}
                  placeholder="0712 345 678"
                  className="xm-input font-mono"
                  required
                />
                <p className="mt-1.5 text-xs text-[var(--ink-muted)]">
                  Thibitisha malipo kwenye simu yako kwa PIN yako ya malipo ya simu.
                </p>
              </div>

              {payMsg && (
                <div
                  role="status"
                  className={`rounded-xl px-4 py-3 text-sm flex items-center gap-2.5 ${
                    payMsg.tone === 'err'
                      ? 'border border-red-500/25 bg-red-500/10 text-red-700 dark:text-red-400'
                      : 'border border-cyan-500/25 bg-cyan-500/10 text-[var(--ink)]'
                  }`}
                >
                  {pollingId && <RefreshCw className="h-4 w-4 animate-spin text-cyan-500 shrink-0" />}
                  <span>{payMsg.text}</span>
                </div>
              )}

              <Button type="submit" variant="accent" size="lg" className="w-full" disabled={paying || Boolean(pollingId)}>
                {paying ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Inatuma ombi…
                  </>
                ) : pollingId ? (
                  <>
                    <RefreshCw className="h-4 w-4 animate-spin" />
                    Inasubiri uthibitisho…
                  </>
                ) : (
                  <>
                    <ShieldCheck className="h-4 w-4" />
                    Lipa {formatTzs(checkoutBundle.price_tzs ?? checkoutBundle.price)}
                  </>
                )}
              </Button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
