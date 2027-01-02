import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COMMANDS, CATEGORIES, countCommands, handleCommand, categoryMenu, mainMenu, nsfwConfirmed, nsfwSearchBlocked } from '../src/commands.js';

const BOT = '255700000001@s.whatsapp.net';
const USER = '255700000002@s.whatsapp.net';
const OTHER = '255700000003@s.whatsapp.net';
const GROUP = '120363000000000000@g.us';
let PNG = null;
async function testPng() {
  if (!PNG) {
    const sharp = (await import('sharp')).default;
    PNG = await sharp({ create: { width: 64, height: 64, channels: 4, background: '#884466' } }).png().toBuffer();
  }
  return PNG;
}

function mockSock() {
  const sent = [];
  return {
    user: { id: BOT }, sent,
    async sendMessage(jid, content) { sent.push({ jid, content }); return { key: { id: 's1' } }; },
    async groupMetadata() { return { subject: 'G', participants: [{ id: BOT, admin: 'admin' }, { id: USER, admin: null }] }; },
  };
}
function ctx(text, settings = {}, { jid = USER, sender = USER, sessionId = 'ses_a' } = {}) {
  const [cmd, ...args] = text.slice(1).trim().split(/\s+/);
  return {
    sock: mockSock(), jid, sender, text, cmd: cmd.toLowerCase(), args, prefix: '.', settings,
    session: { id: sessionId, number: '255700000001', status: 'connected' },
    store: { async setSetting(k, v) { settings[k] = v; } },
    msg: { key: { remoteJid: jid, participant: sender, id: 'm1', fromMe: false },
      message: { extendedTextMessage: { text } } },
  };
}
const confirmedSettings = () => ({ session_settings: { ses_a: { nsfw_confirmed_users: { '255700000002': true } } } });
const texts = c => c.sock.sent.map(s => s.content.text || s.content.caption || '').join('\n');
const lastText = c => [...c.sock.sent].reverse().map(s => s.content.text || s.content.caption || '').find(Boolean) || '';

// Mock fetch: records calls, routes waifu.pics / Pornhub / image downloads.
function mockFetch(handler) {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    calls.push({ url: String(url), opts });
    return handler(String(url), opts);
  };
  return { calls, restore: () => { globalThis.fetch = original; } };
}
const jsonRes = data => ({ ok: true, status: 200, headers: { get: () => 'application/json' }, async json() { return data; } });
const imgRes = () => ({ ok: true, status: 200, headers: { get: () => 'image/png' },
  async arrayBuffer() { const png = await testPng(); return png.buffer.slice(png.byteOffset, png.byteOffset + png.byteLength); } });
function adultApi(url) {
  if (url.startsWith('https://api.waifu.pics/many/nsfw/')) {
    return jsonRes({ files: [1, 2, 3, 4, 5].map(i => `https://i.waifu.pics/pack${i}.png`) });
  }
  if (url.startsWith('https://api.waifu.pics/nsfw/')) return jsonRes({ url: 'https://i.waifu.pics/one.png' });
  if (url.startsWith('https://i.waifu.pics/')) return imgRes();
  if (url.startsWith('https://www.pornhub.com/webmasters/search')) {
    return jsonRes({ videos: [
      { title: 'Adult hentai episode', url: 'https://www.pornhub.com/view_video.php?viewkey=aaa111', duration: '12:34', tags: ['hentai'], categories: ['Hentai'] },
      { title: 'Teen hentai', url: 'https://www.pornhub.com/view_video.php?viewkey=bbb222', duration: '1:00', tags: [], categories: [] },
      { title: 'Offsite video', url: 'https://example.com/view_video.php?viewkey=ccc333', duration: '2:00', tags: [], categories: [] },
      { title: 'Second adult video', url: 'https://www.pornhub.com/view_video.php?viewkey=ddd444', duration: '3:45', tags: [], categories: [] },
    ] });
  }
  throw new Error(`unexpected fetch ${url}`);
}

test('NSFW 18+ category registered, total 1072, exact menu row', () => {
  assert.equal(countCommands(), 1072);
  assert.ok(CATEGORIES.includes('NSFW 18+'));
  const nsfw = COMMANDS.filter(c => c.category === 'NSFW 18+');
  assert.deepEqual(nsfw.map(c => c.name),
    ['nsfw', 'nsfwwaifu', 'nsfwneko', 'nsfwtrap', 'nsfwblowjob', 'nsfwvideo', 'nsfwsticker', 'nsfwpack']);
  assert.ok(COMMANDS.some(c => c.name === 'nsfwmenu' && c.category === 'General'));
  assert.ok(nsfw.find(c => c.name === 'nsfwvideo').aliases.includes('nsfwvideos'));
  assert.ok(nsfw.find(c => c.name === 'nsfwpack').aliases.includes('nsfwstickerpack'));
  assert.ok(mainMenu(ctx('.menu')).split('\n').includes('> ┃𖤍│➣ *.nsfwmenu* (8)'));
});

