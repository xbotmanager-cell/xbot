import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, CreditCard, Receipt as ReceiptIcon, RefreshCw, Wallet } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { Button, EmptyState, GlassCard, StatusText } from '../components/ui/Glass';
import {
  formatDateTime,
  formatPhone,
  formatTzs,
  paymentStatusInfo,
} from '../lib/api';

export function PaymentsPage() {
  const { id } = useParams<{ id?: string }>();
  const { payments, refreshPayments } = useApp();
  const [refreshing, setRefreshing] = useState(false);

  const handleRefresh = async () => {
    setRefreshing(true);
    await refreshPayments();
    setRefreshing(false);
  };

  if (id) {
    const payment = payments.find(p => p.id === id) || null;
    if (!payment) {
      return (
        <div className="space-y-4">
          <Link to="/payments" className="inline-flex items-center gap-1.5 text-sm text-[var(--ink-muted)] hover:text-[var(--ink)]">
            <ArrowLeft className="h-4 w-4" />
            Rudi kwenye Malipo
          </Link>
          <EmptyState
            icon={<Wallet className="h-6 w-6" />}
            title="Malipo hayakupatikana"
            description="Muamala huu haupo kwenye historia ya akaunti yako."
            action={
              <Link
                to="/payments"
                className="inline-flex items-center rounded-xl bg-[var(--invert-bg)] px-5 py-2.5 text-sm font-semibold text-[var(--invert-ink)]"
              >
                Angalia Malipo Yote
              </Link>
            }
          />
        </div>
      );
    }

    const st = paymentStatusInfo(payment.status);
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link to="/payments" className="inline-flex items-center gap-1.5 text-sm text-[var(--ink-muted)] hover:text-[var(--ink)]">
            <ArrowLeft className="h-4 w-4" />
            Malipo Yote
          </Link>
          <Button variant="secondary" size="sm" onClick={handleRefresh} disabled={refreshing}>
            <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
            Sasisha
          </Button>
        </div>

        <GlassCard className="max-w-xl space-y-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="text-xs text-[var(--ink-muted)]">Maelezo ya malipo</div>
              <h2 className="mt-1 text-3xl font-extrabold font-mono tabular-nums text-[var(--ink)]">
                {formatTzs(payment.amount_tzs)}
              </h2>
            </div>
            <StatusText label={st.label} tone={st.tone} />
          </div>

          <dl className="divide-y divide-[var(--border)] text-sm">
            <div className="py-3 flex items-center justify-between gap-4">
              <dt className="text-[var(--ink-muted)]">Kifurushi</dt>
              <dd className="font-semibold">{payment.bundle_label || payment.bundle_id}</dd>
            </div>
            <div className="py-3 flex items-center justify-between gap-4">
              <dt className="text-[var(--ink-muted)]">Namba ya malipo</dt>
              <dd className="font-mono tabular-nums">{formatPhone(payment.phone)}</dd>
            </div>
            <div className="py-3 flex items-center justify-between gap-4">
              <dt className="text-[var(--ink-muted)]">Tarehe</dt>
              <dd className="font-mono text-xs tabular-nums">{formatDateTime(payment.created_at)}</dd>
            </div>
            <div className="py-3 flex items-center justify-between gap-4">
              <dt className="text-[var(--ink-muted)]">Rejea</dt>
              <dd className="font-mono text-xs truncate max-w-[200px]">
                {payment.provider_ref || payment.id}
              </dd>
            </div>
          </dl>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            {payment.status === 'paid' && (
              <Link
                to={`/receipts/${encodeURIComponent(payment.id)}`}
                className="inline-flex items-center gap-2 rounded-xl bg-[var(--invert-bg)] px-5 py-2.5 text-sm font-semibold text-[var(--invert-ink)]"
              >
                <ReceiptIcon className="h-4 w-4" />
                Fungua Risiti
              </Link>
            )}
            <Link
              to="/bundles"
              className="inline-flex items-center gap-2 rounded-xl border border-[var(--border-strong)] px-4 py-2.5 text-sm font-medium text-[var(--ink)]"
            >
              <CreditCard className="h-4 w-4" />
              Vifurushi
            </Link>
          </div>
        </GlassCard>
      </div>
    );
  }

  const paidTotal = payments
    .filter(p => p.status === 'paid')
    .reduce((sum, p) => sum + Number(p.amount_tzs || 0), 0);
  const pendingCount = payments.filter(p => p.status === 'pending').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--ink)]">
            Malipo Yangu
          </h2>
          <p className="mt-1 text-sm text-[var(--ink-muted)]">
            Fuatilia hali ya miamala yako yote ya vifurushi.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={handleRefresh} disabled={refreshing}>
            <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
            Sasisha
          </Button>
          <Link
            to="/bundles"
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-600 via-blue-600 to-violet-600 px-4 py-2 text-xs font-semibold text-white"
          >
            Lipa sasa
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <GlassCard className="xm-glow-card border-t-2 border-t-emerald-500/70">
          <span className="text-xs font-medium text-[var(--ink-muted)]">Jumla Iliyolipwa</span>
          <div className="mt-2 text-2xl font-extrabold font-mono tabular-nums text-[var(--ink)]">
            {formatTzs(paidTotal)}
          </div>
        </GlassCard>
        <GlassCard className="xm-glow-card border-t-2 border-t-amber-500/70">
          <span className="text-xs font-medium text-[var(--ink-muted)]">Inasubiri malipo</span>
          <div className="mt-2 text-2xl font-extrabold font-mono tabular-nums text-[var(--ink)]">
            {pendingCount}
          </div>
        </GlassCard>
        <GlassCard className="xm-glow-card border-t-2 border-t-cyan-500/70">
          <span className="text-xs font-medium text-[var(--ink-muted)]">Jumla ya Miamala</span>
          <div className="mt-2 text-2xl font-extrabold font-mono tabular-nums text-[var(--ink)]">
            {payments.length}
          </div>
        </GlassCard>
      </div>

      {payments.length === 0 ? (
        <EmptyState
          icon={<Wallet className="h-6 w-6 text-cyan-500" />}
          title="Bado huna malipo"
          description="Ukishachagua kifurushi na kulipa, historia yako itaonekana hapa."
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
        <div className="space-y-3">
          {payments.map(payment => {
            const st = paymentStatusInfo(payment.status);
            return (
              <Link key={payment.id} to={`/payments/${encodeURIComponent(payment.id)}`} className="block">
                <GlassCard className="xm-glow-card p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2.5">
                      <span className="text-sm font-bold text-[var(--ink)]">
                        {payment.bundle_label || payment.bundle_id}
                      </span>
                      <StatusText label={st.label} tone={st.tone} />
                    </div>
                    <div className="text-xs font-mono text-[var(--ink-muted)] tabular-nums">
                      {formatPhone(payment.phone)} · {formatDateTime(payment.created_at)}
                    </div>
                  </div>
                  <div className="flex items-center gap-4 shrink-0">
                    <span className="font-mono text-base font-extrabold tabular-nums text-[var(--ink)]">
                      {formatTzs(payment.amount_tzs)}
                    </span>
                    <span className="text-xs font-semibold text-cyan-600 dark:text-cyan-400">
                      →
                    </span>
                  </div>
                </GlassCard>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
