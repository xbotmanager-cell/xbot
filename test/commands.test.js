import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COMMANDS, CATEGORIES, countCommands, handleCommand, extractInteractiveCommand, buttonIdForCommand, categoryMenu, mainMenu, menuListContent } from '../src/commands.js';

const BOT = '255700000001@s.whatsapp.net';
const USER = '255700000002@s.whatsapp.net';
const OTHER = '255700000003@s.whatsapp.net';
const GROUP = '120363000000000000@g.us';

function mockSock(overrides = {}) {
  const sent = [];
  const calls = [];
  const sock = {
    user: { id: BOT },
    sent,
    calls,
    async sendMessage(jid, content, opts) { sent.push({ jid, content, opts }); return { key: { id: 'sent1' } }; },
    async groupMetadata() {
      return {
        subject: 'Test Group',
        participants: [
          { id: BOT, admin: 'admin' },
          { id: USER, admin: 'admin' },
          { id: OTHER, admin: null },
        ],
      };
    },
    async groupParticipantsUpdate(jid, targets, action) { calls.push(['groupParticipantsUpdate', jid, targets, action]); },
    async groupSettingUpdate(jid, value) { calls.push(['groupSettingUpdate', jid, value]); },
    async groupInviteCode() { return 'AbCdEf123'; },
    async groupFetchAllParticipating() {
      return { [GROUP]: { id: GROUP, subject: 'Test Group', participants: [{ id: USER }] } };
    },
    async downloadMediaMessage() { return Buffer.from('fake-image-bytes'); },
    ...overrides,
  };
  return sock;
}

function makeCtx(text, { sock = mockSock(), settings = { prefix: '.', bot_name: 'XBOT', buttons_enabled: true }, jid = USER, sender = USER, contextInfo, store, session, ...rest } = {}) {
  const prefix = settings.prefix || '.';
  const [cmd, ...args] = text.startsWith(prefix) ? text.slice(prefix.length).trim().split(/\s+/) : [undefined];
  return {
    sock,
    jid,
    sender,
    text,
    cmd: cmd?.toLowerCase(),
    args,
    prefix,
    settings,
    store,
    session: session || { number: '255700000001', status: 'connected' },
    msg: {
      key: { remoteJid: jid, participant: sender, id: 'msg1', fromMe: false },
      message: { extendedTextMessage: { text, ...(contextInfo ? { contextInfo } : {}) } },
    },
    ...rest,
  };
}
const lastText = sock => [...sock.sent].reverse().map(s => s.content.text || s.content.caption || s.content.interactive?.body || s.content.list?.body || '').find(Boolean) || '';
const buttonsOf = content => content.interactive?.nativeFlow?.buttons || [];

test('registry has 600+ unique real commands across categories', () => {
  assert.ok(countCommands() >= 600, `count=${countCommands()}`);
  assert.equal(COMMANDS.length, countCommands());
  const names = COMMANDS.map(c => c.name);
  assert.equal(new Set(names).size, names.length, 'duplicate command names');
  for (const cmd of COMMANDS) {
    assert.ok(cmd.category && cmd.description && cmd.usage, `missing meta: ${cmd.name}`);
    assert.equal(typeof cmd.run, 'function', `missing handler: ${cmd.name}`);
    for (const alias of cmd.aliases) assert.ok(!names.includes(alias), `alias collides with command: ${alias}`);
  }
  const categories = [...new Set(COMMANDS.map(c => c.category))];
  // No repeated names, aliases, or descriptions (same-function guard).
  const aliases = COMMANDS.flatMap(c => c.aliases);
  assert.equal(new Set(aliases).size, aliases.length, 'duplicate aliases');
  const descriptions = COMMANDS.map(c => c.description.toLowerCase());
  assert.equal(new Set(descriptions).size, descriptions.length, 'duplicate descriptions');
  for (const expected of ['General', 'AI', 'Group', 'Media', 'Fun', 'Games', 'Tools', 'Converters', 'Math', 'Clocks', 'Search & Info', 'Sports', 'Anime', 'Text Effects', 'Logo', 'Education', 'Religion', 'Health', 'Finance', 'Science', 'Geography', 'Owner']) {
    assert.ok(categories.includes(expected), `missing category ${expected}`);
    assert.ok(COMMANDS.some(c => c.category === expected), `empty category ${expected}`);
  }
});

