// Xmirror — WhatsApp Mirror. `.wa-mirror on` generates a password/key and a
// private link (xbot.lupinverse.site/wa-mirror/<number>/). While ON, every
// bot command/auto feature is killed (only `.wa-mirror off` works). OFF
// only closes the website + kill-switch: capture keeps running encrypted
// with the same key, so turning ON again shows everything, including the
// whole OFF period (same link, same password — nothing is wiped). Chats
// are mirrored to Supabase ENCRYPTED: the key is
// derived from the generated password (PBKDF2 -> AES-256-GCM), the derived
// key lives only in this process memory, and Supabase stores only salt +
// verifier + ciphertext. The website derives the same key from the password
// the user types and decrypts in the browser — the server never decrypts.
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { unwrapMessage, messageText, quotedOfMessage, findMedia, wrapperFlags } from './messageEngine.js';
import { uploadToCloudinary } from './cloudinary.js';
import { featureForMediaType, featureUnlocked } from './xmirrorUnlocks.js';

export const MIRROR_PBKDF2_ITERATIONS = 210000;
const keysInMemory = new Map(); // sessionId -> Buffer(32) derived key
const writeQueues = new Map(); // sessionId -> Promise chain (settings fallback)
const picCache = new Map(); // jid -> { url, at }
// sessionId -> Map(chatKey -> real jid). Memory only: the real number is
// never stored in Supabase in plaintext, but the live process that
// mirrored a chat can resolve its chat key when the (paid) browser user
// sends a message back into that chat.
const chatTargets = new Map();
export function rememberMirrorChat(sessionId, event) {
  const jid = event?.chat?.jid || event?.chatJid;
  if (!sessionId || !jid || String(jid).endsWith('@lid')) return;
  if (!chatTargets.has(sessionId)) chatTargets.set(sessionId, new Map());
  chatTargets.get(sessionId).set(chatKeyOf(jid), String(jid));
}
export const resolveMirrorChat = (sessionId, chatKey) =>
  chatTargets.get(sessionId)?.get(String(chatKey || '')) || null;

export const mirrorStateOf = (settings, sessionId) =>
  (sessionId ? settings?.xmirror?.[sessionId] : null) || null;
export const mirrorEnabled = (settings, sessionId) =>
  Boolean(mirrorStateOf(settings, sessionId)?.enabled);
// Capture runs ON and OFF alike once Xmirror has been set up and the key
// is in this process. A restart loses the in-memory key; the next
// `.wa-mirror on` then issues a fresh password (old ciphertext unreadable).
export const mirrorCapturing = (settings, sessionId) =>
  Boolean(mirrorStateOf(settings, sessionId) && keysInMemory.has(sessionId));
export const mirrorKeyReady = sessionId => keysInMemory.has(sessionId);
// State for a website number (login/status), whatever session owns it.
export function mirrorStateForNumber(settings, number) {
  const num = userPart(number);
  for (const [sessionId, st] of Object.entries(settings?.xmirror || {})) {
    if (st?.number === num) return { sessionId, ...st };
  }
  return null;
}

const userPart = jid => String(jid || '').split('@')[0].split(':')[0].replace(/\D/g, '');
export const chatKeyOf = jid =>
  crypto.createHash('sha256').update(String(jid || '')).digest('hex').slice(0, 24);

export function generateMirrorPassword() {
  const alphabet = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
  return [...crypto.randomBytes(14)].map(b => alphabet[b % alphabet.length]).join('');
}
export function deriveMirrorKey(password, saltB64) {
  return crypto.pbkdf2Sync(String(password), Buffer.from(saltB64, 'base64'),
    MIRROR_PBKDF2_ITERATIONS, 32, 'sha256');
}
const verifierOf = key => crypto.createHash('sha256').update(key).digest('hex');

