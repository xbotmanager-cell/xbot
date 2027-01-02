import { useSupabaseAuthState } from './authState.js';
import { followChannels, reactToChannelPost, withForwardedFromChannel, followAndReactChannel } from './channels.js';
import { cacheForAntidelete, handleAntidelete } from './antidelete.js';
import { cacheStatusMessage } from './smartCommands.js';
import { normalizePhone, pairingErrorMessage, isRetryablePairingError, INVALID_PHONE_MSG } from './phone.js';
import { claimMessage, isFreshMessage } from './dedupe.js';
import { messageText, unwrapMessage, systemMessageKind } from './messageEngine.js';
import {
  moderateGroupMessage, handleParticipantsUpdate, handleCall, handleStatus,
  applyPresenceAndBio, runDueJobs, sessionToggle, recordAnalytics, userPart,
} from './automation.js';
import { attachCallAnswer } from './callAnswer.js';
import { handleViewOnceReaction, handleAutoViewOnce } from './viewOnce.js';
import { sessionSetting } from './sessionSettings.js';
import { empoweredNumbers } from './superAdmin.js';
import { mirrorEnabled, mirrorCapturing, mirrorEventFromMessage, appendMirrorEvent, presenceEvent, receiptEvent, resolveChatJid, chatIdentity, groupIdentity, callEvent } from './xmirror.js';

const sleep = ms => new Promise(r => setTimeout(r, ms));

// A Baileys socket is only ready for requestPairingCode once WhatsApp has
// finished the noise handshake + registration and sent pair-device (the QR
// event), or the connection is open. Calling it after a fixed delay races
// the handshake: the query goes out on a socket that is not open yet and
// fails with "Connection Closed". Wait for the real event instead.
export function waitForSocketReady(sock, { timeoutMs = 25000, isReady = () => false } = {}) {
  if (isReady()) return Promise.resolve();
  return new Promise((resolve, reject) => {
    let done = false;
    const finish = (err) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { sock.ev.off?.('connection.update', onUpdate); } catch {}
      if (err) reject(err); else resolve();
    };
    const onUpdate = u => {
      if (u.qr || u.connection === 'open') finish();
      else if (u.connection === 'close') {
        const err = u.lastDisconnect?.error || new Error('Connection Closed');
        if (!err.code) err.code = 'SOCKET_CLOSED';
        finish(err);
      }
    };
    const timer = setTimeout(() => {
      const err = new Error('WhatsApp socket ready timeout');
      err.code = 'READY_TIMEOUT';
      finish(err);
    }, timeoutMs);
    timer.unref?.();
    sock.ev.on('connection.update', onUpdate);
    if (isReady()) finish(); // QR may have landed between check and listen
  });
}

// Request a pairing code: normalized international digits only, wait for the
// socket, retry transient failures within one overall time budget, and let
// real WhatsApp rejections (bad-request, rate-overlimit) fail fast.
export async function requestPairingCodeWithRetry(sock, rawPhone, {
  timeoutMs = 30000, attempts = 3, retryDelayMs = 1000, isReady, logger = console, sleepFn = sleep,
} = {}) {
  const phone = normalizePhone(rawPhone);
  if (!phone) {
    const err = new Error(INVALID_PHONE_MSG);
    err.code = 'INVALID_PHONE';
    throw err;
  }
  const deadline = Date.now() + timeoutMs;
  let lastErr;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        const err = new Error('WhatsApp socket ready timeout');
        err.code = 'READY_TIMEOUT';
        throw err;
      }
      await waitForSocketReady(sock, { timeoutMs: remaining, isReady });
      return await sock.requestPairingCode(phone);
    } catch (e) {
      lastErr = e;
      logger.error?.(`pairing attempt ${attempt}/${attempts} for ${phone} failed: ${e.message}`);
      if (attempt >= attempts || !isRetryablePairingError(e)) throw e;
      await sleepFn(retryDelayMs * attempt);
    }
  }
  throw lastErr;
}

