import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GAMES, gameUrl, gamesHubUrl, tttWinner, tttBotMove } from '../src/games.js';
import { COMMANDS, handleCommand } from '../src/commands.js';
import { buildLiveCardMessage, gameCardHtml, LIVE_GAMES } from '../src/livecard.js';
import { createServer } from '../src/server.js';

const USER = '255700000002@s.whatsapp.net';
function ctxFor(text, sent) {
  const [cmd, ...args] = text.slice(1).split(/\s+/);
  return { sock: { user: { id: '255700000001@s.whatsapp.net' },
      async sendMessage(jid, content) { sent.push(content); return { key: { id: 's1' } }; },
      async relayMessage(jid, message, opts) { sent.push({ relay: message, opts }); return {}; } },
    jid: USER, sender: USER, text, cmd: cmd.toLowerCase(), args,
    prefix: '.', settings: { prefix: '.', bot_name: 'XBOT', site_domain: 'xbot.lupinverse.site' },
    session: { number: '255700000001', status: 'connected' },
    msg: { key: { remoteJid: USER, participant: USER, id: 'm1', fromMe: false },
      message: { extendedTextMessage: { text } } } };
}

test('catalog: 10 live games with clean urls', () => {
  assert.equal(GAMES.length, 10);
  assert.deepEqual(GAMES.map(g => g.slug),
    ['ttt', 'chess', 'connect4', '2048', 'snake', 'memory', 'mines', 'slots', 'roulette', 'blackjack']);
  assert.equal(gameUrl({}, 'snake'), 'https://xbot.lupinverse.site/games/snake');
  assert.equal(gamesHubUrl({ games_base_url: 'https://example.com/' }), 'https://example.com/games');
});

test('ttt logic: winner + bot blocks and wins', () => {
  assert.equal(tttWinner(['X','X','X','','O','','O','','']), 'X');
  assert.equal(tttWinner(['X','O','X','X','O','O','O','X','X']), 'draw');
  assert.equal(tttBotMove(['X','X','','','','','','','']), 2); // block
  assert.equal(tttBotMove(['O','O','','X','','','','','']), 2); // win
});

test('commands registered for every live game', () => {
  const names = new Set(COMMANDS.flatMap(c => [c.name, ...c.aliases]));
  for (const n of ['games', 'ttt', 'chess', 'connect4', '2048', 'snake', 'memory', 'mines', 'slots', 'roulette', 'blackjack'])
    assert.ok(names.has(n), n);
});

test('live card envelope: GenAIHtmlCardPrimitive, no website', () => {
  assert.deepEqual(LIVE_GAMES, ['ttt', 'chess', 'connect4', '2048', 'snake', 'memory']);
  for (const g of LIVE_GAMES) {
    const html = gameCardHtml(g);
    assert.match(html, /XBOT LIVE/);
    assert.doesNotMatch(html, /https?:\/\//);
    assert.ok(Buffer.byteLength(html) < 64 * 1024, g);
    const msg = buildLiveCardMessage(html, { title: g });
    const rich = msg.botForwardedMessage.message.richResponseMessage;
    const unified = JSON.parse(Buffer.from(rich.unifiedResponse.data, 'base64').toString());
    const prim = unified.sections[0].view_model.primitive;
    assert.equal(prim.__typename, 'GenAIHtmlCardPrimitive');
    assert.equal(prim.html_content, html);
    assert.equal(rich.contextInfo.forwardOrigin, 'META_AI');
  }
});

test('.chess sends live HTML card in chat, not a website link', async () => {
  const sent = [];
  await handleCommand(ctxFor('.chess', sent));
  assert.ok(sent[0].relay, 'relayed live card');
  const rich = sent[0].relay.botForwardedMessage.message.richResponseMessage;
  const unified = JSON.parse(Buffer.from(rich.unifiedResponse.data, 'base64').toString());
  assert.match(unified.sections[0].view_model.primitive.html_content, /Chess/);
  assert.doesNotMatch(JSON.stringify(sent), /games\/chess/);
});

test('buttons OFF by default: .games plain, .ping plain; .buttons on enables', async () => {
  const sent = [];
  await handleCommand(ctxFor('.games', sent));
  assert.match(sent[0].text, /LIVE GAMES/);
  assert.equal(sent[0].list, undefined);
  sent.length = 0;
  await handleCommand(ctxFor('.ping', sent));
  assert.match(sent[0].text, /Pong/);
  assert.equal(sent[0].interactive, undefined);
});

test('.ttt live card first, button board fallback when buttons on', async () => {
  const sent = [];
  await handleCommand(ctxFor('.ttt', sent));
  assert.match(sent[0].text, /Tic Tac Toe/); // plain board (buttons off)
  assert.ok(sent[1].relay, 'live card relayed');
  const ctx = ctxFor('.ttt 5', sent);
  ctx.settings.buttons_enabled = true;
  sent.length = 0;
  await handleCommand(ctx);
  assert.match(sent[0].interactive.body, /❌/);
  assert.match(sent[0].interactive.body, /⭕/);
  assert.equal(sent[0].interactive.nativeFlow.buttons.length, 7);
});

test('server serves games hub, each game page and assets', async () => {
  const store = { settings: { bundles: [] }, isActive: () => true, allowedNumbers: () => 1 };
  const server = createServer({ cfg: { harakaKey: '', adminKey: 'x' }, store, sessions: { info: () => ({}) } });
  await new Promise(r => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    for (const p of ['/games', ...GAMES.map(g => `/games/${g.slug}`)]) {
      const res = await fetch(base + p);
      assert.equal(res.status, 200, p);
      assert.match(await res.text(), /XBOT/);
    }
    for (const p of ['/games/games.js', '/games/games.css']) {
      const res = await fetch(base + p);
      assert.equal(res.status, 200, p);
    }
    assert.equal((await fetch(base + '/games/nope')).status, 404);
  } finally { server.close(); }
});

test('client implements every game', () => {
  const js = fs.readFileSync(new URL('../public/games/games.js', import.meta.url), 'utf8');
  for (const fn of ['function ttt', 'function chess', 'function connect4', 'function game2048',
    'function snake', 'function memory', 'function mines', 'function slots',
    'function roulette', 'function blackjack']) assert.ok(js.includes(fn), fn);
});

test('dedupe: same message once, history/old ignored; menu vertical', async () => {
  const { claimMessage, isFreshMessage, _resetDedupe } = await import('../src/dedupe.js');
  const { categoryMenu } = await import('../src/commands.js');
  _resetDedupe();
  const msg = { key: { remoteJid: USER, id: 'abc' }, messageTimestamp: Math.floor(Date.now() / 1000) };
  assert.equal(claimMessage('s1', msg), true);
  assert.equal(claimMessage('s1', msg), false);
  assert.equal(claimMessage('s2', msg), true);
  assert.equal(isFreshMessage(msg, 'notify'), true);
  assert.equal(isFreshMessage(msg, 'append'), false);
  assert.equal(isFreshMessage({ messageTimestamp: 1000 }, 'notify'), false);
  const menu = categoryMenu({ settings: {}, prefix: '.' }, 'AI');
  assert.match(menu, /𖣘 ➤ \.ai\n/);
  assert.match(menu, /𖣘 ➤ \.ask\n/);
  assert.doesNotMatch(menu, /· \./);
});
