// XBOT automation: anti + auto features.
// Toggles persist in Supabase xbot_settings (via store.setSetting):
//   group_<feature>   -> { [groupJid]: true }        per-group toggles
//   session_toggles   -> { [sessionId]: {name:bool} } per-session toggles
//   bad_words, warnings, scheduled_messages, reminders, analytics,
//   settings_backup, group_welcome_text, group_goodbye_text
// Only defaults live here. No disk, no memory fallback for settings.
import { withForwardedFromChannel } from './channels.js';
import { empoweredNumbers } from './superAdmin.js';
import { sessionSetting, groupSetting, warningKey } from './sessionSettings.js';
import { defaultCallSong, defaultCallVideo } from './defaultCallMedia.js';
import { unwrapMessage as engineUnwrap, wrapperFlags, contextInfoOf, messageText as engineText, systemMessageKind } from './messageEngine.js';

export const userPart = jid => String(jid || '').split('@')[0].split(':')[0].replace(/\D/g, '');
export const isGroupJid = jid => String(jid || '').endsWith('@g.us');

// Group toggles (admin turns on/off per group). welcome/goodbye/antilink
// commands already exist in Group category; the rest get Automation commands.
export const GROUP_FEATURES = [
  { name: 'antilink', label: 'Anti-link', desc: 'Delete links posted by members' },
  { name: 'antisticker', label: 'Anti-sticker', desc: 'Delete stickers posted by members' },
  { name: 'antiimage', label: 'Anti-image', desc: 'Delete images posted by members' },
  { name: 'antivideo', label: 'Anti-video', desc: 'Delete videos posted by members' },
  { name: 'antiaudio', label: 'Anti-audio', desc: 'Delete audio files posted by members' },
  { name: 'antivoicenote', label: 'Anti-voice-note', desc: 'Delete voice notes posted by members' },
  { name: 'antidocument', label: 'Anti-document', desc: 'Delete documents posted by members' },
  { name: 'antigif', label: 'Anti-GIF', desc: 'Delete GIFs posted by members' },
  { name: 'anticontact', label: 'Anti-contact', desc: 'Delete shared contacts posted by members' },
  { name: 'antilocation', label: 'Anti-location', desc: 'Delete locations posted by members' },
  { name: 'antipoll', label: 'Anti-poll', desc: 'Delete polls created by members' },
  { name: 'antigroupstatus', label: 'Anti-group-status', desc: 'Delete group status posts by members' },
  { name: 'antiviewonce', label: 'Anti-view-once', desc: 'Delete view-once media posted by members' },
  { name: 'antiforward', label: 'Anti-forward', desc: 'Delete forwarded messages from members' },
  { name: 'antibadword', label: 'Anti-bad-word', desc: 'Delete messages containing banned words' },
  { name: 'anticaps', label: 'Anti-caps', desc: 'Delete SHOUTING messages from members' },
  { name: 'antilongtext', label: 'Anti-long-text', desc: 'Delete very long messages from members' },
  { name: 'antispam', label: 'Anti-spam', desc: 'Delete repeated identical messages' },
  { name: 'antiflood', label: 'Anti-flood', desc: 'Delete messages from members flooding the group' },
  { name: 'antitag', label: 'Anti-tag', desc: 'Delete messages tagging many members at once' },
  { name: 'antimention', label: 'Anti-mention', desc: 'Delete messages mentioning the bot number' },
  { name: 'antigroupmention', label: 'Anti-group-mention', desc: 'Delete group-mention messages from members' },
  { name: 'antijoin', label: 'Anti-join', desc: 'Remove new members who join while locked' },
  { name: 'antibug', label: 'Anti-bug', desc: 'Delete bug/crash payloads and kick the sender (ON by default)' },
  { name: 'welcome', label: 'Auto-welcome', desc: 'Welcome new members automatically' },
  { name: 'goodbye', label: 'Auto-goodbye', desc: 'Say goodbye when a member leaves' },
  { name: 'autopromote', label: 'Auto-promote-notify', desc: 'Announce when a member becomes admin' },
  { name: 'autodemote', label: 'Auto-demote-notify', desc: 'Announce when an admin is demoted' },
];

