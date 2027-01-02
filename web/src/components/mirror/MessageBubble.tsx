import { useRef, useState } from 'react';
import {
  Check, CheckCheck, Download, FileText, Image as ImageIcon, MapPin, Mic,
  Sticker, Trash2, Volume2, User, Video, BarChart3, AudioLines, Lock,
} from 'lucide-react';
import type { MirrorFeature, MirrorMessage } from './types';

const LABEL_ICONS: Record<string, React.ReactNode> = {
  image: <ImageIcon className="h-4 w-4" />,
  video: <Video className="h-4 w-4" />,
  sticker: <Sticker className="h-4 w-4" />,
  voice: <Mic className="h-4 w-4" />,
  audio: <AudioLines className="h-4 w-4" />,
  document: <FileText className="h-4 w-4" />,
  location: <MapPin className="h-4 w-4" />,
  contact: <User className="h-4 w-4" />,
  poll: <BarChart3 className="h-4 w-4" />,
};

export function Ticks({ status }: { status: number }) {
  if (status >= 4) return <CheckCheck className="h-4 w-4 text-blue-500" aria-label="Imesomwa" />;
  if (status === 3) return <CheckCheck className="h-4 w-4 opacity-60" aria-label="Imefika" />;
  return <Check className="h-4 w-4 opacity-60" aria-label="Imetumwa" />;
}

const timeOf = (at: number) =>
  new Date(at).toLocaleTimeString('sw-TZ', { hour: '2-digit', minute: '2-digit', hour12: false });

const fmtBytes = (n: number) => n >= 1048576
  ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;

const FEATURE_LABEL: Record<string, string> = {
  video: 'Video imefungwa', audio: 'Sauti imefungwa', sticker: 'Sticker imefungwa',
  image: 'Picha imefungwa', document: 'Document imefungwa',
};

function LockedMedia({ msg, mine, onLocked }: {
  msg: MirrorMessage; mine: boolean; onLocked: (f: MirrorFeature) => void;
}) {
  const feature = msg.mediaFeature as MirrorFeature;
  return (
    <button
      type="button" onClick={() => onLocked(feature)}
      aria-label={`${FEATURE_LABEL[feature] || 'Imefungwa'} — bonyeza kufungua`}
      className={`mb-1 flex w-full min-w-52 items-center gap-3 rounded-xl border px-3 py-3 text-left transition-all hover:scale-[1.01] ${
        mine ? 'border-white/20 bg-white/10' : 'border-cyan-500/25 bg-cyan-500/[0.07]'
      }`}
    >
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-cyan-500/15 text-cyan-600 dark:text-cyan-400">
        <Lock className="h-5 w-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-xs font-bold">{FEATURE_LABEL[feature] || msg.label || 'Imefungwa'}</span>
        <span className="block text-[11px] opacity-70">Bonyeza kufungua kwa siku 7</span>
      </span>
      {LABEL_ICONS[msg.type] || <FileText className="h-4 w-4" />}
    </button>
  );
}


// Normal / animated / sound / Lottie / pack stickers, all shown.
function StickerView({ msg }: { msg: MirrorMessage }) {
  const m = msg.media!;
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  if (m.stickerKind === 'pack' && m.stickers?.length) {
    return (
      <div className="mb-1">
        <div className="grid w-52 grid-cols-3 gap-1.5">
          {m.stickers.map((src, i) => (
            <img key={i} src={src} alt="Sticker" loading="lazy"
              className="h-16 w-16 rounded-xl object-contain" />
          ))}
        </div>
        {m.packName && <p className="mt-1 text-[11px] font-semibold opacity-70">{m.packName}</p>}
      </div>
    );
  }
  return (
    <div className="relative mb-1 w-fit">
      <img src={m.url} alt="Sticker" loading="lazy"
        className="h-36 w-36 object-contain" />
      {m.stickerKind === 'sound' && m.soundUrl && (
        <>
          <audio ref={audioRef} src={m.soundUrl} preload="metadata"
            onEnded={() => setPlaying(false)} />
          <button type="button" aria-label="Cheza sauti ya sticker"
            onClick={() => {
              const a = audioRef.current; if (!a) return;
              if (playing) { a.pause(); setPlaying(false); }
              else { a.currentTime = 0; a.play().catch(() => {}); setPlaying(true); }
            }}
            className={`absolute bottom-1 right-1 flex h-8 w-8 items-center justify-center rounded-full text-white shadow-lg transition-transform active:scale-95 ${playing ? 'bg-cyan-500' : 'bg-black/55 backdrop-blur'}`}>
            <Volume2 className="h-4 w-4" />
          </button>
        </>
      )}
    </div>
  );
}

