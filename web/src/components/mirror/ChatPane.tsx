import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Lock, MessageSquare, Search } from 'lucide-react';
import { EmptyState, StatusText } from '../ui/Glass';
import { displayNumber } from './phone';
import type { MirrorChat, MirrorFeature } from './types';
import { Avatar } from './ChatList';
import { MessageBubble, TypingBubble } from './MessageBubble';

const dayLabel = (at: number) => {
  const d = new Date(at);
  if (d.toDateString() === new Date().toDateString()) return 'Leo';
  return d.toLocaleDateString('sw-TZ', { weekday: 'long', day: 'numeric', month: 'long' });
};

export function ChatPane({ chat, numbersUnlocked, numbersByKey, mediaUnlocked, onBack, onProfile, onLocked }: {
  chat: MirrorChat | null;
  numbersUnlocked: boolean;
  numbersByKey: Map<string, string>;
  mediaUnlocked: (f: MirrorFeature) => boolean;
  onBack: () => void;
  onProfile: (chat: MirrorChat) => void;
  onLocked: (f: MirrorFeature) => void;
}) {
  const [query, setQuery] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);

  const messages = useMemo(() => {
    if (!chat) return [];
    const q = query.trim().toLowerCase();
    return q ? chat.messages.filter(m => m.text.toLowerCase().includes(q)) : chat.messages;
  }, [chat, query]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el && !query) el.scrollTop = el.scrollHeight;
  }, [chat?.messages.length, chat?.typing, query]);

  if (!chat) {
    return (
      <div className="flex flex-1 items-center justify-center p-6">
        <EmptyState
          icon={<MessageSquare className="h-6 w-6" />}
          title="Chagua chat"
          description="Bonyeza chat kushoto kuona messages zake. Xmirror ni ya kusoma tu."
        />
      </div>
    );
  }

  let lastDay = '';
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-16 shrink-0 items-center gap-3 border-b border-[var(--border)] bg-[var(--surface)]/70 px-4 backdrop-blur-2xl sm:px-6">
        <button
          type="button" onClick={onBack} aria-label="Rudi kwenye chats"
          className="rounded-lg p-1.5 text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] lg:hidden"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <button
          type="button" onClick={() => onProfile(chat)}
          aria-label={`Profile ya ${chat.info.name || displayNumber(chat.info.number, numbersUnlocked)}`}
          className="flex min-w-0 flex-1 items-center gap-3 rounded-2xl py-1.5 pr-2 text-left transition-colors hover:bg-[var(--surface-subtle)]/70"
        >
          <Avatar chat={chat} size={42} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-bold text-[var(--ink)]">
              {chat.info.name || displayNumber(chat.info.number, numbersUnlocked)}
            </span>
            {chat.typing
              ? <span className="text-xs font-medium text-cyan-600 dark:text-cyan-400">anaandika…</span>
              : chat.info.isGroup
                ? <span className="text-[11px] text-[var(--ink-faint)]">{chat.info.participants ? `watu ${chat.info.participants}` : 'Group'}</span>
                : <span className="font-mono text-[11px] tabular-nums text-[var(--ink-faint)]">{displayNumber(chat.info.number, numbersUnlocked)}</span>}
          </span>
        </button>
        <StatusText label="Inasoma tu" tone="cyan" />
      </div>

      <div className="shrink-0 px-4 pt-3 sm:px-6">
        <label className="relative block">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--ink-faint)]" />
          <input
            value={query} onChange={e => setQuery(e.target.value)}
            placeholder="Tafuta message…" aria-label="Tafuta message"
            className="xm-input xm-glass py-2.5 pl-9 text-sm shadow-none"
          />
        </label>
      </div>

      <div ref={scrollRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto bg-gradient-to-b from-cyan-500/[0.04] via-transparent to-violet-500/[0.05] px-4 py-5 sm:px-6">
        {messages.length === 0 && (
          <p className="py-8 text-center text-xs text-[var(--ink-muted)]">Hakuna messages.</p>
        )}
        {messages.map(msg => {
          const day = dayLabel(msg.at);
          const divider = day !== lastDay ? day : null;
          lastDay = day;
          return (
            <div key={msg.id} className="space-y-3">
              {divider && (
                <div className="flex justify-center">
                  <span className="rounded-full border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-1 font-mono text-[11px] text-[var(--ink-muted)]">
                    {divider}
                  </span>
                </div>
              )}
              <MessageBubble
                  msg={msg}
                  mediaUnlocked={mediaUnlocked}
                  onLocked={onLocked}
                  senderNumber={msg.senderKey && numbersByKey.get(msg.senderKey)
                    ? displayNumber(numbersByKey.get(msg.senderKey), numbersUnlocked) : null}
                />
            </div>
          );
        })}
        {chat.typing && <TypingBubble />}
      </div>

      <div className="flex shrink-0 items-center justify-center gap-1.5 border-t bg-[var(--surface)]/70 backdrop-blur-2xl border-[var(--border)] px-4 py-3 text-center text-xs text-[var(--ink-muted)]">
        <Lock className="h-3.5 w-3.5" />
        Xmirror ni ya kusoma tu · Andika <span className="font-mono font-semibold">.wa-mirror off</span> WhatsApp kurudisha bot.
      </div>
    </div>
  );
}