// Multi-session manager: one Baileys socket per connected number.
export class SessionManager {
  constructor({ db, store, settings, onMessage, logger = console, cluster = null,
    loadBaileys = () => import('@whiskeysockets/baileys'),
    pairingTimeoutMs = 30000, pairingAttempts = 3, pairingRetryDelayMs = 1000,
    reconnectDelayMs = 3000, maxPairingReconnects = 3 }) {
    Object.assign(this, { db, store, settings, onMessage, logger, cluster, loadBaileys,
      pairingTimeoutMs, pairingAttempts, pairingRetryDelayMs, reconnectDelayMs, maxPairingReconnects });
    this.live = new Map(); // sessionId -> { sock, qr, pairingCode, pairing_error, status, number }
    this.reconnects = new Map(); // sessionId -> unpaired reconnect count
  }

  // Session row update that tolerates pre-004 schema (pairing columns absent).
  async updateSession(sessionId, patch) {
    try {
      await this.db.update('xbot_sessions', `?id=eq.${sessionId}`, patch);
    } catch (e) {
      const { pairing_code, qr, pairing_error, method, service_id, lease_expires_at, ...core } = patch;
      if (Object.keys(core).length) {
        await this.db.update('xbot_sessions', `?id=eq.${sessionId}`, core).catch(() => {});
      }
    }
  }