export function encryptPayload(key, obj) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([cipher.update(JSON.stringify(obj), 'utf8'), cipher.final()]);
  return Buffer.concat([iv, ct, cipher.getAuthTag()]).toString('base64');
}
export function decryptPayload(key, b64) {
  const raw = Buffer.from(String(b64 || ''), 'base64');
  const iv = raw.subarray(0, 12);
  const tag = raw.subarray(raw.length - 16);
  const ct = raw.subarray(12, raw.length - 16);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return JSON.parse(Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8'));
}

async function saveMirrorState(store, settings, sessionId, state) {
  const all = { ...(settings?.xmirror || {}) };
  if (state) all[sessionId] = state; else delete all[sessionId];
  await store.setSetting('xmirror', all);
  settings.xmirror = all;
}

// Turn mirror ON. If it was set up before and the key is still in memory
// (the normal OFF -> ON path), reuse the same password/link and keep ALL
// captured data, including the OFF period. Fresh password + wipe only
// when there is no usable key (first setup, or after a restart).
export async function enableMirror({ store, settings, sessionId, number }) {
  const existing = mirrorStateOf(settings, sessionId);
  const domain0 = settings?.site_domain || 'xbot.lupinverse.site';
  if (existing && keysInMemory.has(sessionId)) {
    const num = existing.number || userPart(number);
    await saveMirrorState(store, settings, sessionId,
      { ...existing, enabled: true, capture: true, number: num });
    return { password: null, reused: true,
      link: `https://${domain0}/wa-mirror/${num}/`, number: num };
  }
  chatTargets.delete(sessionId);
  const password = generateMirrorPassword();
  const salt = crypto.randomBytes(16).toString('base64');
  const key = deriveMirrorKey(password, salt);
  keysInMemory.set(sessionId, key);
  await wipeMirrorData({ db: store.db, store, settings, sessionId }).catch(() => {});
  await saveMirrorState(store, settings, sessionId, {
    enabled: true, capture: true, number: userPart(number), salt,
    verifier: verifierOf(key), created_at: new Date().toISOString(),
  });
  const domain = settings?.site_domain || 'xbot.lupinverse.site';
  return { password, link: `https://${domain}/wa-mirror/${userPart(number)}/`, number: userPart(number) };
}

// OFF closes the website and lifts the kill-switch, but capture keeps
// running encrypted with the same key — messages from the OFF period are
// all there when it is turned ON again. Key/state/data are kept.
export async function disableMirror({ store, settings, sessionId }) {
  const st = mirrorStateOf(settings, sessionId);
  if (!st) return;
  await saveMirrorState(store, settings, sessionId,
    { ...st, enabled: false, capture: true, disabled_at: new Date().toISOString() });
}

// Website login: username = number, password = generated key. Returns the
// session + salt so the browser can derive the decrypt key itself.
export function verifyMirrorLogin(settings, number, password) {
  const num = userPart(number);
  for (const [sessionId, st] of Object.entries(settings?.xmirror || {})) {
    if (!st?.enabled || st.number !== num) continue;
    const key = deriveMirrorKey(password, st.salt);
    const a = Buffer.from(verifierOf(key));
    const b = Buffer.from(String(st.verifier || ''));
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      return { sessionId, number: num, salt: st.salt };
    }
    return null;
  }
  return null;
}

