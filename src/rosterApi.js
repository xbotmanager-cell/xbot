// Clean server-to-server API so other apps (Roster) use XBOT directly
// instead of running their own WhatsApp bot. Auth: XBOT_API_KEY env.
import crypto from 'node:crypto';
import { normalizePhone } from './phone.js';
import { isSuperAdminNumber } from './superAdmin.js';

export const receiptStatus = s => s === 2 ? 'sent' : s === 3 ? 'delivered' : (s === 4 || s === 5) ? 'read' : 'unknown';

export function apiKeyOk(req, key) {
  if (!key) return false;
  const given = String(req.headers['x-api-key'] || String(req.headers.authorization || '').replace(/^Bearer\s+/i, '')).trim();
  const a = Buffer.from(given), b = Buffer.from(key);
  return a.length === b.length && a.length > 0 && crypto.timingSafeEqual(a, b);
}

export function validateSend(b = {}) {
  const to = normalizePhone(b.to || b.phone || b.recipient_phone || '');
  const text = String(b.text || b.message || b.message_body || '').trim();
  if (!to) throw Object.assign(new Error('Namba si sahihi'), { status: 400 });
  if (!text || text.length > 4096) throw Object.assign(new Error('Ujumbe unahitajika (max 4096)'), { status: 400 });
  // Per-supervisor: sender number is REQUIRED. Never fall back to another
  // supervisor's connected session.
  // ONE exception: sender_priority 'admin_first' (signup verification codes,
  // where the new supervisor has no paired session yet) — boss/admin number
  // first, then any connected session.
  const adminFirst = b.sender_priority === 'admin_first';
  const sessionNumber = normalizePhone(b.session_number || b.sender_number || b.from_number || '');
  if (!sessionNumber && !adminFirst) throw Object.assign(new Error(
    'session_number inahitajika: namba ya supervisor aliyelogin, iliyopairiwa XBOT'), { status: 400, code: 'SESSION_NUMBER_REQUIRED' });
  const copyCode = String(b.copy_code || '').trim().slice(0, 64) || null;
  return { to, text, sessionId: b.session_id || null, sessionNumber, adminFirst, copyCode,
    idempotencyKey: String(b.idempotency_key || '').slice(0, 200) || null,
    metadata: (b.metadata && typeof b.metadata === 'object') ? b.metadata : {} };
}

export const signWebhook = (secret, body) =>
  'sha256=' + crypto.createHmac('sha256', secret).update(body).digest('hex');

export async function fireWebhooks({ settings, apiKey, event, fetchFn = fetch }) {
  const hooks = Array.isArray(settings.integration_webhooks) ? settings.integration_webhooks : [];
  const body = JSON.stringify(event);
  await Promise.allSettled(hooks.filter(h => h?.url && (!h.events?.length || h.events.includes(event.type)))
    .map(h => fetchFn(h.url, { method: 'POST', headers: {
      'Content-Type': 'application/json', 'X-XBOT-Event': event.type,
      'X-XBOT-Signature': signWebhook(apiKey || '', body) }, body })));
}

// Find THE connected session for this exact supervisor number only.
// adminFirst (verification codes): boss/admin number first, else any connected.
export async function findSession({ sessions, store, sessionId, sessionNumber, adminFirst = false }) {
  const live = sessions.live || new Map();
  let anyConnected = [null, null];
  for (const [sid, e] of live) {
    if (e.status !== 'connected' || !e.sock) continue;
    const num = normalizePhone(e.number || '');
    if (sessionNumber && num === sessionNumber) return [sid, e];
    if (adminFirst && isSuperAdminNumber(num)) return [sid, e]; // root + empowered
    if (adminFirst && !anyConnected[1]) anyConnected = [sid, e];
  }
  return anyConnected;
}

export async function sendViaXbot({ sessions, store, payload }) {
  const v = validateSend(payload);
  const sent = store.settings.integration_messages || {};
  if (v.idempotencyKey && sent[v.idempotencyKey]) return { ...sent[v.idempotencyKey], duplicate: true };
  const [sid, entry] = await findSession({ sessions, store, sessionId: v.sessionId, sessionNumber: v.sessionNumber, adminFirst: v.adminFirst });
  if (!entry?.sock) throw Object.assign(new Error(v.adminFirst
    ? 'Hakuna namba iliyounganishwa XBOT kwa sasa'
    : `Namba ${v.sessionNumber} haijaunganishwa XBOT. Pair namba yako kwanza: xbot.lupinverse.site/pair`),
    { status: 503, code: 'SESSION_OFFLINE', session_number: v.sessionNumber });
  const jid = `${v.to}@s.whatsapp.net`;
  let msg;
  if (v.copyCode) {
    // WhatsApp copy-code button under the message; plain text fallback so the
    // code always arrives even if the client rejects interactive messages.
    try {
      msg = await entry.sock.sendMessage(jid, { interactive: {
        body: v.text, footer: 'ROSTER',
        nativeFlow: { buttons: [{ type: 'cta_copy', text: '📋 Copy code', code: v.copyCode }] } } });
    } catch { msg = await entry.sock.sendMessage(jid, { text: v.text }); }
  } else {
    msg = await entry.sock.sendMessage(jid, { text: v.text });
  }
  const record = { id: 'xmsg_' + crypto.randomBytes(8).toString('hex'),
    provider_message_id: msg?.key?.id || null, status: msg?.key?.id ? 'sent' : 'unknown',
    to: v.to, jid, session_id: sid, session_number: entry.number || null,
    metadata: v.metadata, created_at: new Date().toISOString() };
  if (v.idempotencyKey) {
    const next = { ...sent, [v.idempotencyKey]: record };
    const keys = Object.keys(next); if (keys.length > 500) delete next[keys[0]];
    await store.setSetting('integration_messages', next).catch(() => {});
  }
  return record;
}

export async function sessionStatus({ sessions, store, number }) {
  const num = normalizePhone(number || '');
  for (const [sid, e] of (sessions.live || new Map())) {
    if (normalizePhone(e.number || '') === num)
      return { number: num, session_id: sid, status: e.status, connected: e.status === 'connected',
        pairing_code: e.pairingCode || null, qr: e.qr || null };
  }
  const rows = await store.db.select('xbot_sessions',
    `?select=id,number,status,pairing_code,qr&number=eq.${encodeURIComponent(num)}`).catch(() => []);
  const row = rows?.[0];
  return row ? { number: num, session_id: row.id, status: row.status,
      connected: row.status === 'connected', pairing_code: row.pairing_code || null, qr: row.qr || null }
    : { number: num, session_id: null, status: 'not_found', connected: false, pairing_code: null, qr: null };
}