test('menu uses rounded box, bot name and categories; allmenu lists commands', async () => {
  const sock = mockSock();
  assert.equal(await handleCommand(makeCtx('.menu', { sock })), true);
  const menu = lastText(sock);
  assert.match(menu, /╭┈〔 \*INFO BOT\* 〕/);
  assert.match(menu, /╰┄┄┄┄┄┄┄┄┄┄┄┄┄〩/);
  assert.match(menu, /\*OWNER:\* MICKNELLA/);
  assert.match(menu, /\*VERSION:\*/);
  assert.match(menu, new RegExp(`\\*COMMANDS:\\* ${countCommands()}`));
  assert.match(menu, /\*PREFIX:\* \./);
  assert.match(menu, /\*TODAY:\* (Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)/);
  assert.match(menu, /\*DATE:\* \d{2}\/\d{2}\/\d{4}/);
  assert.match(menu, /\*UPTIME:\*/);
  assert.match(menu, /\*RUNTIME:\* v\d+/);
  assert.match(menu, /Group/);
  assert.doesNotMatch(menu, /Follow our channel/);
  assert.doesNotMatch(menu, /whatsapp\.com\/channel/);
  // Buttons ON (makeCtx default): ONE list message only — no plain
  // image menu plus a second buttons/list menu.
  assert.equal(sock.sent.length, 1, 'buttons ON menu is a single message');
  assert.equal(sock.sent[0].content.image, undefined, 'no plain menu duplicate');
  assert.equal(sock.sent[0].content.text, undefined, 'no plain menu duplicate');
  assert.equal(sock.sent[0].content.contextInfo.isForwarded, true);
  assert.equal(sock.sent[0].content.contextInfo.forwardingScore, 999);
  const list = sock.sent.at(-1).content.list;
  assert.ok(list, 'main menu sends category list');
  assert.match(list.body, /INFO BOT/, 'list body carries the full menu text');
  const rows = list.sections.flatMap(sec => sec.rows);
  for (const cat of ['general', 'ai', 'group', 'media', 'fun', 'tools', 'converters', 'math', 'clocks', 'search', 'owner']) {
    assert.ok(rows.some(r => r.id === buttonIdForCommand(`menu ${cat}`)), `list missing ${cat}`);
  }
  assert.ok(rows.some(r => r.id === buttonIdForCommand('ping')), 'list missing Ping below categories');
  assert.ok(rows.some(r => r.id === buttonIdForCommand('alive')), 'list missing Alive below categories');
  assert.equal(sock.sent.at(-1).content.contextInfo.forwardingScore, 999);

  const sock2 = mockSock();
  await handleCommand(makeCtx('.allmenu', { sock: sock2 }));
  const all = lastText(sock2);
  for (const name of ['.sticker', '.kick', '.weather', '.km2mi', '.timelondon', '.broadcast']) {
    assert.ok(all.includes(name), `allmenu missing ${name}`);
  }
});

test('help explains a command; unknown and non-commands behave', async () => {
  const sock = mockSock();
  await handleCommand(makeCtx('.help calc', { sock }));
  assert.match(lastText(sock), /Usage: \.calc/);

  const sock2 = mockSock();
  assert.equal(await handleCommand(makeCtx('.nosuchcommand', { sock: sock2 })), true);
  assert.match(lastText(sock2), /Unknown command/);

  const sock3 = mockSock();
  const ctx = makeCtx('hello there', { sock: sock3 });
  delete ctx.cmd; ctx.args = [];
  assert.equal(await handleCommand(ctx), false);
  assert.equal(sock3.sent.length, 0);
});

