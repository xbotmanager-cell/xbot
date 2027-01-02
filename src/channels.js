// WhatsApp Channels (newsletters): auto-follow + auto-react for every deployed bot.
// Main channel is a default only; real values live in Supabase xbot_settings
// (main_channel / follow_channels / auto_react), admin-editable, never hardcoded logic.
import { systemMessageKind } from './messageEngine.js';

export const MAIN_CHANNEL_INVITE = 'https://whatsapp.com/channel/0029VbEO2qH8V0trYvsxMw2W';

export function parseChannelInvite(input) {
  const s = String(input || '').trim();
  const m = s.match(/whatsapp\.com\/channel\/([A-Za-z0-9]+)/) || s.match(/^([A-Za-z0-9]{10,})$/);
  return m ? m[1] : null;
}
export const isChannelJid = jid => String(jid || '').endsWith('@newsletter');

// All channels a bot must follow: main channel first, then admin-added ones.
export function channelsToFollow(settings = {}) {
  const main = settings.main_channel || {};
  const list = [{ invite: main.invite || MAIN_CHANNEL_INVITE, jid: main.jid || null, name: main.name || 'XBOT', main: true },
    ...(Array.isArray(settings.follow_channels) ? settings.follow_channels : [])];
  const seen = new Set(); const out = [];
  for (const c of list) {
    const entry = typeof c === 'string' ? { invite: c } : { ...c };
    const key = entry.jid || parseChannelInvite(entry.invite) || entry.invite;
    if (!key || seen.has(key)) continue;
    seen.add(key); out.push(entry);
  }
  return out;
}

export async function resolveChannel(sock, entry) {
  if (entry.jid && isChannelJid(entry.jid)) return { ...entry, jid: entry.jid };
  const code = parseChannelInvite(entry.invite);
  if (!code || typeof sock?.newsletterMetadata !== 'function') return { ...entry, jid: null };
  const meta = await sock.newsletterMetadata('invite', code);
  const n = meta?.newsletter || meta?.data || meta || {};
  const jid = n.id || n.jid || meta?.id || meta?.jid || null;
  const name = n.name || n.subject || meta?.name || meta?.subject || entry.name || null;
  return { ...entry, jid: isChannelJid(jid) ? jid : null, name };
}

// Follow every configured channel with this socket. Returns per-channel results.
export async function followChannels(sock, settings = {}, logger = console) {
  const results = [];
  for (const entry of channelsToFollow(settings)) {
    try {
      const resolved = await resolveChannel(sock, entry);
      if (!resolved.jid) throw new Error('channel JID could not be resolved');
      if (typeof sock.newsletterFollow !== 'function') throw new Error('Baileys build has no newsletterFollow');
      await sock.newsletterFollow(resolved.jid);
      results.push({ ...resolved, ok: true });
    } catch (e) {
      logger.error?.('channel follow failed', entry.invite || entry.jid, e.message);
      results.push({ ...entry, ok: false, error: e.message });
    }
  }
  return results;
}

export const CHANNEL_REACTION_EMOJIS = ['❤️','🔥','👏','😍','🎉','💯','🙌','😂','🤩','👍','⚡','🏆','💪','🥳','😎','🚀','⭐','💥','🫡','👑'];
export function pickRandomEmoji(emojis = CHANNEL_REACTION_EMOJIS, rng = Math.random) {
  const pool = (Array.isArray(emojis) ? emojis : []).filter(Boolean);
  const list = pool.length ? pool : CHANNEL_REACTION_EMOJIS;
  return list[Math.min(list.length - 1, Math.floor(rng() * list.length))];
}
export function autoReactSettings(settings = {}) {
  const a = settings.auto_react || {};
  // Random every post: admin may set auto_react.emojis (array); a legacy single
  // auto_react.emoji no longer pins reactions to one emoji.
  const emojis = Array.isArray(a.emojis) && a.emojis.length ? a.emojis : CHANNEL_REACTION_EMOJIS;
  return { enabled: a.enabled !== false, emojis }; // channel auto-react ON; other auto features OFF by default
}

// React to a channel post. msg is a Baileys messages.upsert message.
export async function reactToChannelPost(sock, msg, settings = {}, rng = Math.random) {
  const { enabled, emojis } = autoReactSettings(settings);
  const jid = msg?.key?.remoteJid;
  if (!enabled || !isChannelJid(jid) || msg.key.fromMe) return false;
  // Real channel posts only: never react to protocol/reaction/mention notices.
  if (systemMessageKind(msg) !== 'newsletter') return false;
  const followed = channelsToFollow(settings);
  // React only on followed channels when we know their JIDs; main channel posts always.
  const known = followed.map(c => c.jid).filter(Boolean);
  if (known.length && !known.includes(jid)) return false;
  const serverId = msg.key.server_id || msg.key.serverId || msg.message?.messageContextInfo?.messageSecret && msg.key.id;
  if (!serverId || typeof sock?.newsletterReactMessage !== 'function') return false;
  await sock.newsletterReactMessage(jid, String(serverId), pickRandomEmoji(emojis, rng));
  return true;
}