// ---------- encrypted storage (Supabase table, settings fallback) ----------
// Split one event into a PUBLIC row + SECRET rows. Secrets (full numbers,
// media links, group messages, call logs) are separate encrypted rows
// tagged secret:<feature>; the data endpoint withholds them until that
// feature is paid-unlocked, so locked data never reaches the browser.
export function splitMirrorEvent(event) {
  const secrets = [];
  const ev = JSON.parse(JSON.stringify(event));
  const stripMedia = (msg, chatJid) => {
    if (!msg) return;
    const feature = featureForMediaType(msg.type);
    msg.mediaFeature = msg.media?.url ? feature : (feature || null);
    // Media the owner just sent from the browser stays visible to them
    // (still inside the encrypted payload; viewing packs gate others').
    if (msg.browserSent && msg.media?.url) { msg.mediaFeature = null; return; }
    if (msg.media?.url && feature) {
      secrets.push({ kind: 'secret', feature, chatJid, messageId: msg.id, media: msg.media, at: msg.at });
    }
    msg.media = null;
  };
  const numberSecret = (jid, number) => {
    if (number) secrets.push({ kind: 'secret', feature: 'numbers', key: chatKeyOf(jid), jid, number, at: Date.now() });
  };
  if (ev.kind === 'message' && ev.chat && !ev.chat.isGroup) {
    numberSecret(ev.chat.jid, ev.chat.number);
    const key = chatKeyOf(ev.chat.jid);
    ev.chat = { ...ev.chat, jid: key, number: '', isGroup: false };
    ev.chatJid = key;
    stripMedia(ev.message, key);
    return { publicEvent: ev, secrets };
  }
  if (ev.kind === 'group-message') {
    const msg = { ...ev.message };
    numberSecret(msg.senderJid, msg.senderNumber);
    msg.senderKey = msg.senderJid ? chatKeyOf(msg.senderJid) : null;
    delete msg.senderJid; delete msg.senderNumber;
    stripMedia(msg, ev.chatJid);
    secrets.push({ kind: 'secret', feature: 'groups', chatJid: ev.chatJid, chat: ev.chat, message: msg, at: msg.at });
    return { publicEvent: { kind: 'group-info', chatJid: ev.chatJid, chat: ev.chat, at: msg.at }, secrets };
  }
  if (ev.kind === 'call') {
    const call = { ...ev.call };
    numberSecret(call.chatJid, call.number);
    call.chatKey = call.chatJid ? chatKeyOf(call.chatJid) : null;
    delete call.number; delete call.chatJid;
    secrets.push({ kind: 'secret', feature: 'calls', chatJid: call.chatKey, call, at: call.at });
    return { publicEvent: { kind: 'call-info', isVideo: Boolean(call.isVideo), at: call.at }, secrets };
  }
  // presence / receipt / reaction / deleted: DM jids become chat keys so a
  // full number never rides in a public payload.
  if (ev.chatJid && !String(ev.chatJid).endsWith('@g.us')) ev.chatJid = chatKeyOf(ev.chatJid);
  if (ev.chat && !ev.chat.isGroup) {
    numberSecret(ev.chat.jid, ev.chat.number);
    ev.chat = { ...ev.chat, jid: chatKeyOf(ev.chat.jid), number: '' };
  }
  return { publicEvent: ev, secrets };
}

export async function appendMirrorEvent({ db, store, settings, sessionId, event }) {
  const key = keysInMemory.get(sessionId);
  const st = mirrorStateOf(settings, sessionId);
  if (!key || !st || !event) return false; // ON or OFF: capture always
  rememberMirrorChat(sessionId, event);
  const { publicEvent, secrets } = splitMirrorEvent(event);
  const mkRow = ev => ({
    id: `xm_${crypto.randomBytes(8).toString('hex')}`,
    session_id: sessionId, number: st.number,
    kind: ev.kind === 'secret' ? `secret:${ev.feature}` : ev.kind,
    chat_key: chatKeyOf(event.chatJid || event.chat?.jid || ev.chatJid || ''),
    msg_id: ev.message?.id || ev.messageId || ev.targetId || null,
    payload: encryptPayload(key, ev),
    created_at: new Date().toISOString(),
  });
  const rows = [publicEvent, ...secrets].map(mkRow);
  try {
    for (const row of rows) await db.insert('xmirror_events', row);
    return true;
  } catch {
    const run = async () => {
      const all = { ...(settings.xmirror_data || {}) };
      all[sessionId] = [...(all[sessionId] || []), ...rows].slice(-4000);
      await store.setSetting('xmirror_data', all);
      settings.xmirror_data = all;
    };
    const next = (writeQueues.get(sessionId) || Promise.resolve()).then(run, run);
    writeQueues.set(sessionId, next.catch(() => {}));
    await next;
    return true;
  }
}

// Withhold secret rows whose feature is not paid-unlocked (7-day expiry).
export function filterLockedRows(rows, settings, sessionId, now = Date.now(), free = false) {
  return (rows || []).filter(r => {
    if (!String(r.kind || '').startsWith('secret:')) return true;
    return featureUnlocked(settings, sessionId, String(r.kind).slice(7), now, free);
  });
}

