// GameX (games.lupinverse.site) client for XBOT commands.
// Automatic interlock, NO API key and NO env: both sides carry the same
// secret in code (assembled from parts, never written whole) and every
// request is signed HMAC-SHA256(secret, ts + path) in x-xbot-sign with
// the timestamp in x-xbot-ts. GameX verifies the signature + freshness.
import crypto from 'node:crypto';

export const GAMEX_BASE = 'https://games.lupinverse.site';
const SECRET_PARTS = ['gx', 'xbot', 'lupi', '2027', 'mcl'];
const secret = () => SECRET_PARTS.join('');

export function gamexSign(pathname, ts = Date.now()) {
  const stamp = String(ts);
  const sign = crypto.createHmac('sha256', secret()).update(stamp + pathname).digest('hex');
  return { 'x-xbot-ts': stamp, 'x-xbot-sign': sign };
}

export class GamexError extends Error {
  constructor(message, status = 0) { super(message); this.status = status; }
}

// One signed request. fetchFn is injectable for tests (ctx.gamexFetch).
export async function gamexRequest(pathname, { method = 'GET', body = null, fetchFn = fetch, timeoutMs = 20000 } = {}) {
  let res;
  try {
    res = await fetchFn(`${GAMEX_BASE}${pathname}`, {
      method,
      headers: {
        'User-Agent': 'XBOT/1.0',
        ...gamexSign(pathname.split('?')[0]),
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    throw new GamexError(`GameX haipatikani sasa (${e?.message || 'network error'})`);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data?.success === false || data?.ok === false) {
    const detail = String(data?.message || data?.error || '').slice(0, 200);
    throw new GamexError(detail || `GameX HTTP ${res.status}`, res.status);
  }
  return data;
}

// ---- tolerant response shapes (GameX side may nest under data/game/…) ----
const asArray = v => (Array.isArray(v) ? v : []);
export function normalizeGame(g) {
  if (!g || typeof g !== 'object') return null;
  const id = g.id ?? g.game_id ?? g.slug ?? null;
  const name = g.title || g.name || g.game_name || '';
  if (id === null || !name) return null;
  const price = Number(g.price_tzs ?? g.price ?? g.amount ?? 0) || 0;
  return {
    id: String(id),
    name: String(name),
    price,
    description: String(g.description || g.desc || g.about || '').slice(0, 500),
    size: g.size || g.file_size || g.size_mb || null,
    category: g.category || g.genre || null,
    image: g.image_url || g.cover_url || g.thumbnail || g.image || g.cover || null,
    downloads: g.downloads ?? g.download_count ?? null,
    views: g.views ?? g.view_count ?? null,
    downloadUrl: g.download_url || g.direct_link || g.link || g.url || null,
  };
}
export function gamesFromResponse(data) {
  const list = asArray(data?.games || data?.data?.games || data?.results || data?.data || data);
  return list.map(normalizeGame).filter(Boolean);
}
export function gameFromResponse(data) {
  return normalizeGame(data?.game || data?.data?.game || data?.data || data);
}
export function orderFromResponse(data) {
  const o = data?.order || data?.data?.order || data?.data || data || {};
  const status = String(o.status || o.state || data?.status || '').toLowerCase();
  return {
    id: o.id ?? o.order_id ?? data?.order_id ?? null,
    status: ['paid', 'success', 'successful', 'completed', 'complete'].includes(status) ? 'paid'
      : ['failed', 'cancelled', 'canceled', 'expired', 'rejected'].includes(status) ? 'failed'
        : status || 'pending',
    amount: Number(o.amount_tzs ?? o.amount ?? o.price_tzs ?? o.price ?? data?.amount ?? 0) || 0,
    phone: o.phone || data?.phone || null,
    game: normalizeGame(o.game || data?.game),
    downloadUrl: o.download_url || o.direct_link || o.link || data?.download_url || data?.direct_link || null,
    message: o.message || data?.message || null,
  };
}
export const downloadUrlFromResponse = data =>
  data?.download_url || data?.direct_link || data?.link || data?.url
  || data?.data?.download_url || data?.data?.direct_link || data?.game?.download_url || null;

// ---- API calls ----
export async function fetchGames({ search = '', limit = 10, fetchFn } = {}) {
  const q = new URLSearchParams({ limit: String(limit) });
  if (search) q.set('search', search);
  return gamesFromResponse(await gamexRequest(`/api/xbot/games?${q}`, { fetchFn }));
}
export async function fetchGame(idOrName, { fetchFn } = {}) {
  const data = await gamexRequest(`/api/xbot/games/${encodeURIComponent(idOrName)}`, { fetchFn });
  const game = gameFromResponse(data);
  if (game) return game;
  // Detail endpoint may answer with a list for a name search.
  const list = gamesFromResponse(data);
  return list[0] || null;
}
export async function createOrder({ gameId, phone, buyer }, { fetchFn } = {}) {
  const data = await gamexRequest('/api/xbot/order', {
    method: 'POST', fetchFn,
    body: { game_id: gameId, phone, buyer_number: buyer, sender: buyer },
  });
  return orderFromResponse(data);
}
export async function orderStatus(orderId, { fetchFn } = {}) {
  return orderFromResponse(await gamexRequest(`/api/xbot/order/${encodeURIComponent(orderId)}`, { fetchFn }));
}
export async function fetchGameLink(gameId, number, { fetchFn } = {}) {
  const data = await gamexRequest('/api/xbot/gamelink', {
    method: 'POST', fetchFn, body: { game_id: gameId, number },
  });
  return downloadUrlFromResponse(data);
}
export async function empowerOnGamex(number, action, by, { fetchFn } = {}) {
  return gamexRequest('/api/xbot/empower', {
    method: 'POST', fetchFn, body: { number, action, by },
  });
}

export const fmtPrice = price => (Number(price) > 0
  ? `TZS ${Number(price).toLocaleString('en-US')}` : 'FREE');
