import { loadConfig } from './config.js';
import { Supabase } from './supabase.js';
import { Store } from './store.js';
import { SessionManager } from './sessions.js';
import { createServer } from './server.js';
import { handleCommand, extractInteractiveCommand } from './commands.js';
import { messageText } from './messageEngine.js';
import { loadProcessed } from './dedupe.js';
import { Cluster } from './cluster.js';
import { flushAnalytics, autoBackupSettings, applyPresenceAndBio } from './automation.js';
import { sessionSetting } from './sessionSettings.js';
import { mirrorEnabled } from './xmirror.js';

const cfg = loadConfig(); // fail fast: Supabase-only, no memory fallback
const db = new Supabase(cfg.supabaseUrl, cfg.supabaseKey);
const store = new Store(db);
await store.loadSettings(); // fail fast if Supabase unreachable
await loadProcessed(db).catch(e => console.error('processed preload', e.message));

const cluster = new Cluster({ db, serviceId: cfg.serviceId, capacity: cfg.serviceCapacity });
await cluster.heartbeat(0).catch(() => {});
console.log(`[cluster] service ${cluster.serviceId} capacity ${cluster.capacity}${cluster.available === false ? ' (single-service until sql/004 runs)' : ''}`);

const sessions = new SessionManager({
  db, store, settings: store.settings, cluster,
  onMessage: async ({ sock, msg, session, account }) => {
    const jid = msg.key.remoteJid;
    const prefix = sessionSetting(store.settings, session.id, 'prefix') || '.';
    // Tapped button/list row runs its command, same as typing it.
    // messageText covers media captions (image + ".stickerpack") and
    // ephemeral/viewOnce wrappers, not just plain/extended text.
    const text = extractInteractiveCommand(msg, prefix) || messageText(msg.message);
    if (!text.startsWith(prefix)) return;
    const [cmd, ...args] = text.slice(prefix.length).trim().split(/\s+/);
    await handleCommand({ sock, msg, jid, sender: msg.key.participant || jid, cmd: cmd.toLowerCase(),
      text, args, prefix, settings: store.settings, store, session, account, sessions, cluster, groqApiKey: cfg.groqApiKey, harakaKey: cfg.harakaKey });
  },
});

await sessions.restoreAll().catch(e => console.error('restore', e.message));

// Cluster tick: heartbeat + lease renew/takeover + settings sync, so admin
// changes and channel-follow requests reach every Render service.
let lastFollowRequestAt = store.settings.channel_follow_request?.at || null;
const clusterTimer = setInterval(async () => {
  await store.loadSettings().catch(e => console.error('settings sync', e.message));
  await sessions.pollCluster().catch(e => console.error('cluster tick', e.message));
  await sessions.runDueJobs().catch(e => console.error('due jobs', e.message));
  await flushAnalytics(store).catch(() => {});
  await autoBackupSettings(store).catch(e => console.error('auto backup', e.message));
  const followAt = store.settings.channel_follow_request?.at || null;
  if (followAt && followAt !== lastFollowRequestAt) {
    lastFollowRequestAt = followAt;
    const req = store.settings.channel_follow_request;
    if (req?.invite) {
      await sessions.followAndReactAll({ invite: req.invite, jid: req.jid || null })
        .catch(e => console.error('channel follow+react', e.message));
    }
    await sessions.followAllChannels().catch(e => console.error('channel follow', e.message));
  }
}, 15000);
clusterTimer.unref?.();

// Enforce trial & subscription expiration on the backend every 60 seconds.
const enforceTimer = setInterval(async () => {
  for (const [sid, entry] of [...sessions.live.entries()]) {
    if (entry.status !== 'connected') continue;
    if (!mirrorEnabled(store.settings, sid)) applyPresenceAndBio({ sock: entry.sock, settings: store.settings, sessionId: sid }).catch(() => {});
    try {
      const rows = await db.select('xbot_sessions', `?select=account_id&id=eq.${encodeURIComponent(sid)}`);
      const accountId = rows?.[0]?.account_id;
      if (!accountId) continue;
      const account = await store.accountById(accountId);
      if (account && !store.isActive(account, entry.number)) { // super admin never expires
        await sessions.stop(sid);
        await db.update('xbot_sessions', `?id=eq.${encodeURIComponent(sid)}`, {
          status: 'expired',
          updated_at: new Date().toISOString(),
        }).catch(() => {});
        await store.addNotification?.(accountId, {
          type: 'bot_disconnected',
          title: 'Kifurushi kimeisha',
          message: 'Bot yako imesimamishwa kwa sababu muda wa huduma umeisha. Lipia kifurushi kuendelea.',
        }).catch(() => {});
        await store.addBotEvent?.(accountId, {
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

createServer({ cfg, store, sessions, cluster }).listen(cfg.port, '0.0.0.0', () =>
  console.log(`XBOT platform live on http://0.0.0.0:${cfg.port}`));