// Followers count for a channel (newsletterSubscribers, metadata fallback).
export async function channelFollowers(sock, jid) {
  const pick = v => {
    if (v == null || typeof v !== 'object') return null;
    for (const k of ['subscribers', 'followers', 'subscriber_count', 'followers_count']) {
      const n = Number(v[k]);
      if (Number.isFinite(n) && v[k] != null && v[k] !== '') return n;
    }
    for (const child of Object.values(v)) { const n = pick(child); if (n != null) return n; }
    return null;
  };
  if (typeof sock?.newsletterSubscribers === 'function') {
    const n = pick(await sock.newsletterSubscribers(jid).catch(() => null));
    if (n != null) return n;
  }
  if (typeof sock?.newsletterMetadata === 'function') {
    return pick(await sock.newsletterMetadata('jid', jid).catch(() => null));
  }
  return null;
}

// Latest post server id from newsletterFetchMessages (binary node tree).
export function latestChannelServerId(node) {
  let found = null;
  const walk = n => {
    if (!n || typeof n !== 'object' || found) return;
    const id = n.attrs?.server_id || n.attrs?.serverId;
    if (id) { found = String(id); return; }
    for (const c of n.content || []) walk(c);
    if (Array.isArray(n)) n.forEach(walk);
  };
  walk(node);
  return found;
}

// One connected bot: follow a channel link + react to its latest post.
// Returns { ok, jid, name, followers, reacted, error }.
export async function followAndReactChannel(sock, entry, settings = {}, rng = Math.random) {
  const resolved = await resolveChannel(sock, entry).catch(e => ({ ...entry, jid: null, error: e.message }));
  if (!resolved.jid) return { ok: false, jid: null, name: resolved.name || null, followers: null, reacted: false, error: resolved.error || 'channel link could not be resolved' };
  try {
    await sock.newsletterFollow(resolved.jid);
  } catch (e) {
    return { ok: false, jid: resolved.jid, name: resolved.name || null, followers: null, reacted: false, error: e.message };
  }
  let reacted = false;
  try {
    const latest = typeof sock.newsletterFetchMessages === 'function'
      ? await sock.newsletterFetchMessages(resolved.jid, 1) : null;
    const serverId = latestChannelServerId(latest);
    if (serverId && typeof sock.newsletterReactMessage === 'function') {
      const { emojis } = autoReactSettings(settings);
      await sock.newsletterReactMessage(resolved.jid, serverId, pickRandomEmoji(emojis, rng));
      reacted = true;
    }
  } catch { /* follow still counts */ }
  const followers = await channelFollowers(sock, resolved.jid).catch(() => null);
  return { ok: true, jid: resolved.jid, name: resolved.name || null, followers, reacted };
}

// contextInfo so menu (and other bot messages) show "Forwarded from <channel>".
export function forwardedFromChannel(settings = {}) {
  const main = settings.main_channel || {};
  const info = { isForwarded: true, forwardingScore: 999 };
  if (main.jid && isChannelJid(main.jid)) {
    info.forwardedNewsletterMessageInfo = {
      newsletterJid: main.jid,
      newsletterName: main.name || 'XBOT',
      serverMessageId: main.server_message_id || 1,
    };
  }
  return info;
}

// Forwarded-from-channel effect: ON by default. The connected user (bot
// owner) controls it per session with .forward on|off; the choice persists
// in Supabase session_toggles[sessionId].forward. Other sessions unaffected.
export function forwardEnabled(settings = {}, sessionId = null) {
  const per = sessionId ? settings?.session_toggles?.[sessionId] : null;
  if (per && 'forward' in per) return Boolean(per.forward);
  if (!sessionId && typeof settings?.forward === 'boolean') return settings.forward; // no-session only
  return true;
}

// Merge forwarded-from-channel context into any outgoing bot message content.
// Delete/react are actions, not messages, so they are left untouched.
// When the session turned .forward off, no forwarded marks are added (and
// any already present are stripped), so messages look normal.
export function withForwardedFromChannel(settings = {}, content = {}, sessionId = null) {
  if (!content || typeof content !== 'object' || content.delete || content.react) return content;
  const existing = content.contextInfo || {};
  if (!forwardEnabled(settings, sessionId)) {
    if (!('isForwarded' in existing) && !('forwardingScore' in existing)
      && !('forwardedNewsletterMessageInfo' in existing)) return content;
    const { isForwarded, forwardingScore, forwardedNewsletterMessageInfo, ...rest } = existing;
    return { ...content, contextInfo: rest };
  }
  const contextInfo = { ...existing, ...forwardedFromChannel(settings) };
  const mentions = content.mentions || existing.mentionedJid;
  if (mentions?.length) contextInfo.mentionedJid = mentions;
  return { ...content, contextInfo };
}