// Session toggles (owner turns on/off per connected number).
// autoread/antidelete commands already exist in Owner category.
export const SESSION_FEATURES = [
  { name: 'antidelete', label: 'Anti-delete', desc: 'Deleted messages resent to owner number', def: true },
  { name: 'anticall', label: 'Anti-call', desc: 'Reject incoming calls automatically', def: false },
  { name: 'callanswer', label: 'Call-answer', desc: 'Reject calls and send your song/voice/video to the caller', def: false },
  { name: 'antiprivate', label: 'Anti-private', desc: 'Ignore private chats with an away notice', def: false },
  { name: 'autoread', label: 'Auto-read', desc: 'Mark incoming messages as read', def: false },
  { name: 'autotyping', label: 'Auto-typing', desc: 'Show typing before answering commands', def: false },
  { name: 'autorecording', label: 'Auto-recording', desc: 'Show recording before answering commands', def: false },
  { name: 'autoreact', label: 'Auto-react', desc: 'React to incoming messages automatically', def: false },
  { name: 'autoviewstatus', label: 'Auto-view-status', desc: 'View every status automatically', def: false },
  { name: 'autoreactstatus', label: 'Auto-react-status', desc: 'React to every status automatically', def: false },
  { name: 'autobio', label: 'Auto-bio', desc: 'Keep the profile bio updated automatically', def: false },
  { name: 'autopresence', label: 'Auto-presence', desc: 'Stay online (available) automatically', def: false },
  { name: 'autoreply', label: 'Auto-reply', desc: 'Away auto-reply in private chats', def: false },
  { name: 'forward', label: 'Channel-forward', desc: 'Forwarded-from-channel effect on bot messages', def: true },
  { name: 'autovv', label: 'Auto-view-once', desc: 'Reveal every view-once automatically in the same chat', def: false },
  { name: 'autovv2', label: 'Auto-view-once-DM', desc: 'Reveal every view-once anywhere automatically to owner DM', def: false },
];

export const DEFAULT_BAD_WORDS = [
  'fuck', 'shit', 'bitch', 'bastard', 'asshole', 'dick', 'pussy',
  'kuma', 'mboo', 'mkundu', 'malaya', 'kahaba', 'pumbavu', 'mjinga sana',
];

// Per-session + per-group: group_<feature>[sessionId][groupJid]. Two bots
// in the same group each keep their own toggles.
export const groupToggle = (settings, name, jid, sessionId = null) => {
  const value = groupSetting(settings, sessionId, `group_${name}`, jid);
  if (value !== undefined) return Boolean(value);
  return name === 'antibug'; // anti-bug protects every group by default
};
// Moderation action chosen by the bot owner (person who connected the bot),
// per session: 'warn' (delete + warn, auto-kick at limit, default),
// 'delete' (delete only), 'kick' (delete + kick immediately).
export const moderationAction = (settings, sessionId) => {
  const action = sessionId ? settings?.session_moderation_action?.[sessionId] : settings?.moderation_action; // known session: own value only
  return ['warn', 'delete', 'kick'].includes(action) ? action : 'warn';
};

export function sessionToggle(settings, sessionId, name) {
  const per = sessionId ? settings?.session_toggles?.[sessionId] : null;
  if (per && name in per) return Boolean(per[name]);
  if (!sessionId && name in (settings || {})) return Boolean(settings[name]); // no-session only
  return Boolean(SESSION_FEATURES.find(f => f.name === name)?.def);
}

// ---------- analytics (batched, flushed to Supabase by the tick) ----------
const pendingAnalytics = {};
export function recordAnalytics(key, n = 1) {
  pendingAnalytics[key] = (pendingAnalytics[key] || 0) + n;
}
export function analyticsSnapshot(settings = {}) {
  const out = { ...(settings.analytics || {}) };
  for (const [k, v] of Object.entries(pendingAnalytics)) out[k] = (out[k] || 0) + v;
  return out;
}
export async function flushAnalytics(store) {
  if (!store?.setSetting || !Object.keys(pendingAnalytics).length) return false;
  const merged = analyticsSnapshot(store.settings || {});
  for (const k of Object.keys(pendingAnalytics)) delete pendingAnalytics[k];
  await store.setSetting('analytics', merged).catch(() => {});
  return true;
}

// ---------- message inspection ----------
export function unwrapAutomation(message) {
  const { viewOnce, groupStatus, statusMention } = wrapperFlags(message);
  return { message: engineUnwrap(message) || {}, viewOnce, groupStatus, statusMention };
}
export function automationText(message) {
  return engineText(message);
}
function contextOf(m) {
  return contextInfoOf(m);
}

