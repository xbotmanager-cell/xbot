import { useCallback, useEffect, useState } from 'react';
import { Download, X } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const isInstalled = () =>
  window.matchMedia?.('(display-mode: standalone)').matches
  || (navigator as { standalone?: boolean }).standalone === true;

// Xmirror PWA: registers sw.js + per-number manifest. Install is offered
// only when the browser says installable and the app is not installed.
export function useInstallPrompt(number: string) {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);

  useEffect(() => {
    setInstalled(isInstalled());
    let link = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    if (!link) {
      link = document.createElement('link');
      link.rel = 'manifest';
      document.head.appendChild(link);
    }
    link.href = `/api/wa-mirror/${number}/manifest.webmanifest`;
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
    }
    const onPrompt = (e: Event) => { e.preventDefault(); setDeferred(e as BeforeInstallPromptEvent); };
    const onInstalled = () => { setInstalled(true); setDeferred(null); };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, [number]);

  const install = useCallback(async () => {
    if (!deferred) return;
    await deferred.prompt();
    const choice = await deferred.userChoice.catch(() => null);
    if (choice?.outcome === 'accepted') setInstalled(true);
    setDeferred(null);
  }, [deferred]);

  return { canInstall: Boolean(deferred) && !installed, installed, install };
}

export function InstallButton({ number }: { number: string }) {
  const { canInstall, install } = useInstallPrompt(number);
  if (!canInstall) return null;
  return (
    <button
      type="button" onClick={install}
      className="inline-flex items-center gap-1.5 rounded-xl bg-[#075e54] px-3 py-2 text-xs font-bold text-white shadow-sm transition-transform active:scale-[0.98]"
    >
      <Download className="h-4 w-4" /> Pakua app
    </button>
  );
}

// Glass 3D popup: download the app to start. Shows until installed;
// "Baadaye" hides it for this visit only.
export function InstallPopup({ number }: { number: string }) {
  const { canInstall, installed, install } = useInstallPrompt(number);
  const [hidden, setHidden] = useState(false);
  const [tilt, setTilt] = useState({ rx: 0, ry: 0 });
  if (installed || hidden || !canInstall) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-4 backdrop-blur-sm sm:items-center"
      role="dialog" aria-label="Pakua Xmirror app">
      <div
        onMouseMove={e => {
          const r = e.currentTarget.getBoundingClientRect();
          setTilt({
            ry: ((e.clientX - r.left) / r.width - 0.5) * 10,
            rx: (0.5 - (e.clientY - r.top) / r.height) * 10,
          });
        }}
        onMouseLeave={() => setTilt({ rx: 0, ry: 0 })}
        style={{ transform: `perspective(900px) rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)` }}
        className="xm-glass-elevated relative w-full max-w-sm rounded-3xl p-7 text-center shadow-2xl transition-transform duration-200"
      >
        <button type="button" onClick={() => setHidden(true)} aria-label="Funga"
          className="absolute right-3 top-3 rounded-full p-1.5 text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)]">
          <X className="h-4 w-4" />
        </button>
        <img src="/icons/xmirror-512.png" alt="Xmirror"
          className="mx-auto h-24 w-24 rounded-[26px] shadow-[0_18px_40px_rgba(7,94,84,0.45)] [transform:translateZ(40px)]" />
        <p className="mt-4 font-[family-name:var(--font-hand)] text-4xl leading-none text-[var(--ink)]">Xmirror</p>
        <button type="button" onClick={install}
          className="mt-5 flex w-full items-center justify-center gap-2 rounded-2xl bg-[#075e54] px-5 py-3.5 text-sm font-bold text-white shadow-lg transition-transform active:scale-[0.98]">
          <Download className="h-5 w-5" /> Pakua app
        </button>
        <button type="button" onClick={() => setHidden(true)}
          className="mt-2 w-full rounded-2xl px-5 py-2 text-xs font-semibold text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)]">
          Baadaye
        </button>
      </div>
    </div>
  );
}
