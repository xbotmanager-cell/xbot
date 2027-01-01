import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COMMANDS, countCommands, handleCommand, mainMenu, categoryMenu } from '../src/commands.js';
import { menuBox, normalizeMenuDesign } from '../src/menuDesign.js';

const BOT = '255700000001@s.whatsapp.net';
const USER = '255700000002@s.whatsapp.net';
function ctx(text, settings, sessionId, sender = BOT) {
  const [cmd, ...args] = text.slice(1).trim().split(/\s+/);
  const sent = [];
  return {
    sock: { user: { id: BOT }, sent, async sendMessage(jid, content) { sent.push({ jid, content }); return { key: { id: 's1' } }; } },
    jid: USER, sender, text, cmd: cmd.toLowerCase(), args, argText: args.join(' '),
    prefix: '.', settings, session: { id: sessionId, number: '255700000001', status: 'connected' },
    msg: { key: { remoteJid: USER, participant: sender, id: 'm1', fromMe: sender === BOT },
      message: { extendedTextMessage: { text } } },
  };
}
const textOf = c => c.sock.sent.map(s => s.content.text || s.content.caption || s.content.list?.body || '').join('\n');

test('menudesign registered, total 1054, default design 1 exact style', () => {
  assert.equal(countCommands(), 1054);
  assert.ok(COMMANDS.some(c => c.name === 'menudesign' && c.category === 'Owner'));
  assert.equal(normalizeMenuDesign(undefined), 1);
  assert.equal(normalizeMenuDesign(9), 1);
  const menu = mainMenu(ctx('.menu', {}, 'ses_a'));
  assert.match(menu, /╭┈〔 \*INFO BOT\* 〕/);
  assert.match(menu, /┆𖤍╭────↯/);
  assert.match(menu, /┃𖤍│➣ \*OWNER:\* MICKNELLA/);
  assert.match(menu, /┃𖤍│➣ \*VERSION:\* 1\.0\.0/);
  assert.match(menu, new RegExp(`┃𖤍│➣ \\*COMMANDS:\\* ${countCommands()}`));
  assert.match(menu, /┃𖤍│➣ \*PREFIX:\* \./);
  assert.match(menu, /┃𖤍│➣ \*TODAY:\* (Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)/);
  assert.match(menu, /┃𖤍│➣ \*DATE:\* \d{2}\/\d{2}\/\d{4}/);
  assert.match(menu, /┃𖤍│➣ \*UPTIME:\*/);
  assert.match(menu, /┃𖤍│➣ \*RUNTIME:\* v\d+/);
  assert.match(menu, /┃𖤍│➣ \*MODE:\* 🌍 Public/);
  assert.match(menu, /┆𖤍╰────↯/);
  assert.match(menu, /╰┄┄┄┄┄┄┄┄┄┄┄┄┄〩/);
  assert.match(menu, /╭┈〔 \*XBOT BOT\* 〕/);
  assert.match(menu, /┃𖤍│➣ → \*`MAIN HUB`\*/);
  // Categories vertical, one per line.
  const lines = menu.split('\n');
  for (const line of ['┃𖤍│➣ .generalmenu', '┃𖤍│➣ .gamesmenu', '┃𖤍│➣ .ownermenu']) {
    assert.ok(lines.some(l => l.startsWith(line)), `missing vertical ${line}`);
  }
  assert.ok(!menu.includes('·.'), 'no horizontal dot list');
});

test('designs 2 and 3 thick two-line borders, category vertical', () => {
  const s2 = { session_settings: { ses_a: { menu_design: 2 } } };
  const m2 = mainMenu(ctx('.menu', s2, 'ses_a'));
  assert.match(m2, /╔══〔 \*INFO BOT\* 〕══╗/);
  assert.match(m2, /║◆ \*OWNER\* ┃ MICKNELLA/);
  assert.match(m2, /╚══════════════════╝/);
  const s3 = { session_settings: { ses_a: { menu_design: 3, mode: 'private' } } };
  const m3 = mainMenu(ctx('.menu', s3, 'ses_a'));
  assert.match(m3, /┏┳━━〔 \*INFO BOT\* 〕━━┳┓/);
  assert.match(m3, /┃┃ ✦ \*MODE\* ━ 🔒 Private/);
  assert.match(m3, /┗┻━━━━━━━━━━━━━━━━┻┛/);
  const cat = categoryMenu(ctx('.menu games', s2, 'ses_a'), 'Games');
  assert.ok(cat.split('\n').some(l => l === '║◆ .dice'));
  assert.ok(cat.split('\n').some(l => l === '║◆ .chess'));
  assert.match(menuBox(1, 'T', ['x']), /┃𖤍│➣ x/);
});

test('.menudesign per-session only, owner only', async () => {
  const settings = {};
  const a = ctx('.menudesign 2', settings, 'ses_a');
  await handleCommand(a);
  assert.equal(settings.session_settings.ses_a.menu_design, 2);
  assert.match(textOf(a), /╔══〔 \*INFO BOT\* 〕══╗/);
  // Session B still default design 1.
  const b = ctx('.menu', settings, 'ses_b');
  await handleCommand(b);
  assert.match(textOf(b), /╭┈〔 \*INFO BOT\* 〕/);
  assert.doesNotMatch(textOf(b), /╔══/);
  // Invalid + non-owner cannot change.
  const bad = ctx('.menudesign 9', settings, 'ses_a');
  await handleCommand(bad);
  assert.match(textOf(bad), /Menu design: 2/);
  const stranger = ctx('.menudesign 3', settings, 'ses_a', USER);
  await handleCommand(stranger);
  assert.equal(settings.session_settings.ses_a.menu_design, 2);
});
