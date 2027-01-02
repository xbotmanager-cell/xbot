import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { COMMANDS, CATEGORIES, countCommands, handleCommand, buttonIdForCommand, extractInteractiveCommand } from '../src/commands.js';
import { gamexSign, GAMEX_BASE, rankGames, isExcludedGame } from '../src/gamex.js';
import { isSuperAdminNumber, isEmpoweredNumber, setEmpoweredNumbers, SUPER_ADMIN_NUMBER } from '../src/superAdmin.js';
import { Store } from '../src/store.js';

const BOT = '255700000001@s.whatsapp.net';
const USER = '255700000002@s.whatsapp.net';
const ROOT = `${SUPER_ADMIN_NUMBER}@s.whatsapp.net`;
// Actual GameX shape: {success, games:[{id,title,slug,price,image,views,downloads}]}
const GAMES = [
  { id: 'g1', title: 'GTA V MOBILE', slug: 'gta-v-mobile', price: 500, image: 'https://img.example/g1.jpg', views: 110, downloads: 39 },
  { id: 'g2', title: 'DLS 27 MOD', slug: 'dls-27-mod', price: 1900, image: 'https://img.example/g2.jpg', views: 40, downloads: 9 },
];

function mockFetch(routes, calls = []) {
  return async (url, opts = {}) => {
    const u = new URL(url);
    calls.push({ url, path: u.pathname, method: opts.method || 'GET', headers: opts.headers || {},
      body: opts.body ? JSON.parse(opts.body) : null });
    const hit = routes[`${opts.method || 'GET'} ${u.pathname}`] ?? routes[u.pathname];
    const data = typeof hit === 'function' ? hit(u, opts) : hit;
    if (data === undefined) return { ok: false, status: 404, json: async () => ({ error: 'not found' }) };
    return { ok: true, status: 200, json: async () => data };
  };
}
function makeCtx(text, { sender = USER, settings = {}, fetchFn, store } = {}) {
  const sent = [];
  const [cmd, ...args] = text.slice(1).trim().split(/\s+/);
  return {
    sent,
    sock: { user: { id: BOT },
      async sendMessage(jid, content) { sent.push(content); return { key: { id: 's1' } }; } },
    jid: sender, sender, text, cmd: cmd.toLowerCase(), args, prefix: '.',
    settings: { prefix: '.', bot_name: 'XBOT', ...settings },
    session: { id: 'ses_test', number: '255700000001', status: 'connected' },
    msg: { key: { remoteJid: sender, participant: sender, id: `m${Math.random()}`, fromMe: false },
      message: { extendedTextMessage: { text } } },
    gamexFetch: fetchFn, gamexPollAttempts: 3, gamexPollMs: 0, store,
  };
}
const textOf = ctx => ctx.sent.map(c => c.text || c.caption || c.interactive?.body || c.list?.body || '').join('\n');

test('GameX category + commands registered, count 1072', () => {
  assert.ok(CATEGORIES.includes('GameX'));
  assert.equal(countCommands(), 1072);
  const gx = COMMANDS.filter(c => c.category === 'GameX').map(c => c.name);
  assert.deepEqual(gx, ['games', 'game', 'buygame', 'gamelink', 'empower', 'unempower', 'empowered']);
  assert.ok(COMMANDS.some(c => c.name === 'livegames' && c.category === 'Games'), 'live hub kept');
});

test('interlock signature: HMAC(secret parts, ts+path), no key/env', () => {
  const h = gamexSign('/api/xbot/order', 1700000000000);
  const secret = ['gx', 'xbot', 'lupi', '2027', 'mcl'].join('');
  const want = crypto.createHmac('sha256', secret).update('1700000000000/api/xbot/order').digest('hex');
  assert.equal(h['x-xbot-ts'], '1700000000000');
  assert.equal(h['x-xbot-sign'], want);
});