test('default OFF: menu and commands gated until 18+ confirm, no fetch', async () => {
  const { calls, restore } = mockFetch(adultApi);
  try {
    for (const text of ['.nsfwmenu', '.nsfw', '.menu nsfw', '.help nsfw', '.help nsfwwaifu',
      '.nsfwwaifu', '.nsfwneko', '.nsfwtrap', '.nsfwblowjob', '.nsfwvideo', '.nsfwsticker', '.nsfwpack']) {
      const c = ctx(text, {});
      await handleCommand(c);
      assert.match(lastText(c), /18\+ ONLY/, text);
      assert.match(lastText(c), /\.nsfw on {2}= {2}I am 18\+/, text);
      assert.ok(!texts(c).includes('.nsfwpack'), `${text} must not list commands`);
      assert.ok(!c.sock.sent.some(s => s.content.image || s.content.sticker), `${text} sends no media`);
    }
    const all = ctx('.allmenu', {});
    await handleCommand(all);
    assert.ok(!texts(all).includes('.nsfwwaifu'), 'allmenu hides NSFW commands before confirm');
    assert.equal(calls.length, 0, 'gate runs before any API fetch');
    assert.equal(nsfwConfirmed(ctx('.nsfw', {})), false);
  } finally { restore(); }
});

test('never in groups: DM only even when confirmed, .nsfw on does not store', async () => {
  const { calls, restore } = mockFetch(adultApi);
  try {
    for (const text of ['.nsfwmenu', '.nsfw', '.nsfwwaifu', '.nsfwvideo', '.nsfwsticker', '.nsfwpack']) {
      const c = ctx(text, confirmedSettings(), { jid: GROUP, sender: USER });
      await handleCommand(c);
      assert.match(lastText(c), /DM ONLY/, text);
      assert.ok(!c.sock.sent.some(s => s.content.image || s.content.sticker), text);
    }
    const settings = {};
    const on = ctx('.nsfw on', settings, { jid: GROUP, sender: USER });
    await handleCommand(on);
    assert.match(lastText(on), /DM ONLY/);
    assert.equal(settings.session_settings, undefined, 'group confirm stores nothing');
    assert.equal(calls.length, 0);
  } finally { restore(); }
});

test('.nsfw on/off stored per session+user in Supabase settings', async () => {
  const settings = {};
  const on = ctx('.nsfw on', settings);
  await handleCommand(on);
  assert.equal(settings.session_settings.ses_a.nsfw_confirmed_users['255700000002'], true);
  assert.match(lastText(on), /18\+ confirmed/);
  assert.ok(lastText(on).includes('.nsfwpack'), 'menu shown after confirm');
  // Same session, different user: still gated. Same user, other session: gated.
  const other = ctx('.nsfwmenu', settings, { jid: OTHER, sender: OTHER });
  await handleCommand(other);
  assert.match(lastText(other), /18\+ ONLY/);
  const otherSession = ctx('.nsfwmenu', settings, { sessionId: 'ses_b' });
  await handleCommand(otherSession);
  assert.match(lastText(otherSession), /18\+ ONLY/);
  // Confirmed user sees the exact-style menu via .nsfw and .nsfwmenu.
  for (const text of ['.nsfw', '.nsfwmenu', '.menu nsfw']) {
    const c = ctx(text, settings);
    await handleCommand(c);
    const lines = lastText(c).split('\n');
    assert.equal(lines[0], '> ╭┈〔 *🔞 𝙽𝚂𝙵𝚆 18+* 〕', text);
    assert.ok(lines.includes('> ┃𖤍│➣ .nsfwwaifu'), text);
    assert.ok(lines.includes('> ┃𖤍│➣ .nsfwvideo'), text);
    assert.ok(lines.includes('> ┃𖤍│➣ .nsfwpack'), text);
    assert.ok(lines.includes('> ┃𖤍│➣ *𝙷𝙴𝙻𝙿:* .help <command>'), text);
    assert.ok(lines.includes('> ┃𖤍│➣ *𝙱𝙰𝙲𝙺:* .menu'), text);
  }
  const menu = categoryMenu(ctx('.nsfwmenu', settings), 'NSFW 18+');
  assert.equal(menu.split('\n').filter(l => l.includes('┃𖤍│➣ .nsfw')).length, 8, 'one command per line');
  const off = ctx('.nsfw off', settings);
  await handleCommand(off);
  assert.match(lastText(off), /NSFW is OFF/);
  assert.equal(settings.session_settings.ses_a.nsfw_confirmed_users['255700000002'], undefined);
  const gated = ctx('.nsfwmenu', settings);
  await handleCommand(gated);
  assert.match(lastText(gated), /18\+ ONLY/);
});

