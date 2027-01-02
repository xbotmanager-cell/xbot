// Xmirror browser sending — paid access (TZS 50,000 FOREVER, feature
// 'send'; owner free). The browser posts { chat_key, text } (chat_key is
// the hashed DM key the UI holds, or a group jid) or { to, text } for a
// number the user typed. The server checks the unlock, resolves the real
// chat jid from live memory/contacts (full numbers are never stored in
// plaintext), sends through the paired WhatsApp session, and mirrors the
// outgoing message back so it appears in Xmirror immediately.
// This is NOT a bot command: the .wa-mirror kill-switch still kills every
// WhatsApp command except `.wa-mirror off`.
import { normalizePhone } from './phone.js';
import {
  mirrorEnabled, resolveMirrorChat, chatKeyOf, normalizePnJid,
  appendMirrorEvent, findContact,
} from './xmirror.js';
import { featureUnlocked, packForFeature } from './xmirrorUnlocks.js';
import { uploadToCloudinary } from './cloudinary.js';

export const SEND_MAX_CHARS = 4096;
export const SEND_MEDIA_MAX_BYTES = 25 * 1024 * 1024;
export const SEND_KINDS = ['image', 'video', 'document', 'sticker', 'voice'];
const KIND_LABEL = { image: 'Picha', video: 'Video', document: 'Document', sticker: 'Sticker', voice: 'Voice note' };
const KIND_MIME_OK = {
  image: m => m.startsWith('image/'),
  video: m => m.startsWith('video/'),
  sticker: m => m.startsWith('image/'),
  voice: m => m.startsWith('audio/') || m === 'video/webm',
  document: () => true,
};

// Any sound from the browser (mic webm/opus, mp3, m4a...) becomes a real
// WhatsApp voice note: Ogg/Opus mono 48kHz, sent with ptt:true — never an
// audio-file attachment.
export async function toVoiceNoteOgg(buffer) {
  const { convertMedia } = await import('./downloaders.js');
  return convertMedia(buffer, 'ogg', (input, output) => [
    '-i', input, '-vn', '-ac', '1', '-ar', '48000',
    '-codec:a', 'libopus', '-b:a', '32k', output,
  ]);
}