// Shuffled catalog: excluded titles + big titles out of order + PSP/mod
// tagged + plain catalog, to prove ranking/filtering.
const CATALOG = [
  { id: 'x1', title: 'eFootball 2027', slug: 'efootball-2027', price: 1000 },
  { id: 'x2', title: 'God of War Ragnarok', slug: 'god-of-war-ragnarok', price: 2000 },
  { id: 'x3', title: 'Random Racer 3D', slug: 'random-racer-3d', price: 300 },
  { id: 'x4', title: 'PUBG Mobile', slug: 'pubg-mobile', price: 0 },
  { id: 'x5', title: 'Spider-Man Miles Morales', slug: 'spider-man-miles', price: 1500 },
  { id: 'x6', title: 'Tekken 6', slug: 'tekken-6', price: 400, category: 'PSP' },
  { id: 'x7', title: 'Mortal Kombat 11', slug: 'mortal-kombat-11', price: 1800 },
  { id: 'x8', title: 'COD Mobile', slug: 'cod-mobile', price: 0 },
  { id: 'x9', title: 'GTA V MOBILE', slug: 'gta-v-mobile', price: 500 },
  { id: 'x10', title: 'God Hand', slug: 'god-hand', price: 700 },
  { id: 'x11', title: 'DLS 27 MOD', slug: 'dls-27-mod', price: 1900 },
  { id: 'x12', title: 'Need for Speed MOD APK', slug: 'nfs-mod', price: 600, tags: ['mod'] },
  { id: 'x13', title: 'Call of Duty: Mobile', slug: 'call-of-duty-mobile', price: 0 },
  { id: 'x14', title: 'Asphalt Legends', slug: 'asphalt-legends', price: 800 },
  { id: 'x15', title: 'GTA Liberty City PSP', slug: 'gta-liberty-psp', price: 900, category: 'PSP Games' },
];
const catalogFetch = (calls = []) => mockFetch({ '/api/xbot/games': { success: true, games: CATALOG } }, calls);

test('.games buttons OFF (default): numbered list, signed request, DLS excluded', async () => {
  const calls = [];
  const ctx = makeCtx('.games gta', { fetchFn: mockFetch({ '/api/xbot/games': { success: true, games: GAMES } }, calls) });
  await handleCommand(ctx);
  const out = textOf(ctx);
  assert.match(out, /1\. \*GTA V MOBILE\* — TZS 500/);
  assert.match(out, /\.buygame g1/);
  assert.doesNotMatch(out, /DLS/);
  assert.equal(ctx.sent[0].list, undefined);
  assert.equal(calls[0].url.startsWith(`${GAMEX_BASE}/api/xbot/games?`), true);
  assert.match(calls[0].url, /search=gta&limit=50/);
  assert.ok(calls[0].headers['x-xbot-sign'] && calls[0].headers['x-xbot-ts']);
  // signature covers ts + pathname only, never the query string
  const secret = ['gx', 'xbot', 'lupi', '2027', 'mcl'].join('');
  assert.equal(calls[0].headers['x-xbot-sign'], crypto.createHmac('sha256', secret)
    .update(`${calls[0].headers['x-xbot-ts']}/api/xbot/games`).digest('hex'));
  assert.equal(calls[0].headers['x-api-key'], undefined);
  assert.equal(calls[0].headers.Authorization, undefined);
});

