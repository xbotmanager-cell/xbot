import { useState } from 'react';
import { Eye, Loader2, Lock, Moon, Sun } from 'lucide-react';
import { Button, GlassCard } from '../ui/Glass';
import { maskPhoneNumber } from './phone';
import { InstallButton } from './InstallButton';

export function MirrorHeader({ theme, onToggleTheme, right }: {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  right?: React.ReactNode;
}) {
  return (
    <header className="flex h-16 shrink-0 items-center gap-3 border-b border-[var(--border)] bg-[var(--canvas)]/82 px-4 backdrop-blur-2xl sm:px-6">
      <img src="/icons/xmirror-192.png" alt="Xmirror" className="h-[30px] w-[30px] rounded-lg border border-[var(--border)] object-cover" />
      <span className="font-[family-name:var(--font-hand)] text-3xl leading-none text-[var(--ink)]">Xmirror</span>
      <span className="hidden text-xs text-[var(--ink-muted)] sm:block">WhatsApp Mirror · encrypted</span>
      <div className="ml-auto flex items-center gap-2">
        {right}
        <button
          type="button" onClick={onToggleTheme}
          aria-label={theme === 'dark' ? 'Washa white mode' : 'Washa dark mode'}
          className="rounded-xl border border-[var(--border-strong)] p-2 text-[var(--ink-muted)] transition-colors hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)]"
        >
          {theme === 'dark' ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
        </button>
      </div>
    </header>
  );
}

export function MirrorLogin({ number, theme, onToggleTheme, onLogin }: {
  number: string;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onLogin: (password: string) => Promise<void>;
}) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password.trim() || busy) return;
    setBusy(true); setError('');
    try {
      await onLogin(password.trim());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Imeshindikana. Jaribu tena.');
      setBusy(false);
    }
  };

  return (
    <div className="relative flex min-h-screen flex-col overflow-hidden bg-[var(--canvas)]">
      <div aria-hidden className="pointer-events-none absolute -left-32 top-16 h-80 w-80 rounded-full bg-cyan-500/15 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute -bottom-32 -right-32 h-80 w-80 rounded-full bg-violet-500/15 blur-3xl" />
      <MirrorHeader theme={theme} onToggleTheme={onToggleTheme} />
      <main className="relative flex flex-1 items-center justify-center px-4 py-10">
        <GlassCard className="xm-glass-elevated w-full max-w-md border-t-2 border-t-cyan-500/70 p-7 sm:p-8">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-cyan-500/20 bg-cyan-500/12 text-cyan-600 dark:text-cyan-400">
            <Eye className="h-6 w-6" />
          </div>
          <h1 className="mt-4 text-2xl font-bold tracking-tight text-[var(--ink)]">Ingia Xmirror</h1>
          <p className="mt-1 text-sm text-[var(--ink-muted)]">
            Chats zako, zimesimbwa (encrypted). Password ndiyo ufunguo.
          </p>
          <form onSubmit={submit} className="mt-6 space-y-4">
            <div>
              <label htmlFor="mirror-username" className="mb-1.5 block text-xs font-semibold text-[var(--ink-muted)]">
                Username (namba yako)
              </label>
              <input
                id="mirror-username" readOnly value={maskPhoneNumber(number)}
                className="xm-input font-mono tabular-nums opacity-80"
              />
            </div>
            <div>
              <label htmlFor="mirror-password" className="mb-1.5 block text-xs font-semibold text-[var(--ink-muted)]">
                Password
              </label>
              <input
                id="mirror-password" type="password" autoComplete="current-password"
                value={password} onChange={e => setPassword(e.target.value)}
                placeholder="Password uliyopewa na .wa-mirror on"
                className="xm-input font-mono"
              />
            </div>
            {error && (
              <p role="alert" className="rounded-xl border border-red-500/25 bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-400">
                {error}
              </p>
            )}
            <Button variant="accent" size="lg" type="submit" disabled={busy || !password.trim()} className="w-full">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Lock className="h-4 w-4" />}
              {busy ? 'Inakagua…' : 'Ingia'}
            </Button>
          </form>
        </GlassCard>
      </main>
    </div>
  );
}
