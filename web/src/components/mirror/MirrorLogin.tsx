import { useState } from 'react';
import { Loader2, Lock, Moon, Sun } from 'lucide-react';
import { Button } from '../ui/Glass';
import { maskPhoneNumber } from './phone';
import { InstallPopup } from './InstallButton';

export function MirrorHeader({ theme, onToggleTheme, right }: {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  right?: React.ReactNode;
}) {
  return (
    <header className="flex h-16 shrink-0 items-center gap-3 border-b border-[var(--border)] bg-[var(--canvas)]/82 px-4 backdrop-blur-2xl sm:px-6">
      <img src="/icons/xmirror-192.png" alt="Xmirror" className="h-[30px] w-[30px] rounded-lg border border-[var(--border)] object-cover" />
      <span className="font-[family-name:var(--font-hand)] text-3xl leading-none text-[var(--ink)]">Xmirror</span>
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

// Glass login, few words. One login stays forever until sign out.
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
        <form
          onSubmit={submit}
          className="xm-glass-elevated w-full max-w-sm rounded-3xl p-7 text-center shadow-2xl [transform:perspective(900px)_rotateX(2deg)] sm:p-8"
        >
          <img src="/icons/xmirror-512.png" alt="Xmirror"
            className="mx-auto h-20 w-20 rounded-[22px] shadow-[0_16px_36px_rgba(7,94,84,0.45)]" />
          <h1 className="mt-3 font-[family-name:var(--font-hand)] text-4xl leading-none text-[var(--ink)]">Xmirror</h1>
          <p className="mt-1 font-mono text-xs tabular-nums text-[var(--ink-muted)]">{maskPhoneNumber(number)}</p>
          <input
            id="mirror-password" type="password" autoComplete="current-password"
            aria-label="Password" placeholder="Password"
            value={password} onChange={e => setPassword(e.target.value)}
            className="xm-input mt-5 text-center font-mono"
          />
          {error && (
            <p role="alert" className="mt-3 rounded-xl border border-red-500/25 bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-400">
              {error}
            </p>
          )}
          <Button variant="accent" size="lg" type="submit" disabled={busy || !password.trim()} className="mt-4 w-full">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Lock className="h-4 w-4" />}
            {busy ? 'Inakagua…' : 'Ingia'}
          </Button>
        </form>
      </main>
      <InstallPopup number={number} />
    </div>
  );
}

// Beautiful OFF screen — no login while Xmirror is off. Capture keeps
// running encrypted; everything shows again when turned ON.
export function MirrorOff({ number, theme, onToggleTheme }: {
  number: string;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}) {
  return (
    <div className="relative flex min-h-screen flex-col overflow-hidden bg-[var(--canvas)]">
      <div aria-hidden className="pointer-events-none absolute -left-32 top-16 h-80 w-80 rounded-full bg-cyan-500/15 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute -bottom-32 -right-32 h-80 w-80 rounded-full bg-violet-500/15 blur-3xl" />
      <MirrorHeader theme={theme} onToggleTheme={onToggleTheme} />
      <main className="relative flex flex-1 items-center justify-center px-4 py-10">
        <div className="xm-glass-elevated w-full max-w-sm rounded-3xl p-8 text-center shadow-2xl [transform:perspective(900px)_rotateX(2deg)] sm:p-9">
          <img src="/icons/xmirror-512.png" alt="Xmirror"
            className="mx-auto h-20 w-20 rounded-[22px] opacity-80 grayscale-[35%] shadow-[0_16px_36px_rgba(7,94,84,0.35)]" />
          <h1 className="mt-3 font-[family-name:var(--font-hand)] text-4xl leading-none text-[var(--ink)]">Xmirror</h1>
          <p className="mt-1 font-mono text-xs tabular-nums text-[var(--ink-muted)]">{maskPhoneNumber(number)}</p>
          <div className="mx-auto mt-6 flex w-fit items-center gap-2 rounded-full border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-4 py-2">
            <span className="relative flex h-2.5 w-2.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-400 opacity-60" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-amber-500" />
            </span>
            <span className="text-sm font-semibold text-[var(--ink)]">Xmirror is off</span>
          </div>
          <p className="mt-4 text-xs leading-relaxed text-[var(--ink-muted)]">
            Washa kwa <span className="font-mono font-semibold text-[var(--ink)]">.wa-mirror on</span>
          </p>
        </div>
      </main>
    </div>
  );
}
