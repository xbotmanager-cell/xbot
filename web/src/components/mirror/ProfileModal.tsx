import { useEffect } from 'react';
import { Globe, Lock, MessageSquare, Phone, X } from 'lucide-react';
import type { MirrorChat } from './types';
import { Avatar } from './ChatList';
import { countryOf, displayNumber } from './phone';

// Click a profile -> glass card: picture, saved name, masked number only.
export function ProfileModal({ chat, numbersUnlocked, onClose, onLocked }: {
  chat: MirrorChat;
  numbersUnlocked: boolean;
  onClose: () => void;
  onLocked: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const name = chat.info.name || displayNumber(chat.info.number, numbersUnlocked);
  const country = countryOf(chat.info.number);
  const last = chat.lastAt
    ? new Date(chat.lastAt).toLocaleString('sw-TZ', {
        day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false,
      })
    : '—';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
      role="dialog" aria-modal="true" aria-label={`Profile ya ${name}`}
      onClick={onClose}
    >
      <div
        className="animate-modal-in xm-glass-elevated w-full max-w-sm overflow-hidden rounded-3xl"
        onClick={e => e.stopPropagation()}
      >
        <div className="relative bg-gradient-to-br from-cyan-500/25 via-blue-500/20 to-violet-500/25 px-6 pb-6 pt-8 text-center">
          <button
            type="button" onClick={onClose} aria-label="Funga profile"
            className="absolute right-3 top-3 rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] p-1.5 text-[var(--ink-muted)] transition-colors hover:text-[var(--ink)]"
          >
            <X className="h-4 w-4" />
          </button>
          <div className="mx-auto w-fit rounded-3xl shadow-lg ring-2 ring-white/40 dark:ring-white/15">
            <Avatar chat={chat} size={96} />
          </div>
          <h2 className="mt-4 truncate text-xl font-bold tracking-tight text-[var(--ink)]">{name}</h2>
          <p className="mt-1 font-mono text-sm tabular-nums tracking-wide text-[var(--ink-muted)]">
            {displayNumber(chat.info.number, numbersUnlocked)}
          </p>
          {chat.typing && (
            <p className="mt-1 text-xs font-medium text-cyan-600 dark:text-cyan-400">anaandika…</p>
          )}
        </div>
        <dl className="divide-y divide-[var(--border)] px-6 py-2 text-sm">
          <div className="flex items-center gap-3 py-3">
            <Phone className="h-4 w-4 shrink-0 text-cyan-600 dark:text-cyan-400" />
            <dt className="text-[var(--ink-muted)]">Namba</dt>
            <dd className="ml-auto font-mono tabular-nums text-[var(--ink)]">{displayNumber(chat.info.number, numbersUnlocked)}</dd>
          </div>
          {country && (
            <div className="flex items-center gap-3 py-3">
              <Globe className="h-4 w-4 shrink-0 text-violet-600 dark:text-violet-400" />
              <dt className="text-[var(--ink-muted)]">Nchi</dt>
              <dd className="ml-auto text-[var(--ink)]">{country}</dd>
            </div>
          )}
          <div className="flex items-center gap-3 py-3">
            <MessageSquare className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
            <dt className="text-[var(--ink-muted)]">Messages</dt>
            <dd className="ml-auto font-mono tabular-nums text-[var(--ink)]">{chat.messages.length}</dd>
          </div>
          <div className="flex items-center gap-3 py-3">
            <Lock className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <dt className="text-[var(--ink-muted)]">Mwisho</dt>
            <dd className="ml-auto font-mono text-xs tabular-nums text-[var(--ink)]">{last}</dd>
          </div>
        </dl>
        {numbersUnlocked || chat.info.isGroup ? (
          <p className="px-6 pb-5 text-center text-[11px] text-[var(--ink-faint)]">
            Xmirror ni ya kusoma tu
          </p>
        ) : (
          <div className="px-6 pb-5">
            <button
              type="button" onClick={onLocked}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-600 via-blue-600 to-violet-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-opacity hover:opacity-95"
            >
              <Lock className="h-4 w-4" /> Fungua namba kamili · TZS 5,000 / siku 7
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