test('text-only ctx (no cmd/args) is parsed from the prefix', async () => {
  const sock = mockSock();
  const ctx = makeCtx('.reverse hello', { sock });
  delete ctx.cmd; ctx.args = [];
  assert.equal(await handleCommand(ctx), true);
  assert.equal(lastText(sock), 'olleh');
});

test('calc is a safe parser with precedence and functions', async () => {
  const sock = mockSock();
  await handleCommand(makeCtx('.calc 12*(3+4)^2', { sock }));
  assert.match(lastText(sock), /= 588/);
  await handleCommand(makeCtx('.calc sqrt(144)+10%', { sock }));
  // trailing % is modulo in this grammar, so this must fail cleanly, not crash
  assert.match(lastText(sock), /could not calculate/i);
  await handleCommand(makeCtx('.calc process.exit()', { sock }));
  assert.match(lastText(sock), /could not calculate/i);
});

test('text tools, converters, math and clocks work', async () => {
  const cases = [
    ['.base64 hello', /aGVsbG8=/],
    ['.unbase64 aGVsbG8=', /^hello$/],
    ['.uppercase hello bot', /HELLO BOT/],
    ['.km2mi 10', /10 km = 6\.21371 miles/],
    ['.c2f 100', /100 °C = 212 °F/],
    ['.kg2lb 1', /1 kg = 2\.20462 lb/],
    ['.sqrt 144', /sqrt\(144\) = 12/],
    ['.factorial 5', /factorial\(5\) = 120/],
    ['.sum 1 2 3', /= 6/],
    ['.average 10 20 30', /Average: 20/],
    ['.isprime 97', /97 is prime/],
    ['.timelondon', /London:/],
    ['.time', /Africa\/Dar_es_Salaam/],
    ['.uuid', /[0-9a-f]{8}-[0-9a-f]{4}-/],
    ['.password 20', /🔐 .{20}/],
    ['.sha256 abc', /ba7816bf8f01cfea/],
  ];
  for (const [input, expected] of cases) {
    const sock = mockSock();
    assert.equal(await handleCommand(makeCtx(input, { sock })), true, input);
    assert.match(lastText(sock), expected, input);
  }
});

test('fun commands and a full math-quiz round', async () => {
  const sock = mockSock();
  await handleCommand(makeCtx('.dice', { sock }));
  assert.match(lastText(sock), /🎲 [1-6]/);
  await handleCommand(makeCtx('.coin', { sock }));
  assert.match(lastText(sock), /Heads|Tails/);
  await handleCommand(makeCtx('.ship Amina Juma', { sock }));
  assert.match(lastText(sock), /Compatibility: \d+%/);
  await handleCommand(makeCtx('.rps rock', { sock }));
  assert.match(lastText(sock), /You: rock/);

  await handleCommand(makeCtx('.mathquiz', { sock }));
  const q = lastText(sock).match(/What is (\d+) ([+\-x]) (\d+)\?/);
  assert.ok(q, 'mathquiz question');
  const answer = q[2] === '+' ? +q[1] + +q[3] : q[2] === '-' ? +q[1] - +q[3] : +q[1] * +q[3];
  await handleCommand(makeCtx(`.answer ${answer}`, { sock }));
  assert.match(lastText(sock), /Correct/);
});

test('AI without a Groq key explains setup instead of faking a reply', async () => {
  const saved = process.env.GROQ_API_KEY;
  delete process.env.GROQ_API_KEY;
  try {
    const sock = mockSock();
    await handleCommand(makeCtx('.ai hello', { sock }));
    assert.match(lastText(sock), /GROQ_API_KEY/);
  } finally {
    if (saved !== undefined) process.env.GROQ_API_KEY = saved;
  }
});

test('AI calls Groq when a key is provided (fetch stubbed)', async () => {
  const realFetch = global.fetch;
  let seenUrl = '';
  global.fetch = async (url) => {
    seenUrl = String(url);
    return { ok: true, json: async () => ({ choices: [{ message: { content: 'Habari! I am XBOT AI.' } }] }) };
  };
  try {
    const sock = mockSock();
    await handleCommand(makeCtx('.ai say hello', { sock, groqApiKey: 'test-key' }));
    assert.match(seenUrl, /api\.groq\.com/);
    assert.match(lastText(sock), /XBOT AI/);
  } finally { global.fetch = realFetch; }
});