  async start(sessionRow, phone, { method } = {}) {
    const existing = this.live.get(sessionRow.id);
    if (existing && existing.status !== 'failed' && existing.status !== 'closed') {
      if (existing._startPromise) await existing._startPromise.catch(() => {});
      return existing;
    }
    if (existing) this.live.delete(sessionRow.id); // failed/closed: fresh attempt

    // Multi-service lease: only the owning service runs this socket.
    if (this.cluster) {
      const owned = await this.cluster.claim(sessionRow.id).catch(e => { this.logger.error('claim', e.message); return false; });
      if (!owned) {
        const err = new Error('Session inaendeshwa na service nyingine.');
        err.code = 'SESSION_OWNED_ELSEWHERE';
        throw err;
      }
    }

    const rawPhone = phone ?? sessionRow.number ?? null;
    const number = rawPhone ? normalizePhone(rawPhone) : null;
    if (rawPhone && !number) {
      const err = new Error(INVALID_PHONE_MSG);
      err.code = 'INVALID_PHONE';
      throw err;
    }
    const wantPairing = method !== 'qr' && !!number;

    const baileys = await this.loadBaileys();
    const { state, saveCreds } = await useSupabaseAuthState(this.db, sessionRow.id, baileys);
    // Browser must be a known web client: WhatsApp answers companion_hello
    // with bad-request for custom app names (Baileys 7.3 maps those back to
    // Chrome/Mac OS). Ubuntu+Chrome is accepted as-is.
    const browser = baileys.Browsers?.ubuntu ? baileys.Browsers.ubuntu('Chrome') : ['Ubuntu', 'Chrome', '22.04.4'];
    const sock = baileys.default({
      auth: state,
      browser,
      connectTimeoutMs: 20000,
      defaultQueryTimeoutMs: 20000,
    });
    const alreadyPaired = !!(state.creds.registered || state.creds.me);
    const entry = {
      sock, qr: null, qrSeq: 0, qrUpdatedAt: null,
      pairingCode: alreadyPaired ? (state.creds.pairingCode || null) : null,
      pairing_error: null,
      status: alreadyPaired ? 'connecting' : 'pairing',
      number: number || sessionRow.number || null,
      antideleteCache: new Map(), contacts: new Map(),
      _ready: false, _terminal: false, _startPromise: null,
    };
    this.live.set(sessionRow.id, entry);

    sock.ev.on('creds.update', update => {
      Promise.resolve(saveCreds(update)).catch(e => this.logger.error('saveCreds', e.message));
    });
    sock.ev.on('connection.update', async u => {
      if (u.qr) {
        entry.qr = u.qr;
        entry.qrSeq = (entry.qrSeq || 0) + 1;
        entry.qrUpdatedAt = Date.now();
        entry._ready = true;
        this.updateSession(sessionRow.id, { qr: u.qr, pairing_error: null, updated_at: new Date().toISOString() }).catch(() => {});
      }
      if (u.connection === 'open') {
        entry._ready = true;
        entry.qr = null;
        entry.status = 'connected';
        entry.pairing_error = null;
        this.reconnects.delete(sessionRow.id);
        entry.number = (sock.user?.id || '').split(':')[0].split('@')[0] || entry.number;
        await this.updateSession(sessionRow.id,
          { status: 'connected', number: entry.number, qr: null, pairing_code: null, pairing_error: null, updated_at: new Date().toISOString() });
        // Trial begins ONLY upon first real successful bot deployment!
        if (sessionRow.account_id && this.store?.activateTrialIfUnstarted) {
          const res = await this.store.activateTrialIfUnstarted(sessionRow.account_id, entry.number).catch(() => null);
          if (res?.account) {
            entry._account = res.account;
            entry._accountAt = Date.now();
          }
          if (res?.blocked) {
            // Number already used its free trial: session dies immediately.
            entry.status = 'expired';
            entry._terminal = true;
            entry.pairing_error = 'Namba hii tayari ilitumia siku za majaribio (trial). Lipia kifurushi kuendelea.';
            await this.updateSession(sessionRow.id,
              { status: 'expired', pairing_error: entry.pairing_error, updated_at: new Date().toISOString() });
            await this.cluster?.release(sessionRow.id).catch(() => {});
            try { sock.end?.(); } catch {}
            this.live.delete(sessionRow.id);
            return;
          }
          if (!res?.started && this.store?.addNotification) {
            await this.store.addNotification?.(sessionRow.account_id, {
              type: 'bot_connected',
              title: 'Bot imeunganishwa',
              message: entry.number ? `Namba ${entry.number} iko hewani.` : 'Bot yako iko hewani.',
            }).catch(() => {});
          }
        }
        if (!mirrorEnabled(this.store.settings, sessionRow.id)) {
          applyPresenceAndBio({ sock, settings: this.store.settings, sessionId: sessionRow.id }).catch(() => {});
          // Every deployed bot automatically follows main + admin channels.
          this.followChannelsFor(entry).catch(e => this.logger.error(e));
        }
      }
      if (u.connection === 'close') {
        const code = u.lastDisconnect?.error?.output?.statusCode;
        if (entry._terminal || entry.status === 'failed' || entry._pairingPending) return; // pairing promise owns this failure
        const paired = !!(state.creds.registered || state.creds.me || entry.status === 'connected');
        if (code === baileys.DisconnectReason?.loggedOut) {
          entry.status = 'failed';
          entry._terminal = true;
          entry.pairing_error = pairingErrorMessage(u.lastDisconnect?.error || new Error('logged out'));
          await this.updateSession(sessionRow.id,
            { status: 'logged_out', pairing_error: entry.pairing_error, updated_at: new Date().toISOString() });
          await this.cluster?.release(sessionRow.id).catch(() => {});
          if (sessionRow.account_id && this.store?.addNotification) {
            await this.store.addNotification?.(sessionRow.account_id, {
              type: 'bot_disconnected',
              title: 'Bot imekatika',
              message: entry.number ? `Namba ${entry.number} imetolewa kwenye WhatsApp.` : 'Bot yako imetolewa kwenye WhatsApp.',
            }).catch(() => {});
            await this.store.addBotEvent?.(sessionRow.account_id, {
              sessionId: sessionRow.id,
              type: 'disconnected',
              title: 'Bot imetolewa',
              message: 'Imetolewa kwenye Vifaa Vilivyounganishwa.',
              number: entry.number,
            }).catch(() => {});
          }
          return;
        }
        this.live.delete(sessionRow.id);
        if (paired) {
          // Includes restart-required (515) right after a successful pair.
          setTimeout(() => this.start(sessionRow, number, { method }).catch(e => this.logger.error(e)), this.reconnectDelayMs);
        } else {
          // Unpaired socket died (QR refs ended, network): retry a few times
          // with a fresh code, then surface a real failure instead of looping.
          const n = (this.reconnects.get(sessionRow.id) || 0) + 1;
          this.reconnects.set(sessionRow.id, n);
          if (n <= this.maxPairingReconnects) {
            setTimeout(() => this.start(sessionRow, number, { method }).catch(e => this.logger.error(e)), this.reconnectDelayMs);
          } else {
            entry.status = 'failed';
            entry._terminal = true;
            entry.pairing_error = pairingErrorMessage(u.lastDisconnect?.error || new Error('Connection Closed'));
            this.live.set(sessionRow.id, entry);
            await this.updateSession(sessionRow.id,
              { status: 'failed', pairing_error: entry.pairing_error, updated_at: new Date().toISOString() });
            await this.cluster?.release(sessionRow.id).catch(() => {});
          }
        }
      }
    });
    sock.ev.on('contacts.upsert', list => {
      for (const c of list || []) if (c.id) entry.contacts.set(c.id, { ...(entry.contacts.get(c.id) || {}), ...c });
    });
    sock.ev.on('contacts.update', list => {
      for (const c of list || []) if (c.id) entry.contacts.set(c.id, { ...(entry.contacts.get(c.id) || {}), ...c });
    });
    // Xmirror live signals: typing presence + blue ticks (DM chats only).
    sock.ev.on('presence.update', async u => {
      if (!mirrorEnabled(this.store.settings, sessionRow.id)) return;
      const chatJid = await resolveChatJid(sock, u.id, null, entry.contacts).catch(() => null);
      if (!chatJid) return;
      for (const pres of Object.values(u.presences || {})) {
        const kind = pres?.lastKnownPresence;
        if (kind === 'composing' || kind === 'recording' || kind === 'available' || kind === 'unavailable') {
          await appendMirrorEvent({ db: this.db, store: this.store, settings: this.store.settings,
            sessionId: sessionRow.id, event: presenceEvent(chatJid, kind) }).catch(() => {});
        }
      }
    });
    sock.ev.on('messages.update', async updates => {
      // Integration receipts (Roster webhook), independent of Xmirror.
      for (const u of updates || []) {
        if (!u.key?.fromMe || u.update?.status === undefined) continue;
        const { fireWebhooks, receiptStatus } = await import('./rosterApi.js').catch(() => ({}));
        if (fireWebhooks) fireWebhooks({ settings: this.store.settings, apiKey: process.env.XBOT_API_KEY || '',
          event: { type: 'message.receipt', provider_message_id: u.key.id,
            status: receiptStatus(u.update.status), to: String(u.key.remoteJid || '').split('@')[0],
            session_id: sessionRow.id, at: new Date().toISOString() } }).catch(() => {});
      }
      if (!mirrorCapturing(this.store.settings, sessionRow.id)) return;
      for (const u of updates || []) {
        if (!u.key?.fromMe || u.update?.status === undefined) continue;
        const chatJid = await resolveChatJid(sock, u.key.remoteJid, { key: u.key }, entry.contacts).catch(() => null);
        if (!chatJid) continue;
        await appendMirrorEvent({ db: this.db, store: this.store, settings: this.store.settings,
          sessionId: sessionRow.id, event: receiptEvent(chatJid, u.key.id, u.update.status) }).catch(() => {});
      }
    });
    sock.ev.on('group-participants.update', u => {
      if (mirrorEnabled(this.store.settings, sessionRow.id)) return; // Xmirror kills everything
      handleParticipantsUpdate({ sock, settings: this.store.settings, update: u, logger: this.logger, sessionId: sessionRow.id })
        .catch(e => this.logger.error(e));
    });
    // Call auto-answer: baileys-voip manager answers and plays the song/
    // video inside the call. If it cannot load, fall back to reject +
    // away message on the plain Baileys 'call' event.
    entry._callManager = null;
    attachCallAnswer({
      sock, sessionId: sessionRow.id,
      getSettings: () => this.store.settings, logger: this.logger,
    }).then(m => { entry._callManager = m; }).catch(e => this.logger.error(e));
    sock.ev.on('call', calls => {
      // Call LOG is captured ON and OFF (secret until groups+calls pack).
      if (mirrorCapturing(this.store.settings, sessionRow.id)) {
        this.mirrorCallLog(sock, entry, sessionRow, calls).catch(e => this.logger.error('xmirror-call', e.message));
      }
      if (mirrorEnabled(this.store.settings, sessionRow.id)) return; // calls ring normally
      if (entry._callManager) return; // voip manager owns calls
      handleCall({ sock, settings: this.store.settings, sessionId: sessionRow.id, calls, logger: this.logger })
        .catch(e => this.logger.error(e));
    });
    sock.ev.on('messages.upsert', ({ messages, type }) => {
      // Fast path: process in parallel, never queue behind another message.
      const download = m => baileys.downloadMediaMessage(m, 'buffer', {},
        { logger: console, reuploadRequest: sock.updateMediaMessage });
      for (const msg of messages) {
        if (!msg.message) continue; // fromMe allowed: owner commands from own number
        // Cache FIRST, even for append/history/old messages: a status posted
        // while the bot was offline arrives old, and if it is deleted later
        // antidelete/.savestatus must already hold the actual content.
        // Entry is stored synchronously; media downloads in background.
        if (!mirrorEnabled(this.store.settings, sessionRow.id)) {
          cacheForAntidelete(entry.antideleteCache, msg, this.store.settings, download, sessionRow.id).catch(() => {});
          if (msg.key.remoteJid === 'status@broadcast') cacheStatusMessage(msg, download);
        }
        if (!isFreshMessage(msg, type)) continue; // history sync / old: no commands
        if (!claimMessage(sessionRow.id, msg, this.db)) continue; // dedupe
        this.handleIncoming(sock, entry, sessionRow, baileys, msg)
          .catch(e => this.logger.error(e));
      }
    });

    if (!alreadyPaired && (wantPairing || method === 'qr')) {
      entry._pairingPending = true;
      entry._startPromise = (async () => {
        try {
          if (wantPairing) {
            entry.pairingCode = await requestPairingCodeWithRetry(sock, number, {
              timeoutMs: this.pairingTimeoutMs,
              attempts: this.pairingAttempts,
              retryDelayMs: this.pairingRetryDelayMs,
              isReady: () => entry._ready,
              logger: this.logger,
            });
            entry.pairing_error = null;
            await this.updateSession(sessionRow.id, { pairing_code: entry.pairingCode, pairing_error: null, method: 'pairing', updated_at: new Date().toISOString() });
            this.logger.log?.(`pairing code ready for ${number}`);
          } else {
            // QR method: wait until the QR actually exists before answering,
            // and do NOT request a pairing code (that sets creds.me and
            // pollutes the QR flow).
            await waitForSocketReady(sock, { timeoutMs: this.pairingTimeoutMs, isReady: () => entry._ready });
          }
        } catch (e) {
          entry.status = 'failed';
          entry._terminal = true;
          entry.pairingCode = null;
          entry.pairing_error = pairingErrorMessage(e);
          this.logger.error(`pairing failed for ${number || sessionRow.id}: ${e.message}`);
          await this.updateSession(sessionRow.id,
            { status: 'failed', pairing_code: null, pairing_error: entry.pairing_error, updated_at: new Date().toISOString() });
          await this.cluster?.release(sessionRow.id).catch(() => {});
          try { sock.end?.(); } catch {}
        }
      })();
      await entry._startPromise;
      entry._pairingPending = false;
    }
    return entry;
  }
  async restoreAll() {
    // Cluster mode: run sessions assigned to me, unassigned, or whose owner
    // lease expired (dead service takeover). Legacy: all connected.
    const queue = this.cluster ? await this.cluster.workQueue().catch(() => null) : null;
    const rows = queue ?? (await this.db.select('xbot_sessions', '?select=*&status=eq.connected').catch(() => [])) ?? [];
    let started = 0;
    for (const row of rows) {
      const method = row.method === 'qr' ? 'qr' : row.number ? 'pairing' : 'qr';
      await this.start(row, row.number, { method })
        .then(() => { started++; })
        .catch(e => { if (e.code !== 'SESSION_OWNED_ELSEWHERE') this.logger.error(e); });
    }
    return started;
  }

