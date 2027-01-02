import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
import { id } from './store.js';
import { HarakaPay, isTzPhone, normalizeTz } from './payments.js';
import { normalizePhone, INVALID_PHONE_MSG } from './phone.js';
import { countCommands } from './commands.js';
import { GAMES } from './games.js';
import { verifyMirrorLogin, loadMirrorRows, mirrorStateForNumber, mirrorEnabled } from './xmirror.js';
import {
  packById, mirrorUnlockState, grantMirrorUnlock, setMirrorUnlockFeatures,
  MIRROR_FEATURES, MIRROR_PACKS,
  saveMirrorPayment, mirrorPaymentById, mirrorPaymentByRef,
} from './xmirrorUnlocks.js';
import { isSuperAdminNumber } from './superAdmin.js';
import { sendMirrorBrowserMessage } from './xmirrorSend.js';
import { apiKeyOk, sendViaXbot, sessionStatus } from './rosterApi.js';

const rootDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.join(rootDir, 'dist');
const assetsDir = path.join(rootDir, 'assets');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

const safeEqual = (a, b) => {
  const ab = Buffer.from(String(a || ''), 'utf8');
  const bb = Buffer.from(String(b || ''), 'utf8');
  if (ab.length !== bb.length || ab.length === 0) return false;
  return crypto.timingSafeEqual(ab, bb);
};

const hashPasscode = (passcode) => {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(passcode), salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
};

