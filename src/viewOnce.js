// View-once reveal: .vv (same chat), .vv2 (owner DM), emoji reaction on a
// view-once (owner DM), .autovv (auto, same chat), .autovv2 (auto, owner DM).
// Toggles are per-session (session_toggles[sessionId].autovv / .autovv2,
// default OFF). The reaction trigger is owner-only: the connected number
// (or sudo / super admin) reacting with ANY emoji sends the revealed media
// to the owner's DM — strangers reacting never triggers a reveal.
import { withForwardedFromChannel } from './channels.js';
import { findMedia, isViewOnce, unwrapMessage } from './messageEngine.js';
import { sessionSetting } from './sessionSettings.js';
import { sessionToggle, recordAnalytics, userPart } from './automation.js';
import { isSuperAdminNumber } from './superAdmin.js';

export const ownerDmJid = (sock, sessionNumber = null) => {
  const digits = userPart(sock?.user?.id) || userPart(sessionNumber);
  return digits ? `${digits}@s.whatsapp.net` : null;
};

// Revealed media content (normal, not view-once) for image/video/audio.
export function viewOnceContent(mediaType, buffer, caption, mentions) {
  if (mediaType === 'videoMessage') return { video: buffer, caption, mentions };
  if (mediaType === 'audioMessage') {
    return { audio: buffer, mimetype: 'audio/ogg; codecs=opus', ptt: true };
  }
  return { image: buffer, caption, mentions };
}

const chatLabel = jid => (jid === 'status@broadcast' ? 'Status'
  : String(jid || '').endsWith('@g.us') ? `Group ${jid}`
    : `@${userPart(jid)}`);

// Buffer for a cached entry: the background download antidelete started,
// or a fresh download of the original message when that failed/absent.
async function bufferForEntry(entry, download) {
  if (entry?.buffer?.length) return entry.buffer;
  if (entry?.downloadPromise) {
    await Promise.race([entry.downloadPromise, new Promise(r => setTimeout(r, 20000))]).catch(() => {});
    if (entry.buffer?.length) return entry.buffer;
  }
  if (entry && typeof download === 'function') {
    const buf = await download({ key: entry.key, message: entry.message }).catch(() => null);
    if (buf?.length) { entry.buffer = Buffer.from(buf); return entry.buffer; }
  }
  return null;
}

async function downloadFresh(sock, msg, download) {
  if (typeof download === 'function') {
    const buf = await download(msg).catch(() => null);
    if (buf?.length) return Buffer.from(buf);
  }
  if (typeof sock?.downloadMediaMessage === 'function') {
    const buf = await sock.downloadMediaMessage(msg).catch(() => null);
    if (buf?.length) return Buffer.from(buf);
  }
  const baileys = await import('@whiskeysockets/baileys');
  const buf = await baileys.downloadMediaMessage(msg, 'buffer', {},
    { logger: console, reuploadRequest: sock?.updateMediaMessage });
  return buf?.length ? Buffer.from(buf) : null;
}

const cacheLookup = (cache, key) => {
  if (!cache || !key?.id) return null;
  return cache.get(`${key.remoteJid}:${key.id}`)
    || (key.participant ? cache.get(`${key.participant}:${key.id}`) : null)
    || cache.get(key.id)
    || null;
};

function isOwnerActor({ sock, settings, sessionId, sessionNumber, msg }) {
  if (msg?.key?.fromMe) return true;
  const actor = userPart(msg?.key?.participant || msg?.key?.remoteJid);
  if (!actor) return false;
  if (isSuperAdminNumber(actor)) return true;
  const owners = [sock?.user?.id, sessionNumber,
    ...(sessionSetting(settings, sessionId, 'owner_numbers', []) || []),
    ...(sessionSetting(settings, sessionId, 'sudo_numbers', []) || [])];
  return owners.filter(Boolean).some(o => userPart(o) === actor);
}