// Anti-bug: detect crash/bug payloads — invisible-character floods, bidi
// controls, absurd sizes/mentions/dimensions, executable "bug files" and
// strange unknown payload shapes. Returns a reason or null.
export function detectBugMessage(msg) {
  // System notices (status-mention, protocol, reaction/addon, status,
  // newsletter, group-status) are WhatsApp's own shapes, never bug
  // payloads — flagging them made the bot delete + warn in groups.
  if (systemMessageKind(msg)) return null;
  const raw = msg?.message || {};
  const { message: m } = unwrapAutomation(raw);
  const text = automationText(raw);
  const invisible = (text.match(/[\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF\uFFF9-\uFFFB]/g) || []).length;
  if (invisible >= 20) return 'invisible-character bug payload';
  const combining = (text.match(/[\u0300-\u036F\u0483-\u0489\u0591-\u05BD]/g) || []).length;
  if (combining >= 200) return 'combining-character crash text';
  if (text.length > 10000) return 'oversized bug text';
  const ci = contextOf(m);
  if ((ci.mentionedJid || []).length > 50) return 'mass-mention bug payload';
  const doc = m.documentMessage;
  if (doc) {
    const name = String(doc.fileName || '').toLowerCase();
    if (/\.(exe|bat|cmd|scr|vbs|js|jar|apk|msi|dll|sh)$/.test(name)) return 'executable bug file';
    if (Number(doc.fileLength || 0) > 100 * 1024 * 1024) return 'oversized bug file';
    if ((doc.caption || '').length > 5000) return 'bug document caption';
  }
  for (const kind of ['imageMessage', 'videoMessage', 'stickerMessage']) {
    const media = m[kind];
    if (!media) continue;
    if (Number(media.width || 0) > 20000 || Number(media.height || 0) > 20000) return 'oversized media dimensions';
    if (Number(media.fileLength || 0) > 200 * 1024 * 1024) return 'oversized media payload';
  }
  if (m.locationMessage) {
    const { degreesLatitude: lat, degreesLongitude: lon } = m.locationMessage;
    if (Math.abs(Number(lat)) > 90 || Math.abs(Number(lon)) > 180) return 'invalid location payload';
  }
  if (m.contactMessage && String(m.contactMessage.vcard || '').length > 10000) return 'oversized contact payload';
  const known = ['conversation', 'extendedTextMessage', 'imageMessage', 'videoMessage', 'audioMessage',
    'documentMessage', 'stickerMessage', 'contactMessage', 'contactsArrayMessage', 'locationMessage',
    'liveLocationMessage', 'pollCreationMessage', 'pollCreationMessageV2', 'pollCreationMessageV3',
    'reactionMessage', 'protocolMessage', 'buttonsResponseMessage', 'listResponseMessage',
    'templateButtonReplyMessage', 'interactiveResponseMessage', 'groupInviteMessage', 'productMessage',
    'orderMessage', 'paymentInviteMessage', 'eventMessage', 'newsletterAdminInviteMessage'];
  const keys = Object.keys(m).filter(k => k !== 'messageContextInfo');
  if (keys.length > 4) return 'strange multi-payload message';
  if (keys.length && keys.every(k => !known.includes(k))) return 'unknown bug payload type';
  return null;
}

