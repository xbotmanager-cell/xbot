import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const isInstalled = () =>
  window.matchMedia?.('(display-mode: standalone)').matches
  || (navigator as { standalone?: boolean }).standalone === true;

// Xmirror PWA: registers sw.js + per-number manifest, and shows the
// install button ONLY when the browser says installable (beforeinstall-
// prompt fired) and the app is not already installed.
export function InstallButton({ number }: { number: string }) {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);

  useEffect(() => {
    setInstalled(isInstalled());
    // Per-number manifest so the installed app opens this mirror directly.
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

  if (installed || !deferred) return null;
  return (
    <button
      type="button"
      onClick={async () => {
        await deferred.prompt();
        const choice = await deferred.userChoice.catch(() => null);
        if (choice?.outcome === 'accepted') setInstalled(true);
        setDeferred(null);
      }}
      className="inline-flex items-center gap-1.5 rounded-xl bg-[#075e54] px-3 py-2 text-xs font-bold text-white shadow-sm transition-transform active:scale-[0.98]"
    >
      <Download className="h-4 w-4" /> Pakua app
    </button>
  );
}
