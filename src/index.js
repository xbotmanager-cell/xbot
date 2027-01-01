import { loadConfig } from './config.js';
import { Supabase, MemoryDb } from './supabase.js';
import { Store } from './store.js';
import { SessionManager } from './sessions.js';
import { createServer } from './server.js';
import { handleCommand, extractInteractiveCommand } from './commands.js';

const cfg = loadConfig(process.env, { allowMissingDb: true });
const useMemoryDb = !cfg.supabaseUrl || !cfg.supabaseKey;
if (useMemoryDb) {
  console.warn('[AI Studio] SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not set — using in-memory database (data resets on restart).');
}
const db = useMemoryDb ? new MemoryDb() : new Supabase(cfg.supabaseUrl, cfg.supabaseKey);
const store = new Store(db);
await store.loadSettings();

const sessions = new SessionManager({
  db, store, settings: store.settings,
  onMessage: async ({ sock, msg, session, account }) => {
    const jid = msg.key.remoteJid;
    const prefix = store.settings.prefix || '.';
    // Tapped button/list row runs its command, same as typing it.
    const text = extractInteractiveCommand(msg, prefix)
      || msg.message.conversation || msg.message.extendedTextMessage?.text || '';
    if (!text.startsWith(prefix)) return;
    const [cmd, ...args] = text.slice(prefix.length).trim().split(/\s+/);
    await handleCommand({ sock, msg, jid, sender: msg.key.participant || jid, cmd: cmd.toLowerCase(),
      text, args, prefix, settings: store.settings, store, session, account, groqApiKey: cfg.groqApiKey });
  },
});

if (!useMemoryDb) {
  await sessions.restoreAll().catch(e => console.error('restore', e.message));
}

// Enforce trial & subscription expiration on the backend every 60 seconds.
const enforceTimer = setInterval(async () => {
  for (const [sid, entry] of [...sessions.live.entries()]) {
    if (entry.status !== 'connected') continue;
    try {
      const rows = await db.select('xbot_sessions', `?select=account_id&id=eq.${encodeURIComponent(sid)}`);
      const accountId = rows?.[0]?.account_id;
      if (!accountId) continue;
      const account = await store.accountById(accountId);
      if (account && !store.isActive(account)) {
        await sessions.stop(sid);
        await db.update('xbot_sessions', `?id=eq.${encodeURIComponent(sid)}`, {
          status: 'expired',
          updated_at: new Date().toISOString(),
        }).catch(() => {});
        await store.addNotification(accountId, {
          type: 'bot_disconnected',
          title: 'Kifurushi kimeisha',
          message: 'Bot yako imesimamishwa kwa sababu muda wa huduma umeisha. Lipia kifurushi kuendelea.',
        }).catch(() => {});
        await store.addBotEvent(accountId, {
          sessionId: sid,
          type: 'expired',
          title: 'Bot imesimamishwa',
          message: 'Muda wa majaribio au kifurushi umeisha.',
          number: entry.number || null,
        }).catch(() => {});
      }
    } catch { /* keep loop alive */ }
  }
}, 60_000);
enforceTimer.unref?.();

createServer({ cfg, store, sessions }).listen(cfg.port, '0.0.0.0', () =>
  console.log(`XBOT platform live on http://0.0.0.0:${cfg.port}`));