test('weather, translate and currency use their live APIs (fetch stubbed)', async () => {
  const realFetch = global.fetch;
  global.fetch = async (url) => {
    const u = String(url);
    if (u.includes('geocoding-api.open-meteo.com')) {
      return { ok: true, json: async () => ({ results: [{ name: 'Dar es Salaam', latitude: -6.8, longitude: 39.28 }] }) };
    }
    if (u.includes('api.open-meteo.com')) {
      return { ok: true, json: async () => ({ current: { temperature_2m: 31, relative_humidity_2m: 70, weather_code: 1, wind_speed_10m: 12 } }) };
    }
    if (u.includes('mymemory')) {
      return { ok: true, json: async () => ({ responseData: { translatedText: 'Habari yako?' } }) };
    }
    if (u.includes('frankfurter')) {
      return { ok: true, json: async () => ({ date: '2027-01-01', rates: { TZS: 2500 } }) };
    }
    throw new Error(`unexpected fetch ${u}`);
  };
  try {
    const sock = mockSock();
    await handleCommand(makeCtx('.weather Dar es Salaam', { sock }));
    assert.match(lastText(sock), /Dar es Salaam/);
    assert.match(lastText(sock), /31°C/);
    await handleCommand(makeCtx('.translate sw How are you?', { sock }));
    assert.match(lastText(sock), /Habari yako/);
    await handleCommand(makeCtx('.currency 10 USD TZS', { sock }));
    assert.match(lastText(sock), /25,000 TZS/);
  } finally { global.fetch = realFetch; }
});

test('sticker converts a quoted image via sendMessage sticker buffer', async () => {
  const sock = mockSock();
  const contextInfo = {
    stanzaId: 'img1',
    participant: OTHER,
    quotedMessage: { imageMessage: { mimetype: 'image/jpeg', fileLength: 12345 } },
  };
  await handleCommand(makeCtx('.sticker', { sock, contextInfo }));
  const stickerMsg = sock.sent.find(s => s.content.sticker);
  assert.ok(stickerMsg, 'sticker message sent');
  assert.ok(Buffer.isBuffer(stickerMsg.content.sticker));

  const sock2 = mockSock();
  await handleCommand(makeCtx('.sticker', { sock: sock2 }));
  assert.match(lastText(sock2), /Quote an image/);
});

test('qr sends an image when qrcode is installed, else a clear message', async () => {
  const sock = mockSock();
  await handleCommand(makeCtx('.qr https://example.com', { sock }));
  const image = sock.sent.find(s => s.content.image || s.content.interactive?.header?.image);
  if (image) assert.ok(Buffer.isBuffer(image.content.image || image.content.interactive.header.image));
  else assert.match(lastText(sock), /qrcode package not installed/);
});

test('group admin: kick a mentioned member, mute, link, tagall', async () => {
  const sock = mockSock();
  const contextInfo = { mentionedJid: [OTHER] };
  await handleCommand(makeCtx('.kick @255700000003', { sock, jid: GROUP, contextInfo }));
  assert.deepEqual(sock.calls[0], ['groupParticipantsUpdate', GROUP, [OTHER], 'remove']);
  assert.match(lastText(sock), /Removed/);

  await handleCommand(makeCtx('.mute', { sock, jid: GROUP }));
  assert.deepEqual(sock.calls[1], ['groupSettingUpdate', GROUP, 'announcement']);

  await handleCommand(makeCtx('.link', { sock, jid: GROUP }));
  assert.match(lastText(sock), /chat\.whatsapp\.com\/AbCdEf123/);

  await handleCommand(makeCtx('.tagall meeting now', { sock, jid: GROUP }));
  const tag = sock.sent.at(-1);
  assert.equal(tag.content.mentions.length, 3);
  assert.match(tag.content.interactive.body, /meeting now/);
});

