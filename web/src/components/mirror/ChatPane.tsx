import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft, FileText, Image as ImageIcon, Loader2, Lock, MessageSquare,
  Mic, Paperclip, Search, Send, Square, Sticker, Trash2, Video, X,
} from 'lucide-react';
import { EmptyState } from '../ui/Glass';
import { displayNumber } from './phone';
import type { MirrorChat, MirrorFeature, SendMedia, SendMediaKind } from './types';
import { Avatar } from './ChatList';
import { MessageBubble, TypingBubble } from './MessageBubble';

const dayLabel = (at: number) => {
  const d = new Date(at);
  if (d.toDateString() === new Date().toDateString()) return 'Leo';
  return d.toLocaleDateString('sw-TZ', { weekday: 'long', day: 'numeric', month: 'long' });
};

export function ChatPane({ chat, numbersUnlocked, numbersByKey, mediaUnlocked, sendUnlocked, onSend, onBack, onProfile, onLocked }: {
  chat: MirrorChat | null;
  numbersUnlocked: boolean;
  numbersByKey: Map<string, string>;
  mediaUnlocked: (f: MirrorFeature) => boolean;
  sendUnlocked: boolean;
  onSend: (chat: MirrorChat, text: string, media?: SendMedia) => Promise<void>;
  onBack: () => void;
  onProfile: (chat: MirrorChat) => void;
  onLocked: (f: MirrorFeature) => void;
}) {
  const [query, setQuery] = useState('');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');
  const [attachOpen, setAttachOpen] = useState(false);
  const [pending, setPending] = useState<{ media: SendMedia; preview: string | null } | null>(null);
  const [recording, setRecording] = useState(0); // seconds, 0 = not recording
  const fileRef = useRef<HTMLInputElement>(null);
  const kindRef = useRef<SendMediaKind>('document');
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recTimer = useRef<number | null>(null);

  const fileToMedia = (file: File, kind: SendMediaKind, seconds?: number) =>
    new Promise<SendMedia>((resolve, reject) => {
      if (file.size > 25 * 1024 * 1024) { reject(new Error('Media ni kubwa mno (max 25 MB).')); return; }
      const reader = new FileReader();
      reader.onload = () => resolve({
        kind, mime: file.type || 'application/octet-stream',
        file_name: file.name || `xmirror-${kind}`,
        data_b64: String(reader.result || '').split(',')[1] || '',
        ...(seconds ? { seconds } : {}),
      });
      reader.onerror = () => reject(new Error('Faili haikusomeka.'));
      reader.readAsDataURL(file);
    });

  const pick = (kind: SendMediaKind) => {
    kindRef.current = kind;
    setAttachOpen(false);
    if (fileRef.current) {
      fileRef.current.accept = kind === 'image' || kind === 'sticker' ? 'image/*'
        : kind === 'video' ? 'video/*' : kind === 'voice' ? 'audio/*' : '*/*';
      fileRef.current.click();
    }
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setSendError('');
    try {
      const media = await fileToMedia(file, kindRef.current);
      setPending({ media, preview: media.mime.startsWith('image/')
        ? URL.createObjectURL(file) : null });
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Faili haikusomeka.');
    }
  };

  // Mic: record in the browser; the server converts it to a real WhatsApp
  // voice note (PTT), never an audio-file attachment.
  const startRecording = async () => {
    setSendError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      const started = Date.now();
      rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
      rec.onstop = async () => {
        stream.getTracks().forEach(t => t.stop());
        if (recTimer.current) window.clearInterval(recTimer.current);
        const secs = Math.max(1, Math.round((Date.now() - started) / 1000));
        setRecording(0);
        if (!chunks.length) return;
        const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
        try {
          const media = await fileToMedia(
            new File([blob], 'voice-note.webm', { type: blob.type }), 'voice', secs);
          setPending({ media, preview: null });
        } catch (err) {
          setSendError(err instanceof Error ? err.message : 'Sauti haikusomeka.');
        }
      };
      recorderRef.current = rec;
      rec.start();
      setRecording(1);
      recTimer.current = window.setInterval(
        () => setRecording(Math.max(1, Math.round((Date.now() - started) / 1000))), 500);
    } catch {
      setSendError('Mic haikuruhusiwa. Ruhusu mic kwenye browser.');
    }
  };
  const stopRecording = (keep: boolean) => {
    const rec = recorderRef.current;
    if (!rec) return;
    if (!keep) rec.onstop = () => rec.stream.getTracks().forEach(t => t.stop());
    rec.stop();
    recorderRef.current = null;
    if (!keep) {
      if (recTimer.current) window.clearInterval(recTimer.current);
      setRecording(0);
    }
  };

  const submit = async () => {
    const text = draft.trim();
    if (!chat || (!text && !pending) || sending) return;
    setSending(true);
    setSendError('');
    try {
      await onSend(chat, text, pending?.media);
      setDraft('');
      setPending(null);
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Imeshindikana kutuma.');
    } finally {
      setSending(false);
    }
  };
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
          description="Bonyeza chat kuona messages."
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


      {/* Composer: sending is a paid forever access (TZS 50,000). Locked
          shows the pack; unlocked sends from the browser. */}
      <div className="shrink-0 border-t border-[var(--border)] bg-[var(--surface)]/70 px-4 py-3 backdrop-blur-2xl sm:px-6">
        {sendUnlocked ? (
          <>
            <input
              ref={fileRef} type="file" className="hidden" aria-label="Chagua media"
              onChange={e => { onFile(e.target.files?.[0]); e.target.value = ''; }}
            />
            {pending && (
              <div className="xm-glass mb-2 flex items-center gap-3 rounded-2xl px-3 py-2">
                {pending.preview
                  ? <img src={pending.preview} alt="" className="h-11 w-11 rounded-xl object-cover" />
                  : <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-cyan-500/12 text-cyan-600 dark:text-cyan-400">
                      {pending.media.kind === 'video' ? <Video className="h-5 w-5" />
                        : pending.media.kind === 'voice' ? <Mic className="h-5 w-5" />
                        : pending.media.kind === 'sticker' ? <Sticker className="h-5 w-5" />
                        : <FileText className="h-5 w-5" />}
                    </span>}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-bold text-[var(--ink)]">
                    {pending.media.kind === 'voice' ? 'Voice note' : pending.media.file_name}
                  </span>
                  <span className="text-[11px] text-[var(--ink-muted)]">
                    {pending.media.kind === 'voice'
                      ? `Itatumwa kama voice note (PTT)${pending.media.seconds ? ` · ${pending.media.seconds}s` : ''}`
                      : 'Bonyeza tuma'}
                  </span>
                </span>
                <button type="button" onClick={() => setPending(null)} aria-label="Ondoa media"
                  className="rounded-lg p-1.5 text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)]">
                  <X className="h-4 w-4" />
                </button>
              </div>
            )}
            {recording > 0 ? (
              <div className="flex items-center gap-3 rounded-2xl border border-red-500/30 bg-red-500/[0.07] px-4 py-2.5">
                <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-red-500" />
                <span className="flex-1 text-sm font-bold text-[var(--ink)]">
                  Inarekodi… <span className="font-mono tabular-nums">{recording}s</span>
                </span>
                <button type="button" onClick={() => stopRecording(false)} aria-label="Futa rekodi"
                  className="rounded-lg p-2 text-red-600 hover:bg-red-500/10 dark:text-red-400">
                  <Trash2 className="h-5 w-5" />
                </button>
                <button type="button" onClick={() => stopRecording(true)} aria-label="Maliza rekodi"
                  className="flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--invert-bg)] text-[var(--invert-ink)]">
                  <Square className="h-5 w-5" />
                </button>
              </div>
            ) : (
            <div className="relative flex items-end gap-2">
              {attachOpen && (
                <div className="xm-glass-elevated animate-modal-in absolute bottom-14 left-0 z-10 w-52 rounded-2xl p-2">
                  {([
                    ['image', 'Picha', ImageIcon], ['video', 'Video', Video],
                    ['document', 'Document', FileText], ['sticker', 'Sticker', Sticker],
                    ['voice', 'Sauti (voice note)', Mic],
                  ] as const).map(([kind, label, Icon]) => (
                    <button key={kind} type="button" onClick={() => pick(kind)}
                      className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-[var(--ink)] transition-colors hover:bg-[var(--surface-subtle)]">
                      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-cyan-500/12 text-cyan-600 dark:text-cyan-400">
                        <Icon className="h-[18px] w-[18px]" />
                      </span>
                      {label}
                    </button>
                  ))}
                </div>
              )}
              <button
                type="button" onClick={() => setAttachOpen(o => !o)}
                aria-label="Ambatisha media"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[var(--border-strong)] text-[var(--ink-muted)] transition-colors hover:bg-[var(--surface-subtle)]"
              >
                <Paperclip className="h-5 w-5" />
              </button>
              <textarea
                value={draft}
                onChange={e => setDraft(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); }
                }}
                rows={1}
                maxLength={4096}
                placeholder={pending ? 'Caption (si lazima)…' : 'Andika ujumbe…'}
                aria-label="Andika ujumbe"
                className="xm-input xm-glass max-h-28 min-h-[44px] flex-1 resize-none py-2.5 text-sm shadow-none"
              />
              {draft.trim() || pending ? (
                <button
                  type="button"
                  onClick={submit}
                  disabled={sending}
                  aria-label="Tuma ujumbe"
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--invert-bg)] text-[var(--invert-ink)] shadow-sm transition-all hover:opacity-90 disabled:opacity-40"
                >
                  {sending ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={startRecording}
                  aria-label="Rekodi voice note"
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--invert-bg)] text-[var(--invert-ink)] shadow-sm transition-all hover:opacity-90"
                >
                  <Mic className="h-5 w-5" />
                </button>
              )}
            </div>
            )}
            {sendError && (
              <p role="alert" className="mt-2 rounded-xl border border-red-500/25 bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-400">
                {sendError}
              </p>
            )}
          </>
        ) : (
          <button
            type="button"
            onClick={() => onLocked('send')}
            className="flex w-full items-center justify-center gap-2 rounded-2xl border border-cyan-500/40 bg-cyan-500/10 px-4 py-3 text-sm font-bold text-[var(--ink)] transition-all hover:border-cyan-500/70 hover:bg-cyan-500/15"
          >
            <Lock className="h-4 w-4 text-cyan-600 dark:text-cyan-400" />
            Fungua kutuma messages · TZS 50,000 milele
          </button>
        )}
      </div>
    </div>
  );
}
