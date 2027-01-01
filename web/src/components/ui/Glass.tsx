import React, { useEffect, useState } from 'react';
import { cn } from './cn';

export function GlassCard({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn('xm-glass rounded-2xl p-5 sm:p-6', className)}
      {...props}
    >
      {children}
    </div>
  );
}

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'accent';
  size?: 'sm' | 'md' | 'lg';
}

export function Button({
  variant = 'primary',
  size = 'md',
  className,
  type = 'button',
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        'inline-flex items-center justify-center gap-2 rounded-xl font-medium whitespace-nowrap shrink-0 cursor-pointer transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 disabled:opacity-45 disabled:cursor-not-allowed',
        variant === 'primary' &&
          'bg-[var(--invert-bg)] text-[var(--invert-ink)] hover:opacity-90 active:scale-[0.985]',
        variant === 'accent' &&
          'bg-gradient-to-r from-cyan-600 via-blue-600 to-violet-600 text-white shadow-sm hover:opacity-95 active:scale-[0.985]',
        variant === 'secondary' &&
          'bg-transparent border border-[var(--border-strong)] text-[var(--ink)] hover:bg-[var(--surface-subtle)]',
        variant === 'ghost' &&
          'bg-transparent text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)]',
        variant === 'danger' &&
          'bg-red-600/10 text-red-700 dark:text-red-400 border border-red-600/20 hover:bg-red-600/15',
        size === 'sm' && 'px-3 py-1.5 text-xs',
        size === 'md' && 'px-4 py-2.5 text-sm',
        size === 'lg' && 'px-6 py-3 text-sm',
        className,
      )}
      {...props}
    />
  );
}

export function StatusText({
  label,
  tone = 'muted',
  className,
}: {
  label: string;
  tone?: 'ok' | 'warn' | 'err' | 'muted' | 'cyan' | 'violet';
  className?: string;
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap',
        tone === 'ok' && 'text-emerald-700 dark:text-emerald-400',
        tone === 'warn' && 'text-amber-700 dark:text-amber-400',
        tone === 'err' && 'text-red-700 dark:text-red-400',
        tone === 'cyan' && 'text-cyan-700 dark:text-cyan-400',
        tone === 'violet' && 'text-violet-700 dark:text-violet-400',
        tone === 'muted' && 'text-[var(--ink-muted)]',
        className,
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'h-1.5 w-1.5 rounded-full shrink-0',
          tone === 'ok' && 'bg-emerald-500',
          tone === 'warn' && 'bg-amber-500',
          tone === 'err' && 'bg-red-500',
          tone === 'cyan' && 'bg-cyan-500',
          tone === 'violet' && 'bg-violet-500',
          tone === 'muted' && 'bg-zinc-400 dark:bg-zinc-600',
        )}
      />
      {label}
    </span>
  );
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between mb-6">
      <div className="min-w-0">
        <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--ink)] text-balance">
          {title}
        </h2>
        {description && (
          <p className="mt-1 text-sm text-[var(--ink-muted)] max-w-2xl">
            {description}
          </p>
        )}
      </div>
      {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="xm-glass rounded-2xl px-6 py-12 text-center flex flex-col items-center justify-center gap-3">
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--surface-subtle)] text-[var(--ink-muted)] border border-[var(--border)]">
        {icon}
      </div>
      <div>
        <h3 className="text-base font-semibold text-[var(--ink)]">{title}</h3>
        <p className="mt-1 text-sm text-[var(--ink-muted)] max-w-md mx-auto">
          {description}
        </p>
      </div>
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function SkeletonRows({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Inapakia">
      {Array.from({ length: rows }).map((_, idx) => (
        <div
          key={idx}
          className="h-14 w-full rounded-xl bg-[var(--surface-subtle)] opacity-75 animate-pulse"
        />
      ))}
    </div>
  );
}

export function SplitCountdown({ endIso }: { endIso?: string | null }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!endIso) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [endIso]);

  if (!endIso) return null;
  const endMs = Date.parse(endIso);
  if (Number.isNaN(endMs)) return null;
  const diff = Math.max(0, endMs - now);
  if (diff <= 0) {
    return <span className="font-mono text-sm font-semibold text-red-500">Muda umeisha</span>;
  }

  const totalSec = Math.floor(diff / 1000);
  const d = Math.floor(totalSec / 86400);
  const h = Math.floor((totalSec % 86400) / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;

  const units = [
    { label: 'Siku', val: String(d).padStart(2, '0') },
    { label: 'Saa', val: String(h).padStart(2, '0') },
    { label: 'Dak', val: String(m).padStart(2, '0') },
    { label: 'Sek', val: String(s).padStart(2, '0') },
  ];

  return (
    <div className="inline-flex items-center gap-2">
      {units.map(u => (
        <div
          key={u.label}
          className="rounded-xl bg-[var(--surface-subtle)] border border-[var(--border)] px-2.5 py-1.5 text-center min-w-[46px]"
        >
          <div className="font-mono text-base font-bold tabular-nums text-[var(--ink)] leading-none">
            {u.val}
          </div>
          <div className="mt-0.5 text-[10px] text-[var(--ink-muted)] leading-none">{u.label}</div>
        </div>
      ))}
    </div>
  );
}

export function LogoMark({ size = 28, src }: { size?: number; src?: string | null }) {
  const [failed, setFailed] = useState(false);
  const logoSrc = src && /^https?:\/\//i.test(src) ? src : '/xbot.webp';
  if (failed) {
    return (
      <span
        style={{ width: size, height: size }}
        className="inline-flex items-center justify-center rounded-lg bg-[var(--invert-bg)] text-[var(--invert-ink)] font-bold text-xs shrink-0"
      >
        X
      </span>
    );
  }
  return (
    <img
      src={logoSrc}
      alt="XBOT"
      width={size}
      height={size}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="rounded-lg object-cover shrink-0 border border-[var(--border)]"
      style={{ width: size, height: size }}
    />
  );
}
