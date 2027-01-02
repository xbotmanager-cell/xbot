import { useState } from 'react';
import { Search } from 'lucide-react';
import { displayNumber, maskPhoneNumber } from './phone';
import type { MirrorChat } from './types';
import { Ticks } from './MessageBubble';

export function Avatar({ chat, size = 44 }: { chat: MirrorChat; size?: number }) {
  const [failed, setFailed] = useState(false);
  const initials = chat.info.name
    ? chat.info.name.split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase()
    : '?';
  if (chat.info.pic && !failed) {
    return (
      <img
        src={chat.info.pic} alt="" referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`shrink-0 object-cover border border-[var(--border)] ${size >= 64 ? 'rounded-3xl' : 'rounded-xl'}`}
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <span
      className={`flex shrink-0 items-center justify-center ${size >= 64 ? 'rounded-3xl text-2xl' : 'rounded-xl text-xs'} border border-cyan-500/20 bg-gradient-to-br from-cyan-500/15 via-blue-500/15 to-violet-500/15 font-mono font-bold text-cyan-700 dark:text-cyan-300`}
      style={{ width: size, height: size }}
    >
      {initials}
    </span>
  );
}

const previewOf = (chat: MirrorChat) => {
  const last = chat.messages[chat.messages.length - 1];
  if (!last) return '';
  if (last.deleted) return 'Ujumbe umefutwa';
  return last.text || last.label || '';
};

const timeOf = (at: number) => {
  const d = new Date(at);
  const today = new Date();
  if (d.toDateString() === today.toDateString()) {
    return d.toLocaleTimeString('sw-TZ', { hour: '2-digit', minute: '2-digit', hour12: false });
  }
  return d.toLocaleDateString('sw-TZ', { day: '2-digit', month: '2-digit' });
};

export function ChatList({ chats, activeJid, numbersUnlocked, onSelect, onProfile }: {
  chats: MirrorChat[];
  activeJid: string | null;
  numbersUnlocked: boolean;
  onSelect: (jid: string) => void;
  onProfile: (chat: MirrorChat) => void;
}) {
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const shown = q
    ? chats.filter(c =>
        (c.info.name || '').toLowerCase().includes(q)
        || c.info.number.includes(q)
        || previewOf(c).toLowerCase().includes(q))
    : chats;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="p-3 pb-2">
        <label className="relative block">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--ink-faint)]" />
          <input
            value={query} onChange={e => setQuery(e.target.value)}
            placeholder="Tafuta chat…" aria-label="Tafuta chat"
            className="xm-input xm-glass py-2.5 pl-9 text-sm shadow-none"
          />
        </label>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {shown.length === 0 && (
          <p className="px-3 py-8 text-center text-xs text-[var(--ink-muted)]">
            Hakuna chats bado. Messages mpya zitaonekana hapa.
          </p>
        )}
        {shown.map(chat => {
          const last = chat.messages[chat.messages.length - 1];
          const active = chat.info.jid === activeJid;
          return (
            <div
              key={chat.info.jid}
              className={`mb-1 flex w-full items-center gap-3 rounded-2xl border px-3 py-3 transition-all duration-150 ${
                active
                  ? 'border-transparent bg-[var(--invert-bg)] text-[var(--invert-ink)] shadow-md'
                  : 'border-transparent text-[var(--ink)] hover:border-[var(--border)] hover:bg-[var(--surface)] hover:shadow-sm'
              }`}
            >
              <button
                type="button" onClick={() => onProfile(chat)}
                aria-label={`Profile ya ${chat.info.name || displayNumber(chat.info.number, numbersUnlocked)}`}
                className="shrink-0 rounded-xl transition-transform duration-150 hover:scale-105"
              >
                <Avatar chat={chat} />
              </button>
              <button
                type="button" onClick={() => onSelect(chat.info.jid)}
                className="flex min-w-0 flex-1 items-center text-left"
              >
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-2">
                  <span className="truncate text-sm font-semibold">
                    {chat.info.name || displayNumber(chat.info.number, numbersUnlocked)}
                  </span>
                  <span className={`shrink-0 font-mono text-[11px] tabular-nums ${active ? 'opacity-70' : 'text-[var(--ink-faint)]'}`}>
                    {timeOf(chat.lastAt)}
                  </span>
                </span>
                <span className={`mt-0.5 flex items-center gap-1 truncate text-xs ${active ? 'opacity-80' : 'text-[var(--ink-muted)]'}`}>
                  {chat.typing ? (
                    <span className="font-medium text-cyan-600 dark:text-cyan-400">anaandika…</span>
                  ) : (
                    <>
                      {last?.fromMe && <Ticks status={last.status} />}
                      <span className="truncate">{previewOf(chat)}</span>
                    </>
                  )}
                </span>
              </span>
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