// Sticker from any image: 512x512 transparent WebP (animated stays animated).
export async function toStickerWebp(buffer, mime = '') {
  if (mime === 'image/webp') return buffer;
  const sharp = (await import('sharp')).default;
  return sharp(buffer, { animated: mime === 'image/gif' })
    .resize(512, 512, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .webp().toBuffer();
}

export function parseSendMedia(body = {}) {
  const m = body.media;
  if (!m) return null;
  const kind = String(m.kind || '').toLowerCase();
  if (!SEND_KINDS.includes(kind)) throw fail(400, 'Aina ya media si sahihi.');
  const mime = String(m.mime || m.mimetype || 'application/octet-stream').split(';')[0].trim().toLowerCase();
  if (!KIND_MIME_OK[kind](mime)) throw fail(400, `Faili hii si ${KIND_LABEL[kind].toLowerCase()} sahihi.`);
  const b64 = String(m.data_b64 || m.dataB64 || '').replace(/^data:[^,]+,/, '');
  if (!b64) throw fail(400, 'Media haikupatikana. Chagua faili tena.');
  if (b64.length > Math.ceil(SEND_MEDIA_MAX_BYTES * 4 / 3) + 8) {
    throw fail(413, 'Media ni kubwa mno (max 25 MB).');
  }
  let buffer;
  try { buffer = Buffer.from(b64, 'base64'); } catch { buffer = null; }
  if (!buffer?.length) throw fail(400, 'Media haikusomeka. Chagua faili tena.');
  if (buffer.length > SEND_MEDIA_MAX_BYTES) throw fail(413, 'Media ni kubwa mno (max 25 MB).');
  const fileName = String(m.file_name || m.fileName || '').replace(/[\u0000-\u001f/\\]/g, '').slice(0, 120)
    || `xmirror-${kind}`;
  const seconds = Math.min(3600, Math.max(0, Math.round(Number(m.seconds) || 0))) || null;
  return { kind, mime, buffer, fileName, seconds };
}

export async function buildSendContent(media, caption, {
  convertVoice = toVoiceNoteOgg, convertSticker = toStickerWebp,
} = {}) {
  const { kind, mime, buffer, fileName, seconds } = media;
  if (kind === 'voice') {
    let ogg;
    try { ogg = await convertVoice(buffer); }
    catch { throw fail(400, 'Sauti haikusomeka. Rekodi tena.'); }
    return { content: { audio: ogg, mimetype: 'audio/ogg; codecs=opus', ptt: true,
        ...(seconds ? { seconds } : {}) },
      outBuffer: ogg, outMime: 'audio/ogg' };
  }
  if (kind === 'sticker') {
    let webp;
    try { webp = await convertSticker(buffer, mime); }
    catch { throw fail(400, 'Sticker haikusomeka. Chagua picha nyingine.'); }
    return { content: { sticker: webp }, outBuffer: webp, outMime: 'image/webp' };
  }
  if (kind === 'image') return { content: { image: buffer, mimetype: mime, ...(caption ? { caption } : {}) },
    outBuffer: buffer, outMime: mime };
  if (kind === 'video') return { content: { video: buffer, mimetype: mime, ...(caption ? { caption } : {}) },
    outBuffer: buffer, outMime: mime };
  return { content: { document: buffer, mimetype: mime, fileName, ...(caption ? { caption } : {}) },
    outBuffer: buffer, outMime: mime };
}
const sendLog = new Map(); // sessionId -> [timestamps] (rate limit)
export function sendRateOk(sessionId, now = Date.now(), limit = 30, windowMs = 60000) {
  const hits = (sendLog.get(sessionId) || []).filter(t => now - t < windowMs);
  if (hits.length >= limit) { sendLog.set(sessionId, hits); return false; }
  hits.push(now);
  sendLog.set(sessionId, hits);
  return true;
}

const fail = (status, error, extra = {}) =>
  Object.assign(new Error(error), { status, ...extra });

// Resolve the browser's chat reference to a real WhatsApp jid without
// ever exposing a locked number back to the browser.
export function resolveSendTarget({ sessionId, entry, body = {} }) {
  const to = body.to ? normalizePhone(body.to) : null;
  if (body.to && !to) throw fail(400, 'Namba si sahihi.');
  if (to) return `${to}@s.whatsapp.net`;
  const ref = String(body.chat_key || body.chatKey || body.jid || '').trim();
  if (!ref) throw fail(400, 'Chagua chat kwanza.');
  if (ref.endsWith('@g.us')) return ref; // group jid is already public in UI
  const pn = normalizePnJid(ref);
  if (pn) return pn; // old rows that still carry the real jid
  const remembered = resolveMirrorChat(sessionId, ref);
  if (remembered) return remembered;
  // Fallback: saved contacts on the live session, matched by chat key.
  const contacts = entry?.contacts;
  const list = contacts instanceof Map ? [...contacts.values()] : Object.values(contacts || {});
  for (const c of list) {
    for (const cand of [c?.phoneNumber, c?.jid, c?.id]) {
      const hit = normalizePnJid(cand);
      if (hit && chatKeyOf(hit) === ref) return hit;
    }
  }
  throw fail(409, 'Chat hii haijulikani bado. Subiri ujumbe mpya kwenye chat hii, kisha jaribu tena.');
}

export async function sendMirrorBrowserMessage({
  sessions, store, sessionId, number, body = {}, free = false, now = Date.now(),
  convertVoice, convertSticker, uploadMedia = uploadToCloudinary,
}) {
  const settings = store.settings;
  if (!mirrorEnabled(settings, sessionId)) {
    throw fail(409, 'Xmirror imezimwa. Washa tena kwa .wa-mirror on.');
  }
  if (!featureUnlocked(settings, sessionId, 'send', now, free)) {
    const pack = packForFeature('send');
    throw fail(402, 'Kutuma messages kumefungwa. Fungua kwa TZS 50,000 milele.',
      { pack_id: pack?.id || 'send_messages', price_tzs: pack?.price_tzs || 50000, forever: true });
  }
  const text = String(body.text || '').trim();
  const media = parseSendMedia(body);
  if (!text && !media) throw fail(400, 'Andika ujumbe au chagua media kwanza.');
  if (text.length > SEND_MAX_CHARS) throw fail(400, `Ujumbe ni mrefu sana (max ${SEND_MAX_CHARS}).`);
  const entry = sessions?.live?.get(sessionId);
  if (!entry?.sock || entry.status !== 'connected') {
    throw fail(503, 'WhatsApp haijaunganishwa sasa. Jaribu tena baada ya muda mfupi.');
  }
  if (!sendRateOk(sessionId, now)) {
    throw fail(429, 'Messages nyingi kwa haraka. Subiri dakika moja.');
  }
  const jid = resolveSendTarget({ sessionId, entry, body });
  const built = media
    ? await buildSendContent(media, text, { convertVoice, convertSticker })
    : { content: { text } };
  const sent = await entry.sock.sendMessage(jid, built.content);
  const messageId = sent?.key?.id || `xm_send_${now}`;
  const isGroup = jid.endsWith('@g.us');
  const contact = isGroup ? {} : findContact(entry.contacts, jid);
  const event = {
    kind: isGroup ? 'group-message' : 'message',
    chatJid: jid,
    chat: {
      jid,
      number: isGroup ? '' : jid.split('@')[0],
      name: contact.name || contact.verifiedName || contact.notify || null,
      pic: contact.imgUrl || null,
      isGroup,
    },
    message: {
      id: messageId, fromMe: true, senderName: null,
      senderJid: null, senderNumber: '',
      type: media ? media.kind : 'text',
      label: media ? KIND_LABEL[media.kind] : null,
      text: media && (media.kind === 'sticker' || media.kind === 'voice') ? '' : text,
      media: media ? await mirrorSentMedia(media, built, jid, uploadMedia) : null,
      browserSent: true, quoted: null,
      status: 2, at: now,
    },
  };
  // Mirror our own sent message (WhatsApp echo dedupes by message id).
  await appendMirrorEvent({ db: store.db, store, settings, sessionId, event }).catch(() => {});
  return { ok: true, message_id: messageId, status: 'sent', at: now };
}

// The sender sees their own sent media in Xmirror: Cloudinary link when
// configured, small data URL inside the encrypted payload otherwise.
async function mirrorSentMedia(media, built, jid, uploadMedia) {
  const buf = built.outBuffer;
  const saved = await uploadMedia(buf, { type: media.kind, mime: built.outMime,
    fileName: media.fileName, folder: `xmirror/${chatKeyOf(jid)}` }).catch(() => null);
  const base = { mime: built.outMime, fileName: media.fileName,
    seconds: media.seconds, stickerKind: media.kind === 'sticker' ? 'normal' : null };
  if (saved?.url) return { ...saved, ...base };
  if (buf.length <= 2 * 1024 * 1024) {
    return { url: `data:${built.outMime};base64,${buf.toString('base64')}`,
      publicId: null, resourceType: media.kind, format: '', bytes: buf.length,
      width: null, height: null, duration: media.seconds, ...base };
  }
  return null;
}
