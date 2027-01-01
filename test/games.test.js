import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GAMES, gameUrl, gamesHubUrl, tttWinner, tttBotMove } from '../src/games.js';
import { COMMANDS, handleCommand } from '../src/commands.js';
import { createServer } from '../src/server.js';

const USER = '255700000002@s.whatsapp.net';
function ctxFor(text, sent) {
  const [cmd, ...args] = text.slice(1).split(/\s+/);
  return { sock: { user: { id: '255700000001@s.whatsapp.net' },
      async sendMessage(jid, content) { sent.push(content); return { key: { id: 's1' } }; } },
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

test('.chess sends Open game cta_url webview button', async () => {
  const sent = [];
  await handleCommand(ctxFor('.chess', sent));
  const btns = sent[0].interactive.nativeFlow.buttons;
  assert.equal(btns[0].type, 'cta_url');
  assert.equal(btns[0].webview, true);
  assert.equal(btns[0].url, 'https://xbot.lupinverse.site/games/chess');
});

test('.games sends list of all 10 games', async () => {
  const sent = [];
  await handleCommand(ctxFor('.games', sent));
  assert.equal(sent[0].list.sections[0].rows.length, 10);
});

test('.ttt button fallback: board buttons, move, bot replies', async () => {
  const sent = [];
  await handleCommand(ctxFor('.ttt', sent));
  const btns = sent[0].interactive.nativeFlow.buttons;
  assert.equal(btns.length, 9);
  assert.match(btns[0].id, /ttt%201|ttt 1/);
  assert.equal(sent[1].interactive.nativeFlow.buttons[0].url, 'https://xbot.lupinverse.site/games/ttt');
  sent.length = 0;
  await handleCommand(ctxFor('.ttt 5', sent));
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
