import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  unwrapMessage, findMedia, contextInfoOf, quotedOfMessage,
  messageText, pickReplyMedia, mediaMatches,
} from '../src/messageEngine.js';
import { handleCommand, runSelfTests, countCommands } from '../src/commands.js';
import { cacheForAntidelete, handleAntidelete } from '../src/antidelete.js';
import { cacheStatusMessage, statusCache } from '../src/smartCommands.js';

const USER = '255700000002@s.whatsapp.net';
const img = { imageMessage: { mimetype: 'image/jpeg', url: 'https://x', mediaKey: 'k', fileLength: 10 } };
const quoteMsg = (quotedMessage, wrap) => {
  const inner = { extendedTextMessage: { text: '.stickerpack',
    contextInfo: { stanzaId: 'q1', participant: USER, quotedMessage } } };
  return wrap ? { [wrap]: { message: inner } } : inner;
};

test('unwrap: every wrapper, nested', () => {
  for (const w of ['ephemeralMessage', 'viewOnceMessage', 'viewOnceMessageV2',
    'viewOnceMessageV2Extension', 'documentWithCaptionMessage', 'editedMessage',
    'associatedChildMessage', 'groupStatusMessage', 'groupStatusMessageV2',
    'pollCreationOptionImageMessage', 'audioStickerMessage']) {
    assert.deepEqual(unwrapMessage({ [w]: { message: img } }), img, w);
  }
  const nested = { ephemeralMessage: { message: { viewOnceMessageV2: { message:
    { documentWithCaptionMessage: { message: img } } } } } };
  assert.deepEqual(unwrapMessage(nested), img);
  assert.equal(findMedia(nested).type, 'imageMessage');
  assert.equal(findMedia(nested).viewOnce, true);
});

test('quoted media: all reply shapes', () => {
  // plain + ephemeral command message
  assert.equal(pickReplyMedia(quoteMsg(img), ['imageMessage']).media.type, 'imageMessage');
  assert.equal(pickReplyMedia(quoteMsg(img, 'ephemeralMessage'), ['imageMessage']).media.type, 'imageMessage');
  // quoted wrappers
  assert.equal(pickReplyMedia(quoteMsg({ viewOnceMessageV2: { message: img } }), ['imageMessage']).media.viewOnce, true);
  assert.equal(pickReplyMedia(quoteMsg({ ephemeralMessage: { message: img } }), ['imageMessage']).media.type, 'imageMessage');
  assert.equal(pickReplyMedia(quoteMsg({ groupStatusMessageV2: { message:
    { videoMessage: { mimetype: 'video/mp4' } } } }), ['videoMessage']).media.type, 'videoMessage');
  // document-with-caption + photo-as-document counts as image
  const doc = { documentWithCaptionMessage: { message:
    { documentMessage: { mimetype: 'image/png', caption: 'hi' } } } };
  assert.equal(pickReplyMedia(quoteMsg(doc), ['imageMessage']).media.type, 'documentMessage');
  assert.equal(mediaMatches({ type: 'documentMessage', data: { mimetype: 'audio/mpeg' } }, ['audioMessage']), true);
  assert.equal(mediaMatches({ type: 'documentMessage', data: { mimetype: 'application/pdf' } }, ['imageMessage']), false);
  // voice / audio / sticker / document
  assert.equal(pickReplyMedia(quoteMsg({ audioMessage: { ptt: true } }), ['audioMessage']).media.type, 'audioMessage');
  assert.equal(pickReplyMedia(quoteMsg({ stickerMessage: {} }), ['stickerMessage']).media.type, 'stickerMessage');
  assert.equal(pickReplyMedia(quoteMsg({ documentMessage: { mimetype: 'application/pdf' } }), null).media.type, 'documentMessage');
  // interactive header media
  assert.equal(findMedia({ interactiveMessage: { header: img, body: { text: 'x' } } }).type, 'imageMessage');
  // mismatch reported, not silently used
  assert.equal(pickReplyMedia(quoteMsg({ audioMessage: {} }), ['imageMessage']).mismatch, true);
  assert.equal(pickReplyMedia({ conversation: '.stickerpack' }, ['imageMessage']), null);
});

test('contextInfo on any content type; quoted context not confused', () => {
  for (const type of ['locationMessage', 'contactMessage', 'pollCreationMessage',
    'buttonsResponseMessage', 'listResponseMessage', 'groupInviteMessage',
    'productMessage', 'orderMessage', 'eventMessage']) {
    const m = { [type]: { contextInfo: { stanzaId: 'q9', participant: USER, quotedMessage: img } } };
    assert.equal(quotedOfMessage(m).id, 'q9', type);
    assert.equal(findMedia(quotedOfMessage(m).message).type, 'imageMessage', type);
  }
  // contextInfo inside the quoted message must not win over the outer quote
  const outer = quoteMsg({ extendedTextMessage: { text: 'old',
    contextInfo: { stanzaId: 'inner', quotedMessage: { conversation: 'x' } } } });
  assert.equal(contextInfoOf(outer).stanzaId, 'q1');
  // mentions found even without a quote
  assert.deepEqual(contextInfoOf({ extendedTextMessage: { text: 'hi',
    contextInfo: { mentionedJid: [USER] } } }).mentionedJid, [USER]);
});