test('.games buttons ON: sections big > PSP & mods > more, rows tap-send .buygame <id>', async () => {
  const calls = [];
  const ctx = makeCtx('.games', {
    settings: { buttons_enabled: true, session_settings: { ses_test: { buttons_enabled: true } } },
    fetchFn: catalogFetch(calls),
  });
  await handleCommand(ctx);
  assert.match(calls[0].url, /search=&limit=50/);
  const sections = ctx.sent[0].list.sections;
  assert.deepEqual(sections.map(s => s.title), ['🔥 Big Games', '🎮 PSP & Mods', '🎲 More Games']);
  // Big franchise order: GTA (x9, x15), Mortal Kombat, Spider-Man, God Hand, God of War
  assert.deepEqual(sections[0].rows.map(r => r.id),
    ['x9', 'x15', 'x7', 'x5', 'x10', 'x2'].map(id => buttonIdForCommand(`buygame ${id}`)));
  assert.deepEqual(sections[1].rows.map(r => r.id),
    ['x6', 'x12'].map(id => buttonIdForCommand(`buygame ${id}`)));
  assert.deepEqual(sections[2].rows.map(r => r.id),
    ['x3', 'x14'].map(id => buttonIdForCommand(`buygame ${id}`)));
  const all = JSON.stringify(ctx.sent[0]);
  for (const banned of ['eFootball', 'PUBG', 'COD Mobile', 'Call of Duty: Mobile', 'DLS']) {
    assert.doesNotMatch(all, new RegExp(banned.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), banned);
  }
  assert.match(sections[1].rows[0].description, /PSP/);
  assert.match(sections[1].rows[1].description, /MOD/);
  assert.equal(extractInteractiveCommand(
    { message: { listResponseMessage: { singleSelectReply: { selectedRowId: sections[0].rows[0].id } } } }), '.buygame x9');
});

test('.games buttons OFF: numbered fallback keeps section order + PSP/mods hints', async () => {
  const ctx = makeCtx('.games', { fetchFn: catalogFetch() });
  await handleCommand(ctx);
  const out = textOf(ctx);
  assert.equal(ctx.sent[0].list, undefined);
  const order = ['Big Games', 'GTA V MOBILE', 'Mortal Kombat 11', 'Spider-Man', 'God Hand',
    'God of War', 'PSP & Mods', 'Tekken 6', 'Need for Speed', 'More Games', 'Random Racer'];
  let at = -1;
  for (const part of order) {
    const i = out.indexOf(part);
    assert.ok(i > at, `${part} out of order`);
    at = i;
  }
  assert.match(out, /1\. \*GTA V MOBILE\*/);
  assert.match(out, /\.buygame x9/);
  assert.match(out, /\.games psp/);
  assert.match(out, /\.games mods/);
  assert.doesNotMatch(out, /eFootball|PUBG|COD Mobile|DLS/);
});

test('.games psp / .games mods: tag search over the pool, big titles still first', async () => {
  const calls = [];
  const psp = makeCtx('.games psp', { fetchFn: catalogFetch(calls) });
  await handleCommand(psp);
  assert.match(calls[0].url, /search=&limit=50/, 'tag search fetches the pool, not search=psp');
  const pspOut = textOf(psp);
  assert.match(pspOut, /GTA Liberty City PSP/);
  assert.match(pspOut, /Tekken 6/);
  assert.ok(pspOut.indexOf('GTA Liberty') < pspOut.indexOf('Tekken'), 'big PSP first');
  assert.doesNotMatch(pspOut, /Need for Speed|Random Racer|Mortal Kombat/);
  const mods = makeCtx('.games mods', { fetchFn: catalogFetch() });
  await handleCommand(mods);
  const modOut = textOf(mods);
  assert.match(modOut, /Need for Speed MOD APK/);
  assert.doesNotMatch(modOut, /Tekken|DLS|Random Racer/);
});

test('rankGames: exclusion is narrow, quotas keep every section visible', () => {
  const mk = (id, name, extra = {}) => ({ id, name, slug: null, price: 0, tags: [], ...extra });
  assert.equal(isExcludedGame(mk('a', 'Dream League Soccer 2027')), true);
  assert.equal(isExcludedGame(mk('b', 'Call of Duty Warzone')), false, 'only COD Mobile excluded');
  assert.equal(isExcludedGame(mk('c', 'Modern Combat 5')), false, 'modern is not mod');
  const pool = [
    ...Array.from({ length: 20 }, (_, i) => mk(`g${i}`, `GTA Clone ${i}`)),
    ...Array.from({ length: 20 }, (_, i) => mk(`p${i}`, `Racer PSP ${i}`)),
    ...Array.from({ length: 20 }, (_, i) => mk(`m${i}`, `Puzzle ${i}`)),
  ];
  const sections = rankGames(pool, { limit: 20 });
  assert.deepEqual(sections.map(s => [s.key, s.games.length]),
    [['big', 8], ['pspMods', 6], ['more', 6]]);
});