// Owner reacts with any emoji to a view-once -> revealed copy to owner DM.
// Returns true when a reveal was sent. Reaction removal (empty text),
// non-owner reactions and non-view-once targets are ignored silently.
export async function handleViewOnceReaction({
  sock, cache, msg, settings = {}, sessionId = null, sessionNumber = null,
  logger = console, download = null,
}) {
  const reaction = unwrapMessage(msg?.message)?.reactionMessage;
  if (!reaction?.key?.id || !String(reaction.text || '').trim()) return false;
  if (!isOwnerActor({ sock, settings, sessionId, sessionNumber, msg })) return false;
  const entry = cacheLookup(cache, reaction.key);
  if (!entry?.media || !(entry.media.viewOnce || isViewOnce(entry.message))) return false;
  const ownerJid = ownerDmJid(sock, sessionNumber);
  if (!ownerJid) return false;
  const buffer = await bufferForEntry(entry, download);
  if (!buffer) return false;
  const sender = entry.key?.participant || entry.key?.remoteJid;
  const caption = `👁️ View once revealed · from @${userPart(sender)}\n💬 Chat: ${chatLabel(entry.key?.remoteJid)}`;
  try {
    await sock.sendMessage(ownerJid, withForwardedFromChannel(settings,
      viewOnceContent(entry.media.type, buffer, caption, sender ? [sender] : undefined), sessionId));
    recordAnalytics('viewonce_reaction_dm');
    return true;
  } catch (e) {
    logger.error?.('viewonce reaction reveal failed', e.message);
    return false;
  }
}

// .autovv ON: every incoming view-once is revealed in the same chat.
// .autovv2 ON: every incoming view-once anywhere (chat/group/status) is
// revealed to the owner DM. Both may be ON (both destinations get a copy).
// Own (fromMe) view-once is never auto-revealed. Returns destinations sent.
export async function handleAutoViewOnce({
  sock, cache = null, msg, settings = {}, sessionId = null, sessionNumber = null,
  logger = console, download = null,
}) {
  const sameChat = sessionToggle(settings, sessionId, 'autovv');
  const toDm = sessionToggle(settings, sessionId, 'autovv2');
  if (!sameChat && !toDm) return 0;
  if (!msg?.message || msg.key?.fromMe) return 0;
  const media = findMedia(msg.message);
  if (!media || !(media.viewOnce || isViewOnce(msg.message))) return 0;
  if (!['imageMessage', 'videoMessage', 'audioMessage'].includes(media.type)) return 0;
  const jid = msg.key.remoteJid;
  const isBroadcast = jid === 'status@broadcast' || String(jid).endsWith('@newsletter')
    || String(jid).endsWith('@broadcast');
  const entry = cacheLookup(cache, msg.key);
  const buffer = (entry && await bufferForEntry(entry, download))
    || await downloadFresh(sock, msg, download).catch(() => null);
  if (!buffer) return 0;
  const sender = msg.key.participant || jid;
  let sent = 0;
  if (sameChat && !isBroadcast) {
    const caption = `👁️ View once revealed · from @${userPart(sender)}`;
    await sock.sendMessage(jid, withForwardedFromChannel(settings,
      viewOnceContent(media.type, buffer, caption, [sender]), sessionId),
    { quoted: msg }).catch(e => logger.error?.('autovv send failed', e.message));
    sent += 1;
    recordAnalytics('autovv');
  }
  if (toDm) {
    const ownerJid = ownerDmJid(sock, sessionNumber);
    if (ownerJid) {
      const caption = `👁️ View once revealed · from @${userPart(sender)}\n💬 Chat: ${chatLabel(jid)}`;
      await sock.sendMessage(ownerJid, withForwardedFromChannel(settings,
        viewOnceContent(media.type, buffer, caption, [sender]), sessionId))
        .catch(e => logger.error?.('autovv2 send failed', e.message));
      sent += 1;
      recordAnalytics('autovv2');
    }
  }
  return sent;
}
