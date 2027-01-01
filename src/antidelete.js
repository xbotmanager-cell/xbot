// Antidelete: ON by default. Every incoming message (text, image, video,
// audio, document, sticker, status) is cached in memory; when someone deletes
// it, the original is resent to the owner number (the paired number) with
// sender/chat info. Owner toggles with .antidelete on|off (Supabase setting).
import { withForwardedFromChannel } from './channels.js';

export const antideleteEnabled = (settings = {}) =>
  settings.antidelete !== false && settings.anti_delete !== false;

const MEDIA_TYPES = ['imageMessage', 'videoMessage', 'audioMessage', 'documentMessage', 'stickerMessage'];
const MAX_CACHE = 500;
const MAX_MEDIA_BYTES = 25 * 1024 * 1024;

export function unwrapMessage(message) {
  let m = message || {};
  for (let i = 0; i < 5; i++) {
    const inner = m.ephemeralMessage?.message || m.viewOnceMessage?.message
      || m.viewOnceMessageV2?.message || m.documentWithCaptionMessage?.message;
    if (!inner) break;
    m = inner;
  }
  return m;
}
export function messageText(message) {
  const m = unwrapMessage(message);
  return m.conversation || m.extendedTextMessage?.text
    || m.imageMessage?.caption || m.videoMessage?.caption || m.documentMessage?.caption || '';
}
export function mediaOf(message) {
  const m = unwrapMessage(message);
  for (const type of MEDIA_TYPES) if (m[type]) return { type, data: m[type] };
  return null;
}
const isStatus = jid => jid === 'status@broadcast';
const userPart = jid => String(jid || '').split('@')[0].split(':')[0].replace(/\D/g, '');

// Cache one incoming message. Media is downloaded now (after deletion it may
// be gone). download(msg) -> Buffer, injected by sessions (Baileys).
export async function cacheForAntidelete(cache, msg, settings = {}, download) {
  if (!antideleteEnabled(settings) || !msg?.message || !msg.key?.id) return false;
  const m = unwrapMessage(msg.message);
  if (m.protocolMessage) return false; // revoke/edit notices are not content
  const entry = {
    key: msg.key,
    message: msg.message,
    text: messageText(msg.message),
    media: mediaOf(msg.message),
    buffer: null,
    at: Date.now(),
  };
  if (entry.media && typeof download === 'function'
      && Number(entry.media.data.fileLength || 0) <= MAX_MEDIA_BYTES) {
    entry.buffer = await download(msg).catch(() => null);
  }
  cache.set(`${msg.key.remoteJid}:${msg.key.id}`, entry);
  cache.set(msg.key.id, entry);
  while (cache.size > MAX_CACHE * 2) cache.delete(cache.keys().next().value);
  return true;
}

const quick = (command, text) => ({ type: 'quick_reply', id: `xbot:cmd:${encodeURIComponent(command)}`, text });

// If msg is a delete (protocolMessage REVOKE), resend the cached original to
// the paired/owner number. Returns true when a resend happened.
export async function handleAntidelete(sock, cache, msg, settings = {}, logger = console) {
  if (!antideleteEnabled(settings)) return false;
  const m = unwrapMessage(msg?.message);
  const proto = m.protocolMessage;
  // type 0 = REVOKE (delete for everyone)
  if (!proto || (proto.type !== 0 && proto.type !== 'REVOKE')) return false;
  const deletedKey = proto.key || {};
  const entry = cache.get(`${deletedKey.remoteJid || msg.key.remoteJid}:${deletedKey.id}`)
    || cache.get(deletedKey.id);
  const ownerJid = sock?.user?.id
    ? `${userPart(sock.user.id)}@s.whatsapp.net` : null;
  if (!ownerJid) return false;
  const chatJid = entry?.key?.remoteJid || deletedKey.remoteJid || msg.key.remoteJid;
  const sender = entry?.key?.participant || entry?.key?.remoteJid
    || deletedKey.participant || msg.key.participant || chatJid;
  const kind = isStatus(chatJid) ? 'Status'
    : entry?.media ? entry.media.type.replace('Message', '')
    : 'message';
  const header = [
    `🗑️ *Antidelete — deleted ${kind}*`,
    `👤 From: @${userPart(sender)}`,
    `💬 Chat: ${isStatus(chatJid) ? 'Status' : chatJid.endsWith('@g.us') ? `Group ${chatJid}` : `@${userPart(chatJid)}`}`,
    entry ? `🕐 Sent: ${new Date(entry.at).toLocaleString('en-GB', { timeZone: settings.timezone || 'Africa/Dar_es_Salaam' })}` : '⚠️ Original was not cached (sent before bot connected).',
  ].join('\n');
  const buttonsOn = settings.buttons_enabled === true || settings.buttonsEnabled === true;
  const buttons = [quick('menu', '📋 Menu'), quick('ping', '🏓 Ping'), quick('antidelete off', '🗑️ Antidelete off')];
  const footer = 'XBOT Antidelete';
  let content;
  if (entry?.buffer && entry.media) {
    const caption = `${header}${entry.text ? `\n\n${entry.text}` : ''}`;
    const kindKey = { imageMessage: 'image', videoMessage: 'video', audioMessage: 'audio',
      documentMessage: 'document', stickerMessage: 'sticker' }[entry.media.type];
    if (kindKey === 'sticker' || kindKey === 'audio') {
      await sock.sendMessage(ownerJid, withForwardedFromChannel(settings,
        buttonsOn ? { interactive: { body: caption, footer, nativeFlow: { buttons } }, mentions: [sender] }
          : { text: caption, mentions: [sender] })).catch(() => {});
      content = { [kindKey]: entry.buffer, ...(kindKey === 'audio' ? { mimetype: entry.media.data.mimetype || 'audio/ogg; codecs=opus', ptt: Boolean(entry.media.data.ptt) } : {}) };
    } else {
      content = buttonsOn ? { interactive: {
        header: { [kindKey]: entry.buffer,
          ...(kindKey === 'document' ? { mimetype: entry.media.data.mimetype || 'application/octet-stream', fileName: entry.media.data.fileName || 'document' } : {}) },
        body: caption, footer, nativeFlow: { buttons },
      }, mentions: [sender] }
        : { [kindKey]: entry.buffer, caption, mentions: [sender],
            ...(kindKey === 'document' ? { mimetype: entry.media.data.mimetype || 'application/octet-stream', fileName: entry.media.data.fileName || 'document' } : {}) };
    }
  } else {
    const body = `${header}${entry?.text ? `\n\n${entry.text}` : entry?.media ? '\n\n(Media could not be downloaded before deletion.)' : ''}`;
    content = buttonsOn
      ? { interactive: { body, footer, nativeFlow: { buttons } }, mentions: [sender] }
      : { text: body, mentions: [sender] };
  }
  try {
    await sock.sendMessage(ownerJid, withForwardedFromChannel(settings, content));
    return true;
  } catch (e) {
    logger.error?.('antidelete resend failed', e.message);
    // Plain fallback so the owner still gets it.
    await sock.sendMessage(ownerJid, withForwardedFromChannel(settings,
      { text: `${header}${entry?.text ? `\n\n${entry.text}` : ''}`, mentions: [sender] })).catch(() => {});
    return true;
  }
}