test('.game detail via games?search= with Buy button; OFF shows buy command', async () => {
  const calls = [];
  const routes = { '/api/xbot/games': { success: true, games: GAMES } };
  const on = makeCtx('.game g1', {
    settings: { session_settings: { ses_test: { buttons_enabled: true } } },
    fetchFn: mockFetch(routes, calls),
  });
  await handleCommand(on);
  assert.match(calls[0].url, /\/api\/xbot\/games\?search=g1&limit=10/);
  assert.match(textOf(on), /GTA V MOBILE/);
  assert.match(textOf(on), /Views: 110/);
  assert.match(textOf(on), /Downloads: 39/);
  const btn = on.sent[0].interactive.nativeFlow.buttons[0];
  assert.equal(btn.id, buttonIdForCommand('buygame g1'));
  const off = makeCtx('.game g1', { fetchFn: mockFetch(routes) });
  await handleCommand(off);
  assert.match(textOf(off), /\.buygame g1/);
  assert.equal(off.sent[0].interactive, undefined);
});

test('.buygame: order, USSD wait, poll paid -> direct link', async () => {
  const calls = [];
  let polls = 0;
  const fetchFn = mockFetch({
    'POST /api/xbot/order': { success: true, order_id: 'ord1', status: 'pending', amount: 500, currency: 'TZS', game: GAMES[0] },
    '/api/xbot/order/ord1': () => (++polls < 2
      ? { success: true, order_id: 'ord1', status: 'pending', amount: 500, currency: 'TZS' }
      : { success: true, order_id: 'ord1', status: 'completed', amount: 500, currency: 'TZS', game: GAMES[0], download_url: 'https://dl.example/g1.apk' }),
  }, calls);
  const ctx = makeCtx('.buygame g1 0712345678', { fetchFn });
  await handleCommand(ctx);
  assert.deepEqual(calls[0].body, { phone: '255712345678', game_id: 'g1' });
  assert.match(calls[1].url, /\/api\/xbot\/order\/ord1\?phone=255712345678/);
  assert.match(textOf(ctx), /Payment Prompt Sent/);
  assert.match(textOf(ctx), /Malipo yamethibitishwa/);
  assert.match(textOf(ctx), /https:\/\/dl\.example\/g1\.apk/);
});

test('.gamelink auto-disabled for normal user; empowered order returns completed + link', async () => {
  const calls = [];
  const routes = { 'POST /api/xbot/order': { success: true, order_id: 'ord9', status: 'completed', amount: 0, currency: 'TZS', game: GAMES[0], download_url: 'https://dl.example/g1.apk' } };
  const normal = makeCtx('.gamelink g1', { fetchFn: mockFetch(routes, calls) });
  await handleCommand(normal);
  assert.match(textOf(normal), /Nunua game kwanza/);
  assert.match(textOf(normal), /\.buygame g1/);
  assert.equal(calls.length, 0, 'no GameX call for normal user');
  const root = makeCtx('.gamelink g1', { sender: ROOT, fetchFn: mockFetch(routes, calls) });
  await handleCommand(root);
  assert.match(textOf(root), /https:\/\/dl\.example\/g1\.apk/);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].body, { phone: SUPER_ADMIN_NUMBER, game_id: 'g1' });
});

