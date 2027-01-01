import { loadConfig } from './config.js';
import { Supabase } from './supabase.js';
import { Store } from './store.js';
import { SessionManager } from './sessions.js';
import { createServer } from './server.js';
import { handleCommand, extractInteractiveCommand } from './commands.js';
import { loadProcessed } from './dedupe.js';

const cfg = loadConfig();
const db = new Supabase(cfg.supabaseUrl, cfg.supabaseKey);
const store = new Store(db);
await store.loadSettings(); // Supabase only; fail fast if unreachable
await loadProcessed(db).catch(e => console.error('processed preload', e.message));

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

await sessions.restoreAll().catch(e => console.error('restore', e.message));
createServer({ cfg, store, sessions }).listen(cfg.port, () =>
  console.log(`XBOT platform live on :${cfg.port}`));
