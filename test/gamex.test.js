import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { COMMANDS, CATEGORIES, countCommands, handleCommand, buttonIdForCommand, extractInteractiveCommand } from '../src/commands.js';
import { gamexSign, GAMEX_BASE } from '../src/gamex.js';
import { isSuperAdminNumber, isEmpoweredNumber, setEmpoweredNumbers, SUPER_ADMIN_NUMBER } from '../src/superAdmin.js';
import { Store } from '../src/store.js';

const BOT = '255700000001@s.whatsapp.net';
const USER = '255700000002@s.whatsapp.net';
const ROOT = `${SUPER_ADMIN_NUMBER}@s.whatsapp.net`;
const GAMES = [
  { id: 'g1', title: 'GTA V MOBILE', price_tzs: 500, size: '2.1 GB' },
  { id: 'g2', title: 'DLS 27 MOD', price_tzs: 1900, size: '450 MB' },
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

test('GameX category + commands registered, count 1063', () => {
  assert.ok(CATEGORIES.includes('GameX'));
  assert.equal(countCommands(), 1063);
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

test('.games buttons OFF (default): numbered list, signed request', async () => {
  const calls = [];
  const ctx = makeCtx('.games gta', { fetchFn: mockFetch({ '/api/xbot/games': { games: GAMES } }, calls) });
  await handleCommand(ctx);
  const out = textOf(ctx);
  assert.match(out, /1\. \*GTA V MOBILE\* — TZS 500/);
  assert.match(out, /\.buygame g1/);
  assert.equal(ctx.sent[0].list, undefined);
  assert.equal(calls[0].url.startsWith(`${GAMEX_BASE}/api/xbot/games?`), true);
  assert.match(calls[0].url, /search=gta/);
  assert.ok(calls[0].headers['x-xbot-sign'] && calls[0].headers['x-xbot-ts']);
  assert.equal(calls[0].headers['x-api-key'], undefined);
  assert.equal(calls[0].headers.Authorization, undefined);
});

test('.games buttons ON: list rows tap-send .buygame <id>', async () => {
  const ctx = makeCtx('.games', {
    settings: { buttons_enabled: true, session_settings: { ses_test: { buttons_enabled: true } } },
    fetchFn: mockFetch({ '/api/xbot/games': { games: GAMES } }),
  });
  await handleCommand(ctx);
  const rows = ctx.sent[0].list.sections[0].rows;
  assert.equal(rows[0].id, buttonIdForCommand('buygame g1'));
  assert.equal(extractInteractiveCommand(
    { message: { listResponseMessage: { singleSelectReply: { selectedRowId: rows[1].id } } } }), '.buygame g2');
});

test('.game detail with Buy button; OFF shows buy command', async () => {
  const routes = { '/api/xbot/games/g1': { game: { ...GAMES[0], description: 'Open world', downloads: 39 } } };
  const on = makeCtx('.game g1', {
    settings: { session_settings: { ses_test: { buttons_enabled: true } } },
    fetchFn: mockFetch(routes),
  });
  await handleCommand(on);
  assert.match(textOf(on), /GTA V MOBILE/);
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
    'POST /api/xbot/order': { order: { id: 'ord1', status: 'pending', amount_tzs: 500, game: GAMES[0] } },
    '/api/xbot/order/ord1': () => (++polls < 2
      ? { order: { id: 'ord1', status: 'pending' } }
      : { order: { id: 'ord1', status: 'paid', amount_tzs: 500, download_url: 'https://dl.example/g1.apk' } }),
  }, calls);
  const ctx = makeCtx('.buygame g1 0712345678', { fetchFn });
  await handleCommand(ctx);
  assert.deepEqual(calls[0].body, { game_id: 'g1', phone: '255712345678', buyer_number: '255700000002', sender: '255700000002' });
  assert.match(textOf(ctx), /Payment Prompt Sent/);
  assert.match(textOf(ctx), /Malipo yamethibitishwa/);
  assert.match(textOf(ctx), /https:\/\/dl\.example\/g1\.apk/);
});

test('.gamelink auto-disabled for normal user, open for super admin', async () => {
  const calls = [];
  const routes = { 'POST /api/xbot/gamelink': { download_url: 'https://dl.example/g1.apk' } };
  const normal = makeCtx('.gamelink g1', { fetchFn: mockFetch(routes, calls) });
  await handleCommand(normal);
  assert.match(textOf(normal), /Nunua game kwanza/);
  assert.match(textOf(normal), /\.buygame g1/);
  assert.equal(calls.length, 0, 'no GameX call for normal user');
  const root = makeCtx('.gamelink g1', { sender: ROOT, fetchFn: mockFetch(routes, calls) });
  await handleCommand(root);
  assert.match(textOf(root), /https:\/\/dl\.example\/g1\.apk/);
  assert.equal(calls.length, 1);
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
  assert.deepEqual(calls.at(-1).body, { number: '255711111111', action: 'empower', by: SUPER_ADMIN_NUMBER });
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
    fetchFn: mockFetch({ 'POST /api/xbot/gamelink': { download_url: 'https://dl.example/g2.apk' } }),
  });
  await handleCommand(link);
  assert.match(textOf(link), /dl\.example\/g2\.apk/);
  const list = makeCtx('.empowered', { sender: ROOT, settings: { empowered_numbers: ['255711111111'] }, fetchFn, store });
  await handleCommand(list);
  assert.match(textOf(list), /255711111111/);
  // unempower removes everywhere; root cannot be removed
  const un = makeCtx('.unempower 255711111111', { sender: ROOT, settings: { empowered_numbers: ['255711111111'] }, fetchFn, store });
  await handleCommand(un);
  assert.equal(isSuperAdminNumber('255711111111'), false);
  assert.deepEqual(saved.empowered_numbers, []);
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
