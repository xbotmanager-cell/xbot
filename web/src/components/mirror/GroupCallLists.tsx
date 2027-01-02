import { Lock, PhoneIncoming, PhoneMissed, PhoneOutgoing, Users, Video } from 'lucide-react';
import { displayNumber } from './phone';
import type { MirrorCall, MirrorChat } from './types';
import { Avatar } from './ChatList';

const timeOf = (at: number) => {
  const d = new Date(at);
  if (d.toDateString() === new Date().toDateString()) {
    return d.toLocaleTimeString('sw-TZ', { hour: '2-digit', minute: '2-digit', hour12: false });
  }
  return d.toLocaleDateString('sw-TZ', { day: '2-digit', month: '2-digit' });
};

export const fmtDuration = (secs: number) => {
  if (!secs) return '';
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return m ? `${m} dak ${s ? `${s} sek` : ''}`.trim() : `${s} sek`;
};

// Groups: name + profile picture only until the groups pack is unlocked.
export function GroupList({ groups, unlocked, activeJid, onSelect, onLocked }: {
  groups: MirrorChat[];
  unlocked: boolean;
  activeJid: string | null;
  onSelect: (jid: string) => void;
  onLocked: () => void;
}) {
  if (groups.length === 0) {
    return (
      <p className="px-4 py-8 text-center text-xs text-[var(--ink-muted)]">
        Hakuna groups bado. Group ikipata message itaonekana hapa.
      </p>
    );
  }
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3 pt-2">
      {groups.map(group => {
        const active = group.info.jid === activeJid;
        const last = group.messages[group.messages.length - 1];
        return (
          <button
            key={group.info.jid} type="button"
            onClick={() => (unlocked ? onSelect(group.info.jid) : onLocked())}
            className={`mb-1 flex w-full items-center gap-3 rounded-2xl border px-3 py-3 text-left transition-all ${
              active
                ? 'border-transparent bg-[var(--invert-bg)] text-[var(--invert-ink)] shadow-md'
                : 'border-transparent text-[var(--ink)] hover:border-[var(--border)] hover:bg-[var(--surface)] hover:shadow-sm'
            }`}
          >
            <Avatar chat={group} />
            <span className="min-w-0 flex-1">
              <span className="flex items-baseline justify-between gap-2">
                <span className="truncate text-sm font-semibold">{group.info.name || 'Group'}</span>
                <span className={`shrink-0 font-mono text-[11px] tabular-nums ${active ? 'opacity-70' : 'text-[var(--ink-faint)]'}`}>
                  {group.lastAt ? timeOf(group.lastAt) : ''}
                </span>
              </span>
              <span className={`mt-0.5 flex items-center gap-1 truncate text-xs ${active ? 'opacity-80' : 'text-[var(--ink-muted)]'}`}>
                {unlocked ? (
                  <span className="truncate">
                    {last ? `${last.senderName ? `${last.senderName}: ` : ''}${last.text || last.label || ''}` : 'Hakuna messages bado'}
                  </span>
                ) : (
                  <>
                    <Lock className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">
                      Messages zimefungwa{group.info.participants ? ` · watu ${group.info.participants}` : ''} · bonyeza kufungua
                    </span>
                  </>
                )}
              </span>
            </span>
            {!unlocked && <Users className="h-4 w-4 shrink-0 opacity-50" />}
          </button>
        );
      })}
    </div>
  );
}

// Call logs: audio/video, outcome, minutes used. Locked until paid.
export function CallList({ calls, lockedCount, unlocked, numbersUnlocked, numbersByKey, onLocked }: {
  calls: MirrorCall[];
  lockedCount: number;
  unlocked: boolean;
  numbersUnlocked: boolean;
  numbersByKey: Map<string, string>;
  onLocked: () => void;
}) {
  if (!unlocked) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-6 py-10 text-center">
        <span className="flex h-14 w-14 items-center justify-center rounded-2xl border border-cyan-500/20 bg-cyan-500/12 text-cyan-600 dark:text-cyan-400">
          <Lock className="h-6 w-6" />
        </span>
        <p className="mt-4 text-sm font-bold text-[var(--ink)]">Call logs zimefungwa</p>
        <p className="mt-1 text-xs leading-relaxed text-[var(--ink-muted)]">
          {lockedCount > 0 ? `Kuna simu ${lockedCount} zilizorekodiwa. ` : ''}
          Fungua kuona simu za sauti na video, muda uliotumika na nani alipiga.
        </p>
        <button
          type="button" onClick={onLocked}
          className="mt-4 rounded-xl bg-gradient-to-r from-cyan-600 via-blue-600 to-violet-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-opacity hover:opacity-95"
        >
          Fungua · TZS 20,000 / siku 7
        </button>
      </div>
    );
  }
  if (calls.length === 0) {
    return (
      <p className="px-4 py-8 text-center text-xs text-[var(--ink-muted)]">
        Hakuna call logs bado. Simu mpya zitaonekana hapa.
      </p>
    );
  }
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3 pt-2">
      {calls.map((call, i) => {
        const missed = call.outcome === 'missed' || call.outcome === 'rejected';
        const number = call.chatKey ? numbersByKey.get(call.chatKey) : undefined;
        const label = call.name || (number ? displayNumber(number, numbersUnlocked) : 'Namba imefichwa');
        return (
          <div
            key={call.id || `${call.at}-${i}`}
            className="mb-1 flex w-full items-center gap-3 rounded-2xl border border-transparent px-3 py-3 text-[var(--ink)] hover:border-[var(--border)] hover:bg-[var(--surface)]"
          >
            <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border ${
              missed
                ? 'border-red-500/20 bg-red-500/12 text-red-600 dark:text-red-400'
                : 'border-emerald-500/20 bg-emerald-500/12 text-emerald-600 dark:text-emerald-400'
            }`}>
              {call.isVideo ? <Video className="h-5 w-5" />
                : missed ? <PhoneMissed className="h-5 w-5" />
                : call.direction === 'out' ? <PhoneOutgoing className="h-5 w-5" />
                : <PhoneIncoming className="h-5 w-5" />}
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-baseline justify-between gap-2">
                <span className="truncate text-sm font-semibold">{label}</span>
                <span className="shrink-0 font-mono text-[11px] tabular-nums text-[var(--ink-faint)]">{timeOf(call.at)}</span>
              </span>
              <span className="mt-0.5 block truncate text-xs text-[var(--ink-muted)]">
                {call.isVideo ? 'Video call' : 'Simu ya sauti'}
                {call.isGroup ? ' · group' : ''}
                {' · '}
                {call.outcome === 'answered' ? 'Ilijibiwa' : call.outcome === 'rejected' ? 'Ilikataliwa' : 'Haikujibiwa'}
                {call.durationSecs ? ` · ${fmtDuration(call.durationSecs)}` : ''}
              </span>
              {number && call.name && (
                <span className="block font-mono text-[11px] tabular-nums text-[var(--ink-faint)]">
                  {displayNumber(number, numbersUnlocked)}
                </span>
              )}
            </span>
          </div>
        );
      })}
    </div>
  );
}