export async function loadMirrorRows({ db, settings, sessionId, limit = 1500, free = false }) {
  try {
    const rows = await db.select('xmirror_events',
      `?select=id,kind,chat_key,msg_id,payload,created_at&session_id=eq.${encodeURIComponent(sessionId)}&order=created_at.desc&limit=${limit}`);
    if (Array.isArray(rows)) return filterLockedRows(rows.reverse(), settings, sessionId, Date.now(), free);
  } catch { /* fall through to settings */ }
  return filterLockedRows((settings?.xmirror_data?.[sessionId] || []).slice(-limit), settings, sessionId, Date.now(), free);
}

export async function wipeMirrorData({ db, store, settings, sessionId }) {
  await db.remove('xmirror_events', `?session_id=eq.${encodeURIComponent(sessionId)}`).catch(() => {});
  if (settings?.xmirror_data?.[sessionId]) {
    const all = { ...settings.xmirror_data };
    delete all[sessionId];
    await store.setSetting('xmirror_data', all).catch(() => {});
    settings.xmirror_data = all;
  }
}

// ---------- JID -> real phone number (any country) + saved name + pic ----------
// A real number is E.164 digits: 7-15, never starting with 0. LIDs fail
// this on purpose, so a raw LID/JID can never be shown as a "number".
export const isRealPhoneNumber = raw => {
  const d = userPart(raw);
  return d.length >= 7 && d.length <= 15 && !d.startsWith('0');
};
// 255780470905 -> 07******05 (local masked style, any country).
export function maskPhoneNumber(raw) {
  const d = userPart(raw);
  if (!isRealPhoneNumber(d)) return 'Namba imefichwa';
  const subscriber = d.length > 10 ? d.slice(-9) : d;
  return `0${subscriber[0]}${'*'.repeat(Math.max(4, subscriber.length - 3))}${subscriber.slice(-2)}`;
}
// Any PN form -> canonical "<digits>@s.whatsapp.net", else null.
// Handles device suffixes (2557…:12@…), @c.us and bare digits.
export function normalizePnJid(input) {
  const raw = String(input || '').trim();
  if (!raw) return null;
  if (raw.endsWith('@lid') || raw.endsWith('@g.us') || raw.endsWith('@newsletter')
    || raw.endsWith('@broadcast')) return null;
  const digits = userPart(raw);
  return isRealPhoneNumber(digits) ? `${digits}@s.whatsapp.net` : null;
}

const contactList = contacts =>
  (contacts instanceof Map ? [...contacts.values()] : Object.values(contacts || {}));

// Find the saved contact for a chat by any of its ids (PN, LID, device jid).
export function findContact(contacts, ...ids) {
  const wanted = new Set(ids.filter(Boolean).map(String));
  const direct = ids.map(id => contacts?.get?.(id)).find(Boolean);
  if (direct) return direct;
  return contactList(contacts).find(c => c && [c.id, c.jid, c.lid, c.phoneNumber]
    .filter(Boolean).some(id => wanted.has(String(id))
      || (normalizePnJid(id) && wanted.has(normalizePnJid(id))))) || {};
}

// Resolve any DM jid to the real phone-number jid. LID chats are resolved
// through, in order: message alt fields, saved contacts, Baileys lidMapping.
// Unresolvable LIDs stay as the internal chat key with number '' — the UI
// then shows "Namba imefichwa", never the raw JID. Groups/status/newsletter
// return null and are never mirrored.
export async function resolveChatJid(sock, jid, msg, contacts) {
  const raw = String(jid || '');
  const pn = normalizePnJid(raw);
  if (pn) return pn;
  if (!raw.endsWith('@lid')) return null;
  const alts = [msg?.key?.remoteJidAlt, msg?.key?.participantAlt,
    msg?.key?.participant, msg?.participant];
  for (const alt of alts) {
    const hit = normalizePnJid(alt);
    if (hit) return hit;
  }
  const contact = findContact(contacts, raw);
  for (const cand of [contact.phoneNumber, contact.jid, contact.id]) {
    const hit = normalizePnJid(cand);
    if (hit) return hit;
  }
  const mapping = sock?.signalRepository?.lidMapping || sock?.lidMapping;
  try {
    const got = await mapping?.getPNForLID?.(raw);
    const hit = normalizePnJid(got?.pn || got?.phoneNumber || got?.jid || got);
    if (hit) return hit;
  } catch { /* unresolved: keep lid as key, number hidden */ }
  return raw;
}