test('command text: captions and wrappers', () => {
  assert.equal(messageText({ conversation: '.menu' }), '.menu');
  assert.equal(messageText({ imageMessage: { caption: '.stickerpack' } }), '.stickerpack');
  assert.equal(messageText({ videoMessage: { caption: '.toaudio' } }), '.toaudio');
  assert.equal(messageText({ documentWithCaptionMessage: { message:
    { documentMessage: { caption: '.convertfile jpg' } } } }), '.convertfile jpg');
  assert.equal(messageText({ ephemeralMessage: { message:
    { extendedTextMessage: { text: '.ping' } } } }), '.ping');
  assert.equal(messageText({ ephemeralMessage: { message:
    { imageMessage: { caption: '.ocr' } } } }), '.ocr');
  // direct media + caption command picks the attached media
  const direct = { imageMessage: { caption: '.stickerpack', mimetype: 'image/jpeg' } };
  assert.equal(pickReplyMedia(direct, ['imageMessage']).media.type, 'imageMessage');
  assert.equal(pickReplyMedia(direct, ['imageMessage']).quoted, null);
});

function mockSock(download) {
  const sent = [];
  return { user: { id: '255700000001:5@s.whatsapp.net' }, sent,
    downloadMediaMessage: download,
    async sendMessage(jid, content) { sent.push({ jid, content }); return {}; } };
}
const ctxFor = (sock, message, cmd = 'stickerpack') => ({
  sock, jid: USER, sender: USER, text: `.${cmd}`, cmd, args: [], prefix: '.',
  settings: { prefix: '.', buttons_enabled: false }, session: { number: '255700000001' },
  msg: { key: { remoteJid: USER, id: 'c1' }, message },
});

test('.stickerpack works: quoted, ephemeral-quoted, caption-direct', async () => {
  const sharp = (await import('sharp')).default;
  const png = await sharp({ create: { width: 8, height: 8, channels: 4,
    background: { r: 255, g: 0, b: 0, alpha: 1 } } }).png().toBuffer();
  for (const message of [quoteMsg(img), quoteMsg(img, 'ephemeralMessage'),
    { imageMessage: { caption: '.stickerpack', mimetype: 'image/png' } },
    { ephemeralMessage: { message: { imageMessage: { caption: '.stickerpack', mimetype: 'image/png' } } } }]) {
    const sock = mockSock(async () => png);
    await handleCommand(ctxFor(sock, message));
    const stickers = sock.sent.filter(s => s.content.sticker);
    assert.equal(stickers.length, 6, JSON.stringify(Object.keys(message)));
    assert.ok(!sock.sent.some(s => String(s.content.text || '').includes('Quote an image')));
  }
});

test('.testall reports pass/fail, no destructive action', async () => {
  const { passed, total } = runSelfTests();
  assert.equal(passed, total);
  const sock = mockSock(async () => Buffer.from('x'));
  await handleCommand(ctxFor(sock, { conversation: '.testall' }, 'testall'));
  const text = sock.sent.map(s => s.content.text || s.content.interactive?.body || '').join('\n');
  assert.match(text, /SELF-TEST/);
  assert.match(text, /ALL PASS/);
  assert.ok(countCommands() >= 1030);
});

test('antidelete status: cached on arrival, deleted status resends content', async () => {
  const cache = new Map();
  const sent = [];
  const sock = { user: { id: '255700000001:5@s.whatsapp.net' },
    async sendMessage(jid, content) { sent.push({ jid, content }); } };
  // Slow download: entry must exist synchronously, before download finishes.
  let release;
  const slow = () => new Promise(r => { release = () => r(Buffer.from('status-video-bytes')); });
  const statusMsg = { key: { remoteJid: 'status@broadcast', participant: USER, id: 'st9' },
    message: { videoMessage: { caption: 'my status', mimetype: 'video/mp4', fileLength: 100 } } };
  const caching = cacheForAntidelete(cache, statusMsg, {}, slow);
  assert.ok(cache.get('status@broadcast:st9'), 'entry stored before download completes');
  await new Promise(r => setImmediate(r)); // let the download start
  // Delete arrives while download still running.
  const revoke = { key: { remoteJid: 'status@broadcast', participant: USER, id: 'r1' },
    message: { protocolMessage: { type: 0,
      key: { remoteJid: 'status@broadcast', id: 'st9', participant: USER } } } };
  const handling = handleAntidelete(sock, cache, revoke, { buttons_enabled: false });
  release();
  assert.equal(await handling, true);
  await caching;
  assert.equal(sent[0].jid, '255700000001@s.whatsapp.net');
  assert.ok(Buffer.isBuffer(sent[0].content.video), 'actual status video resent');
  assert.match(sent[0].content.caption, /deleted Status/);
  assert.match(sent[0].content.caption, /my status/);
  assert.doesNotMatch(sent[0].content.caption, /not cached/);

  // Text status (extendedText with background) also cached + resent.
  const cache2 = new Map(); sent.length = 0;
  await cacheForAntidelete(cache2, { key: { remoteJid: 'status@broadcast', participant: USER, id: 'st10' },
    message: { extendedTextMessage: { text: 'status words', backgroundArgb: 123 } } }, {}, null);
  await handleAntidelete(sock, cache2, { key: { remoteJid: 'status@broadcast', participant: USER, id: 'r2' },
    message: { protocolMessage: { type: 0,
      key: { remoteJid: 'status@broadcast', id: 'st10', participant: USER } } } },
  { buttons_enabled: false });
  assert.match(sent[0].content.text, /status words/);
  assert.doesNotMatch(sent[0].content.text, /not cached/);
});

test('status saver cache downloads media on arrival', async () => {
  statusCache.clear();
  const msg = { key: { remoteJid: 'status@broadcast', participant: '255712345678@s.whatsapp.net', id: 'st11', fromMe: false },
    message: { imageMessage: { caption: 'pic', mimetype: 'image/jpeg', fileLength: 10 } } };
  assert.equal(cacheStatusMessage(msg, async () => Buffer.from('status-img')), true);
  const entry = statusCache.get('255712345678').at(-1);
  await entry.downloadPromise;
  assert.equal(entry.buffer.toString(), 'status-img');
});
