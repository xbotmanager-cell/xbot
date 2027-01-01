import { useSupabaseAuthState } from './authState.js';
import { followChannels, reactToChannelPost, withForwardedFromChannel } from './channels.js';
import { cacheForAntidelete, handleAntidelete } from './antidelete.js';

// Multi-session manager: one Baileys socket per connected number.
export class SessionManager {
  constructor({ db, store, settings, onMessage, logger = console }) {
    Object.assign(this, { db, store, settings, onMessage, logger });
    this.live = new Map(); // sessionId -> { sock, qr, pairingCode, status, number }
  }
  async start(sessionRow, phone) {
    if (this.live.has(sessionRow.id)) return this.live.get(sessionRow.id);
    const baileys = await import('@whiskeysockets/baileys');
    const { state, saveCreds } = await useSupabaseAuthState(this.db, sessionRow.id, baileys);
    const sock = baileys.default({ auth: state, printQRInTerminal: false });
    const entry = { sock, qr: null, pairingCode: null, status: 'pairing', number: sessionRow.number || phone || null, antideleteCache: new Map() };
    this.live.set(sessionRow.id, entry);
    sock.ev.on('creds.update', saveCreds);
    sock.ev.on('connection.update', async u => {
      if (u.qr) entry.qr = u.qr;
      if (u.connection === 'open') {
        entry.status = 'connected';
        entry.number = (sock.user?.id || '').split(':')[0].split('@')[0];
        await this.db.update('xbot_sessions', `?id=eq.${sessionRow.id}`,
          { status: 'connected', number: entry.number, updated_at: new Date().toISOString() }).catch(() => {});
        // Every deployed bot automatically follows main + admin channels.
        this.followChannelsFor(entry).catch(e => this.logger.error(e));
      }
      if (u.connection === 'close') {
        entry.status = 'closed';
        this.live.delete(sessionRow.id);
        const code = u.lastDisconnect?.error?.output?.statusCode;
        if (code !== baileys.DisconnectReason.loggedOut) {
          setTimeout(() => this.start(sessionRow, phone).catch(e => this.logger.error(e)), 3000);
        } else {
          await this.db.update('xbot_sessions', `?id=eq.${sessionRow.id}`, { status: 'logged_out' }).catch(() => {});
        }
      }
    });
    sock.ev.on('group-participants.update', async u => {
      const st = this.store.settings;
      for (const who of u.participants || []) {
        if (u.action === 'add' && st.group_welcome?.[u.id]) await sock.sendMessage(u.id, withForwardedFromChannel(st, { text: `Welcome @${who.split('@')[0]}`, mentions: [who] })).catch(()=>{});
        if (u.action === 'remove' && st.group_goodbye?.[u.id]) await sock.sendMessage(u.id, withForwardedFromChannel(st, { text: `Goodbye @${who.split('@')[0]}`, mentions: [who] })).catch(()=>{});
      }
    });
    sock.ev.on('messages.upsert', async ({ messages }) => {
      for (const msg of messages) {
        if (!msg.message) continue; // fromMe allowed: owner commands from own number
        // Antidelete (default ON): cache everything, resend deletes to owner.
        if (await handleAntidelete(sock, entry.antideleteCache, msg, this.store.settings, this.logger).catch(() => false)) continue;
        cacheForAntidelete(entry.antideleteCache, msg, this.store.settings,
          m => baileys.downloadMediaMessage(m, 'buffer', {}, { logger: console, reuploadRequest: sock.updateMediaMessage }))
          .catch(() => {});
        if (String(msg.key.remoteJid || '').endsWith('@newsletter')) {
          await reactToChannelPost(sock, msg, this.store.settings).catch(() => {});
          continue;
        }
        const account = await this.store.accountById(sessionRow.account_id).catch(() => null);
        const txt0 = msg.message.conversation || msg.message.extendedTextMessage?.text || '';
        if (this.store.settings.group_antilink?.[msg.key.remoteJid] && /https?:\/\//i.test(txt0) && !msg.key.fromMe) {
          await sock.sendMessage(msg.key.remoteJid, { delete: msg.key }).catch(()=>{}); continue;
        }
        if (!account || !this.store.isActive(account)) continue; // trial/payment gate
        await this.onMessage({ sock, msg, session: sessionRow, account }).catch(e => this.logger.error(e));
      }
    });
    if (phone && !state.creds.registered) {
      await new Promise(r => setTimeout(r, 1500));
      entry.pairingCode = await sock.requestPairingCode(phone.replace(/\D/g, '')).catch(() => null);
    }
    return entry;
  }
  async restoreAll() {
    const rows = await this.db.select('xbot_sessions', '?select=*&status=eq.connected').catch(() => []);
    for (const row of rows || []) await this.start(row).catch(e => this.logger.error(e));
    return (rows || []).length;
  }
  async followChannelsFor(entry) {
    const results = await followChannels(entry.sock, this.store.settings, this.logger);
    // Persist every resolved channel JID/name in Supabase (main + admin-added),
    // so auto-follow uses the JID directly next time and forwarded context works.
    const main = results.find(r => r.main && r.ok && r.jid);
    if (main && (this.store.settings.main_channel?.jid !== main.jid || !this.store.settings.main_channel?.name)) {
      await this.store.setSetting('main_channel',
        { ...(this.store.settings.main_channel || {}), invite: main.invite, jid: main.jid, name: main.name || 'XBOT' }).catch(() => {});
    }
    const resolvedAdmin = results.filter(r => !r.main && r.ok && r.jid);
    if (resolvedAdmin.length) {
      const current = Array.isArray(this.store.settings.follow_channels) ? this.store.settings.follow_channels : [];
      const merged = current.map(c => {
        const entry = typeof c === 'string' ? { invite: c } : { ...c };
        const hit = resolvedAdmin.find(r => r.invite === entry.invite || r.jid === entry.jid);
        return hit ? { ...entry, jid: hit.jid, name: hit.name || entry.name || null } : entry;
      });
      if (JSON.stringify(merged) !== JSON.stringify(current)) {
        await this.store.setSetting('follow_channels', merged).catch(() => {});
      }
    }
    return results;
  }
  // Admin "Follow" click: all live sessions follow all configured channels now.
  async followAllChannels() {
    const out = [];
    for (const [sessionId, entry] of this.live) {
      if (entry.status !== 'connected') { out.push({ sessionId, number: entry.number, ok: false, error: 'not connected' }); continue; }
      const results = await this.followChannelsFor(entry).catch(e => [{ ok: false, error: e.message }]);
      out.push({ sessionId, number: entry.number, ok: results.every(r => r.ok), results });
    }
    return out;
  }
  info(sessionId) {
    const e = this.live.get(sessionId);
    return e ? { status: e.status, number: e.number, qr: e.qr, pairingCode: e.pairingCode } : { status: 'offline' };
  }
  async stop(sessionId) {
    const e = this.live.get(sessionId);
    if (e) { try { e.sock.end(); } catch {} this.live.delete(sessionId); }
    await this.db.update('xbot_sessions', `?id=eq.${sessionId}`, { status: 'stopped' }).catch(() => {});
  }
}
