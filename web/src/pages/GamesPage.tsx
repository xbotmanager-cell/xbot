import { Copy, Gamepad2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { Button, GlassCard, PageHeader } from '../components/ui/Glass';
import { copyToClipboard } from '../lib/api';

export function GamesPage() {
  const { meta, toast } = useApp();
  const prefix = meta?.prefix || '.';
  const games = meta?.games || [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Michezo ya Moja kwa Moja"
        description="Michezo hii inachezwa ndani ya mazungumzo ya WhatsApp kwa kutumia bot yako ya XBOT."
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {games.map(game => {
          const cmd = `${prefix}${game.command}`;
          return (
            <GlassCard key={game.slug} className="flex flex-col justify-between gap-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-2xl" aria-hidden="true">
                    {game.icon}
                  </span>
                  <span className="font-mono text-xs font-semibold text-[var(--ink-muted)]">
                    {cmd}
                  </span>
                </div>
                <h2 className="text-base font-bold text-[var(--ink)]">{game.name}</h2>
                <p className="text-xs text-[var(--ink-muted)]">{game.tag}</p>
              </div>
              <Button
                variant="secondary"
                size="sm"
                onClick={async () => {
                  const ok = await copyToClipboard(cmd);
                  toast(ok ? `Amri ${cmd} imenakiliwa.` : 'Imeshindikana kunakili.');
                }}
              >
                <Copy className="h-3.5 w-3.5" />
                Nakili amri {cmd}
              </Button>
            </GlassCard>
          );
        })}
      </div>

      {games.length === 0 && (
        <GlassCard className="py-10 text-center text-sm text-[var(--ink-muted)] flex flex-col items-center gap-2">
          <Gamepad2 className="h-5 w-5" />
          <span>Inapakia orodha ya michezo kutoka kwa bot engine…</span>
        </GlassCard>
      )}
    </div>
  );
}