// Pure violation check for one group message. `state` is per-session memory
// for spam/flood windows: { recent: Map<key, {text, times:[]}> }.
export function evaluateGroupMessage({ settings = {}, jid, sender, msg, botNumber, now = Date.now(), state, sessionId = null }) {
  const on = name => groupToggle(settings, name, jid, sessionId);
  const { message: m, viewOnce, groupStatus, statusMention } = unwrapAutomation(msg?.message);
  const text = automationText(msg?.message);
  const ci = contextOf(m);
  const hit = (feature, reason) => ({ feature, reason });

  // A status mentioning this group is an invisible system notice
  // (groupStatusMentionMessage wrapping a protocolMessage), NOT a post.
  // Never delete/warn/react to it — revoking that protocol notice is what
  // leaves "Waiting for this message. This may take a while." placeholders
  // in the group. Only a real group status POST may be moderated, and only
  // when antigroupstatus is ON.
  if (statusMention) return null;
  if ((groupStatus || msg?.isGroupStatus) && on('antigroupstatus')) {
    return hit('antigroupstatus', 'group status posts are not allowed here');
  }
  if (systemMessageKind(msg)) return null; // protocol/reaction/status/newsletter: never moderate
  if (viewOnce && on('antiviewonce')) return hit('antiviewonce', 'view-once media is not allowed here');
  if (m.stickerMessage && on('antisticker')) return hit('antisticker', 'stickers are not allowed here');
  if (m.imageMessage && on('antiimage')) return hit('antiimage', 'images are not allowed here');
  if (m.videoMessage?.gifPlayback && on('antigif')) return hit('antigif', 'GIFs are not allowed here');
  if (m.videoMessage && on('antivideo')) return hit('antivideo', 'videos are not allowed here');
  if (m.audioMessage?.ptt && on('antivoicenote')) return hit('antivoicenote', 'voice notes are not allowed here');
  if (m.audioMessage && on('antiaudio')) return hit('antiaudio', 'audio is not allowed here');
  if (m.documentMessage && on('antidocument')) return hit('antidocument', 'documents are not allowed here');
  if ((m.contactMessage || m.contactsArrayMessage) && on('anticontact')) return hit('anticontact', 'shared contacts are not allowed here');
  if ((m.locationMessage || m.liveLocationMessage) && on('antilocation')) return hit('antilocation', 'locations are not allowed here');
  if ((m.pollCreationMessage || m.pollCreationMessageV2 || m.pollCreationMessageV3) && on('antipoll')) return hit('antipoll', 'polls are not allowed here');
  if (on('antilink') && /(https?:\/\/|www\.|chat\.whatsapp\.com\/)/i.test(text)) return hit('antilink', 'links are not allowed here');
  if (on('antiforward') && Number(ci.forwardingScore || 0) > 0) return hit('antiforward', 'forwarded messages are not allowed here');
  if (on('antibadword') && text) {
    const ownWords = sessionSetting(settings, sessionId, 'bad_words');
    const words = Array.isArray(ownWords) && ownWords.length ? ownWords : DEFAULT_BAD_WORDS;
    const lower = ` ${text.toLowerCase()} `;
    const bad = words.find(w => w && lower.includes(String(w).toLowerCase()));
    if (bad) return hit('antibadword', 'bad words are not allowed here');
  }
  if (on('anticaps') && text.length >= 20) {
    const letters = text.replace(/[^A-Za-z]/g, '');
    if (letters.length >= 20 && letters.replace(/[^A-Z]/g, '').length / letters.length > 0.7) {
      return hit('anticaps', 'please do not shout (caps)');
    }
  }
  const maxLen = Number(sessionSetting(settings, sessionId, 'max_text_length')) || 1000;
  if (on('antilongtext') && text.length > maxLen) return hit('antilongtext', 'that message is too long');
  const mentions = ci.mentionedJid || [];
  const tagLimit = Number(sessionSetting(settings, sessionId, 'tag_limit')) || 5;
  if (on('antitag') && (mentions.length >= tagLimit || /@(all|everyone)\b/i.test(text))) {
    return hit('antitag', 'tagging many members at once is not allowed');
  }
  if (on('antimention') && botNumber && mentions.some(x => userPart(x) === userPart(botNumber))) {
    return hit('antimention', 'mentioning the bot number is not allowed here');
  }
  if (on('antigroupmention') && (ci.groupMentions?.length || m.groupMentionedMessage)) {
    return hit('antigroupmention', 'group mentions are not allowed here');
  }
  if (state && sender) {
    const key = `${jid}:${sender}`;
    const rec = state.recent.get(key) || { text: '', same: 0, times: [] };
    rec.times = rec.times.filter(t => now - t < 10000);
    rec.times.push(now);
    if (text && text === rec.text) rec.same += 1; else { rec.text = text; rec.same = 1; }
    state.recent.set(key, rec);
    if (state.recent.size > 2000) state.recent.delete(state.recent.keys().next().value);
    const spamLimit = Number(sessionSetting(settings, sessionId, 'spam_limit')) || 3;
    const floodLimit = Number(sessionSetting(settings, sessionId, 'flood_limit')) || 8;
    if (on('antispam') && text && rec.same >= spamLimit) { rec.same = 0; return hit('antispam', 'stop repeating the same message'); }
    if (on('antiflood') && rec.times.length > floodLimit) { rec.times = []; return hit('antiflood', 'slow down, you are flooding the group'); }
  }
  return null;
}

// Warn + auto-kick. Warnings persist in Supabase settings.warnings,
// shared with the .warn command.
export async function addWarn({ sock, settings, store, jid, target, reason, logger = console, botIsAdmin = true, sessionId = null }) {
  const warnings = { ...(settings.warnings || {}) };
  const key = warningKey(sessionId, jid, target);
  const count = (warnings[key] || 0) + 1;
  const limit = Math.max(1, Number(sessionSetting(settings, sessionId, 'warn_limit')) || 3);
  recordAnalytics('warns');
  if (count >= limit) {
    delete warnings[key];
    if (store?.setSetting) await store.setSetting('warnings', warnings).catch(() => {});
    else settings.warnings = warnings;
    let kicked = false;
    if (botIsAdmin) {
      kicked = await sock.groupParticipantsUpdate(jid, [target], 'remove')
        .then(() => true).catch(e => { logger.error?.('auto-kick', e.message); return false; });
      if (kicked) recordAnalytics('kicks');
    }
    await sock.sendMessage(jid, withForwardedFromChannel(settings, {
      text: kicked
        ? `🚫 @${userPart(target)} removed: ${reason} (${limit} warnings).`
        : `🚫 @${userPart(target)} reached ${limit} warnings (${reason}). Make the bot a group admin to auto-kick.`,
      mentions: [target],
    }, sessionId)).catch(() => {});
    return { count, limit, kicked };
  }
  warnings[key] = count;
  if (store?.setSetting) await store.setSetting('warnings', warnings).catch(() => {});
  else settings.warnings = warnings;
  await sock.sendMessage(jid, withForwardedFromChannel(settings, {
    text: `⚠️ @${userPart(target)} warning ${count}/${limit}: ${reason}.`,
    mentions: [target],
  }, sessionId)).catch(() => {});
  return { count, limit, kicked: false };
}