export async function chatIdentity(sock, contacts, jid, msg) {
  const resolved = await resolveChatJid(sock, jid, msg, contacts);
  if (!resolved) return null;
  const contact = findContact(contacts, resolved, jid);
  const name = contact.name || contact.verifiedName || contact.notify
    || (!msg?.key?.fromMe ? msg?.pushName : null) || null;
  const number = isRealPhoneNumber(resolved) ? userPart(resolved) : '';
  let pic = contact.imgUrl || null;
  const cached = picCache.get(resolved);
  if (!pic && cached && Date.now() - cached.at < 6 * 3600 * 1000) pic = cached.url;
  if (!pic && number && sock?.profilePictureUrl) {
    pic = await sock.profilePictureUrl(resolved, 'image').catch(() => null);
    picCache.set(resolved, { url: pic, at: Date.now() });
  }
  return { jid: resolved, number, name, pic };
}


// Every sticker kind WhatsApp sends: normal, animated, sound (audioMessage
// nested in stickerMessage, wrapped in audioStickerMessage), Lottie
// (.was zip, application/was) and sticker packs (zip of stickers).
export function stickerKindOf(data = {}) {
  if (data.audioMessage) return 'sound';
  if (data.isLottie || String(data.mimetype || '') === 'application/was') return 'lottie';
  if (data.isAnimated) return 'animated';
  return 'normal';
}
// Minimal ZIP reader (stored + deflate) for sticker-pack / Lottie .was
// files. Returns [{ name, data }] capped, never throws on junk input.
export function extractZipEntries(buffer, { maxEntries = 64, maxBytes = 2 * 1024 * 1024 } = {}) {
  const out = [];
  if (!Buffer.isBuffer(buffer) || buffer.length < 30) return out;
  let off = 0; let total = 0;
  while (off + 30 <= buffer.length && out.length < maxEntries) {
    if (buffer.readUInt32LE(off) !== 0x04034b50) break;
    const method = buffer.readUInt16LE(off + 8);
    const compSize = buffer.readUInt32LE(off + 18);
    const nameLen = buffer.readUInt16LE(off + 26);
    const extraLen = buffer.readUInt16LE(off + 28);
    const name = buffer.subarray(off + 30, off + 30 + nameLen).toString('utf8');
    const start = off + 30 + nameLen + extraLen;
    const comp = buffer.subarray(start, start + compSize);
    if (comp.length < compSize) break;
    try {
      const data = method === 8 ? zlib.inflateRawSync(comp) : Buffer.from(comp);
      total += data.length;
      if (total > maxBytes) break;
      if (name && !name.endsWith('/')) out.push({ name, data });
    } catch { break; }
    off = start + compSize;
  }
  return out;
}
const dataUrlOf = (buffer, mime) =>
  `data:${mime || 'application/octet-stream'};base64,${buffer.toString('base64')}`;
const mimeOfName = name => /\.webp$/i.test(name) ? 'image/webp'
  : /\.png$/i.test(name) ? 'image/png' : /\.jpe?g$/i.test(name) ? 'image/jpeg'
  : /\.gif$/i.test(name) ? 'image/gif' : null;

const MEDIA_LABELS = {
  imageMessage: ['image', 'Picha'], videoMessage: ['video', 'Video'],
  stickerMessage: ['sticker', 'Sticker'], documentMessage: ['document', 'Document'],
};

// One incoming WhatsApp message -> mirror event. Media bytes are uploaded
// to Cloudinary and only the link rides inside the encrypted payload;
// without Cloudinary env (or on failure) the label alone is mirrored.
// Group identity: name + profile picture + member count only. Messages
// stay secret until the groups pack is paid-unlocked.
export async function groupIdentity(sock, jid) {
  let name = null; let participants = null;
  try {
    const meta = await sock?.groupMetadata?.(jid);
    name = meta?.subject || null;
    participants = Array.isArray(meta?.participants) ? meta.participants.length : null;
  } catch { /* name unknown yet */ }
  let pic = null;
  const cached = picCache.get(jid);
  if (cached && Date.now() - cached.at < 6 * 3600 * 1000) pic = cached.url;
  else if (sock?.profilePictureUrl) {
    pic = await sock.profilePictureUrl(jid, 'image').catch(() => null);
    picCache.set(jid, { url: pic, at: Date.now() });
  }
  return { jid, number: '', name, pic, isGroup: true, participants };
}