test('group admin guard blocks non-admins and private chats', async () => {
  const sock = mockSock({
    async groupMetadata() {
      return { subject: 'G', participants: [{ id: BOT, admin: 'admin' }, { id: USER, admin: null }] };
    },
  });
  await handleCommand(makeCtx('.kick 255700000003', { sock, jid: GROUP }));
  assert.match(lastText(sock), /admins only/i);
  assert.equal(sock.calls.length, 0);

  const sock2 = mockSock();
  await handleCommand(makeCtx('.kick 255700000003', { sock: sock2, jid: USER }));
  assert.match(lastText(sock2), /group only/i);
});

test('owner commands: guard, setprefix persists, broadcast, restart guard', async () => {
  const settings = { prefix: '.', bot_name: 'XBOT', owner_numbers: ['255700000002'], broadcast_delay_ms: 0, allow_restart: false };
  const saved = [];
  const store = { async setSetting(key, value) { saved.push([key, value]); settings[key] = value; } };

  const sock = mockSock();
  await handleCommand(makeCtx('.setprefix !', { sock, settings, store }));
  assert.deepEqual(saved[0], ['prefix', '!']);
  assert.match(lastText(sock), /Prefix changed to !/);

  const sock2 = mockSock();
  await handleCommand(makeCtx('!broadcast Hello groups', { sock: sock2, settings: { ...settings, prefix: '!', buttons_enabled: true }, store }));
  assert.ok(sock2.sent.some(s => s.jid === GROUP && s.content.interactive?.body === 'Hello groups' && buttonsOf(s.content).length));
  assert.match(lastText(sock2), /sent to 1\/1/);

  const sock3 = mockSock();
  await handleCommand(makeCtx('!restart', { sock: sock3, settings: { ...settings, prefix: '!' }, store }));
  assert.match(lastText(sock3), /disabled/i);

  const sock4 = mockSock();
  await handleCommand(makeCtx('.broadcast hi', {
    sock: sock4,
    sender: OTHER,
    settings: { prefix: '.', bot_name: 'XBOT', owner_numbers: ['255700000002'] },
    session: { number: '255700000009', status: 'connected' },
  }));
  assert.match(lastText(sock4), /owner only/i);
  assert.ok(!sock4.sent.some(s => s.jid === GROUP));
});

test('ping, alive and botinfo reply', async () => {
  const sock = mockSock();
  await handleCommand(makeCtx('.ping', { sock }));
  assert.match(sock.sent[0].content.interactive.body, /Pong/);
  await handleCommand(makeCtx('.alive', { sock }));
  assert.match(lastText(sock), /Online/);
  await handleCommand(makeCtx('.botinfo', { sock }));
  assert.match(lastText(sock), /XBOT/);
});

test('every bot message is forwarded many times from the main channel', async () => {
  const settings = { prefix: '.', bot_name: 'XBOT',
    main_channel: { invite: 'https://whatsapp.com/channel/0029VbEO2qH8V0trYvsxMw2W', jid: '120363999@newsletter', name: 'XBOT' } };
  for (const input of ['.ping', '.dice', '.help calc', '.nosuchcommand']) {
    const sock = mockSock();
    await handleCommand(makeCtx(input, { sock, settings }));
    assert.ok(sock.sent.length, input);
    for (const s of sock.sent) {
      assert.equal(s.content.contextInfo.isForwarded, true, input);
      assert.equal(s.content.contextInfo.forwardingScore, 999, input);
      assert.equal(s.content.contextInfo.forwardedNewsletterMessageInfo.newsletterJid, '120363999@newsletter', input);
      assert.equal(s.content.contextInfo.forwardedNewsletterMessageInfo.newsletterName, 'XBOT', input);
    }
  }
});