const verifyPasscodeHash = (passcode, storedHash) => {
  if (!storedHash || !String(storedHash).startsWith('scrypt:')) return false;
  const [, salt, hex] = String(storedHash).split(':');
  if (!salt || !hex) return false;
  const derived = crypto.scryptSync(String(passcode), salt, 64);
  const expected = Buffer.from(hex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
};

const isBundleEnabled = b => b && b.active !== false;

const buildReceipt = (payment, bundle, account) => ({
  id: payment.id,
  receipt_no: `XBT-${String(payment.id).replace(/^pay_/, '').slice(0, 8).toUpperCase()}`,
  bundle_id: payment.bundle_id,
  bundle: bundle?.label || bundle?.name || payment.bundle_id,
  days: Number(bundle?.days || 0),
  amount_tzs: Number(payment.amount_tzs ?? bundle?.price_tzs ?? bundle?.price ?? 0),
  phone: payment.phone,
  paid_number: account?.paid_number || payment.phone,
  paid_until: account?.paid_until || null,
  extra_numbers: account?.extra_numbers ?? Number(bundle?.extra_numbers || 0),
  provider_ref: payment.provider_ref || null,
  status: payment.status,
  date: payment.created_at || new Date().toISOString(),
});

export function createServer({ cfg, store, sessions, cluster = null }) {
  const pay = new HarakaPay(cfg.harakaKey);
  const adminTokens = new Map(); // token -> { expiresAt }
  const mirrorTokens = new Map(); // token -> { sessionId, number, expiresAt }
  const mirrorLoginFails = new Map(); // number -> { count, until }
  const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;

  const issueAdminToken = () => {
    const token = crypto.randomBytes(32).toString('hex');
    adminTokens.set(token, { expiresAt: Date.now() + TOKEN_TTL_MS });
    return token;
  };

  const checkAdminConfigured = () => Boolean(cfg.adminKey || store.settings.admin_key_hash);

  const verifyAdminPasscode = (passcode) => {
    const value = String(passcode || '');
    if (!value) return false;
    if (cfg.adminKey) return safeEqual(value, cfg.adminKey);
    return verifyPasscodeHash(value, store.settings.admin_key_hash);
  };

  const isAuthorizedAdmin = (req) => {
    const keyHeader = req.headers['x-admin-key'];
    if (keyHeader && verifyAdminPasscode(keyHeader)) return true;
    const auth = String(req.headers.authorization || '');
    if (auth.startsWith('Bearer ')) {
      const token = auth.slice(7).trim();
      const entry = adminTokens.get(token);
      if (entry && entry.expiresAt > Date.now()) return true;
      if (entry) adminTokens.delete(token);
      if (verifyAdminPasscode(token)) return true;
    }
    return false;
  };

  const json = (res, code, obj) => {
    res.writeHead(code, {
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
    });
    res.end(JSON.stringify(obj));
  };

  const readBody = (req, maxBytes = 1024 * 1024) => new Promise((resolve, reject) => {
    let data = '';
    req.on('data', chunk => {
      data += chunk;
      if (data.length > maxBytes) {
        reject(Object.assign(new Error('Ombi ni kubwa mno'), { status: 413 }));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!data) return resolve({});
      try {
        const parsed = JSON.parse(data);
        resolve(parsed && typeof parsed === 'object' ? parsed : {});
      } catch {
        reject(Object.assign(new Error('JSON si sahihi'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });

  const publicAccount = a => a && ({
    id: a.id,
    referral_code: a.referral_code,
    trial_ends_at: a.trial_ends_at || null,
    trial_started: Boolean(a.trial_ends_at),
    trial_state: store.trialState(a),
    paid_until: a.paid_until || null,
    extra_numbers: a.extra_numbers || 0,
    paid_number: a.paid_number || null,
    phone: a.paid_number || null,
    created_at: a.created_at || null,
    active: store.isActive(a),
    allowed_numbers: store.allowedNumbers(a),
  });

  // Session info merged with the Supabase row, so the website gets the
  // pairing code/QR/status even when another service runs the socket.
  async function sessionInfoMerged(sid) {
    const local = sessions.info(sid);
    if (local.status !== 'offline' && (local.pairing_code || local.qr || local.status === 'connected')) return local;
    const row = cluster ? await cluster.sessionRow(sid).catch(() => null)
      : (await store.db.select('xbot_sessions', `?select=*&id=eq.${encodeURIComponent(sid)}`).catch(() => []))?.[0];
    if (!row) return local;
    return {
      ...local,
      status: local.status !== 'offline' ? local.status : row.status,
      number: local.number || row.number || null,
      qr: local.qr || row.qr || null,
      pairingCode: local.pairingCode || row.pairing_code || null,
      pairing_code: local.pairing_code || row.pairing_code || null,
      pairing_error: local.pairing_error || row.pairing_error || null,
      error: local.error || row.pairing_error || null,
      service_id: row.service_id || local.service_id || null,
    };
  }

  async function confirmPayment(payment) {
    if (payment.status === 'paid') return payment;
    if (!cfg.harakaKey) return payment;
    const st = await pay.status(payment.provider_ref || payment.id).catch(() => ({ paid: false }));
    if (!st.paid) return payment;
    const bundle = store.settings.bundles.find(b => b.id === payment.bundle_id);
    const account = await store.accountById(payment.account_id);
    const providerRef = st.raw?.reference || st.raw?.transaction_id || st.raw?.provider_ref || payment.provider_ref || null;
    if (bundle && account) await store.applyPayment(account, bundle, payment.phone);
    await store.db.update('xbot_payments', `?id=eq.${encodeURIComponent(payment.id)}`, {
      status: 'paid',
      ...(providerRef ? { provider_ref: String(providerRef) } : {}),
    });
    return { ...payment, status: 'paid', provider_ref: providerRef };
  }

  // Xmirror pack payment: same gateway, name never shown. On paid, grant
  // the 7-day unlock for that session only (expiry in Supabase settings).
  async function confirmMirrorPayment(payment) {
    if (!payment || payment.status === 'paid') return payment;
    if (!cfg.harakaKey || !payment.provider_ref) return payment;
    const st = await pay.status(payment.provider_ref).catch(() => ({ paid: false, failed: false }));
    if (st.failed) {
      const failed = { ...payment, status: 'failed' };
      await saveMirrorPayment({ store, settings: store.settings, payment: failed }).catch(() => {});
      return failed;
    }
    if (!st.paid) return payment;
    const paid = { ...payment, status: 'paid', paid_at: new Date().toISOString() };
    await saveMirrorPayment({ store, settings: store.settings, payment: paid });
    await grantMirrorUnlock({ store, settings: store.settings, sessionId: payment.session_id, packId: payment.pack_id });
    return paid;
  }

  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      const p = url.pathname;

      // ---------- Xmirror (WhatsApp Mirror, encrypted) ----------
      // Username = number, password = generated key. Server only verifies
      // and serves ciphertext; decryption happens in the browser.
      const manifestMatch = p.match(/^\/api\/wa-mirror\/(\d+)\/manifest\.webmanifest$/);
      if (manifestMatch && req.method === 'GET') {
        const num = manifestMatch[1];
        res.writeHead(200, { 'Content-Type': 'application/manifest+json', 'Cache-Control': 'no-cache' });
        return res.end(JSON.stringify({
          name: 'Xmirror', short_name: 'Xmirror',
          description: 'WhatsApp Mirror — chats zako, zimesimbwa (encrypted).',
          id: `/wa-mirror/${num}/`, start_url: `/wa-mirror/${num}/`, scope: '/',
          display: 'standalone', orientation: 'portrait',
          background_color: '#071412', theme_color: '#075e54', lang: 'sw',
          icons: [
            { src: '/icons/xmirror-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
            { src: '/icons/xmirror-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
            { src: '/icons/xmirror-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        }));
      }
      const mirrorMatch = p.match(/^\/api\/wa-mirror\/(\d+)\/(status|login|logout|data|unlocks|pay|send)(?:\/([A-Za-z0-9_-]+))?$/);
      if (mirrorMatch) {
        const [, number, action, subId] = mirrorMatch;
        // Public status: the website shows the beautiful OFF screen (no
        // login) while Xmirror is off. Capture keeps running encrypted.
        if (action === 'status' && req.method === 'GET') {
          const st = mirrorStateForNumber(store.settings, number);
          return json(res, 200, { exists: Boolean(st), enabled: Boolean(st?.enabled) });
        }
        if (action === 'login' && req.method === 'POST') {
          const st0 = mirrorStateForNumber(store.settings, number);
          if (st0 && !st0.enabled) {
            return json(res, 403, { error: 'Xmirror is off', off: true });
          }
          const fails = mirrorLoginFails.get(number);
          if (fails && fails.until > Date.now()) return json(res, 429, { error: 'Majaribio mengi. Subiri dakika 5.' });
          const b = await readBody(req);
          const hit = verifyMirrorLogin(store.settings, number, b.password || '');
          if (!hit) {
            const count = (fails?.count || 0) + 1;
            mirrorLoginFails.set(number, { count, until: count >= 5 ? Date.now() + 5 * 60 * 1000 : 0 });
            return json(res, 401, { error: 'Password si sahihi au Xmirror haijawashwa.' });
          }
          mirrorLoginFails.delete(number);
          const token = crypto.randomBytes(32).toString('hex');
          mirrorTokens.set(token, { sessionId: hit.sessionId, number, expiresAt: Number.MAX_SAFE_INTEGER }); // login forever, until sign out
          return json(res, 200, { token, number, salt: hit.salt,
            unlocks: mirrorUnlockState(store.settings, hit.sessionId, Date.now(), { free: isSuperAdminNumber(number) }) });
        }
        if (action === 'logout' && req.method === 'POST') {
          const t = String(req.headers.authorization || '').replace(/^Bearer /, '').trim();
          mirrorTokens.delete(t);
          return json(res, 200, { ok: true });
        }
        const auth = String(req.headers.authorization || '');
        const entry = auth.startsWith('Bearer ') ? mirrorTokens.get(auth.slice(7).trim()) : null;
        if (!entry || entry.number !== number || entry.expiresAt <= Date.now()) {
          return json(res, 401, { error: 'Ingia tena.' });
        }
        // OFF: no data/send/pay — website shows the OFF screen. The kept
        // login token stays valid and works again when turned ON.
        if (!mirrorEnabled(store.settings, entry.sessionId)) {
          return json(res, 403, { error: 'Xmirror is off', off: true });
        }
        if (action === 'data' && req.method === 'GET') {
          const free = isSuperAdminNumber(number);
          const rows = await loadMirrorRows({ db: store.db, settings: store.settings, sessionId: entry.sessionId, free });
          return json(res, 200, { rows, unlocks: mirrorUnlockState(store.settings, entry.sessionId, Date.now(), { free }) });
        }
        if (action === 'send' && req.method === 'POST') {
          // Paid forever access: send a WhatsApp message from the browser.
          try {
            // Media rides base64 JSON: 25 MB file ~= 34 MB body.
            const b = await readBody(req, 36 * 1024 * 1024);
            const out = await sendMirrorBrowserMessage({
              sessions, store, sessionId: entry.sessionId, number, body: b,
              free: isSuperAdminNumber(number),
            });
            return json(res, 200, out);
          } catch (e) {
            return json(res, e.status || 500, { error: e.message,
              ...(e.pack_id ? { pack_id: e.pack_id, price_tzs: e.price_tzs, forever: true } : {}) });
          }
        }
        if (action === 'unlocks' && req.method === 'GET') {
          return json(res, 200, { unlocks: mirrorUnlockState(store.settings, entry.sessionId, Date.now(), { free: isSuperAdminNumber(number) }) });
        }
        if (action === 'pay' && req.method === 'POST' && !subId) {
          if (isSuperAdminNumber(number)) {
            return json(res, 200, { free: true, message: 'Owner: kila kitu ni bure.',
              unlocks: mirrorUnlockState(store.settings, entry.sessionId, Date.now(), { free: true }) });
          }
          const b = await readBody(req);
          const pack = packById(b.pack_id || b.packId || '');
          if (!pack) return json(res, 400, { error: 'Kifurushi si sahihi.' });
          if (!isTzPhone(b.phone || '')) return json(res, 400, { error: 'Weka namba sahihi ya Tanzania (mfano 0712 345 678).' });
          if (!cfg.harakaKey) return json(res, 503, { error: 'Huduma ya malipo haijawekwa kwa sasa.' });
          const payment = {
            id: id('xmp_'), session_id: entry.sessionId, number,
            pack_id: pack.id, amount_tzs: pack.price_tzs,
            phone: normalizeTz(b.phone), status: 'pending',
            provider_ref: null, created_at: new Date().toISOString(),
          };
          await saveMirrorPayment({ store, settings: store.settings, payment });
          let out;
          try {
            out = await pay.collect({
              phone: payment.phone, amount: pack.price_tzs,
              description: pack.forever ? `Xmirror ${pack.label} milele` : `Xmirror ${pack.label} siku 7`,
              webhookUrl: `https://${store.settings.site_domain || 'xbot.lupinverse.site'}/api/pay/webhook`,
            });
          } catch (err) {
            await saveMirrorPayment({ store, settings: store.settings,
              payment: { ...payment, status: 'failed' } }).catch(() => {});
            throw err;
          }
          if (out?.order_id) {
            payment.provider_ref = String(out.order_id);
            await saveMirrorPayment({ store, settings: store.settings, payment });
          }
          return json(res, 200, { payment,
            message: 'Ombi limetumwa. Angalia simu yako, thibitisha malipo kwa PIN.' });
        }
        if (action === 'pay' && req.method === 'GET' && subId) {
          const found = mirrorPaymentById(store.settings, subId);
          if (!found || found.session_id !== entry.sessionId) {
            return json(res, 404, { error: 'Malipo hayakupatikana' });
          }
          const payment = await confirmMirrorPayment(found);
          return json(res, 200, { payment,
            unlocks: mirrorUnlockState(store.settings, entry.sessionId, Date.now(), { free: isSuperAdminNumber(number) }) });
        }
        return json(res, 405, { error: 'Method hairuhusiwi' });
      }

      // ---------- Integration API v1 (Roster uses XBOT directly) ----------
      if (p.startsWith('/api/v1/')) {
        if (!cfg.apiKey) return json(res, 503, { error: 'XBOT_API_KEY haijawekwa' });
        if (!apiKeyOk(req, cfg.apiKey)) return json(res, 401, { error: 'API key si sahihi' });
        if (p === '/api/v1/health' && req.method === 'GET')
          return json(res, 200, { ok: true, bot: store.settings.bot_name || 'XBOT' });
        const st = p.match(/^\/api\/v1\/sessions\/(\+?\d+)\/status$/);
        if (st && req.method === 'GET')
          return json(res, 200, await sessionStatus({ sessions, store, number: st[1] }));
        if (p === '/api/v1/messages' && req.method === 'POST') {
          const b = await readBody(req);
          return json(res, 201, await sendViaXbot({ sessions, store, payload: b }));
        }
        if (p === '/api/v1/messages/batch' && req.method === 'POST') {
          const b = await readBody(req);
          const items = Array.isArray(b.messages) ? b.messages.slice(0, 100) : [];
          const results = [];
          for (const m of items) {
            try { results.push({ ok: true, ...(await sendViaXbot({ sessions, store, payload: m })) }); }
            catch (e) { results.push({ ok: false, error: e.message }); }
          }
          return json(res, 200, { results });
        }
        if (p === '/api/v1/webhooks' && req.method === 'POST') {
          const b = await readBody(req);
          if (!/^https:\/\//.test(String(b.url || ''))) return json(res, 400, { error: 'Webhook url lazima https' });
          const hooks = (store.settings.integration_webhooks || []).filter(h => h.url !== b.url);
          hooks.push({ url: b.url, events: Array.isArray(b.events) ? b.events : ['message.receipt'] });
          await store.setSetting('integration_webhooks', hooks);
          return json(res, 201, { ok: true, webhooks: hooks.length });
        }
        return json(res, 404, { error: 'Haikupatikana' });
      }

      // ---------- Public Platform Metadata ----------
      if (p === '/api/health') return json(res, 200, { ok: true, bot: store.settings.bot_name || 'XBOT', service_id: cluster?.serviceId || cfg.serviceId || 'xbot-1', cluster: cluster ? cluster.available !== false : false, commands: countCommands() });

      if (p === '/api/meta') {
        const s = store.publicSettings();
        return json(res, 200, {
          bot_name: s.bot_name || 'XBOT',
          owner_name: s.owner_name || 'MICKNELLA',
          version: s.version || '1.0.0',
          site_domain: s.site_domain || 'xbot.lupinverse.site',
          logo_url: s.logo_url || '',
          theme_accent: s.theme_accent || 'cyan',
          prefix: s.prefix || '.',
          command_count: countCommands(),
          trial_days: Number(s.trial_days ?? 3),
          trial_enabled: s.trial_enabled !== false,
          trial_activation_mode: s.trial_activation_mode || 'first_connect',
          trial_expiry_behavior: s.trial_expiry_behavior || 'pause',
          referral_enabled: s.referral_enabled !== false,
          referral_reward_days: Number(s.referral_reward_days ?? 7),
          referral_max_rewards: Number(s.referral_max_rewards ?? 0),
          referral_require_paid: s.referral_require_paid !== false,
          referral_note: s.referral_note || '',
          free_numbers: Number(s.free_numbers ?? 1),
          maintenance_mode: Boolean(s.maintenance_mode),
          maintenance_message: s.maintenance_message || 'Mfumo upo kwenye matengenezo mafupi. Tafadhali jaribu tena baadaye.',
          notifications_enabled: s.notifications_enabled !== false,
          feature_games: s.feature_games !== false,
          feature_referrals: s.feature_referrals !== false,
          feature_qr: s.feature_qr !== false,
          feature_pairing_code: s.feature_pairing_code !== false,
          main_channel: s.main_channel || null,
          auto_react: s.auto_react || { enabled: true, emojis: ['❤️','🔥','👏','😍','🎉','💯','🙌','😂','🤩','👍'] },
          payment_configured: Boolean(cfg.harakaKey),
          ai_configured: Boolean(cfg.groqApiKey),
          games: GAMES,
        });
      }

      if (p === '/api/bundles') {
        const bundles = (store.settings.bundles || []).filter(isBundleEnabled);
        return json(res, 200, {
          bundles,
          trial_days: Number(store.settings.trial_days ?? 3),
          referral_reward_days: Number(store.settings.referral_reward_days ?? 7),
          free_numbers: Number(store.settings.free_numbers ?? 1),
        });
      }

      // ---------- Automatic Anonymous Account ----------
      if (p === '/api/account/auto' && req.method === 'POST') {
        const b0 = await readBody(req);
        const fingerprint = b0.fingerprint ? String(b0.fingerprint).slice(0, 128) : null;
        const ref = b0.ref || b0.referralCode || null;
        const existingId = b0.accountId || b0.account_id || null;
        const r = await store.autoAccount(fingerprint, ref, existingId);
        return json(res, 200, { account: publicAccount(r.account), recovery_code: r.recovery, created: r.created });
      }

      if (p === '/api/account/recover' && req.method === 'POST') {
        const b1 = await readBody(req);
        const code = b1.code || b1.recoveryCode || b1.phone;
        const a = await store.recover(code || '');
        return a
          ? json(res, 200, { account: publicAccount(a) })
          : json(res, 404, { error: 'Akaunti haikupatikana. Angalia code au namba uliyoweka.' });
      }

      // ---------- Notifications, Activity & Preferences ----------
      if (p === '/api/notifications' && req.method === 'GET') {
        const accountId = url.searchParams.get('account_id') || url.searchParams.get('accountId') || '';
        const a = await store.accountById(accountId);
        if (!a) return json(res, 404, { error: 'Akaunti haikupatikana' });
        const list = await store.notificationsOf(a.id);
        const unread = list.filter(n => !n.read).length;
        return json(res, 200, { notifications: list, unread });
      }

      if (p === '/api/notifications/read' && req.method === 'POST') {
        const b = await readBody(req);
        const accountId = b.account_id || b.accountId || '';
        const a = await store.accountById(accountId);
        if (!a) return json(res, 404, { error: 'Akaunti haikupatikana' });
        const next = await store.markNotificationsRead(a.id, b.all ? null : b.id || null);
        return json(res, 200, { notifications: next, unread: next.filter(n => !n.read).length });
      }

      if (p === '/api/activity' && req.method === 'GET') {
        const accountId = url.searchParams.get('account_id') || url.searchParams.get('accountId') || '';
        const sid = url.searchParams.get('session_id') || url.searchParams.get('sessionId') || null;
        const a = await store.accountById(accountId);
        if (!a) return json(res, 404, { error: 'Akaunti haikupatikana' });
        const events = await store.botEventsOf(a.id, sid);
        return json(res, 200, { events });
      }

      if (p === '/api/preferences' && req.method === 'GET') {
        const accountId = url.searchParams.get('account_id') || url.searchParams.get('accountId') || '';
        const a = await store.accountById(accountId);
        if (!a) return json(res, 404, { error: 'Akaunti haikupatikana' });
        const preferences = await store.preferencesOf(a.id);
        return json(res, 200, { preferences });
      }

      if (p === '/api/preferences' && req.method === 'POST') {
        const b = await readBody(req);
        const accountId = b.account_id || b.accountId || '';
        const a = await store.accountById(accountId);
        if (!a) return json(res, 404, { error: 'Akaunti haikupatikana' });
        const preferences = await store.setPreferences(a.id, b.preferences || b);
        return json(res, 200, { preferences });
      }

      if (p === '/api/me') {
        const a = await store.accountById(url.searchParams.get('account_id') || url.searchParams.get('accountId') || '');
        if (!a) return json(res, 404, { error: 'Akaunti haikupatikana' });
        const [list, refs, notifications] = await Promise.all([
          store.sessionsOf(a.id),
          store.db.select('xbot_referrals', `?select=*&referrer_id=eq.${encodeURIComponent(a.id)}`).catch(() => []),
          store.notificationsOf(a.id).catch(() => []),
        ]);
        const rewarded = (refs || []).filter(r => r.rewarded).length;
        const rewardDays = Number(store.settings.referral_reward_days ?? 7);
        return json(res, 200, {
          account: publicAccount(a),
          sessions: list.map(s => ({ ...s, live: sessions.info(s.id), status: sessions.info(s.id).status !== 'offline' ? sessions.info(s.id).status : s.status })),
          referral: { code: a.referral_code, invited: (refs || []).length, rewarded, reward_days: rewardDays, earned_days: rewarded * rewardDays },
          unread_notifications: (notifications || []).filter(n => !n.read).length,
        });
      }

      // ---------- Sessions / WhatsApp Pairing ----------
      if ((p === '/api/connect' || p === '/api/sessions') && req.method === 'POST') {
        const bb = await readBody(req);
        const accountId = bb.account_id || bb.accountId;
        const method = bb.method === 'qr' ? 'qr' : 'pairing';
        const phone = bb.phone ? normalizePhone(bb.phone) : null;
        if (bb.phone && !phone) return json(res, 400, { error: INVALID_PHONE_MSG, pairing_error: INVALID_PHONE_MSG, status: 'failed' });
        if (method === 'pairing' && !phone) return json(res, 400, { error: INVALID_PHONE_MSG, pairing_error: INVALID_PHONE_MSG, status: 'failed' });
        const a = await store.accountById(accountId || '');
        if (!a) return json(res, 404, { error: 'Akaunti haikupatikana' });
        if (!store.isActive(a, phone)) return json(res, 402, { error: 'Muda wa trial au kifurushi umeisha. Lipia kifurushi kuendelea.' });
        // One free trial per number ever: used + expired + unpaid = must pay.
        if (phone) {
          const canPair = await store.canPairNumber?.(a, phone).catch(() => ({ ok: true })) ?? { ok: true };
          if (!canPair.ok) {
            return json(res, 402, {
              error: 'Namba hii tayari ilitumia siku za majaribio (trial). Lipia kifurushi kuendelea kuitumia.',
              trial_used: true, premium: true, status: 'failed',
            });
          }
        }
        const existing = await store.sessionsOf(a.id);
        const active = existing.filter(x => x.status === 'connected'
          || (['pairing', 'connecting'].includes(x.status)
            && Date.now() - Date.parse(x.updated_at || x.created_at || 0) < 10 * 60 * 1000));
        if (active.length >= store.allowedNumbers(a, phone)) {
          return json(res, 402, { error: 'Umefikia kikomo cha namba zinazoruhusiwa. Lipia kifurushi kikubwa kuongeza namba.', premium: true });
        }
        for (const stale of existing.filter(x => !active.includes(x))) {
          await sessions.stop(stale.id).catch(() => {});
          await store.db.remove('xbot_sessions', `?id=eq.${encodeURIComponent(stale.id)}`).catch(() => {});
        }
        // Least-loaded alive Render service runs this session.
        const assignedService = cluster ? await cluster.assignService().catch(() => cluster.serviceId) : null;
        const row = { id: id('ses_'), account_id: a.id, number: phone, status: 'pairing' };
        if (cluster && cluster.available !== false) {
          Object.assign(row, { service_id: assignedService, method, pairing_code: null, qr: null, pairing_error: null });
        }
        try {
          await store.db.insert('xbot_sessions', row);
        } catch (e) {
          if (!row.service_id) throw e;
          // sql/004 not run yet: insert the core row, run locally.
          delete row.service_id; delete row.method; delete row.pairing_code; delete row.qr; delete row.pairing_error;
          if (cluster) cluster.available = false;
          await store.db.insert('xbot_sessions', row);
        }
        await store.addBotEvent?.(a.id, {
          sessionId: row.id,
          type: 'pairing',
          title: 'Maandalizi ya muunganiko',
          message: method === 'qr' ? 'QR code imetengenezwa.' : `Pairing code imeombwa kwa ${phone || 'namba'}.`,
          number: phone,
        }).catch(() => {});
        if (cluster && cluster.available !== false && assignedService !== cluster.serviceId) {
          // Another service owns it; its cluster tick starts pairing and the
          // code/QR lands on the session row for the website to poll.
          return json(res, 200, {
            session: { ...row, status: 'pairing', pairing_code: null, pairingCode: null, pairing_error: null, qr: null },
            status: 'pairing', service_id: assignedService,
            pairing_code: null, pairingCode: null, pairing_error: null, qr: null, qr_seq: 0, qr_updated_at: null,
          });
        }
        const entry = await sessions.start(row, phone, { method });
        const qr = entry.qr ? await QRCode.toDataURL(entry.qr) : null;
        const session = {
          ...row,
          status: entry.status,
          number: entry.number || phone,
          pairing_code: entry.pairingCode,
          pairingCode: entry.pairingCode,
          pairing_error: entry.pairing_error || null,
          error: entry.pairing_error || null,
          qr,
          qr_seq: entry.qrSeq || 0,
          qr_updated_at: entry.qrUpdatedAt || null,
        };
        if (entry.pairing_error && !entry.pairingCode && !qr) {
          return json(res, 502, {
            error: entry.pairing_error,
            pairing_error: entry.pairing_error,
            status: entry.status,
            session,
            pairing_code: null,
            qr: null,
            qr_seq: entry.qrSeq || 0,
            qr_updated_at: entry.qrUpdatedAt || null,
          });
        }
        return json(res, 200, {
          session,
          status: entry.status,
          pairing_code: entry.pairingCode,
          pairingCode: entry.pairingCode,
          pairing_error: entry.pairing_error || null,
          qr,
          qr_seq: entry.qrSeq || 0,
          qr_updated_at: entry.qrUpdatedAt || null,
        });
      }

      if (p === '/api/sessions' && req.method === 'GET') {
        const a = await store.accountById(url.searchParams.get('account_id') || url.searchParams.get('accountId') || '');
        if (!a) return json(res, 404, { error: 'Akaunti haikupatikana' });
        const list = await store.sessionsOf(a.id);
        return json(res, 200, {
          sessions: list.map(s => {
            const live = sessions.info(s.id);
            return { ...s, live, status: live.status !== 'offline' ? live.status : s.status };
          }),
          allowed_numbers: store.allowedNumbers(a),
          active: store.isActive(a),
        });
      }

      if (p.startsWith('/api/session/')) {
        const sid = p.split('/')[3];
        const info = await sessionInfoMerged(sid);
        const qr = info.qr ? await QRCode.toDataURL(info.qr) : null;
        return json(res, 200, { ...info, qr, session: { id: sid, ...info, qr } });
      }

      if (p.startsWith('/api/sessions/')) {
        const sid = p.split('/')[3];
        if (req.method === 'DELETE') {
          const reqAcc = url.searchParams.get('account_id') || url.searchParams.get('accountId');
          let sessionRow = null;
          if (reqAcc && !isAuthorizedAdmin(req)) {
            const rows = await store.db.select('xbot_sessions', `?select=account_id,number&id=eq.${encodeURIComponent(sid)}`);
            sessionRow = rows?.[0] || null;
            if (sessionRow && sessionRow.account_id !== reqAcc) {
              return json(res, 403, { error: 'Huna ruhusa ya kufuta session hii' });
            }
          }
          await sessions.stop(sid);
          await store.db.remove('xbot_sessions', `?id=eq.${encodeURIComponent(sid)}`);
          if (sessionRow?.account_id) {
            await store.addBotEvent?.(sessionRow.account_id, {
              sessionId: sid,
              type: 'disconnected',
              title: 'Bot imetenganishwa',
              message: sessionRow.number ? `Namba ${sessionRow.number} imetenganishwa na mtumiaji.` : 'Bot imetenganishwa.',
              number: sessionRow.number || null,
            }).catch(() => {});
          }
          return json(res, 200, { ok: true });
        }
        const info = await sessionInfoMerged(sid);
        const qr = info.qr ? await QRCode.toDataURL(info.qr) : null;
        return json(res, 200, {
          session: { id: sid, ...info, qr },
          ...info,
          qr,
          pairing_code: info.pairingCode,
          pairing_error: info.pairing_error,
        });
      }

      // ---------- Payments & Receipts (Tanzania) ----------
      if (p === '/api/payments' && req.method === 'GET') {
        const accountId = url.searchParams.get('account_id') || url.searchParams.get('accountId') || '';
        const a = await store.accountById(accountId);
        if (!a) return json(res, 404, { error: 'Akaunti haikupatikana' });
        const list = await store.paymentsOf(a.id);
        const enriched = list.map(payment => {
          const bundle = store.settings.bundles.find(b => b.id === payment.bundle_id) || null;
          return {
            ...payment,
            bundle_label: bundle?.label || bundle?.name || payment.bundle_id,
            receipt: payment.status === 'paid' ? buildReceipt(payment, bundle, a) : null,
          };
        });
        return json(res, 200, { payments: enriched, paid_number: a.paid_number || null });
      }

      if (p.startsWith('/api/receipt/') && req.method === 'GET') {
        const paymentId = p.split('/')[3];
        const payment = await store.paymentById(paymentId);
        if (!payment) return json(res, 404, { error: 'Risiti haikupatikana' });
        const reqAcc = url.searchParams.get('account_id') || url.searchParams.get('accountId');
        if (!isAuthorizedAdmin(req) && reqAcc && payment.account_id !== reqAcc) {
          return json(res, 403, { error: 'Huna ruhusa ya kuona risiti hii' });
        }
        if (payment.status !== 'paid') return json(res, 409, { error: 'Malipo haya hayajathibitishwa bado' });
        const bundle = store.settings.bundles.find(b => b.id === payment.bundle_id) || null;
        const account = await store.accountById(payment.account_id).catch(() => null);
        return json(res, 200, { receipt: buildReceipt(payment, bundle, account) });
      }

      if (p === '/api/pay' && req.method === 'POST') {
        const bp = await readBody(req);
        const accountId = bp.account_id || bp.accountId;
        const bundleId = bp.bundle_id || bp.bundleId;
        const phone = bp.phone;
        const a = await store.accountById(accountId || '');
        const bundle = (store.settings.bundles || []).find(b => b.id === bundleId && isBundleEnabled(b));
        if (!a || !bundle) return json(res, 400, { error: 'Kifurushi au akaunti si sahihi' });
        if (!isTzPhone(phone || '')) return json(res, 400, { error: 'Weka namba sahihi ya Tanzania (mfano 0712 345 678).' });
        if (!cfg.harakaKey) return json(res, 503, { error: 'Huduma ya malipo haijawekwa kwa sasa.' });
        const amount = Number(bundle.price_tzs ?? bundle.price ?? 0);
        const payment = {
          id: id('pay_'),
          account_id: a.id,
          bundle_id: bundleId,
          amount_tzs: amount,
          phone: normalizeTz(phone),
          status: 'pending',
        };
        await store.db.insert('xbot_payments', payment);
        let out;
        try {
          out = await pay.collect({ phone: payment.phone, amount, description: `XBOT ${bundle.label || bundleId} bundle`, webhookUrl: `https://${store.settings.site_domain || 'xbot.lupinverse.site'}/api/pay/webhook` });
        } catch (err) {
          await store.db.update('xbot_payments', `?id=eq.${encodeURIComponent(payment.id)}`, { status: 'failed' }).catch(() => {});
          await store.addNotification?.(a.id, {
            type: 'payment_failed',
            title: 'Malipo yameshindikana',
            message: err instanceof Error ? err.message : 'Ombi la malipo halikuweza kukamilika.',
          }).catch(() => {});
          throw err;
        }
        const providerRef = out?.order_id || out?.reference || out?.transaction_id || null;
        if (providerRef) {
          await store.db.update('xbot_payments', `?id=eq.${encodeURIComponent(payment.id)}`, { provider_ref: String(providerRef) });
          payment.provider_ref = String(providerRef);
        }
        return json(res, 200, { payment, message: 'Ombi limetumwa. Angalia simu yako, thibitisha malipo kwa PIN.' });
      }

      if (p === '/api/pay/webhook' && req.method === 'POST') {
        const b = await readBody(req);
        const oid = String(b.order_id || b.orderId || '').trim();
        if (!oid) return json(res, 200, { ok: true });
        let rows = await store.db.select('xbot_payments', `?select=*&provider_ref=eq.${encodeURIComponent(oid)}`);
        if (!rows?.[0]) rows = await store.db.select('xbot_payments', `?select=*&id=eq.${encodeURIComponent(oid)}`);
        if (rows?.[0]) await confirmPayment(rows[0]);
        const mirrorPay = mirrorPaymentByRef(store.settings, oid) || mirrorPaymentById(store.settings, oid);
        if (mirrorPay) await confirmMirrorPayment(mirrorPay);
        return json(res, 200, { ok: true });
      }

      if (p.startsWith('/api/pay/') && req.method === 'GET') {
        const pid = p.split('/')[3];
        const rows = await store.db.select('xbot_payments', `?select=*&id=eq.${encodeURIComponent(pid)}`);
        if (!rows?.[0]) return json(res, 404, { error: 'Malipo hayakupatikana' });
        const payment = await confirmPayment(rows[0]);
        const bundle = store.settings.bundles.find(b => b.id === payment.bundle_id) || null;
        const account = await store.accountById(payment.account_id).catch(() => null);
        return json(res, 200, {
          payment,
          receipt: payment.status === 'paid' ? buildReceipt(payment, bundle, account) : null,
        });
      }

      // ---------- Referrals ----------
      if (p === '/api/referral') {
        const a = await store.accountById(url.searchParams.get('account_id') || url.searchParams.get('accountId') || '');
        if (!a) return json(res, 404, { error: 'Akaunti haikupatikana' });
        const [refs, allAccounts, allPayments] = await Promise.all([
          store.db.select('xbot_referrals', `?select=*&referrer_id=eq.${encodeURIComponent(a.id)}&order=created_at.desc`).catch(() => []),
          store.db.select('xbot_accounts', '?select=id,paid_until,created_at').catch(() => []),
          store.db.select('xbot_payments', '?select=account_id,status').catch(() => []),
        ]);
        const safeRefs = (refs || []).filter(r => r.referee_id !== a.id);
        const accSet = new Set((allAccounts || []).map(x => x.id));
        const paidAccSet = new Set((allPayments || []).filter(x => x.status === 'paid').map(x => x.account_id));
        const rewarded = safeRefs.filter(r => r.rewarded).length;
        const pending = safeRefs.filter(r => !r.rewarded).length;
        const rewardDays = Number(store.settings.referral_reward_days ?? 7);
        const maxRewards = Number(store.settings.referral_max_rewards ?? 0);
        return json(res, 200, {
          code: a.referral_code,
          referral_code: a.referral_code,
          campaign_enabled: store.settings.referral_enabled !== false,
          require_paid: store.settings.referral_require_paid !== false,
          max_rewards: maxRewards,
          note: store.settings.referral_note || '',
          invited: safeRefs.length,
          pending,
          paid: safeRefs.filter(r => paidAccSet.has(r.referee_id) || r.rewarded).length,
          rewarded,
          reward_days: rewardDays,
          earned_days: rewarded * rewardDays,
          referrals: safeRefs.map(r => {
            const rawId = String(r.referee_id || '').replace(/^acc_/, '').toUpperCase();
            const privateLabel = rawId ? `XBT-••${rawId.slice(-4)}` : 'XBT-••••';
            const hasPaid = paidAccSet.has(r.referee_id) || Boolean(r.rewarded);
            return {
              id: r.id,
              referee_short: privateLabel,
              registered: accSet.has(r.referee_id) || true,
              payment_status: hasPaid ? 'paid' : 'pending',
              rewarded: Boolean(r.rewarded),
              reward_days: r.rewarded ? rewardDays : 0,
              created_at: r.created_at || null,
            };
          }),
        });
      }

      // ---------- Admin Auth (Server-Side) ----------
      if (p === '/api/admin/auth/status' && req.method === 'GET') {
        return json(res, 200, {
          configured: checkAdminConfigured(),
          env_configured: Boolean(cfg.adminKey),
          authenticated: isAuthorizedAdmin(req),
          owner_name: store.settings.owner_name || 'MICKNELLA',
        });
      }

      if (p === '/api/admin/auth/setup' && req.method === 'POST') {
        if (checkAdminConfigured()) {
          return json(res, 409, { error: 'Admin password tayari imewekwa.' });
        }
        const b = await readBody(req);
        const passcode = String(b.passcode || '').trim();
        if (passcode.length < 6) return json(res, 400, { error: 'Weka nenosiri lenye angalau herufi 6.' });
        const hashed = hashPasscode(passcode);
        await store.setSetting('admin_key_hash', hashed);
        const token = issueAdminToken();
        return json(res, 200, { ok: true, token, owner_name: store.settings.owner_name || 'MICKNELLA' });
      }

      if (p === '/api/admin/auth/login' && req.method === 'POST') {
        if (!checkAdminConfigured()) {
          return json(res, 409, { error: 'Admin password haijawekwa bado. Weka mpya kwanza.' });
        }
        const b = await readBody(req);
        if (!verifyAdminPasscode(b.passcode || b.key || '')) {
          return json(res, 401, { error: 'Nenosiri la admin si sahihi.' });
        }
        const token = issueAdminToken();
        return json(res, 200, { ok: true, token, owner_name: store.settings.owner_name || 'MICKNELLA' });
      }

      if (p === '/api/admin/auth/logout' && req.method === 'POST') {
        const auth = String(req.headers.authorization || '');
        if (auth.startsWith('Bearer ')) adminTokens.delete(auth.slice(7).trim());
        return json(res, 200, { ok: true });
      }

      // ---------- Protected Admin API ----------
      if (p.startsWith('/api/admin/')) {
        if (!isAuthorizedAdmin(req)) return json(res, 401, { error: 'Huna ruhusa ya admin. Ingia tena.' });

        if (['/api/admin/users', '/api/admin/sessions', '/api/admin/payments'].includes(p)) {
          const table = p.endsWith('users') ? 'xbot_accounts' : p.endsWith('sessions') ? 'xbot_sessions' : 'xbot_payments';
          const rows = (await store.db.select(table, '?select=*&order=created_at.desc&limit=200')) || [];
          const safeRows = p.endsWith('users')
            ? rows.map(r => publicAccount(r))
            : p.endsWith('sessions')
              ? rows.map(s => ({ ...s, live_status: sessions.info(s.id).status !== 'offline' ? sessions.info(s.id).status : s.status }))
              : rows;
          return json(res, 200, { [p.split('/')[3]]: safeRows, rows: safeRows });
        }

        if (p === '/api/admin/services' && req.method === 'GET') {
          const services = cluster ? await cluster.listServices().catch(() => []) : [];
          const sess = (await store.db.select('xbot_sessions', '?select=service_id,status&limit=5000').catch(() => [])) || [];
          const enriched = services.map(svc => ({
            ...svc,
            active_sessions: sess.filter(x => x.service_id === svc.id && ['pairing', 'connecting', 'connected'].includes(x.status)).length,
            connected_sessions: sess.filter(x => x.service_id === svc.id && x.status === 'connected').length,
          }));
          return json(res, 200, { services: enriched, rows: enriched, service_id: cluster?.serviceId || null, cluster: cluster ? cluster.available !== false : false });
        }

        if (p === '/api/admin/used-numbers' && req.method === 'GET') {
          const rows = (await store.db.select('xbot_used_numbers', '?select=*&order=last_paired_at.desc&limit=500').catch(() => [])) || [];
          const enriched = rows.map(r => ({
            ...r,
            trial_state: !r.trial_ends_at ? 'not_started' : Date.parse(r.trial_ends_at) > Date.now() ? 'trial' : 'used',
          }));
          return json(res, 200, { used_numbers: enriched, rows: enriched });
        }

        if (p === '/api/admin/referrals' && req.method === 'GET') {
          const [refs, accounts] = await Promise.all([
            store.db.select('xbot_referrals', '?select=*&order=created_at.desc&limit=200').catch(() => []),
            store.db.select('xbot_accounts', '?select=*&limit=200').catch(() => []),
          ]);
          const accMap = new Map((accounts || []).map(a => [a.id, a]));
          const rows = (refs || []).map(r => ({
            ...r,
            referrer_code: accMap.get(r.referrer_id)?.referral_code || r.referrer_id,
            referee_number: accMap.get(r.referee_id)?.paid_number || null,
            reward_days: Number(store.settings.referral_reward_days ?? 7),
          }));
          return json(res, 200, { referrals: rows, rows, reward_days: Number(store.settings.referral_reward_days ?? 7) });
        }

        if (p === '/api/admin/bundles' && req.method === 'GET') {
          return json(res, 200, { bundles: store.settings.bundles || [] });
        }

        if (p.startsWith('/api/admin/bundles/') && req.method === 'DELETE') {
          const bid = p.split('/')[4];
          const next = (store.settings.bundles || []).filter(x => x.id !== bid);
          await store.setSetting('bundles', next);
          return json(res, 200, { bundles: next });
        }

        if (p.startsWith('/api/admin/bundles')) {
          const b = await readBody(req);
          const bundles = [...(store.settings.bundles || [])];
          const bid = p.split('/')[4] || b.id;
          const i = bundles.findIndex(x => x.id === bid);
          const price = Number(b.price_tzs ?? b.price ?? (i >= 0 ? bundles[i].price_tzs : 0));
          const label = String(b.label || b.name || (i >= 0 ? bundles[i].label : 'Kifurushi')).trim();
          const featured = Boolean(b.featured ?? (i >= 0 ? bundles[i].featured : false));
          const item = {
            ...(i >= 0 ? bundles[i] : {}),
            ...b,
            id: bid || id('bundle_'),
            label,
            name: label,
            days: Number(b.days ?? (i >= 0 ? bundles[i].days : 1)),
            price_tzs: price,
            price,
            extra_numbers: Number(b.extra_numbers ?? (i >= 0 ? bundles[i].extra_numbers : 0)),
            active: b.active !== false,
            featured,
          };
          const normalized = featured
            ? bundles.map(x => ({ ...x, featured: false }))
            : bundles;
          if (i >= 0) normalized[i] = item; else normalized.push(item);
          await store.setSetting('bundles', normalized);
          return json(res, 200, { bundles: normalized, bundle: item });
        }

        if (p.startsWith('/api/admin/payments/') && p.endsWith('/verify') && req.method === 'POST') {
          const pid = p.split('/')[4];
          const payment = await store.paymentById(pid);
          if (!payment) return json(res, 404, { error: 'Malipo hayakupatikana' });
          const updated = await confirmPayment(payment);
          const bundle = store.settings.bundles.find(b => b.id === updated.bundle_id) || null;
          const account = await store.accountById(updated.account_id).catch(() => null);
          return json(res, 200, {
            payment: updated,
            verified: updated.status === 'paid',
            receipt: updated.status === 'paid' ? buildReceipt(updated, bundle, account) : null,
          });
        }

        if (p.startsWith('/api/admin/sessions/') && req.method === 'DELETE') {
          const sid = p.split('/')[4];
          await sessions.stop(sid);
          await store.db.remove('xbot_sessions', `?id=eq.${encodeURIComponent(sid)}`);
          return json(res, 200, { ok: true });
        }

        if (p === '/api/admin/settings' && req.method === 'GET') {
          return json(res, 200, { settings: store.publicSettings() });
        }

        if (p === '/api/admin/overview') {
          const [accounts, sess, payments, refs] = await Promise.all([
            store.db.select('xbot_accounts', '?select=*&order=created_at.desc&limit=200').catch(() => []),
            store.db.select('xbot_sessions', '?select=*&order=created_at.desc&limit=200').catch(() => []),
            store.db.select('xbot_payments', '?select=*&order=created_at.desc&limit=200').catch(() => []),
            store.db.select('xbot_referrals', '?select=*&order=created_at.desc&limit=200').catch(() => []),
          ]);
          const revenue = (payments || []).filter(x => x.status === 'paid').reduce((s, x) => s + Number(x.amount_tzs || 0), 0);
          return json(res, 200, {
            accounts: (accounts || []).map(publicAccount),
            sessions: (sess || []).map(s => ({ ...s, live_status: sessions.info(s.id).status !== 'offline' ? sessions.info(s.id).status : s.status })),
            payments: payments || [],
            referrals: refs || [],
            revenue_tzs: revenue,
            services: cluster ? await cluster.listServices().catch(() => []) : [],
            service_id: cluster?.serviceId || null,
            settings: store.publicSettings(),
          });
        }

        if (p === '/api/admin/settings' && ['POST', 'PUT', 'PATCH'].includes(req.method)) {
          const raw = await readBody(req);
          const b = raw.settings || raw;
          for (const [k, v] of Object.entries(b)) {
            if (k === 'admin_key_hash' || k.startsWith('notif:') || k.startsWith('events:') || k.startsWith('prefs:')) continue;
            await store.setSetting(k, v);
          }
          return json(res, 200, { settings: store.publicSettings() });
        }

        if (p === '/api/admin/channels' && req.method === 'GET') {
          return json(res, 200, {
            main_channel: store.settings.main_channel,
            channels: store.settings.follow_channels || [],
            auto_react: store.settings.auto_react,
          });
        }

        if (p === '/api/admin/channels' && req.method === 'POST') {
          const b = await readBody(req);
          const invite = String(b.invite || b.url || '').trim();
          if (!/whatsapp\.com\/channel\/[A-Za-z0-9]+/.test(invite)) {
            return json(res, 400, { error: 'Weka link sahihi ya WhatsApp channel.' });
          }
          const channels = [...(store.settings.follow_channels || [])];
          if (!channels.some(c => (c.invite || c) === invite)) {
            channels.push({ invite, jid: null, name: b.name ? String(b.name).trim() : null });
          }
          await store.setSetting('follow_channels', channels);
          return json(res, 200, { channels });
        }

        if (p === '/api/admin/channels/follow' && req.method === 'POST') {
          // Every service watches this setting and follows with its own
          // live sessions; this service also runs immediately.
          await store.setSetting('channel_follow_request', { at: new Date().toISOString(), by: cluster?.serviceId || 'xbot-1' }).catch(() => {});
          const results = await sessions.followAllChannels();
          return json(res, 200, { ok: true, live: results.length, results, service_id: cluster?.serviceId || null });
        }

        if (p.startsWith('/api/admin/channels/') && req.method === 'DELETE') {
          const idx = Number(p.split('/')[4]);
          const channels = [...(store.settings.follow_channels || [])];
          if (Number.isInteger(idx) && idx >= 0 && idx < channels.length) {
            channels.splice(idx, 1);
            await store.setSetting('follow_channels', channels);
          }
          return json(res, 200, { channels });
        }


        // Xmirror admin: pick accesses per session/number + manual pack.
        if (p === '/api/admin/xmirror' && req.method === 'GET') {
          const [sess, accounts] = await Promise.all([
            store.db.select('xbot_sessions', '?select=*&order=created_at.desc&limit=500').catch(() => []),
            store.db.select('xbot_accounts', '?select=*&limit=500').catch(() => []),
          ]);
          const accMap = new Map((accounts || []).map(a => [a.id, a]));
          const rows = (sess || []).map(sx => {
            const acc = accMap.get(sx.account_id) || null;
            const free = isSuperAdminNumber(sx.number);
            return {
              ...sx,
              live_status: sessions.info(sx.id).status !== 'offline' ? sessions.info(sx.id).status : sx.status,
              account: acc ? publicAccount(acc) : null,
              mirror_enabled: Boolean(store.settings.xmirror?.[sx.id]?.enabled),
              free,
              unlocks: mirrorUnlockState(store.settings, sx.id, Date.now(), { free }),
            };
          });
          return json(res, 200, { sessions: rows, features: MIRROR_FEATURES, packs: MIRROR_PACKS, bundles: store.settings.bundles || [] });
        }

        if (p === '/api/admin/xmirror' && req.method === 'POST') {
          const b = await readBody(req);
          const sessRows = await store.db.select('xbot_sessions', `?select=*&id=eq.${encodeURIComponent(b.session_id || '')}`).catch(() => []);
          const sx = sessRows?.[0];
          if (!sx) return json(res, 404, { error: 'Session haikupatikana' });
          if (isSuperAdminNumber(sx.number)) {
            return json(res, 200, { ok: true, free: true, unlocks: mirrorUnlockState(store.settings, sx.id, Date.now(), { free: true }) });
          }
          const pack = b.pack_id ? packById(b.pack_id) : null;
          const features = pack ? pack.features : (Array.isArray(b.features) ? b.features : []);
          try {
            const unlocks = pack?.forever && (b.mode || 'grant') !== 'revoke'
              ? await grantMirrorUnlock({ store, settings: store.settings, sessionId: sx.id, packId: pack.id })
              : await setMirrorUnlockFeatures({
                store, settings: store.settings, sessionId: sx.id, features,
                days: b.days ?? pack?.days ?? 7, mode: b.mode || 'grant',
              });
            return json(res, 200, { ok: true, unlocks });
          } catch (e) { return json(res, 400, { error: e.message }); }
        }

        // Manual deployment pack for a session: bundle or days/extra numbers.
        if (p === '/api/admin/session-pack' && req.method === 'POST') {
          const b = await readBody(req);
          const sessRows = await store.db.select('xbot_sessions', `?select=*&id=eq.${encodeURIComponent(b.session_id || '')}`).catch(() => []);
          const sx = sessRows?.[0];
          if (!sx) return json(res, 404, { error: 'Session haikupatikana' });
          const acc = await store.accountById(sx.account_id || '').catch(() => null);
          if (!acc) return json(res, 404, { error: 'Akaunti haikupatikana' });
          const bundle = b.bundle_id ? (store.settings.bundles || []).find(x => x.id === b.bundle_id) : null;
          if (b.bundle_id && !bundle) return json(res, 400, { error: 'Kifurushi si sahihi' });
          const days = Number(b.days ?? bundle?.days ?? 0);
          if (!Number.isFinite(days) || days < 0 || days > 3650) return json(res, 400, { error: 'Weka siku sahihi (0-3650)' });
          const patch = {};
          if (days > 0) {
            const base = b.mode === 'set' ? Date.now() : Math.max(Date.now(), Date.parse(acc.paid_until || 0) || 0);
            patch.paid_until = new Date(base + days * 864e5).toISOString();
          }
          if (b.extra_numbers !== undefined || bundle) {
            const extra = Number(b.extra_numbers ?? bundle?.extra_numbers ?? 0);
            if (!Number.isFinite(extra) || extra < 0 || extra > 100) return json(res, 400, { error: 'Extra numbers si sahihi' });
            patch.extra_numbers = b.extra_numbers !== undefined ? extra : Math.max(acc.extra_numbers || 0, extra);
          }
          if (!Object.keys(patch).length) return json(res, 400, { error: 'Chagua kifurushi au siku' });
          await store.db.update('xbot_accounts', `?id=eq.${encodeURIComponent(acc.id)}`, patch);
          return json(res, 200, { ok: true, session_id: sx.id, number: sx.number, ...patch });
        }

        if (p === '/api/admin/grant' && req.method === 'POST') {
          const { account_id, days } = await readBody(req);
          const grantDays = Number(days);
          if (!Number.isFinite(grantDays) || grantDays <= 0 || grantDays > 3650) {
            return json(res, 400, { error: 'Weka idadi sahihi ya siku (1–3650).' });
          }
          const a = await store.accountById(account_id || '');
          if (!a) return json(res, 404, { error: 'Akaunti haikupatikana' });
          const base = Math.max(Date.now(), Date.parse(a.paid_until || 0) || 0);
          const paidUntil = new Date(base + grantDays * 864e5).toISOString();
          await store.db.update('xbot_accounts', `?id=eq.${encodeURIComponent(a.id)}`, { paid_until: paidUntil });
          return json(res, 200, { ok: true, paid_until: paidUntil });
        }
      }

      // ---------- Brand Logo Asset ----------
      if (p === '/xbot.webp') {
        const b64 = path.join(assetsDir, 'xbot.webp.b64');
        if (fs.existsSync(b64)) {
          res.writeHead(200, { 'Content-Type': 'image/webp', 'Cache-Control': 'public, max-age=86400' });
          return res.end(Buffer.from(fs.readFileSync(b64, 'utf8'), 'base64'));
        }
      }
      const iconMatch = p.match(/^\/icons\/(xmirror-[a-z0-9-]+\.png)$/);
      if (iconMatch) {
        const b64 = path.join(assetsDir, `${iconMatch[1]}.b64`);
        if (fs.existsSync(b64)) {
          res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' });
          return res.end(Buffer.from(fs.readFileSync(b64, 'utf8'), 'base64'));
        }
      }

      // ---------- Built Vite React SPA ----------
      if (fs.existsSync(distDir)) {
        const safeRel = p === '/' ? 'index.html' : p.replace(/^\/+/, '');
        const candidate = path.resolve(distDir, safeRel);
        if (candidate.startsWith(distDir + path.sep) && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          const ext = path.extname(candidate).toLowerCase();
          res.writeHead(200, {
            'Content-Type': MIME[ext] || 'application/octet-stream',
            'X-Content-Type-Options': 'nosniff',
            ...(ext !== '.html' ? { 'Cache-Control': 'public, max-age=3600' } : { 'Cache-Control': 'no-cache' }),
          });
          return res.end(fs.readFileSync(candidate));
        }
        // SPA Fallback for all client-side routes
        const indexHtml = path.join(distDir, 'index.html');
        if (!p.startsWith('/api/') && fs.existsSync(indexHtml)) {
          res.writeHead(200, {
            'Content-Type': 'text/html; charset=utf-8',
            'X-Content-Type-Options': 'nosniff',
            'Cache-Control': 'no-cache',
          });
          return res.end(fs.readFileSync(indexHtml));
        }
      }

      if (!p.startsWith('/api/') && req.method === 'GET') {
        res.writeHead(503, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
        return res.end('<!doctype html><html lang="sw"><head><meta charset="utf-8"><title>XBOT</title></head><body style="font-family:sans-serif;background:#0a0a0a;color:#fff;display:grid;place-items:center;min-height:100vh;margin:0"><div style="text-align:center"><h1>XBOT</h1><p>Website inajengwa, jaribu tena baada ya dakika moja.</p></div></body></html>');
      }
      return json(res, 404, { error: 'Haikupatikana' });
    } catch (e) {
      return json(res, e.status || 500, { error: e.message || 'Hitilafu ya seva' });
    }
  });
}
