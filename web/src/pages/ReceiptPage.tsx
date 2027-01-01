import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { CheckCircle2, Copy, Printer, Receipt as ReceiptIcon, Share2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { Button, EmptyState, GlassCard, LogoMark, PageHeader } from '../components/ui/Glass';
import {
  apiRequest,
  copyToClipboard,
  formatDateTime,
  formatPhone,
  formatTzs,
} from '../lib/api';
import type { Receipt } from '../types';

export function ReceiptPage() {
  const { id } = useParams<{ id?: string }>();
  const navigate = useNavigate();
  const { account, payments, meta, toast } = useApp();
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);

  const paidPayments = payments.filter(p => p.status === 'paid' && p.receipt);

  useEffect(() => {
    if (!id) {
      setError(null);
      setReceipt(paidPayments[0]?.receipt || null);
      return;
    }
    const local = paidPayments.find(p => p.id === id)?.receipt;
    if (local) {
      setReceipt(local);
      setError(null);
      return;
    }
    let active = true;
    setLoading(true);
    setError(null);
    apiRequest<{ receipt: Receipt }>(
      `/api/receipt/${encodeURIComponent(id)}${
        account?.id ? `?account_id=${encodeURIComponent(account.id)}` : ''
      }`,
    )
      .then(res => {
        if (active) setReceipt(res.receipt);
      })
      .catch(err => {
        if (active) setError(err instanceof Error ? err.message : 'Risiti haikupatikana.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id, account?.id, payments]);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = cardRef.current;
    if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const rect = el.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    el.style.setProperty('--rx', `${((0.5 - py) * 9).toFixed(2)}deg`);
    el.style.setProperty('--ry', `${((px - 0.5) * 11).toFixed(2)}deg`);
    el.style.setProperty('--gx', `${(px * 100).toFixed(1)}%`);
    el.style.setProperty('--gy', `${(py * 100).toFixed(1)}%`);
  };

  const resetTilt = () => {
    const el = cardRef.current;
    if (!el) return;
    el.style.setProperty('--rx', '0deg');
    el.style.setProperty('--ry', '0deg');
  };

  const handleShare = async () => {
    if (!receipt) return;
    const url = `${window.location.origin}/receipts/${encodeURIComponent(receipt.id)}`;
    const text = `Risiti XBOT ${receipt.receipt_no} — ${receipt.bundle} (${formatTzs(receipt.amount_tzs)})`;
    if (navigator.share) {
      try {
        await navigator.share({ title: `Risiti ${receipt.receipt_no}`, text, url });
        return;
      } catch {
        // cancelled
      }
    }
    const ok = await copyToClipboard(`${text}\n${url}`);
    toast(ok ? 'Taarifa za risiti zimenakiliwa.' : 'Imeshindikana kunakili.');
  };

  return (
    <div className="space-y-6">
      <div className="no-print">
        <PageHeader
          title="Risiti ya Kidijitali"
          description="Risiti rasmi iliyothibitishwa baada ya malipo yaliyofanikiwa."
          actions={
            receipt && (
              <>
                <Button variant="secondary" onClick={handleShare}>
                  <Share2 className="h-4 w-4" />
                  Shiriki
                </Button>
                <Button variant="primary" onClick={() => window.print()}>
                  <Printer className="h-4 w-4" />
                  Pakua / Chapisha
                </Button>
              </>
            )
          }
        />
      </div>

      {loading ? (
        <GlassCard className="h-80 animate-pulse" />
      ) : error ? (
        <EmptyState
          icon={<ReceiptIcon className="h-5 w-5" />}
          title="Risiti haikupatikana"
          description={error}
          action={
            <Link
              to="/bundles"
              className="inline-flex items-center rounded-xl bg-[var(--invert-bg)] px-5 py-2.5 text-sm font-semibold text-[var(--invert-ink)]"
            >
              Rudi kwenye vifurushi
            </Link>
          }
        />
      ) : !receipt ? (
        <EmptyState
          icon={<ReceiptIcon className="h-5 w-5" />}
          title="Bado huna risiti iliyothibitishwa"
          description="Ukishalipa kifurushi, risiti yako rasmi ya kidijitali itaonekana hapa moja kwa moja."
          action={
            <Link
              to="/bundles"
              className="inline-flex items-center rounded-xl bg-[var(--invert-bg)] px-5 py-2.5 text-sm font-semibold text-[var(--invert-ink)]"
            >
              Chagua kifurushi
            </Link>
          }
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* 3D Interactive Receipt */}
          <div className="lg:col-span-7 receipt-stage flex justify-center">
            <div
              ref={cardRef}
              onPointerMove={handlePointerMove}
              onPointerLeave={resetTilt}
              className="receipt-card-3d w-full max-w-[520px] rounded-3xl p-7 sm:p-9 shadow-2xl"
            >
              <div className="relative z-10 space-y-6">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <LogoMark size={36} />
                    <div>
                      <div className="font-[var(--font-display)] text-lg font-extrabold tracking-tight">
                        {meta?.bot_name || 'XBOT'}
                      </div>
                      <div className="text-xs opacity-65">
                        {meta?.site_domain || 'xbot.lupinverse.site'}
                      </div>
                    </div>
                  </div>
                  <div className="text-right">
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Imelipwa
                    </span>
                    <div className="mt-1 font-mono text-xs opacity-70">
                      {receipt.receipt_no}
                    </div>
                  </div>
                </div>

                <div className="py-5 border-y border-current/15">
                  <div className="text-xs opacity-65">Kiasi kilicholipwa</div>
                  <div className="mt-1 text-4xl sm:text-5xl font-extrabold font-mono tabular-nums tracking-tight">
                    {formatTzs(receipt.amount_tzs)}
                  </div>
                </div>

                <dl className="grid grid-cols-2 gap-y-4 gap-x-6 text-sm">
                  <div>
                    <dt className="text-xs opacity-60">Kifurushi</dt>
                    <dd className="mt-0.5 font-semibold">{receipt.bundle}</dd>
                  </div>
                  <div>
                    <dt className="text-xs opacity-60">Namba ya mteja</dt>
                    <dd className="mt-0.5 font-mono tabular-nums">
                      {formatPhone(receipt.paid_number || receipt.phone)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs opacity-60">Tarehe ya malipo</dt>
                    <dd className="mt-0.5 font-mono text-xs tabular-nums">
                      {formatDateTime(receipt.date)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs opacity-60">Inatumika hadi</dt>
                    <dd className="mt-0.5 font-mono text-xs tabular-nums">
                      {receipt.paid_until ? formatDateTime(receipt.paid_until) : '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs opacity-60">Namba za ziada</dt>
                    <dd className="mt-0.5 font-mono tabular-nums">
                      +{receipt.extra_numbers ?? 0}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs opacity-60">Rejea ya muamala</dt>
                    <dd className="mt-0.5 font-mono text-xs truncate">
                      {receipt.provider_ref || receipt.id}
                    </dd>
                  </div>
                </dl>

                <div className="no-print pt-4 border-t border-current/15 flex items-center justify-between text-xs opacity-70">
                  <span>XBOT · Malipo Yaliyothibitishwa</span>
                  <button
                    type="button"
                    onClick={async () => {
                      const ok = await copyToClipboard(receipt.provider_ref || receipt.id);
                      toast(ok ? 'Rejea imenakiliwa.' : 'Imeshindikana kunakili.');
                    }}
                    className="inline-flex items-center gap-1 hover:opacity-100 cursor-pointer"
                  >
                    <Copy className="h-3 w-3" />
                    Nakili rejea
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Past Verified Receipts List */}
          <div className="no-print lg:col-span-5 space-y-3">
            <h2 className="text-sm font-semibold text-[var(--ink)]">
              Risiti zako zilizothibitishwa
            </h2>
            {paidPayments.length === 0 ? (
              <GlassCard className="text-sm text-[var(--ink-muted)]">
                Hii ndiyo risiti yako pekee iliyothibitishwa kwa sasa.
              </GlassCard>
            ) : (
              <div className="space-y-2">
                {paidPayments.map(p => {
                  const r = p.receipt!;
                  const active = r.id === receipt.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => navigate(`/receipts/${encodeURIComponent(p.id)}`)}
                      className={`w-full text-left rounded-xl p-4 border transition-colors cursor-pointer ${
                        active
                          ? 'bg-[var(--surface-solid)] border-[var(--ink)]'
                          : 'xm-glass hover:border-[var(--border-strong)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-semibold text-[var(--ink)]">
                          {r.receipt_no}
                        </span>
                        <span className="font-mono text-sm font-bold tabular-nums text-[var(--ink)]">
                          {formatTzs(r.amount_tzs)}
                        </span>
                      </div>
                      <div className="mt-1 text-xs text-[var(--ink-muted)] flex items-center justify-between">
                        <span>{r.bundle}</span>
                        <span>{formatDateTime(r.date)}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