const isAdminIn = (meta, jid) => (meta?.participants || []).some(p =>
  [p.id, p.jid, p.phoneNumber, p.lid].filter(Boolean).some(id => userPart(id) === userPart(jid))
  && (p.admin === 'admin' || p.admin === 'superadmin'));

// Full group moderation for one incoming message. Returns true when the
// message was handled (deleted) and must not reach commands.
export async function moderateGroupMessage({ sock, entry, settings, store, msg, logger = console, sessionId = null }) {
  const jid = msg.key.remoteJid;
  if (!isGroupJid(jid) || msg.key.fromMe) return false;
  const sender = msg.key.participant || jid;
  // System notices never get a bot reply/reaction/delete/warn — including
  // a group-status MENTION, even with antigroupstatus ON: deleting that
  // protocol notice leaves "Waiting for this message" placeholders. The
  // single exception is a real group-status POST while antigroupstatus
  // is ON, which falls through to delete + warn/kick below.
  const sysKind = systemMessageKind(msg);
  if (sysKind && !(sysKind === 'group-status'
    ? groupToggle(settings, 'antigroupstatus', jid, sessionId) : false)) return false;
  const anyOn = GROUP_FEATURES.some(f => groupToggle(settings, f.name, jid, sessionId)
    && !['welcome', 'goodbye', 'autopromote', 'autodemote', 'antijoin'].includes(f.name));
  if (!anyOn) return false;
  const bug = groupToggle(settings, 'antibug', jid, sessionId) ? detectBugMessage(msg) : null;
  entry.automationState = entry.automationState || { recent: new Map() };
  const violation = bug
    ? { feature: 'antibug', reason: `bug payload blocked (${bug})` }
    : evaluateGroupMessage({
      settings, jid, sender, msg, sessionId,
      botNumber: sock.user?.id || entry.number,
      state: entry.automationState,
    });
  if (!violation) return false;
  // Admins and the owner number are exempt.
  let meta = entry._groupMeta?.[jid];
  if (!meta || Date.now() - meta.at > 60000) {
    const fetched = await sock.groupMetadata?.(jid).catch(() => null);
    if (fetched) {
      entry._groupMeta = entry._groupMeta || {};
      entry._groupMeta[jid] = { ...fetched, at: Date.now() };
      meta = entry._groupMeta[jid];
    }
  }
  if (meta && isAdminIn(meta, sender)) return false;
  const owners = [entry.number, '255780470905', ...empoweredNumbers(), ...(sessionSetting(settings, sessionId, 'owner_numbers', []) || []), ...(sessionSetting(settings, sessionId, 'sudo_numbers', []) || [])];
  if (owners.filter(Boolean).some(o => userPart(o) === userPart(sender))) return false;
  await sock.sendMessage(jid, { delete: msg.key }).catch(() => {});
  recordAnalytics('violations');
  recordAnalytics(`violation_${violation.feature}`);
  const botIsAdmin = meta ? isAdminIn(meta, sock.user?.id) : false;
  // Anti-bug always kicks the sender (when the bot is group admin).
  // Other violations follow the bot owner's chosen action.
  const action = violation.feature === 'antibug' ? 'kick' : moderationAction(settings, sessionId);
  if (action === 'delete') {
    await sock.sendMessage(jid, withForwardedFromChannel(settings, {
      text: `🗑️ @${userPart(sender)} message deleted: ${violation.reason}.`,
      mentions: [sender],
    }, sessionId)).catch(() => {});
  } else if (action === 'kick') {
    let kicked = false;
    if (botIsAdmin) {
      kicked = await sock.groupParticipantsUpdate(jid, [sender], 'remove')
        .then(() => true).catch(e => { logger.error?.('mod-kick', e.message); return false; });
      if (kicked) recordAnalytics('kicks');
    }
    await sock.sendMessage(jid, withForwardedFromChannel(settings, {
      text: kicked
        ? `🚫 @${userPart(sender)} removed: ${violation.reason}.`
        : `🚫 @${userPart(sender)}: ${violation.reason}. Make the bot a group admin to auto-kick.`,
      mentions: [sender],
    }, sessionId)).catch(() => {});
  } else {
    await addWarn({ sock, settings, store, jid, target: sender, reason: violation.reason, logger, botIsAdmin, sessionId });
  }
  return true;
}