function MediaView({ msg, mine }: { msg: MirrorMessage; mine: boolean }) {
  const m = msg.media;
  if (!m?.url) return null;
  if (msg.type === 'sticker') return <StickerView msg={msg} />;
  if (msg.type === 'image') {
    return (
      <a href={m.url} target="_blank" rel="noreferrer" className="mb-1 block">
        <img src={m.url} alt={msg.label || 'Picha'} loading="lazy"
          className="max-h-80 w-full rounded-xl object-cover" />
      </a>
    );
  }
  if (msg.type === 'video') {
    return <video src={m.url} controls playsInline preload="metadata"
      className="mb-1 max-h-80 w-full rounded-xl bg-black" />;
  }
  if (msg.type === 'voice' || msg.type === 'audio') {
    return (
      <div className="mb-1 flex items-center gap-2">
        {msg.type === 'voice' ? <Mic className="h-4 w-4 shrink-0" /> : <AudioLines className="h-4 w-4 shrink-0" />}
        <audio src={m.url} controls preload="metadata" className="h-10 w-56 max-w-full" />
      </div>
    );
  }
  return (
    <a href={m.url} target="_blank" rel="noreferrer" download={m.fileName || undefined}
      className={`mb-1 flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium ${
        mine ? 'border-white/20 bg-white/10' : 'border-[var(--border)] bg-[var(--surface-subtle)]'}`}>
      <FileText className="h-5 w-5 shrink-0" />
      <span className="min-w-0 flex-1">
        <span className="block truncate">{m.fileName || msg.label || 'Document'}</span>
        <span className="font-mono tabular-nums opacity-70">{fmtBytes(m.bytes)}</span>
      </span>
      <Download className="h-4 w-4 shrink-0" />
    </a>
  );
}

export function MessageBubble({ msg, mediaUnlocked, senderNumber, onLocked }: {
  msg: MirrorMessage;
  mediaUnlocked: (f: MirrorFeature) => boolean;
  senderNumber?: string | null;
  onLocked: (f: MirrorFeature) => void;
}) {
  const mine = msg.fromMe;
  return (
    <div className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
      <div className="relative max-w-[78%] sm:max-w-[65%]">
        <div
          className={mine
            ? 'rounded-2xl rounded-tr-md bg-[var(--invert-bg)] text-[var(--invert-ink)] px-4 py-2.5 shadow-sm'
            : 'xm-glass rounded-2xl rounded-tl-md px-4 py-2.5 text-[var(--ink)]'}
        >
          {!mine && msg.senderName && (
            <p className="mb-1 text-xs font-bold text-cyan-700 dark:text-cyan-400">
              {msg.senderName}
              {senderNumber && (
                <span className="ml-2 font-mono text-[11px] font-medium tabular-nums text-[var(--ink-faint)]">{senderNumber}</span>
              )}
            </p>
          )}
          {msg.quoted && (msg.quoted.text || msg.quoted.media) && (
            <div className="mb-1.5 rounded-lg border-l-2 border-cyan-500/70 bg-[var(--surface-subtle)]/70 px-3 py-1.5 text-xs text-[var(--ink-muted)]">
              {msg.quoted.media && <span className="font-medium">{msg.quoted.media} </span>}
              {msg.quoted.text}
            </div>
          )}
          {msg.deleted ? (
            <p className="flex items-center gap-1.5 text-xs italic opacity-70">
              <Trash2 className="h-3.5 w-3.5" /> Ujumbe umefutwa
            </p>
          ) : (
            <>
              {msg.mediaFeature && !mediaUnlocked(msg.mediaFeature)
                ? <LockedMedia msg={msg} mine={mine} onLocked={onLocked} />
                : <MediaView msg={msg} mine={mine} />}
              {msg.label && !msg.media?.url && !msg.media?.stickers?.length && !(msg.mediaFeature && !mediaUnlocked(msg.mediaFeature)) && (
                <div className={`mb-1 flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium ${
                  mine ? 'border-white/20 bg-white/10' : 'border-[var(--border)] bg-[var(--surface-subtle)]'
                }`}>
                  {LABEL_ICONS[msg.type] || <FileText className="h-4 w-4" />}
                  {msg.label}
                </div>
              )}
              {msg.text && (
                <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{msg.text}</p>
              )}
            </>
          )}
          <div className={`mt-1 flex items-center justify-end gap-1 text-[11px] font-mono tabular-nums ${mine ? 'opacity-70' : 'text-[var(--ink-faint)]'}`}>
            {timeOf(msg.at)}
            {mine && <Ticks status={msg.status} />}
          </div>
        </div>
        {msg.reactions.length > 0 && (
          <div className={`absolute -bottom-3 ${mine ? 'left-2' : 'right-2'} xm-glass-elevated rounded-full px-1.5 py-0.5 text-xs shadow-sm`}>
            {msg.reactions.join(' ')}
          </div>
        )}
      </div>
    </div>
  );
}

export function TypingBubble() {
  return (
    <div className="flex justify-start" aria-label="Anaandika">
      <div className="xm-glass flex items-center gap-1 rounded-2xl rounded-tl-md px-4 py-3">
        {[0, 1, 2].map(i => (
          <span
            key={i}
            className="h-2 w-2 rounded-full bg-cyan-500 animate-bounce"
            style={{ animationDelay: `${i * 160}ms` }}
          />
        ))}
      </div>
    </div>
  );
}