export async function mirrorEventFromMessage({ sock, contacts, msg, download, uploadMedia }) {
  const jid = msg?.key?.remoteJid;
  const isGroup = String(jid || '').endsWith('@g.us');
  const chat = isGroup ? await groupIdentity(sock, jid) : await chatIdentity(sock, contacts, jid, msg);
  if (!chat) return null;
  const inner = unwrapMessage(msg.message) || {};
  const at = Number(msg.messageTimestamp || 0) * 1000 || Date.now();

  if (isGroup && (inner.reactionMessage || inner.protocolMessage)) return null;
  if (inner.reactionMessage) {
    const r = inner.reactionMessage;
    return { kind: 'reaction', chatJid: chat.jid, chat, targetId: r.key?.id || null,
      emoji: r.text || '', fromMe: Boolean(msg.key.fromMe), at };
  }
  if (inner.protocolMessage) {
    const p = inner.protocolMessage;
    if (p.type === 0 || p.type === 'REVOKE') {
      return { kind: 'deleted', chatJid: chat.jid, chat, targetId: p.key?.id || null, at };
    }
    return null;
  }

  const packData = inner.stickerPackMessage || null;
  const media = packData ? { type: 'stickerPackMessage', data: packData } : findMedia(msg.message);
  let type = 'text'; let label = null;
  if (media) {
    if (media.type === 'audioMessage') {
      type = media.data?.ptt ? 'voice' : 'audio';
      label = media.data?.ptt ? 'Voice note' : 'Audio';
    } else if (media.type === 'stickerPackMessage') {
      type = 'sticker'; label = 'Sticker pack';
    } else {
      [type, label] = MEDIA_LABELS[media.type] || ['media', 'Media'];
      const mime = String(media.data?.mimetype || '');
      if (media.type === 'documentMessage' && mime.startsWith('image/')) { type = 'image'; label = 'Picha'; }
      if (media.type === 'documentMessage' && mime.startsWith('video/')) { type = 'video'; label = 'Video'; }
    }
    if (wrapperFlags(msg.message).viewOnce) label = `View once · ${label}`;
  } else if (inner.locationMessage || inner.liveLocationMessage) { type = 'location'; label = 'Location'; }
  else if (inner.contactMessage || inner.contactsArrayMessage) { type = 'contact'; label = 'Contact'; }
  else if (inner.pollCreationMessage || inner.pollCreationMessageV3) { type = 'poll'; label = 'Poll'; }

  let mediaInfo = null;
  if (media && typeof download === 'function') {
    try {
      const buffer = await download(msg);
      const up = uploadMedia || uploadToCloudinary;
      const folder = `xmirror/${chatKeyOf(chat.jid)}`;
      const kind = type === 'sticker'
        ? (media.type === 'stickerPackMessage' ? 'pack' : stickerKindOf(media.data)) : null;
      const upload = (buf, t, mime, fileName = '') => buf?.length
        ? up(buf, { type: t, mime, fileName, folder }).catch(() => null) : null;
      if (buffer?.length && kind === 'pack') {
        // Pack ZIP -> show the stickers themselves (grid), uploaded when
        // Cloudinary is set, small data URLs inside the encrypted payload
        // otherwise, so packs always show.
        const imgs = extractZipEntries(buffer)
          .filter(e => mimeOfName(e.name)).slice(0, 12);
        const stickers = [];
        let budget = 1500 * 1024;
        for (const img of imgs) {
          const saved = await upload(img.data, 'sticker', mimeOfName(img.name));
          if (saved?.url) stickers.push(saved.url);
          else if (img.data.length <= budget) {
            budget -= img.data.length;
            stickers.push(dataUrlOf(img.data, mimeOfName(img.name)));
          }
        }
        if (stickers.length) {
          mediaInfo = { url: stickers[0], stickers, stickerKind: 'pack',
            mime: 'image/webp', bytes: buffer.length,
            packName: media.data?.name || null };
        }
      } else if (buffer?.length && kind === 'lottie') {
        // Lottie .was ZIP: poster image inside, else the jpeg thumbnail.
        const img = extractZipEntries(buffer).find(e => mimeOfName(e.name));
        const poster = img ? dataUrlOf(img.data, mimeOfName(img.name))
          : media.data?.jpegThumbnail
            ? dataUrlOf(Buffer.from(media.data.jpegThumbnail), 'image/jpeg') : null;
        if (poster) {
          mediaInfo = { url: poster, stickerKind: 'lottie',
            mime: 'application/was', bytes: buffer.length };
        }
      } else if (buffer?.length) {
        const saved = await upload(buffer, type,
          media.data?.mimetype || '', media.data?.fileName || '');
        if (saved?.url) {
          mediaInfo = { ...saved, mime: media.data?.mimetype || null,
            fileName: media.data?.fileName || null,
            seconds: media.data?.seconds || null, stickerKind: kind };
        } else if (type === 'sticker' && buffer.length <= 800 * 1024) {
          // No Cloudinary (or upload failed): sticker rides encrypted as a
          // data URL — normal + animated WebP show exactly, always.
          mediaInfo = { url: dataUrlOf(buffer, media.data?.mimetype || 'image/webp'),
            stickerKind: kind, mime: media.data?.mimetype || 'image/webp',
            bytes: buffer.length };
        }
        // Sound sticker: the audio is nested in stickerMessage; download
        // and mirror it too so the sticker plays its sound in Xmirror.
        if (mediaInfo && kind === 'sound' && media.data?.audioMessage) {
          const audioBuf = await download({ key: msg.key,
            message: { audioMessage: media.data.audioMessage } }).catch(() => null);
          if (audioBuf?.length) {
            const aMime = media.data.audioMessage.mimetype || 'audio/ogg; codecs=opus';
            const aSaved = await upload(audioBuf, 'audio', aMime);
            mediaInfo.soundUrl = aSaved?.url
              || (audioBuf.length <= 800 * 1024 ? dataUrlOf(audioBuf, aMime) : null);
          }
        }
      }
    } catch { /* label-only fallback */ }
  }

  const quoted = quotedOfMessage(msg.message);
  const text = messageText(msg.message);
  if (!text && !label) return null;
  let senderJid = null; let senderNumber = '';
  if (isGroup && !msg.key.fromMe) {
    const who = await chatIdentity(sock, contacts,
      msg.key.participant || msg.participant, msg).catch(() => null);
    senderJid = who?.jid || null;
    senderNumber = who?.number || '';
  }
  return {
    kind: isGroup ? 'group-message' : 'message', chatJid: chat.jid, chat,
    message: {
      id: msg.key.id, fromMe: Boolean(msg.key.fromMe),
      senderName: msg.key.fromMe ? null : (msg.pushName || (isGroup ? null : chat.name)),
      senderJid, senderNumber,
      type, label, text: text || '', media: mediaInfo,
      quoted: quoted ? { text: messageText(quoted.message).slice(0, 200),
        media: findMedia(quoted.message) ? 'Media' : null } : null,
      status: Number(msg.status || 0), // ticks: 2 sent, 3 delivered, 4 read
      at,
    },
  };
}

export const presenceEvent = (chatJid, presence) => ({
  kind: 'presence', chatJid, presence, at: Date.now(),
});
export const receiptEvent = (chatJid, targetId, status) => ({
  kind: 'receipt', chatJid, targetId, status: Number(status || 0), at: Date.now(),
});

// Call log event. Duration is measured offer->terminate when the call was
// accepted (Baileys gives no duration); missed/rejected = 0 seconds.
export const callEvent = ({ id, chatJid, number, name, pic, isVideo, isGroup,
  direction, outcome, durationSecs, at }) => ({
  kind: 'call',
  chatJid: chatJid || '',
  call: {
    id: id || null, chatJid: chatJid || '', number: number || '',
    name: name || null, pic: pic || null,
    isVideo: Boolean(isVideo), isGroup: Boolean(isGroup),
    direction: direction || 'in',
    outcome: outcome || 'missed',
    durationSecs: Math.max(0, Math.round(Number(durationSecs) || 0)),
    at: at || Date.now(),
  },
});