// group-participants.update: welcome/goodbye (custom text), promote/demote
// notify, anti-join lock.
export async function handleParticipantsUpdate({ sock, settings, update, logger = console, sessionId = null }) {
  const jid = update.id;
  const send = (text, mentions) =>
    sock.sendMessage(jid, withForwardedFromChannel(settings, { text, mentions }, sessionId)).catch(() => {});
  for (const who of update.participants || []) {
    const tag = `@${userPart(who)}`;
    if (update.action === 'add') {
      recordAnalytics('joins');
      if (groupToggle(settings, 'antijoin', jid, sessionId)) {
        await sock.groupParticipantsUpdate(jid, [who], 'remove').catch(e => logger.error?.('antijoin', e.message));
        recordAnalytics('kicks');
        await send(`🔒 ${tag} removed: this group is locked (anti-join is ON).`, [who]);
        continue;
      }
      if (groupToggle(settings, 'welcome', jid, sessionId)) {
        const tpl = groupSetting(settings, sessionId, 'group_welcome_text', jid) || '👋 Welcome {user} to {group}!';
        let groupName = 'the group';
        if (tpl.includes('{group}')) {
          groupName = (await sock.groupMetadata?.(jid).catch(() => null))?.subject || groupName;
        }
        await send(tpl.replaceAll('{user}', tag).replaceAll('{group}', groupName), [who]);
      }
    }
    if (update.action === 'remove') {
      recordAnalytics('leaves');
      if (groupToggle(settings, 'goodbye', jid, sessionId)) {
        const tpl = groupSetting(settings, sessionId, 'group_goodbye_text', jid) || '👋 Goodbye {user}';
        await send(tpl.replaceAll('{user}', tag).replaceAll('{group}', 'the group'), [who]);
      }
    }
    if (update.action === 'promote' && groupToggle(settings, 'autopromote', jid, sessionId)) {
      await send(`👑 ${tag} is now a group admin.`, [who]);
    }
    if (update.action === 'demote' && groupToggle(settings, 'autodemote', jid, sessionId)) {
      await send(`⬇️ ${tag} is no longer a group admin.`, [who]);
    }
  }
}

// ---------- call auto-answer (away song/voice/video) ----------
// Stock Baileys cannot truly answer a call or play media inside it: it
// only sees the 'call' event (offer, isVideo, isGroup, groupJid, callerPn)
// and can rejectCall(id, from). Best possible: reject the call, then send
// the owner's song/voice (audio) or video as a normal message to the
// caller — or into the group for group calls / voice chats.
// Own session config only; embedded default song/video fill any gap so
// every number answers with media out of the box (.setcallsong replaces).
export const callAnswerConfig = (settings, sessionId) => {
  const own = (sessionId ? settings?.session_call_answer?.[sessionId] : settings?.call_answer) || {};
  return {
    ...defaultCallSong(), ...defaultCallVideo(), ...own,
    song_default: !own.song_b64, video_default: !own.video_b64,
  };
};

// Schedule: 'always' (default), 'night' (21:00-06:00), or 'HH-HH'
// (e.g. '22-6', wraps midnight). Hours in the bot timezone.
export function parseCallTime(text) {
  const t = String(text || '').trim().toLowerCase();
  if (t === 'always' || t === 'all') return 'always';
  if (t === 'night') return 'night';
  const m = t.match(/^([01]?\d|2[0-3])\s*[-:]\s*([01]?\d|2[0-3])$/);
  if (m) return `${Number(m[1])}-${Number(m[2])}`;
  return null;
}
export function callAnswerActive(settings, sessionId, now = new Date()) {
  const schedule = parseCallTime(callAnswerConfig(settings, sessionId).time) || 'always';
  if (schedule === 'always') return true;
  const hour = Number(new Intl.DateTimeFormat('en-GB', {
    timeZone: settings?.timezone || 'Africa/Dar_es_Salaam', hour: '2-digit', hour12: false,
  }).format(now)) % 24;
  const [from, to] = schedule === 'night' ? [21, 6] : schedule.split('-').map(Number);
  return from <= to ? (hour >= from && hour < to) : (hour >= from || hour < to);
}

