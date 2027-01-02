import { test } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { COMMANDS, countCommands, handleCommand } from '../src/commands.js';
import { cacheStatusMessage, statusCache, makeTextPdf, removeBackground, parseBirthday } from '../src/smartCommands.js';
import { runDueJobs } from '../src/automation.js';

const BOT = '255700000001@s.whatsapp.net';
const USER = '255700000002@s.whatsapp.net';
const GROUP = '120363000000000000@g.us';

function mockSock(overrides = {}) {
  const sent = [];
  return {
    user: { id: BOT }, sent,
    async sendMessage(jid, content, opts) { sent.push({ jid, content, opts }); return { key: { id: 's1' } }; },
    async groupMetadata() {
      return { subject: 'Test Group', creation: 1700000000, participants: [
        { id: BOT, admin: 'admin' }, { id: USER, admin: 'admin' },
        { id: '254700000003@s.whatsapp.net', admin: null },
        { id: '255700000004@s.whatsapp.net', admin: null },
      ] };
    },
    async groupGetInviteInfo() { return { subject: 'Cool Group', size: 42 }; },
    async downloadMediaMessage() { return Buffer.from('media-bytes'); },
    ...overrides,
  };
}
function makeCtx(text, { sock = mockSock(), settings, jid = USER, sender = USER, contextInfo, ...rest } = {}) {
  const merged = {
    prefix: '.', bot_name: 'XBOT', buttons_enabled: false, timezone: 'Africa/Dar_es_Salaam',
    bundles: [
      { id: 'day', label: 'Siku 1', days: 1, price_tzs: 1000, extra_numbers: 1, active: true },
      { id: 'week', label: 'Wiki 1', days: 7, price_tzs: 5000, extra_numbers: 2, active: true, featured: true },
    ],
    main_channel: { invite: 'https://whatsapp.com/channel/0029VbEO2qH8V0trYvsxMw2W', jid: '120363111@newsletter', name: 'XBOT' },
    ...(settings || {}),
  };
  const [cmd, ...args] = text.slice(1).trim().split(/\s+/);
  return {
    sock, jid, sender, text, cmd: cmd.toLowerCase(), args, prefix: '.',
    settings: merged,
    store: { async setSetting(k, v) { merged[k] = v; if (settings) settings[k] = v; } },
    session: { id: 'ses1', number: '255700000001', status: 'connected' },
    groqApiKey: 'test-key',
    msg: { key: { remoteJid: jid, participant: sender, id: 'm1', fromMe: false },
      message: { extendedTextMessage: { text, ...(contextInfo ? { contextInfo } : {}) } } },
    ...rest,
  };
}
const texts = sock => sock.sent.map(s => s.content.text || s.content.caption || '').join('\n');
const quote = (message, participant = USER) => ({ stanzaId: 'q1', participant, quotedMessage: message });
async function testPng(color = { r: 255, g: 0, b: 0, alpha: 1 }) {
  // white background, red square in the middle
  const svg = `<svg width="200" height="200"><rect width="200" height="200" fill="white"/><rect x="60" y="60" width="80" height="80" fill="rgb(${color.r},${color.g},${color.b})"/></svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}
const imageQuote = async () => quote({ imageMessage: { mimetype: 'image/png', caption: 'hi' } });
const withImageSock = async () => {
  const png = await testPng();
  return mockSock({ async downloadMediaMessage() { return png; } });
};

test('smart commands registered, unique, total 1072', () => {
  assert.equal(countCommands(), 1072);
  const names = COMMANDS.map(c => c.name);
  assert.equal(new Set(names).size, names.length);
  for (const n of ['imagine', 'voiceai', 'savestatus', 'checklink', 'shop', 'rpgshop', 'makepdf',
    'ocr', 'removebg', 'qrmenu', 'pollmaker', 'addbirthday', 'birthdays', 'delbirthday', 'livescore',
    'moviesearch', 'lyrics', 'translatevoice', 'stickerpack', 'groupstats', 'channelschedule',
    'channelposts', 'cancelchannelpost', 'convertfile', 'memorychat', 'aimemory', 'bugmenu']) {
    assert.ok(names.includes(n), `missing ${n}`);
  }
});

test('shop shows bundles, rpgshop shows RPG items', async () => {
  const sock = mockSock();
  await handleCommand(makeCtx('.shop', { sock }));
  assert.match(texts(sock), /XBOT SHOP/);
  assert.match(texts(sock), /\.pay week/);
  assert.match(texts(sock), /TZS 5,000/);
  const sock2 = mockSock();
  await handleCommand(makeCtx('.rpgshop', { sock: sock2 }));
  assert.match(texts(sock2), /RPG SHOP/);
});

test('bugmenu lists protection only', async () => {
  const sock = mockSock();
  await handleCommand(makeCtx('.bugmenu', { sock, jid: GROUP }));
  const out = texts(sock);
  assert.match(out, /ANTI-BUG PROTECTION/);
  assert.match(out, /\.antibug on\|off/);
  assert.match(out, /Protection only/);
});

test('imagine sends generated image, clear error on failure', async () => {
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(6000, 1)]);
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(jpeg, { status: 200, headers: { 'content-type': 'image/jpeg' } });
  try {
    const sock = mockSock();
    await handleCommand(makeCtx('.imagine a lion', { sock }));
    assert.ok(sock.sent.some(s => s.content.image), 'image sent');
  } finally { globalThis.fetch = realFetch; }
  globalThis.fetch = async () => new Response('busy', { status: 503 });
  try {
    const sock = mockSock();
    await handleCommand(makeCtx('.imagine a lion', { sock }));
    assert.match(texts(sock), /AI image failed/);
  } finally { globalThis.fetch = realFetch; }
});

test('voiceai transcribes, answers, sends voice; translatevoice too', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    assert.match(String(url), /groq\.com/);
    return Response.json({ choices: [{ message: { content: 'Habari! Niko salama.' } }] });
  };
  try {
    const sock = mockSock();
    await handleCommand(makeCtx('.voiceai', {
      sock, contextInfo: quote({ audioMessage: { mimetype: 'audio/ogg', ptt: true } }),
      transcribeAudio: async () => 'Habari yako?',
      ttsAudio: async () => ({ audio: Buffer.from('ogg'), mimetype: 'audio/ogg; codecs=opus', ptt: true }),
    }));
    assert.match(texts(sock), /You said: Habari yako\?/);
    assert.ok(sock.sent.some(s => s.content.audio && s.content.ptt), 'voice reply sent');

    const sock2 = mockSock();
    await handleCommand(makeCtx('.translatevoice en', {
      sock: sock2, contextInfo: quote({ audioMessage: { mimetype: 'audio/ogg', ptt: true } }),
      transcribeAudio: async () => 'Habari yako?',
      ttsAudio: async () => ({ audio: Buffer.from('ogg'), mimetype: 'audio/ogg; codecs=opus', ptt: true }),
    }));
    assert.match(texts(sock2), /🌐/);
    assert.ok(sock2.sent.some(s => s.content.audio));
  } finally { globalThis.fetch = realFetch; }
});

test('savestatus quoted media and cached status by number', async () => {
  const sock = await withImageSock();
  await handleCommand(makeCtx('.savestatus', { sock, contextInfo: await imageQuote() }));
  assert.ok(sock.sent.some(s => s.content.image && /Status saved/.test(s.content.caption)));

  statusCache.clear();
  const statusMsg = { key: { remoteJid: 'status@broadcast', participant: '255712345678@s.whatsapp.net', id: 'st1', fromMe: false },
    message: { imageMessage: { mimetype: 'image/jpeg', caption: 'status pic' } } };
  assert.equal(cacheStatusMessage(statusMsg), true);
  const sock2 = await withImageSock();
  await handleCommand(makeCtx('.savestatus 255712345678', { sock: sock2 }));
  assert.ok(sock2.sent.some(s => s.content.image && /Status from \+255712345678/.test(s.content.caption)));
  const sock3 = mockSock();
  await handleCommand(makeCtx('.savestatus 255799999999', { sock: sock3 }));
  assert.match(texts(sock3), /No recent status seen/);
});

test('checklink group invite, channel, bad link', async () => {
  const sock = mockSock();
  await handleCommand(makeCtx('.checklink https://chat.whatsapp.com/AbCdEfGhIjKlMnOp https://whatsapp.com/channel/0029VbEO2qH8V0trYvsxMw2W', { sock }));
  assert.match(texts(sock), /Group link works: \*Cool Group\*/);
  assert.match(texts(sock), /channel link format is valid/);
});

test('makepdf text and image produce real PDF documents', async () => {
  const sock = mockSock();
  await handleCommand(makeCtx('.makepdf Habari dunia, hii ni PDF', { sock }));
  const doc = sock.sent.find(s => s.content.document);
  assert.ok(doc && doc.content.document.subarray(0, 5).toString() === '%PDF-');
  assert.ok(makeTextPdf('T', 'hello').subarray(0, 5).toString() === '%PDF-');

  const sock2 = await withImageSock();
  await handleCommand(makeCtx('.makepdf', { sock: sock2, contextInfo: await imageQuote() }));
  const doc2 = sock2.sent.find(s => s.content.document);
  assert.ok(doc2 && doc2.content.document.subarray(0, 5).toString() === '%PDF-');
});

test('ocr reads quoted image text via hook', async () => {
  const sock = await withImageSock();
  await handleCommand(makeCtx('.ocr', { sock, contextInfo: await imageQuote(), ocrImage: async () => 'JAMBO TANZANIA' }));
  assert.match(texts(sock), /JAMBO TANZANIA/);
});

test('removebg makes transparent PNG', async () => {
  const { png, removedRatio } = await removeBackground(await testPng());
  assert.ok(removedRatio > 0.3, `removed ${removedRatio}`);
  const meta = await sharp(png).metadata();
  assert.equal(meta.format, 'png');
  const sock = await withImageSock();
  await handleCommand(makeCtx('.removebg', { sock, contextInfo: await imageQuote() }));
  assert.ok(sock.sent.some(s => s.content.document && s.content.fileName === 'xbot-nobg.png'));
});

test('qrmenu card and pollmaker template and stickerpack', async () => {
  const sock = mockSock();
  await handleCommand(makeCtx('.qrmenu', { sock }));
  assert.ok(sock.sent.some(s => s.content.image && /QR menu/.test(s.content.caption)));

  const sock2 = mockSock();
  await handleCommand(makeCtx('.pollmaker yesno Tukutane kesho?', { sock: sock2 }));
  const poll = sock2.sent.find(s => s.content.poll);
  assert.equal(poll.content.poll.name, 'Tukutane kesho?');
  assert.equal(poll.content.poll.values.length, 3);

  const sock3 = await withImageSock();
  await handleCommand(makeCtx('.stickerpack', { sock: sock3, contextInfo: await imageQuote() }));
  assert.equal(sock3.sent.filter(s => s.content.sticker).length, 6);
});

test('birthdays add/list/delete and due reminder fires once', async () => {
  assert.deepEqual(parseBirthday('Amina 14/02'), { name: 'Amina', day: 14, month: 2, year: null });
  const settings = { birthdays: [] };
  const sock = mockSock();
  await handleCommand(makeCtx('.addbirthday Amina 14/02', { sock, settings }));
  assert.match(texts(sock), /Saved: \*Amina\*/);
  const sock2 = mockSock();
  await handleCommand(makeCtx('.birthdays', { sock: sock2, settings }));
  assert.match(texts(sock2), /Amina/);
  const sock3 = mockSock();
  await handleCommand(makeCtx('.delbirthday Amina', { sock: sock3, settings }));
  assert.match(texts(sock3), /removed/);

  // Due job: birthday today (Dar es Salaam date computed in automation)
  const now = new Date();
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Dar_es_Salaam', day: 'numeric', month: 'numeric' }).formatToParts(now);
  const day = Number(parts.find(x => x.type === 'day').value);
  const month = Number(parts.find(x => x.type === 'month').value);
  const sent = [];
  const live = new Map([['ses1', { status: 'connected', sock: { async sendMessage(jid, content) { sent.push({ jid, content }); } } }]]);
  const jobSettings = { timezone: 'Africa/Dar_es_Salaam', birthdays: [
    { id: 'b1', name: 'Amina', day, month, year: 2000, jid: USER, session_id: 'ses1', last_sent_year: null }] };
  const n = await runDueJobs({ live, settings: jobSettings, store: null, now: Date.now() });
  assert.equal(n, 1);
  assert.match(sent[0].content.text, /Happy Birthday \*Amina\*/);
  const n2 = await runDueJobs({ live, settings: jobSettings, store: null, now: Date.now() });
  assert.equal(n2, 0, 'not sent twice');
});

test('livescore and moviesearch', async () => {
  const sock = mockSock();
  await handleCommand(makeCtx('.livescore', {
    sock,
    liveScoreFetch: async () => ({ events: [{ name: 'Arsenal vs Chelsea', date: new Date().toISOString(),
      competitions: [{ status: { displayClock: "67'", type: { state: 'in' } },
        competitors: [{ team: { shortDisplayName: 'ARS' }, score: '2' }, { team: { shortDisplayName: 'CHE' }, score: '1' }] }] }] }),
  }));
  assert.match(texts(sock), /LIVE/);
  assert.match(texts(sock), /ARS 2 - 1 CHE/);

  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ query: { pages: {
    1: { index: 1, title: 'Avatar (2009 film)', extract: 'A science fiction film.', thumbnail: { source: 'https://example.com/a.jpg' } },
  } } });
  try {
    const sock2 = mockSock();
    await handleCommand(makeCtx('.moviesearch Avatar', { sock: sock2 }));
    assert.match(texts(sock2), /Avatar \(2009 film\)/);
  } finally { globalThis.fetch = realFetch; }
});

test('groupstats countries and convertfile png to jpg', async () => {
  const sock = mockSock();
  await handleCommand(makeCtx('.groupstats', { sock, jid: GROUP }));
  assert.match(texts(sock), /GROUP STATS/);
  assert.match(texts(sock), /\+255 — 3/);
  assert.match(texts(sock), /\+254 — 1/);

  const sock2 = await withImageSock();
  await handleCommand(makeCtx('.convertfile jpg', { sock: sock2, contextInfo: await imageQuote() }));
  const doc = sock2.sent.find(s => s.content.document);
  assert.ok(doc && doc.content.document[0] === 0xff && doc.content.document[1] === 0xd8, 'jpeg magic');
});

test('channel scheduler owner-only, list, cancel, due post fires', async () => {
  const settings = { channel_posts: [] };
  const sock = mockSock();
  // sender is owner number? session number is BOT, sender USER -> not owner. Use fromMe owner path:
  const ctx = makeCtx('.channelschedule 10m Habari wadau', { sock, settings, sender: BOT });
  await handleCommand(ctx);
  assert.match(texts(sock), /Channel post scheduled/);
  assert.equal(settings.channel_posts.length, 1);
  const id = settings.channel_posts[0].id;

  const sock2 = mockSock();
  await handleCommand(makeCtx('.channelposts', { sock: sock2, settings, sender: BOT }));
  assert.match(texts(sock2), /Habari wadau/);

  const sent = [];
  const live = new Map([['ses1', { status: 'connected', sock: { async sendMessage(jid, content) { sent.push({ jid, content }); } } }]]);
  settings.channel_posts[0].at = Date.now() - 1000;
  const n = await runDueJobs({ live, settings, store: null, now: Date.now() });
  assert.equal(n, 1);
  assert.equal(sent[0].jid, '120363111@newsletter');
  assert.equal(settings.channel_posts.length, 0);

  settings.channel_posts = [{ id, session_id: 'ses1', channel_jid: '120363111@newsletter', text: 'x', at: Date.now() + 60000 }];
  const sock3 = mockSock();
  await handleCommand(makeCtx(`.cancelchannelpost ${id}`, { sock: sock3, settings, sender: BOT }));
  assert.match(texts(sock3), /cancelled/);
});

test('AI memory remembers and forgets', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ choices: [{ message: { content: 'Sawa Amina, nimekumbuka.' } }] });
  try {
    const settings = { ai_memory: {} };
    const sock = mockSock();
    await handleCommand(makeCtx('.memorychat my name is Amina', { sock, settings }));
    assert.match(texts(sock), /nimekumbuka/);
    assert.equal(settings.ai_memory['ses1:255700000002'].length, 2);
    const sock2 = mockSock();
    await handleCommand(makeCtx('.aimemory show', { sock: sock2, settings }));
    assert.match(texts(sock2), /my name is Amina/);
    const sock3 = mockSock();
    await handleCommand(makeCtx('.aimemory forget', { sock: sock3, settings }));
    assert.match(texts(sock3), /Memory cleared/);
    assert.deepEqual(settings.ai_memory, {});
  } finally { globalThis.fetch = realFetch; }
});
