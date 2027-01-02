// Per-session settings: every deployed number/session has its OWN settings
// in Supabase xbot_settings, keyed by sessionId. One user changing a setting
// must never change another user's bot.
//
// Layout in xbot_settings:
//   session_settings          { [sessionId]: { prefix, buttons_enabled,
//                               mode, banned_numbers, owner_numbers,
//                               bad_words, warn_limit, flood_limit,
//                               spam_limit, tag_limit, autoreact_emoji,
//                               away_text, anticall_text, auto_bio_text,
//                               nsfw_confirmed_users: { [dmNumber]: true }
//                               (18+ confirm, DM only, default OFF) } }
//   session_toggles           { [sessionId]: { antidelete, autoread,
//                               callanswer, forward, ... } }
//   session_branding          { [sessionId]: { bot_name, menu_image_b64 } }
//   session_call_answer       { [sessionId]: { song_b64, video_b64, time } }
//   session_moderation_action { [sessionId]: 'warn'|'delete'|'kick' }
//   group_<feature>           { [sessionId]: { [groupJid]: bool } }
//   group_welcome_text / group_goodbye_text / group_rules
//                             { [sessionId]: { [groupJid]: text } }
//   warnings                  { [`${sessionId}:${groupJid}:${target}`]: n }
//
// Platform-wide settings (bundles, trial, main channel, admin) stay global
// on purpose — they are the owner's business settings, not a user's bot.
// Legacy flat/global user values are NOT read for a known session: falling
// back to them is exactly how one user's change used to hit everyone.
// The no-session path (tests / single-bot use) keeps the old flat keys.

export const sessionSettingsOf = (settings, sessionId) =>
  (sessionId ? settings?.session_settings?.[sessionId] : null) || {};

export function sessionSetting(settings, sessionId, key, fallback) {
  if (sessionId) {
    const per = sessionSettingsOf(settings, sessionId);
    return key in per ? per[key] : fallback;
  }
  return settings?.[key] ?? fallback;
}

// Returns the new session_settings map to persist (does not mutate input).
export function withSessionSetting(settings, sessionId, key, value) {
  const all = { ...(settings?.session_settings || {}) };
  all[sessionId] = { ...(all[sessionId] || {}), [key]: value };
  return all;
}

// Group-scoped value for one session: map[sessionId][groupJid].
// No session -> legacy flat map[groupJid].
export function groupSetting(settings, sessionId, key, groupJid) {
  const map = settings?.[key] || {};
  if (sessionId) return map[sessionId]?.[groupJid];
  const flat = map[groupJid];
  return typeof flat === 'object' ? undefined : flat;
}

export function withGroupSetting(settings, sessionId, key, groupJid, value) {
  const map = { ...(settings?.[key] || {}) };
  if (sessionId) {
    map[sessionId] = { ...(map[sessionId] || {}), [groupJid]: value };
  } else {
    map[groupJid] = value;
  }
  return map;
}

export const warningKey = (sessionId, groupJid, target) =>
  (sessionId ? `${sessionId}:${groupJid}:${target}` : `${groupJid}:${target}`);