// Anti-call + call auto-answer. Returns how many calls were rejected.
const callCooldown = new Map(); // caller -> last away-media time (anti-spam)
const seenCallIds = new Set();
export async function handleCall({ sock, settings, sessionId, calls, logger = console, now = Date.now() }) {
  const answer = sessionToggle(settings, sessionId, 'callanswer')
    && callAnswerActive(settings, sessionId, new Date(now));
  if (!answer && !sessionToggle(settings, sessionId, 'anticall')) return 0;
  const cfg = callAnswerConfig(settings, sessionId);
  let rejected = 0;
  for (const call of calls || []) {
    if (call.status && call.status !== 'offer') continue;
    if (call.offline) continue; // stale offer from while bot was offline
    if (call.id && seenCallIds.has(call.id)) continue;
    if (call.id) { seenCallIds.add(call.id); if (seenCallIds.size > 500) seenCallIds.clear(); }
    try {
      await sock.rejectCall(call.id, call.from);
      rejected++;
      recordAnalytics(answer ? 'calls_answered' : 'calls_rejected');
      const caller = call.callerPn || call.from;
      const target = call.isGroup ? (call.groupJid || call.chatId || caller) : caller;
      if (!answer) {
        const text = sessionSetting(settings, sessionId, 'anticall_text') || '🚫 Calls are not accepted on this number. Please send a message.';
        await sock.sendMessage(target, withForwardedFromChannel(settings, { text }, sessionId)).catch(() => {});
        continue;
      }
      // One away song/video per caller per minute, so repeat calls
      // do not flood the chat.
      const last = callCooldown.get(`${sessionId}:${caller}`) || 0;
      if (now - last < 60000) continue;
      callCooldown.set(`${sessionId}:${caller}`, now);
      const mentions = call.isGroup ? [caller] : undefined;
      const text = cfg.text
        || '📞 Samahani, sipo hewani sasa. Acha ujumbe, nitakujibu nikirudi. 🙏';
      const intro = call.isGroup ? `@${userPart(caller)} ${text}` : text;
      const useVideo = Boolean(call.isVideo && cfg.video_b64);
      const media = useVideo
        ? { video: Buffer.from(cfg.video_b64, 'base64'), mimetype: cfg.video_mime || 'video/mp4', caption: intro }
        : cfg.song_b64
          ? { audio: Buffer.from(cfg.song_b64, 'base64'), mimetype: cfg.song_mime || 'audio/mpeg', ptt: Boolean(cfg.song_ptt) }
          : null;
      if (media && !useVideo) {
        await sock.sendMessage(target, withForwardedFromChannel(settings, { text: intro, mentions }, sessionId)).catch(() => {});
      }
      await sock.sendMessage(target,
        withForwardedFromChannel(settings, media ? { ...media, mentions } : { text: intro, mentions }, sessionId)
      ).catch(e => logger.error?.('callanswer send', e.message));
    } catch (e) { logger.error?.('call', e.message); }
  }
  return rejected;
}

// Status: auto-view + auto-react.
export async function handleStatus({ sock, settings, sessionId, msg }) {
  if (msg.key.remoteJid !== 'status@broadcast' || msg.key.fromMe) return false;
  // Only a real status post, and only when the owner turned the toggles on:
  // never view/react to protocol, reaction or mention notices.
  const kind = systemMessageKind(msg);
  if (kind !== 'status-broadcast') return false;
  let acted = false;
  if (sessionToggle(settings, sessionId, 'autoviewstatus')) {
    await sock.readMessages?.([msg.key]).catch(() => {});
    recordAnalytics('statuses_viewed');
    acted = true;
  }
  if (sessionToggle(settings, sessionId, 'autoreactstatus')) {
    const emoji = sessionSetting(settings, sessionId, 'autoreact_emoji') || '❤️';
    await sock.sendMessage('status@broadcast',
      { react: { text: emoji, key: msg.key } },
      { statusJidList: [msg.key.participant].filter(Boolean) }).catch(() => {});
    recordAnalytics('statuses_reacted');
    acted = true;
  }
  return acted;
}

export async function applyPresenceAndBio({ sock, settings, sessionId }) {
  if (sessionToggle(settings, sessionId, 'autopresence')) {
    await sock.sendPresenceUpdate?.('available').catch(() => {});
  }
  if (sessionToggle(settings, sessionId, 'autobio')) {
    const tpl = sessionSetting(settings, sessionId, 'auto_bio_text') || 'XBOT • Online • {date}';
    const date = new Intl.DateTimeFormat('en-GB', {
      timeZone: settings.timezone || 'Africa/Dar_es_Salaam',
      day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit',
    }).format(new Date());
    await sock.updateProfileStatus?.(tpl.replaceAll('{date}', date).slice(0, 139)).catch(() => {});
  }
}

// ---------- scheduled messages + reminders ----------
export function parseWhen(text, now = Date.now()) {
  const m = String(text || '').trim().match(/^(\d+)\s*(s|sec|m|min|h|hr|d|day)s?\b/i);
  if (m) {
    const mult = { s: 1e3, sec: 1e3, m: 6e4, min: 6e4, h: 36e5, hr: 36e5, d: 864e5, day: 864e5 }[m[2].toLowerCase()];
    return { at: now + Number(m[1]) * mult, rest: String(text).trim().slice(m[0].length).trim() };
  }
  const hm = String(text || '').trim().match(/^([01]?\d|2[0-3]):([0-5]\d)\b/);
  if (hm) {
    const d = new Date(now);
    d.setHours(Number(hm[1]), Number(hm[2]), 0, 0);
    if (d.getTime() <= now) d.setDate(d.getDate() + 1);
    return { at: d.getTime(), rest: String(text).trim().slice(hm[0].length).trim() };
  }
  return null;
}