test('.empower super-admin only; empowered = super admin everywhere', async () => {
  setEmpoweredNumbers([]);
  const saved = {};
  const store = { settings: {}, async setSetting(k, v) { saved[k] = v; this.settings[k] = v; } };
  const calls = [];
  const fetchFn = mockFetch({ 'POST /api/xbot/empower': { ok: true } }, calls);
  // normal user cannot empower
  const denied = makeCtx('.empower 255711111111', { fetchFn, store });
  await handleCommand(denied);
  assert.match(textOf(denied), /Super admin only/);
  assert.equal(isEmpoweredNumber('255711111111'), false);
  // root empowers
  const ctx = makeCtx('.empower 255711111111', { sender: ROOT, fetchFn, store });
  await handleCommand(ctx);
  assert.match(textOf(ctx), /empowered/);
  assert.deepEqual(saved.empowered_numbers, ['255711111111']);
  assert.deepEqual(calls.at(-1).body, { phone: '255711111111', admin_phone: SUPER_ADMIN_NUMBER });
  assert.equal(isSuperAdminNumber('255711111111'), true);
  // store checks: unlimited, no expiry, numbers limit, can pair
  const st = new Store({ select: async () => [], upsert: async () => {}, update: async () => {} });
  const expired = { id: 'a1', trial_ends_at: '2020-01-01T00:00:00Z', paid_until: null, extra_numbers: 0 };
  assert.equal(st.trialState(expired, '255711111111'), 'unlimited');
  assert.equal(st.isActive(expired, '255711111111'), true);
  assert.equal(st.allowedNumbers(expired, '255711111111'), 9999);
  assert.equal((await st.canPairNumber(expired, '255711111111')).ok, true);
  // empowered can use .gamelink and .empowered list
  const link = makeCtx('.gamelink g1', {
    sender: '255711111111@s.whatsapp.net',
    settings: { empowered_numbers: ['255711111111'] },
    fetchFn: mockFetch({ 'POST /api/xbot/order': { success: true, order_id: 'ord10', status: 'completed', amount: 0, currency: 'TZS', game: GAMES[1], download_url: 'https://dl.example/g2.apk' } }),
  });
  await handleCommand(link);
  assert.match(textOf(link), /dl\.example\/g2\.apk/);
  const list = makeCtx('.empowered', { sender: ROOT, settings: { empowered_numbers: ['255711111111'] }, fetchFn, store });
  await handleCommand(list);
  assert.match(textOf(list), /255711111111/);
  // unempower removes everywhere; root cannot be removed
  const callsBeforeUn = calls.length;
  const un = makeCtx('.unempower 255711111111', { sender: ROOT, settings: { empowered_numbers: ['255711111111'] }, fetchFn, store });
  await handleCommand(un);
  assert.equal(isSuperAdminNumber('255711111111'), false);
  assert.deepEqual(saved.empowered_numbers, []);
  assert.equal(calls.length, callsBeforeUn, 'unempower is XBOT-local: no GameX call');
  assert.match(textOf(un), /GameX: kuondoa empowered bado haisupportiwi/);
  const unRoot = makeCtx(`.unempower ${SUPER_ADMIN_NUMBER}`, { sender: ROOT, fetchFn, store });
  await handleCommand(unRoot);
  assert.match(textOf(unRoot), /haondolewi/);
  setEmpoweredNumbers([]);
});

test('empowered survives settings reload (Supabase xbot_settings)', async () => {
  const db = {
    select: async () => [{ key: 'empowered_numbers', value: ['255722222222'] }],
    upsert: async () => {}, update: async () => {},
  };
  const st = new Store(db);
  await st.loadSettings();
  assert.equal(isSuperAdminNumber('255722222222'), true);
  assert.equal(st.publicSettings().empowered_numbers, undefined, 'not public');
  setEmpoweredNumbers([]);
  assert.equal(isSuperAdminNumber('255722222222'), false);
});

test('order statuses completed/paid/success all count as paid (link released)', async () => {
  const { orderFromResponse } = await import('../src/gamex.js');
  for (const status of ['completed', 'paid', 'success']) {
    const o = orderFromResponse({ order_id: 'o1', status, amount: 500, currency: 'TZS', game: GAMES[0], download_url: 'https://dl.example/x.apk' });
    assert.equal(o.status, 'paid', status);
    assert.equal(o.id, 'o1');
    assert.equal(o.downloadUrl, 'https://dl.example/x.apk');
    assert.equal(o.game.name, 'GTA V MOBILE');
  }
  assert.equal(orderFromResponse({ order_id: 'o2', status: 'pending' }).status, 'pending');
});
