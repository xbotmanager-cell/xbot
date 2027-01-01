// Antidelete: ON by default. Every incoming message (text, image, video,
// audio, document, sticker, status) is cached in memory; when someone deletes
// it, the original is resent to the owner number (the paired number) with
// sender/chat info. Owner toggles with .antidelete on|off (Supabase setting).
import { withForwardedFromChannel } from './channels.js';
import { sessionSetting } from './sessionSettings.js';
import { unwrapMessage as engineUnwrap, messageText as engineText, findMedia, isViewOnce, systemMessageKind } from './messageEngine.js';

// Per-session toggle (session_toggles[sessionId].antidelete), ON default.
export const antideleteEnabled = (settings = {}, sessionId = null) => {
  if (sessionId) {
    const per = settings?.session_toggles?.[sessionId];
    return !(per && 'antidelete' in per) || Boolean(per.antidelete);
  }
  return settings.antidelete !== false && settings.anti_delete !== false;
};

const MAX_CACHE = 2000;
const MAX_MEDIA_BYTES = 25 * 1024 * 1024;
const MAX_AGE_MS = 48 * 60 * 60 * 1000; // statuses live 24h; keep a margin

export const unwrapMessage = message => engineUnwrap(message) || {};
export const messageText = message => engineText(message);
export const mediaOf = message => findMedia(message);
const isStatus = jid => jid === 'status@broadcast';
const userPart = jid => String(jid || '').split('@')[0].split(':')[0].replace(/\D/g, '');

// Cache one incoming message (chat, group AND status@broadcast). The entry
// is stored SYNCHRONOUSLY, before any media download starts, so a delete
// that arrives while the download is still running still finds the
// original; handleAntidelete awaits entry.downloadPromise for the buffer.
// Media is downloaded on arrival because after deletion it may be gone.
// download(msg) -> Buffer, injected by sessions (Baileys).
export async function cacheForAntidelete(cache, msg, settings = {}, download, sessionId = null) {
  if (!msg?.message || !msg.key?.id) return false;
  // View-once media is cached even when antidelete is OFF: the owner
  // emoji-reaction reveal (.vv2 style, to DM) needs the original bytes,
  // which are gone once the view-once is opened/expired.
  if (!antideleteEnabled(settings, sessionId) && !isViewOnce(msg.message)) return false;
  const m = unwrapMessage(msg.message);
  if (m.protocolMessage) return false; // revoke/edit notices are not content
  // Status-mention/protocol/reaction/newsletter/group-status notices are
  // not content either; a real status post (status-broadcast) still caches.
  const sysKind = systemMessageKind(msg);
  if (sysKind && sysKind !== 'status-broadcast') return false;
  const entry = {
    key: msg.key,
    message: msg.message,
    text: messageText(msg.message),
    media: mediaOf(msg.message),
    buffer: null,
    downloadPromise: null,
    at: Date.now(),
    status: isStatus(msg.key.remoteJid),
  };
  cache.set(`${msg.key.remoteJid}:${msg.key.id}`, entry);
  if (msg.key.participant) cache.set(`${msg.key.participant}:${msg.key.id}`, entry);
  cache.set(msg.key.id, entry);
  // Prune oldest / expired entries (Map keeps insertion order).
  const now = Date.now();
  for (const [k, v] of cache) {
    if (cache.size <= MAX_CACHE * 3 && now - v.at <= MAX_AGE_MS) break;
    cache.delete(k);
  }
  if (entry.media && typeof download === 'function'
      && Number(entry.media.data.fileLength || 0) <= MAX_MEDIA_BYTES) {
    entry.downloadPromise = Promise.resolve().then(() => download(msg))
      .then(buf => { entry.buffer = buf?.length ? Buffer.from(buf) : null; return entry.buffer; })
      .catch(() => null);
    await entry.downloadPromise;
  }
  return true;
}

const quick = (command, text) => ({ type: 'quick_reply', id: `xbot:cmd:${encodeURIComponent(command)}`, text });

// If msg is a delete (protocolMessage REVOKE), resend the cached original to
// the paired/owner number. Returns true when a resend happened.
export async function handleAntidelete(sock, cache, msg, settings = {}, logger = console, sessionId = null) {
  if (!antideleteEnabled(settings, sessionId)) return false;
  const m = unwrapMessage(msg?.message);
  const proto = m.protocolMessage;
  // type 0 = REVOKE (delete for everyone)
  if (!proto || (proto.type !== 0 && proto.type !== 'REVOKE')) return false;
  const deletedKey = proto.key || {};
  const entry = cache.get(`${deletedKey.remoteJid || msg.key.remoteJid}:${deletedKey.id}`)
    || (deletedKey.participant ? cache.get(`${deletedKey.participant}:${deletedKey.id}`) : null)
    || (msg.key.participant ? cache.get(`${msg.key.participant}:${deletedKey.id}`) : null)
    || cache.get(deletedKey.id);
  // Nothing cached (sent before the bot connected, or a system notice):
  // stay silent instead of sending a "not cached" placeholder.
  if (!entry) return false;
  // Media download may still be running (status deleted seconds after
  // posting): wait for it so the actual content is resent, not a notice.
  if (entry?.downloadPromise && !entry.buffer) {
    await Promise.race([entry.downloadPromise, new Promise(r => setTimeout(r, 20000))]).catch(() => {});
  }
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
  const buttonsOn = sessionSetting(settings, sessionId, 'buttons_enabled') === true;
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
          : { text: caption, mentions: [sender] }, sessionId)).catch(() => {});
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
    await sock.sendMessage(ownerJid, withForwardedFromChannel(settings, content, sessionId));
    return true;
  } catch (e) {
    logger.error?.('antidelete resend failed', e.message);
    // Plain fallback so the owner still gets it.
    await sock.sendMessage(ownerJid, withForwardedFromChannel(settings,
      { text: `${header}${entry?.text ? `\n\n${entry.text}` : ''}`, mentions: [sender] }, sessionId)).catch(() => {});
    return true;
  }
}