// Send due scheduled messages/reminders for sessions live on this service.
// Jobs live in Supabase settings, so they survive restarts and service moves.
export async function runDueJobs({ live, settings, store, logger = console, now = Date.now() }) {
  let sent = 0;
  for (const key of ['scheduled_messages', 'reminders']) {
    const jobs = Array.isArray(settings[key]) ? settings[key] : [];
    if (!jobs.length) continue;
    const remaining = [];
    let changed = false;
    for (const job of jobs) {
      const entry = live.get(job.session_id);
      const due = Number(job.at) <= now;
      if (!due || !entry || entry.status !== 'connected') { remaining.push(job); continue; }
      const label = key === 'reminders' ? '⏰ Reminder: ' : '';
      try {
        await entry.sock.sendMessage(job.jid,
          withForwardedFromChannel(settings, { text: `${label}${job.text}` }, job.session_id));
        sent++;
        changed = true;
        recordAnalytics(key === 'reminders' ? 'reminders_sent' : 'scheduled_sent');
      } catch (e) {
        logger.error?.('due job', e.message);
        job.retries = (job.retries || 0) + 1;
        if (job.retries < 3) remaining.push(job); else changed = true;
      }
    }
    if (changed && store?.setSetting) await store.setSetting(key, remaining).catch(() => {});
    else if (changed) settings[key] = remaining;
  }
  // Scheduled channel posts (owner): send to the channel JID when due.
  const channelJobs = Array.isArray(settings.channel_posts) ? settings.channel_posts : [];
  if (channelJobs.length) {
    const remaining = [];
    let changed = false;
    for (const job of channelJobs) {
      const entry = live.get(job.session_id);
      if (Number(job.at) > now || !entry || entry.status !== 'connected') { remaining.push(job); continue; }
      try {
        await entry.sock.sendMessage(job.channel_jid, { text: job.text });
        sent++; changed = true;
        recordAnalytics('channel_posts_sent');
      } catch (e) {
        logger.error?.('channel post', e.message);
        job.retries = (job.retries || 0) + 1;
        if (job.retries < 3) remaining.push(job); else changed = true;
      }
    }
    if (changed && store?.setSetting) await store.setSetting('channel_posts', remaining).catch(() => {});
    else if (changed) settings.channel_posts = remaining;
  }
  // Birthday reminders: once per person per year, on the day (Dar es Salaam).
  const birthdays = Array.isArray(settings.birthdays) ? settings.birthdays : [];
  if (birthdays.length) {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: settings.timezone || 'Africa/Dar_es_Salaam',
      day: 'numeric', month: 'numeric', year: 'numeric',
    }).formatToParts(new Date(now));
    const get = t => Number(parts.find(x => x.type === t)?.value);
    const [day, month, year] = [get('day'), get('month'), get('year')];
    let changed = false;
    for (const b of birthdays) {
      if (b.day !== day || b.month !== month || b.last_sent_year === year) continue;
      const entry = live.get(b.session_id);
      if (!entry || entry.status !== 'connected') continue;
      try {
        const age = b.year ? ` Anatimiza miaka ${year - b.year}.` : '';
        await entry.sock.sendMessage(b.jid, withForwardedFromChannel(settings, {
          text: `🎂🎉 Happy Birthday *${b.name}*!${age} Hongera sana, tunakutakia siku njema! 🎁`,
        }, b.session_id));
        b.last_sent_year = year;
        sent++; changed = true;
        recordAnalytics('birthday_reminders_sent');
      } catch (e) { logger.error?.('birthday', e.message); }
    }
    if (changed && store?.setSetting) await store.setSetting('birthdays', birthdays).catch(() => {});
    else if (changed) settings.birthdays = birthdays;
  }
  return sent;
}

// Auto-backup: snapshot settings (secrets hidden) into Supabase once a day.
export async function autoBackupSettings(store, { force = false, now = Date.now() } = {}) {
  if (!store?.setSetting) return null;
  const last = store.settings.settings_backup?.at ? Date.parse(store.settings.settings_backup.at) : 0;
  if (!force && now - last < 24 * 3600 * 1000) return null;
  const safe = Object.fromEntries(Object.entries(store.settings || {})
    .filter(([k]) => !/(key|token|secret|password)/i.test(k) && k !== 'settings_backup'));
  const backup = { at: new Date(now).toISOString(), settings: safe };
  await store.setSetting('settings_backup', backup);
  return backup;
}
