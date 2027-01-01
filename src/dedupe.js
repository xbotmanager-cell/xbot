// Message dedupe: already-answered commands/messages are never reprocessed.
// Memory cache answers instantly (no delay on the hot path); the same key is
// recorded in Supabase xbot_processed in the background so it survives
// restarts, and old/history-sync messages are ignored by type + timestamp.
const MAX = 5000;
const seen = new Map(); // key -> at

export const dedupeKey = (sessionId, msg) =>
  `${sessionId}:${msg?.key?.remoteJid || ''}:${msg?.key?.id || ''}`;

// True when this message should be processed (first time), false = duplicate.
export function claimMessage(sessionId, msg, db = null) {
  if (!msg?.key?.id) return true;
  const key = dedupeKey(sessionId, msg);
  if (seen.has(key)) return false;
  seen.set(key, Date.now());
  while (seen.size > MAX) seen.delete(seen.keys().next().value);
  if (db?.request) {
    // Background record only — never blocks the reply. Table: sql/003.
    db.request('POST', 'xbot_processed', {
      query: '?on_conflict=id',
      body: [{ id: key, session_id: String(sessionId), message_id: msg.key.id }],
      prefer: 'resolution=ignore-duplicates,return=minimal',
    }).catch(() => {});
  }
  return true;
}

export const _resetDedupe = () => seen.clear();

// On boot, reload recent processed ids from Supabase so a restart/redelivery
// never re-answers a command. Memory is only a cache of the Supabase record.
export async function loadProcessed(db, limit = 5000) {
  if (!db?.select) return 0;
  const rows = await db.select('xbot_processed',
    `?select=id&order=created_at.desc&limit=${limit}`);
  for (const r of rows || []) if (r.id) seen.set(r.id, Date.now());
  while (seen.size > MAX) seen.delete(seen.keys().next().value);
  return (rows || []).length;
}

// History sync / append / old messages are not new commands.
export function isFreshMessage(msg, type, nowMs = Date.now(), maxAgeMs = 120000) {
  if (type && type !== 'notify') return false;
  const ts = Number(msg?.messageTimestamp || 0);
  if (ts > 0 && nowMs - ts * 1000 > maxAgeMs) return false;
  return true;
}