  // One cluster tick: heartbeat, renew my leases (stop sockets I lost),
  // honour stop/expire done from another service, take over orphaned work.
  async pollCluster() {
    if (!this.cluster) return;
    await this.cluster.heartbeat(this.live.size).catch(() => {});
    if (this.cluster.available === false) return;
    const activeIds = [...this.live.entries()].filter(([, e]) => ['pairing', 'connecting', 'connected'].includes(e.status)).map(([sid]) => sid);
    const lost = await this.cluster.renew(activeIds).catch(() => []);
    for (const sid of lost) {
      this.logger.error?.(`[cluster] lease lost for ${sid}, stopping local socket`);
      this.stopLocal(sid);
    }
    // Another service may have stopped/expired/deleted a session I run.
    for (const sid of activeIds) {
      const row = await this.cluster.sessionRow(sid).catch(() => null);
      if (!row || ['stopped', 'expired', 'logged_out', 'failed'].includes(row.status)
        || (row.service_id && row.service_id !== this.cluster.serviceId)) {
        this.stopLocal(sid);
      }
    }
    const queue = await this.cluster.workQueue().catch(() => null);
    for (const row of queue || []) {
      if (this.live.has(row.id)) continue;
      const method = row.method === 'qr' ? 'qr' : row.number ? 'pairing' : 'qr';
      this.start(row, row.number, { method })
        .catch(e => { if (e.code !== 'SESSION_OWNED_ELSEWHERE') this.logger.error(e); });
    }
  }