test('buttons under every command reply: menu/ping/alive, repeat, copy, open link', async () => {
  const cases = [
    ['.dice', b => b[0].id === buttonIdForCommand('dice')],
    ['.calc 2+2', b => b.some(x => x.id === buttonIdForCommand('menu tools')) && b.some(x => x.id === buttonIdForCommand('menu')) && b.some(x => x.id === buttonIdForCommand('ping'))],
    ['.whoami', b => b.some(x => x.id === buttonIdForCommand('menu')) && b.some(x => x.id === buttonIdForCommand('ping')) && b.some(x => x.id === buttonIdForCommand('alive'))],
    ['.alive', b => b.some(x => x.id === buttonIdForCommand('ping'))],
    ['.help calc', b => b.length >= 3],
    ['.uuid', b => b[0].type === 'cta_copy' && /[0-9a-f-]{36}/.test(b[0].code)],
    ['.link', null], // group-only in private chat: error reply still has buttons
  ];
  for (const [input, check] of cases) {
    const sock = mockSock();
    await handleCommand(makeCtx(input, { sock }));
    const withButtons = sock.sent.filter(s => buttonsOf(s.content).length);
    assert.ok(withButtons.length, `${input} reply has buttons`);
    for (const s of withButtons) assert.equal(s.content.contextInfo.forwardingScore, 999, input);
    if (check) assert.ok(check(buttonsOf(withButtons.at(-1).content)), `${input} relevant buttons`);
  }
  // Link reply gets Open + Copy CTA buttons
  const sock = mockSock();
  await handleCommand(makeCtx('.link', { sock, jid: GROUP }));
  const cta = buttonsOf(sock.sent.at(-1).content);
  assert.equal(cta[0].type, 'cta_url');
  assert.match(cta[0].url, /chat\.whatsapp\.com/);
  assert.equal(cta[1].type, 'cta_copy');
  // Sticker cannot carry buttons: sent ONCE as itself, no companion
  // buttons card under it (no plain + buttons duplicate pair).
  const sock2 = mockSock();
  const contextInfo = { stanzaId: 'img1', participant: OTHER, quotedMessage: { imageMessage: { mimetype: 'image/jpeg' } } };
  await handleCommand(makeCtx('.sticker', { sock: sock2, contextInfo }));
  assert.equal(sock2.sent.length, 1, 'sticker sent once only');
  assert.ok(sock2.sent[0].content.sticker);
  // Category menu: ONE interactive message, image header + buttons
  const sock3 = mockSock();
  await handleCommand(makeCtx('.menu group', { sock: sock3 }));
  assert.equal(sock3.sent.length, 1, 'category menu sent once only');
  const cat = sock3.sent.at(-1).content;
  assert.ok(cat.interactive.header.image?.length);
  assert.deepEqual(buttonsOf(cat).map(b => b.id),
    [buttonIdForCommand('menu'), buttonIdForCommand('ping'), buttonIdForCommand('alive')]);
  // Buttons ON: every reply is a single buttons message, never plain+buttons
  for (const input of ['.menu', '.ping', '.alive', '.calc 2+2', '.dice', '.help calc']) {
    const s = mockSock();
    await handleCommand(makeCtx(input, { sock: s }));
    assert.equal(s.sent.length, 1, `${input} sent once only`);
    assert.ok(s.sent[0].content.interactive || s.sent[0].content.list, `${input} is a buttons/list message`);
    assert.equal(s.sent[0].content.text, undefined, `${input} has no plain duplicate`);
  }
  // Buttons OFF: main menu is a single plain image + caption message
  const sock4 = mockSock();
  await handleCommand(makeCtx('.menu', { sock: sock4,
    settings: { prefix: '.', bot_name: 'XBOT', buttons_enabled: false } }));
  assert.equal(sock4.sent.length, 1, 'buttons OFF menu sent once only');
  assert.ok(sock4.sent[0].content.image?.length, 'buttons OFF menu keeps XBOT image');
  assert.match(sock4.sent[0].content.caption, /INFO BOT/);
  assert.equal(sock4.sent[0].content.list, undefined);
});

