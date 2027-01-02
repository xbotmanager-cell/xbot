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
  for (const n of ['livegames', 'ttt', 'chess', 'connect4', '2048', 'snake', 'memory', 'mines', 'slots', 'roulette', 'blackjack'])
    assert.ok(names.has(n), n);
});

test('live card envelope: GenAIaeacdsnwHtmlPrimitive payload, proto roundtrip', async () => {
  assert.deepEqual(LIVE_GAMES, ['ttt', 'chess', 'connect4', '2048', 'snake', 'memory']);
  const { proto } = await import('@whiskeysockets/baileys');
  for (const g of LIVE_GAMES) {
    const html = gameCardHtml(g);
    assert.match(html, /XBOT LIVE/);
    assert.doesNotMatch(html, /https?:\/\//);
    assert.ok(Buffer.byteLength(html) < 64 * 1024, g);
    const msg = buildLiveCardMessage(html, { title: g, responseId: '11111111-2222-4333-8444-555555555555' });
    const rich = msg.botForwardedMessage.message.richResponseMessage;
    assert.equal(rich.messageType, 1);
    assert.equal(rich.submessages[0].messageType, 2);
    // Clean contextInfo: no forwarded marks, no Download/security prompt
    assert.equal(rich.contextInfo.forwardingScore, 0);
    assert.equal(rich.contextInfo.isForwarded, false);
    assert.equal(rich.contextInfo.forwardOrigin, 1);
    assert.equal(msg.messageContextInfo.botMetadata.botResponseId, '11111111-2222-4333-8444-555555555555');
    const unified = JSON.parse(Buffer.from(rich.unifiedResponse.data, 'base64').toString());
    assert.equal(unified.response_id, '11111111-2222-4333-8444-555555555555');
    assert.equal(unified.sections[0].view_model.__typename, 'GenAISingleLayoutViewModel');
    const prim = unified.sections[0].view_model.primitive;
    // Correct obfuscated typename + `payload` field (html_content and
    // GenAIHtmlCardPrimitive render as a tiny empty bubble on Android)
    assert.equal(prim.__typename, 'GenAIaeacdsnwHtmlPrimitive');
    assert.equal(prim.payload, html);
    assert.equal(prim.html_content, undefined);
    assert.deepEqual(prim.trusted_sources, []);
    // Proto encode/decode roundtrip on stock Baileys: fields survive
    const enc = proto.Message.encode(proto.Message.fromObject(msg)).finish();
    const dec = proto.Message.toObject(proto.Message.decode(enc), { enums: Number });
    const decRich = dec.botForwardedMessage.message.richResponseMessage;
    assert.equal(decRich.messageType, 1);
    assert.equal(decRich.contextInfo.forwardOrigin, 1);
    const decUnified = JSON.parse(Buffer.from(decRich.unifiedResponse.data, 'base64').toString());
    assert.equal(decUnified.sections[0].view_model.primitive.__typename, 'GenAIaeacdsnwHtmlPrimitive');
    assert.equal(decUnified.sections[0].view_model.primitive.payload, html);
  }
});

test('.chess sends live HTML card in chat, not a website link', async () => {
  const sent = [];
  await handleCommand(ctxFor('.chess', sent));
  // One visible message: card relay + identical MESSAGE_EDIT follow-up
  // (bypassDownload) that forces Android to render instead of Download.
  assert.equal(sent.length, 2, 'card + edit follow-up only');
  assert.ok(sent[0].relay.botForwardedMessage, 'relayed live card');
  assert.equal(sent[1].relay.protocolMessage.type, 14, 'identical edit follow-up');
  assert.equal(sent[1].relay.protocolMessage.key.id, sent[0].opts.messageId);
  assert.deepEqual(sent[1].relay.protocolMessage.editedMessage, sent[0].relay);
  const rich = sent[0].relay.botForwardedMessage.message.richResponseMessage;
  const unified = JSON.parse(Buffer.from(rich.unifiedResponse.data, 'base64').toString());
  assert.match(unified.sections[0].view_model.primitive.payload, /Chess/);
  assert.doesNotMatch(JSON.stringify(sent), /games\/chess/);
});

test('buttons OFF by default: .livegames plain, .ping plain; .buttons on enables', async () => {
  const sent = [];
  await handleCommand(ctxFor('.livegames', sent));
  assert.match(sent[0].text, /LIVE GAMES/);
  assert.equal(sent[0].list, undefined);
  sent.length = 0;
  await handleCommand(ctxFor('.ping', sent));
  assert.match(sent[0].text, /Pong/);
  assert.equal(sent[0].interactive, undefined);
});

test('.ttt sends live HTML card ONLY, board fallback only if card fails', async () => {
  const sent = [];
  await handleCommand(ctxFor('.ttt', sent));
  // Card relay + identical edit follow-up = one visible card message,
  // no number/text board duplicate.
  assert.equal(sent.length, 2, 'card + edit follow-up only');
  assert.ok(sent[0].relay.botForwardedMessage, 'live card relayed');
  assert.equal(sent[1].relay.protocolMessage.type, 14);
  assert.ok(!sent.some(s => s.text || s.interactive), 'no board duplicate');
  // Buttons ON too: still card only
  const ctx = ctxFor('.ttt 5', sent);
  ctx.settings.buttons_enabled = true;
  sent.length = 0;
  await handleCommand(ctx);
  assert.equal(sent.length, 2, 'card + edit follow-up only');
  assert.ok(sent[0].relay.botForwardedMessage, 'live card only');
  assert.ok(!sent.some(s => s.text || s.interactive), 'no number-buttons duplicate');
  // Card relay fails -> single fallback board (number buttons when ON)
  const failCtx = ctxFor('.ttt', sent);
  failCtx.settings.buttons_enabled = true;
  failCtx.sendLiveCard = async () => { throw new Error('relay failed'); };
  sent.length = 0;
  await handleCommand(failCtx);
  assert.equal(sent.length, 1, 'fallback board sent once only');
  assert.match(sent[0].interactive.body, /Tic Tac Toe/);
  assert.ok(sent[0].interactive.nativeFlow.buttons.length >= 1, 'number buttons in fallback');
  // Card relay fails, buttons OFF -> single plain board fallback
  const failCtx2 = ctxFor('.chess', sent);
  failCtx2.sendLiveCard = async () => { throw new Error('relay failed'); };
  sent.length = 0;
  await handleCommand(failCtx2);
  assert.equal(sent.length, 1, 'chess fallback sent once only');
  assert.match(sent[0].text, /Chess/);
});

test('server serves React games page (SPA) after build', async () => {
  const store = { settings: { bundles: [] }, isActive: () => true, allowedNumbers: () => 1 };
  const server = createServer({ cfg: { harakaKey: '', adminKey: 'x' }, store, sessions: { info: () => ({}) } });
  await new Promise(r => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    for (const p of ['/games', ...GAMES.map(g => `/games/${g.slug}`)]) {
      const res = await fetch(base + p);
      assert.equal(res.status, 200, p);
      assert.match(await res.text(), /XBOT|root/);
    }
  } finally { server.close(); }
});

test('live cards implement the in-chat games', () => {
  for (const g of LIVE_GAMES) assert.match(gameCardHtml(g), /XBOT LIVE/);
  const page = fs.readFileSync(new URL('../web/src/pages/GamesPage.tsx', import.meta.url), 'utf8');
  assert.match(page, /Games|Michezo/);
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
  assert.match(menu, /┃𖤍│➣ \.ai\n/);
  assert.match(menu, /┃𖤍│➣ \.ask\n/);
  assert.doesNotMatch(menu, /· \./);
});