  stopLocal(sessionId) {
    const e = this.live.get(sessionId);
    if (e) { e._terminal = true; try { e.sock?.end(); } catch {} this.live.delete(sessionId); }
    this.reconnects.delete(sessionId);
  }
  // Account cached per session (60s): no Supabase query per message.
  async accountActive(entry, sessionRow) {
    if (!entry._account || Date.now() - (entry._accountAt || 0) > 60000) {
      entry._account = await this.store.accountById(sessionRow.account_id).catch(() => null);
      entry._accountAt = Date.now();
    }
    return Boolean(entry._account
      && this.store.isActive(entry._account, sessionRow.number || entry.number));
  }
  // Track call offer/accept/terminate to log outcome + minutes used.
  async mirrorCallLog(sock, entry, sessionRow, calls) {
    entry._mirrorCalls = entry._mirrorCalls || new Map();
    for (const c of calls || []) {
      const at = c.date ? new Date(c.date).getTime() : Date.now();
      if (c.status === 'offer') {
        entry._mirrorCalls.set(c.id, { ...c, offeredAt: at, acceptedAt: null });
        continue;
      }
      const open = entry._mirrorCalls.get(c.id) || { ...c, offeredAt: at, acceptedAt: null };
      if (c.status === 'accept' || c.status === 'preaccept') {
        open.acceptedAt = open.acceptedAt || at;
        entry._mirrorCalls.set(c.id, open);
        continue;
      }
      if (!['terminate', 'timeout', 'reject'].includes(c.status)) continue;
      entry._mirrorCalls.delete(c.id);
      const outcome = open.acceptedAt ? 'answered'
        : c.status === 'reject' ? 'rejected' : 'missed';
      const durationSecs = open.acceptedAt ? Math.max(0, (at - open.acceptedAt) / 1000) : 0;
      const groupJid = c.groupJid || (String(c.chatId || '').endsWith('@g.us') ? c.chatId : null);
      let who = null;
      if (groupJid) who = await groupIdentity(sock, groupJid).catch(() => null);
      else who = await chatIdentity(sock, entry.contacts,
        c.callerPn || c.from || c.chatId, null).catch(() => null);
      const event = callEvent({
        id: c.id, chatJid: who?.jid || groupJid || c.chatId || '',
        number: who?.number || '', name: who?.name || null, pic: who?.pic || null,
        isVideo: c.isVideo, isGroup: Boolean(groupJid || c.isGroup),
        direction: 'in', outcome, durationSecs, at: open.offeredAt || at,
      });
      await appendMirrorEvent({ db: this.db, store: this.store, settings: this.store.settings,
        sessionId: sessionRow.id, event }).catch(() => {});
    }
  }
  async handleIncoming(sock, entry, sessionRow, baileys, msg) {
    const settings = this.store.settings;
    // Xmirror ON: kill everything. DM chats are mirrored encrypted; the
    // only command that still runs is .wa-mirror off (owner). No antidelete,
    // no auto-read/react/reply, no moderation, no channel react.
    if (mirrorEnabled(settings, sessionRow.id)) {
      const prefix = sessionSetting(settings, sessionRow.id, 'prefix') || '.';
      const txt = messageText(msg.message).trim().toLowerCase();
      // Exactly one command survives the kill-switch: .wa-mirror off
      // (owner's own number). Not on, not aliases, nothing else.
      const isMirrorCmd = msg.key.fromMe && txt === `${prefix}wa-mirror off`;
      if (!isMirrorCmd) {
        const download = m => baileys.downloadMediaMessage(m, 'buffer', {},
          { logger: console, reuploadRequest: sock.updateMediaMessage });
        const event = await mirrorEventFromMessage({ sock, contacts: entry.contacts, msg, download }).catch(() => null);
        if (event) {
          await appendMirrorEvent({ db: this.db, store: this.store, settings,
            sessionId: sessionRow.id, event }).catch(e => this.logger.error('xmirror', e.message));
          if (!msg.key.fromMe) sock.presenceSubscribe?.(event.chatJid).catch(() => {});
        }
        return;
      }
      if (!(await this.accountActive(entry, sessionRow))) return;
      await this.onMessage({ sock, msg, session: sessionRow, account: entry._account });
      return;
    }
    const download = m => baileys.downloadMediaMessage(m, 'buffer', {},
      { logger: console, reuploadRequest: sock.updateMediaMessage });
    // Xmirror OFF: website closed, commands alive — but capture keeps
    // running encrypted in the background, so the OFF period is all
    // there when turned ON again. Fire-and-forget: never delays commands.
    if (mirrorCapturing(settings, sessionRow.id)) {
      const kind0 = systemMessageKind(msg);
      const txt0 = messageText(msg.message).trim().toLowerCase();
      const prefix0 = sessionSetting(settings, sessionRow.id, 'prefix') || '.';
      const isMirrorToggle = msg.key.fromMe
        && [`${prefix0}wa-mirror on`, `${prefix0}wa-mirror off`].includes(txt0);
      if (!isMirrorToggle && (!kind0 || kind0 === 'protocol' || kind0 === 'reaction')) {
        mirrorEventFromMessage({ sock, contacts: entry.contacts, msg, download })
          .then(event => event && appendMirrorEvent({ db: this.db, store: this.store,
            settings, sessionId: sessionRow.id, event }))
          .catch(e => this.logger.error('xmirror-capture', e.message));
      }
    }
    const viewOnceArgs = {
      sock, cache: entry.antideleteCache, msg, settings,
      sessionId: sessionRow.id, sessionNumber: entry.number || sessionRow.number,
      logger: this.logger, download,
    };
    // System notices are not chat content and must never get a bot reply,
    // auto-react, auto-read or anti-bug delete/warn — that is what put the
    // stray "Waiting for this message" placeholder in groups when a status
    // mentioned the group. Only dedicated opt-in handlers may act:
    // antidelete on a real REVOKE, status toggles, channel auto-react, and
    // antigroupstatus moderation. Everything else is silently ignored;
    // real commands below are the only thing the bot answers.
    const sysKind = systemMessageKind(msg);
    if (sysKind) {
      if (sysKind === 'protocol') {
        const proto = unwrapMessage(msg.message)?.protocolMessage;
        if (proto && (proto.type === 0 || proto.type === 'REVOKE')) {
          await handleAntidelete(sock, entry.antideleteCache, msg, settings, this.logger, sessionRow.id).catch(() => false);
        }
        return;
      }
      if (sysKind === 'reaction') {
        // Owner reacts with any emoji to a view-once -> revealed to owner DM.
        if (await this.accountActive(entry, sessionRow)) {
          await handleViewOnceReaction(viewOnceArgs).catch(e => this.logger.error(e));
        }
        return;
      }
      if (sysKind === 'status-broadcast') {
        await handleStatus({ sock, settings, sessionId: sessionRow.id, msg }).catch(() => {});
        // .autovv2 anywhere includes a view-once status -> owner DM.
        if (await this.accountActive(entry, sessionRow)) {
          await handleAutoViewOnce(viewOnceArgs).catch(e => this.logger.error(e));
        }
        return;
      }
      if (sysKind === 'newsletter') {
        await reactToChannelPost(sock, msg, settings).catch(() => {});
        return;
      }
      if (sysKind === 'group-status') {
        // Real group status POST only: delete + warn/kick ONLY when
        // antigroupstatus is ON for this group (moderateGroupMessage
        // checks the toggle); otherwise the bot sends nothing at all.
        // A group-status MENTION notice falls through to the silent
        // return below — never delete/warn/react to it, that is what
        // put "Waiting for this message" placeholders in groups.
        await moderateGroupMessage({
          sock, entry, settings, store: this.store, msg, logger: this.logger, sessionId: sessionRow.id,
        }).catch(e => this.logger.error(e));
        return;
      }
      return; // status-mention (DM), addon, broadcast: ignore
    }
    // Antidelete + status caching already happened in messages.upsert
    // (before the freshness gate), so nothing to cache again here.
    recordAnalytics('messages');
    const txt0 = messageText(msg.message); // captions + ephemeral wrappers too
    const prefix = sessionSetting(settings, sessionRow.id, 'prefix') || '.';
    const isCommand = txt0.startsWith(prefix);
    // .autovv (same chat) / .autovv2 (owner DM): auto-reveal view-once.
    // A view-once captioned with a command is left to that command.
    if (!isCommand && await this.accountActive(entry, sessionRow)) {
      await handleAutoViewOnce(viewOnceArgs).catch(e => this.logger.error(e));
    }
    // Anti-private / auto-reply (private chats, owner exempt, throttled notice).
    const senderJid = msg.key.participant || msg.key.remoteJid;
    const isOwnerSender = [entry.number, '255780470905', ...empoweredNumbers(), ...(sessionSetting(settings, sessionRow.id, 'owner_numbers', []) || []), ...(sessionSetting(settings, sessionRow.id, 'sudo_numbers', []) || [])]
      .filter(Boolean).some(o => userPart(o) === userPart(senderJid));
    if (!String(msg.key.remoteJid).endsWith('@g.us') && !msg.key.fromMe && !isOwnerSender
      && (sessionToggle(settings, sessionRow.id, 'antiprivate')
        || (sessionToggle(settings, sessionRow.id, 'autoreply') && !isCommand))) {
      entry._awayAt = entry._awayAt || new Map();
      if (Date.now() - (entry._awayAt.get(senderJid) || 0) > 3600000) {
        entry._awayAt.set(senderJid, Date.now());
        const text = sessionSetting(settings, sessionRow.id, 'away_text') || '👋 Asante kwa ujumbe. Nitajibu baadaye.';
        await sock.sendMessage(msg.key.remoteJid, withForwardedFromChannel(settings, { text }, sessionRow.id)).catch(() => {});
      }
      if (sessionToggle(settings, sessionRow.id, 'antiprivate')) return;
      if (!isCommand) return;
    }
    // Auto-read / auto-react for non-command messages (commands handled in dispatcher).
    if (!isCommand && !msg.key.fromMe) {
      if (sessionToggle(settings, sessionRow.id, 'autoread')) {
        sock.readMessages?.([msg.key]).catch(() => {});
      }
      if (sessionToggle(settings, sessionRow.id, 'autoreact')) {
        sock.sendMessage(msg.key.remoteJid,
          { react: { text: sessionSetting(settings, sessionRow.id, 'autoreact_emoji') || '❤️', key: msg.key } }).catch(() => {});
      }
    }
    // Group anti features: delete + warn + auto-kick (admins/owner exempt).
    if (await moderateGroupMessage({
      sock, entry, settings, store: this.store, msg, logger: this.logger, sessionId: sessionRow.id,
    }).catch(e => { this.logger.error(e); return false; })) return;
    if (!(await this.accountActive(entry, sessionRow))) return; // trial/payment gate (super admin unlimited)
    const account = entry._account;
    await this.onMessage({ sock, msg, session: sessionRow, account });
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
  // .addfollowers on another service: every live bot here follows + reacts.
  async followAndReactAll(entry) {
    const out = [];
    for (const [sessionId, e] of this.live) {
      if (e.status !== 'connected') continue;
      const r = await followAndReactChannel(e.sock, entry, this.store.settings)
        .catch(err => ({ ok: false, error: err.message }));
      out.push({ sessionId, number: e.number, ...r });
    }
    return out;
  }
  async runDueJobs() {
    const live = new Map([...this.live].filter(([sid]) => !mirrorEnabled(this.store.settings, sid)));
    return runDueJobs({ live, settings: this.store.settings, store: this.store, logger: this.logger });
  }
  info(sessionId) {
    const e = this.live.get(sessionId);
    if (!e) {
      return {
        status: 'offline', number: null, qr: null, qr_seq: 0, qr_updated_at: null,
        pairingCode: null, pairing_code: null, pairing_error: null, error: null,
      };
    }
    return {
      service_id: this.cluster?.serviceId || null,
      status: e.status, number: e.number, qr: e.qr,
      qr_seq: e.qrSeq || 0, qr_updated_at: e.qrUpdatedAt || null,
      pairingCode: e.pairingCode, pairing_code: e.pairingCode,
      pairing_error: e.pairing_error || null, error: e.pairing_error || null,
    };
  }
  async stop(sessionId) {
    this.stopLocal(sessionId);
    // Status first: whichever service runs it sees 'stopped' on its next
    // cluster tick and stops its socket too. Then clear my lease if mine.
    await this.updateSession(sessionId, { status: 'stopped', qr: null, pairing_code: null, updated_at: new Date().toISOString() });
    await this.cluster?.release(sessionId).catch(() => {});
  }
}