test('tapped button/list ids run their command; mode private/public owner only', async () => {
  const id = buttonIdForCommand('menu group');
  for (const message of [
    { templateButtonReplyMessage: { selectedId: id } },
    { buttonsResponseMessage: { selectedButtonId: id } },
    { listResponseMessage: { singleSelectReply: { selectedRowId: id } } },
    { interactiveResponseMessage: { nativeFlowResponseMessage: { paramsJson: JSON.stringify({ id }) } } },
    { viewOnceMessage: { message: { listResponseMessage: { singleSelectReply: { selectedRowId: id } } } } },
  ]) assert.equal(extractInteractiveCommand({ message }), '.menu group');

  const settings = { prefix: '.', bot_name: 'XBOT', owner_numbers: ['255700000002'] };
  const store = { async setSetting(k, v) { settings[k] = v; } };
  const sock = mockSock();
  await handleCommand(makeCtx('.mode private', { sock, settings, store }));
  assert.equal(settings.mode, 'private');
  // Non-owner blocked in private mode, owner still works
  const sock2 = mockSock();
  assert.equal(await handleCommand(makeCtx('.ping', { sock: sock2, sender: OTHER, settings,
    session: { number: '255700000009', status: 'connected' } })), false);
  assert.equal(sock2.sent.length, 0);
  await handleCommand(makeCtx('.mode public', { sock, settings, store }));
  assert.equal(settings.mode, 'public');
  // Non-owner cannot change mode
  const sock3 = mockSock();
  await handleCommand(makeCtx('.mode private', { sock: sock3, sender: OTHER, settings,
    session: { number: '255700000009', status: 'connected' } }));
  assert.match(lastText(sock3), /owner only/i);
  assert.equal(settings.mode, 'public');
});


test('Fun and Games are separate categories with correct counts, vertical menus', async () => {
  assert.ok(CATEGORIES.includes('Fun') && CATEGORIES.includes('Games'));
  assert.ok(!CATEGORIES.includes('Fun & Games'));
  const fun = COMMANDS.filter(c => c.category === 'Fun');
  const games = COMMANDS.filter(c => c.category === 'Games');
  assert.equal(fun.length, 47);
  assert.equal(games.length, 29);
  assert.equal(CATEGORIES.reduce((n, cat) => n + COMMANDS.filter(c => c.category === cat).length, 0), countCommands());
  for (const name of ['ttt', 'tictactoe', 'chess', 'snake', 'slots', 'trivia', 'hangman', 'games'])
    assert.ok(games.some(c => c.name === name || c.aliases.includes(name)), `${name} in Games`);
  for (const name of ['joke', 'truth', 'dare', 'ship', 'quote', 'horoscope'])
    assert.ok(fun.some(c => c.name === name), `${name} in Fun`);
  assert.ok(!fun.some(c => games.includes(c)), 'no overlap');
  const ctx = { settings: {}, prefix: '.' };
  const main = mainMenu(ctx);
  assert.match(main, /\.funmenu — .* Fun \(47\)/);
  assert.match(main, /\.gamesmenu — .* Games \(29\)/);
  assert.match(main, /\.funmenu/);
  assert.match(main, /\.gamesmenu/);
  for (const [cat, list] of [['Fun', fun], ['Games', games]]) {
    const menu = categoryMenu(ctx, cat);
    const lines = menu.split('\n').filter(l => l.includes('┃𖤍│➣ .'));
    assert.equal(lines.length, list.length, `${cat} one command per line`);
    for (const line of lines) assert.equal((line.match(/┃𖤍│➣ \./g) || []).length, 1, 'vertical, never horizontal');
  }
  const rows = menuListContent(ctx).list.sections[0].rows;
  assert.ok(rows.some(r => r.title.includes('Fun') && r.description === '47 commands'));
  assert.ok(rows.some(r => r.title.includes('Games') && r.description === '29 commands'));
  // .menu fun / .menu games / .funmenu / .gamesmenu all route correctly
  for (const [text, marker] of [['.menu fun', '.joke'], ['.menu games', '.chess'], ['.funmenu', '.joke'], ['.gamesmenu', '.chess']]) {
    const sock = mockSock();
    assert.equal(await handleCommand(makeCtx(text, { sock, settings: { prefix: '.', buttons_enabled: false } })), true);
    assert.ok(lastText(sock).includes(marker), `${text} shows ${marker}`);
  }
});
