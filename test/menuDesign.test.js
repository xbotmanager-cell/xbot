import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COMMANDS, countCommands, mainMenu, categoryMenu } from '../src/commands.js';
import { menuBox, menuRow, mono } from '../src/menuDesign.js';

const BOT = '255700000001@s.whatsapp.net';
const USER = '255700000002@s.whatsapp.net';
function ctx(text, settings, sessionId) {
  const [cmd, ...args] = text.slice(1).trim().split(/\s+/);
  return {
    sock: { user: { id: BOT }, sent: [], async sendMessage() { return { key: { id: 's1' } }; } },
    jid: USER, sender: BOT, text, cmd: cmd.toLowerCase(), args, argText: args.join(' '),
    prefix: '.', settings, session: { id: sessionId, number: '255700000001', status: 'connected' },
    msg: { key: { remoteJid: USER, participant: BOT, id: 'm1', fromMe: true },
      message: { extendedTextMessage: { text } } },
  };
}

test('mono converts letters only, digits/emoji unchanged', () => {
  assert.equal(mono('INFO BOT'), '𝙸𝙽𝙵𝙾 𝙱𝙾𝚃');
  assert.equal(mono('OWNER'), '𝙾𝚆𝙽𝙴𝚁');
  assert.equal(mono('Thursday 01/01/2027 🌍'), '𝚃𝚑𝚞𝚛𝚜𝚍𝚊𝚢 01/01/2027 🌍');
  assert.equal(menuRow('UPTIME', '1h'), '*ᴜᴘᴛɪᴍᴇ:* 1h');
});

test('one menu design only, exact quoted monospace style, total 1072', () => {
  assert.equal(countCommands(), 1072);
  assert.ok(!COMMANDS.some(c => c.name === 'menudesign'), 'designs 2/3 + .menudesign deleted');
  const menu = mainMenu(ctx('.menu', {}, 'ses_a'));
  const lines = menu.split('\n');
  // Every non-empty line is a WhatsApp quote line.
  for (const line of lines) if (line) assert.ok(line.startsWith('> '), `missing > prefix: ${line}`);
  assert.equal(lines[0], '> ╭┈〔 *𝙸𝙽𝙵𝙾 𝙱𝙾𝚃* 〕');
  assert.equal(lines[1], '> ┆𖤍╭────↯');
  assert.equal(lines[2], '> ┃𖤍│➣ *𝙾𝚆𝙽𝙴𝚁:* 𝙼𝙸𝙲𝙺𝙽𝙴𝙻𝙻𝙰');
  assert.match(menu, /> ┃𖤍│➣ \*𝚅𝙴𝚁𝚂𝙸𝙾𝙽:\* 1\.0\.0/);
  assert.match(menu, new RegExp(`> ┃𖤍│➣ \\*𝙲𝙾𝙼𝙼𝙰𝙽𝙳𝚂:\\* ${countCommands()}`));
  assert.match(menu, /> ┃𖤍│➣ \*𝙿𝚁𝙴𝙵𝙸𝚇:\* \./);
  assert.match(menu, /> ┃𖤍│➣ \*𝚃𝙾𝙳𝙰𝚈:\* \S+/);
  assert.match(menu, /> ┃𖤍│➣ \*𝙳𝙰𝚃𝙴:\* \d{2}\/\d{2}\/\d{4}/);
  assert.match(menu, /> ┃𖤍│➣ \*ᴜᴘᴛɪᴍᴇ:\*/);
  assert.match(menu, /> ┃𖤍│➣ \*𝚁𝚄𝙽𝚃𝙸𝙼𝙴:\* v\d+/);
  assert.match(menu, /> ┃𖤍│➣ \*𝙼𝙾𝙳𝙴:\* 🌍 𝙿𝚞𝚋𝚕𝚒𝚌/);
  assert.match(menu, /> ┆𖤍╰────↯/);
  assert.match(menu, /> ╰┄┄┄┄┄┄┄┄┄┄┄┄┄〩/);
  assert.match(menu, /> ╭┈〔 \*𝚇𝙱𝙾𝚃 𝙱𝙾𝚃\* 〕/);
  assert.ok(lines.includes('> ┃𖤍│  → *`𝙼𝙰𝙸𝙽 𝙷𝚄𝙱`*'), 'MAIN HUB row exact');
  // Clean arrangement: categories vertical, one per line, command + count.
  for (const line of ['> ┃𖤍│➣ *.allmenu*', '> ┃𖤍│➣ *.generalmenu* (57)', '> ┃𖤍│➣ *.gamexmenu* (7)',
    '> ┃𖤍│➣ *.gamesmenu* (29)', '> ┃𖤍│➣ *.nsfwmenu* (8)', '> ┃𖤍│➣ *.ownermenu* (37)']) {
    assert.ok(lines.includes(line), `missing clean row ${line}`);
  }
  assert.ok(!menu.includes('·.'), 'no horizontal dot list');
  assert.ok(!menu.includes('╔') && !menu.includes('┏'), 'no design 2/3 borders');
});

test('old menu_design setting ignored, category menu same exact style', () => {
  const legacy = { session_settings: { ses_a: { menu_design: 3, mode: 'private' } } };
  const menu = mainMenu(ctx('.menu', legacy, 'ses_a'));
  assert.match(menu, /> ╭┈〔 \*𝙸𝙽𝙵𝙾 𝙱𝙾𝚃\* 〕/);
  assert.match(menu, /\*𝙼𝙾𝙳𝙴:\* 🔒 𝙿𝚛𝚒𝚟𝚊𝚝𝚎/);
  assert.ok(!menu.includes('┏'));
  const cat = categoryMenu(ctx('.menu games', {}, 'ses_a'), 'Games');
  const lines = cat.split('\n');
  assert.equal(lines[0], '> ╭┈〔 *🎮 𝙶𝙰𝙼𝙴𝚂* 〕');
  assert.ok(lines.includes('> ┃𖤍│➣ .dice'));
  assert.ok(lines.includes('> ┃𖤍│➣ .chess'));
  assert.ok(lines.includes('> ┃𖤍│➣ *𝙷𝙴𝙻𝙿:* .help <command>'));
  assert.ok(lines.includes('> ┃𖤍│➣ *𝙱𝙰𝙲𝙺:* .menu'));
  assert.equal(menuBox('T', ['x']).split('\n')[2], '> ┃𖤍│➣ x');
});