test('pics: four waifu.pics NSFW endpoints, image only, clean API error', async () => {
  const { calls, restore } = mockFetch(adultApi);
  try {
    for (const type of ['waifu', 'neko', 'trap', 'blowjob']) {
      const c = ctx(`.nsfw${type}`, confirmedSettings());
      await handleCommand(c);
      assert.equal(c.sock.sent.length, 1);
      assert.deepEqual(c.sock.sent[0].content.image, { url: 'https://i.waifu.pics/one.png' });
      assert.match(c.sock.sent[0].content.caption, /18\+/);
    }
    assert.deepEqual(calls.map(x => x.url), ['waifu', 'neko', 'trap', 'blowjob']
      .map(t => `https://api.waifu.pics/nsfw/${t}`));
  } finally { restore(); }
  const down = mockFetch(() => { throw new Error('down'); });
  try {
    const c = ctx('.nsfwwaifu', confirmedSettings());
    await handleCommand(c);
    assert.match(lastText(c), /Could not fetch NSFW waifu image right now\. Try again later\./);
    assert.ok(!c.sock.sent.some(s => s.content.image));
  } finally { down.restore(); }
});

test('video: legal tube links only, blocked search/results filtered, curated fallback', async () => {
  assert.equal(nsfwSearchBlocked('teen'), true);
  assert.equal(nsfwSearchBlocked('hentai'), false);
  const { calls, restore } = mockFetch(adultApi);
  try {
    const c = ctx('.nsfwvideo hentai', confirmedSettings());
    await handleCommand(c);
    const out = lastText(c);
    assert.ok(out.includes('https://www.pornhub.com/view_video.php?viewkey=aaa111'));
    assert.ok(out.includes('https://www.pornhub.com/view_video.php?viewkey=ddd444'));
    assert.ok(!out.includes('bbb222'), 'blocked result filtered');
    assert.ok(!out.includes('example.com'), 'offsite result filtered');
    assert.ok(!c.sock.sent.some(s => s.content.image || s.content.video), 'links only, no media');
    assert.match(calls[0].url, /^https:\/\/www\.pornhub\.com\/webmasters\/search\?search=hentai&/);
    const before = calls.length;
    const blocked = ctx('.nsfwvideo teen', confirmedSettings());
    await handleCommand(blocked);
    assert.match(lastText(blocked), /not allowed/);
    assert.equal(calls.length, before, 'blocked search never reaches the API');
  } finally { restore(); }
  const down = mockFetch(() => { throw new Error('down'); });
  try {
    const c = ctx('.nsfwvideo hentai', confirmedSettings());
    await handleCommand(c);
    assert.ok(lastText(c).includes('https://www.pornhub.com/video/search?search=hentai'));
    assert.ok(lastText(c).includes('https://www.xvideos.com/?k=hentai'));
  } finally { down.restore(); }
});

test('sticker + pack: image converted to WebP sticker, pack sends 5', async () => {
  const { calls, restore } = mockFetch(adultApi);
  try {
    const one = ctx('.nsfwsticker neko', confirmedSettings());
    await handleCommand(one);
    assert.equal(one.sock.sent.length, 1);
    const sticker = one.sock.sent[0].content.sticker;
    assert.ok(Buffer.isBuffer(sticker) && sticker.subarray(0, 4).toString() === 'RIFF'
      && sticker.subarray(8, 12).toString() === 'WEBP', 'converted to WebP sticker');
    assert.ok(calls.some(x => x.url === 'https://api.waifu.pics/nsfw/neko'));

    const bad = ctx('.nsfwsticker bogus', confirmedSettings());
    await handleCommand(bad);
    assert.match(lastText(bad), /Usage: \.nsfwsticker \[waifu\|neko\|trap\|blowjob\]/);

    for (const text of ['.nsfwpack waifu', '.nsfwstickerpack trap']) {
      const pack = ctx(text, confirmedSettings());
      await handleCommand(pack);
      assert.match(pack.sock.sent[0].content.text, /NSFW sticker pack \(5 stickers\)/);
      const stickers = pack.sock.sent.filter(s => s.content.sticker);
      assert.equal(stickers.length, 5, text);
      for (const s of stickers) assert.ok(Buffer.isBuffer(s.content.sticker));
    }
    assert.ok(calls.some(x => x.url === 'https://api.waifu.pics/many/nsfw/waifu' && x.opts.method === 'POST'));
    assert.ok(calls.some(x => x.url === 'https://api.waifu.pics/many/nsfw/trap'));
  } finally { restore(); }
});
