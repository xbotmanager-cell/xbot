import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { proto } from '@whiskeysockets/baileys';
import { COMMANDS, countCommands, handleCommand } from '../src/commands.js';
import { ffmpegPath, runProcess, sniffExt } from '../src/downloaders.js';
import {
  makeSoundSticker, isAnimatedWebp, isOggOpus, readSoundStickerExif,
} from '../src/soundSticker.js';

const BOT = '255700000001@s.whatsapp.net';
const USER = '255700000002@s.whatsapp.net';
const hasFfmpeg = fs.existsSync(await ffmpegPath());

// --- fixtures: real 1s video with sound, silent video, image, wav audio ---
async function makeVideo({ audio = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xbot-fixture-'));
  const out = path.join(dir, 'clip.mp4');
  try {
    await runProcess(await ffmpegPath(), [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-f', 'lavfi', '-i', 'testsrc=duration=1:size=320x240:rate=15',
      ...(audio ? ['-f', 'lavfi', '-i', 'sine=frequency=440:duration=1'] : []),
      '-codec:v', 'libx264', '-pix_fmt', 'yuv420p',
      ...(audio ? ['-codec:a', 'aac', '-shortest'] : []),
      out,
    ]);
    return fs.readFileSync(out);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
function wavBuffer(seconds = 0.5) {
  const rate = 44100; const frames = Math.floor(rate * seconds);
  const buf = Buffer.alloc(44 + frames * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + frames * 2, 4); buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(frames * 2, 40);
  for (let i = 0; i < frames; i += 1) {
    buf.writeInt16LE(Math.round(Math.sin(2 * Math.PI * 440 * i / rate) * 12000), 44 + i * 2);
  }
  return buf;
}
const videoWithSound = hasFfmpeg ? await makeVideo() : null;
const silentVideo = hasFfmpeg ? await makeVideo({ audio: false }) : null;
const sharp = (await import('sharp')).default;
const pngImage = await sharp({
  create: { width: 200, height: 100, channels: 3, background: { r: 200, g: 30, b: 30 } },
}).png().toBuffer();

function mockSock(overrides = {}) {
  const sent = [];
  return {
    user: { id: BOT },
    sent,
    async sendMessage(jid, content, opts) { sent.push({ jid, content, opts }); return { key: { id: 'sent1' } }; },
    async downloadMediaMessage() { return videoWithSound; },
    ...overrides,
  };
}
function makeCtx(text, { sock = mockSock(), quotedMessage, sender = BOT, message, settings = {} } = {}) {
  const [cmd, ...args] = text.slice(1).trim().split(/\s+/);
  return {
    sock, jid: USER, sender, text, cmd: cmd.toLowerCase(), args, prefix: '.',
    settings: {
      prefix: '.', bot_name: 'XBOT', buttons_enabled: true,
      main_channel: { invite: 'https://whatsapp.com/channel/0029VbEO2qH8V0trYvsxMw2W', jid: '120363111@newsletter', name: 'XBOT' },
      ...settings,
    },
    session: { number: '255700000001', status: 'connected' },
    msg: {
      key: { remoteJid: USER, participant: sender, id: 'msg1', fromMe: sender === BOT },
      message: message || {
        extendedTextMessage: {
          text,
          ...(quotedMessage ? { contextInfo: { quotedMessage, stanzaId: 'q1', participant: USER } } : {}),
        },
      },
    },
  };
}
const quotedVideo = { videoMessage: { mimetype: 'video/mp4', seconds: 1 } };
const texts = sock => sock.sent.map(s => s.content.text || s.content.caption
  || s.content.interactive?.body || '').join('\n');

test('separate commands registered: soundsticker + videonote variants', () => {
  const names = COMMANDS.map(c => c.name);
  for (const n of ['soundsticker', 'videonote', 'videonoteto', 'videonoteperson',
    'videonotegroup', 'videonotechannel', 'sendvideonote']) {
    assert.ok(names.includes(n), `missing .${n}`);
  }
  assert.equal(countCommands(), 1063);
});

test('Baileys 7.3 proto: audioStickerMessage field 134 wraps stickerMessage.audioMessage field 26', () => {
  const msg = proto.Message.create({
    audioStickerMessage: { message: { stickerMessage: {
      mimetype: 'image/webp', isAnimated: true,
      audioMessage: { mimetype: 'audio/ogg; codecs=opus', seconds: 3 },
    } } },
  });
  const bytes = Buffer.from(proto.Message.encode(msg).finish());
  // First tag varint 0xb2 0x08 = 1074 -> field 134, wire type 2.
  assert.equal(bytes[0], 0xb2);
  assert.equal(bytes[1], 0x08);
  const decoded = proto.Message.decode(bytes);
  const sticker = decoded.audioStickerMessage.message.stickerMessage;
  assert.equal(sticker.isAnimated, true);
  assert.equal(sticker.audioMessage.mimetype, 'audio/ogg; codecs=opus');
});

test('makeSoundSticker from video: animated WebP + Ogg Opus + EXIF sound-sha256', { skip: !hasFfmpeg }, async () => {
  const made = await makeSoundSticker({ video: videoWithSound }, { packName: 'XBOT', publisher: 'MICKNELLA' });
  assert.equal(made.isAnimated, true);
  assert.ok(isAnimatedWebp(made.sticker), 'animated WebP (VP8X anim bit)');
  assert.ok(made.sticker.length <= 950000, `sticker ${made.sticker.length} bytes`);
  assert.ok(isOggOpus(made.sound), 'Ogg Opus sound');
  assert.ok(made.sound.length <= 1000000);
  const meta = await sharp(made.sticker).metadata();
  assert.equal(meta.width, 512);
  assert.equal(meta.height, 512);
  const exif = readSoundStickerExif(made.sticker);
  assert.equal(exif['sticker-pack-name'], 'XBOT');
  assert.equal(exif['sticker-pack-publisher'], 'MICKNELLA');
  assert.equal(exif['sound-sha256'],
    crypto.createHash('sha256').update(made.sound).digest('base64'));
});

test('makeSoundSticker from image + audio; silent video is a clear error', { skip: !hasFfmpeg }, async () => {
  const made = await makeSoundSticker({ image: pngImage, audio: wavBuffer() });
  assert.ok(isAnimatedWebp(made.sticker));
  assert.ok(isOggOpus(made.sound));
  assert.ok(readSoundStickerExif(made.sticker)['sound-sha256']);
  await assert.rejects(() => makeSoundSticker({ video: silentVideo }), /no sound track/);
  await assert.rejects(() => makeSoundSticker({}), /Quote a video/);
});

test('.soundsticker quoted video sends sticker + sound (buttons mode cannot break it)', { skip: !hasFfmpeg }, async () => {
  const sock = mockSock();
  await handleCommand(makeCtx('.soundsticker', { sock, quotedMessage: quotedVideo }));
  const sent = sock.sent.find(s => s.content.sticker);
  assert.ok(sent, 'sticker message sent');
  assert.ok(isAnimatedWebp(sent.content.sticker));
  assert.ok(isOggOpus(sent.content.sound), 'native sound attached');
  assert.equal(sent.content.isAnimated, true);
  assert.equal(sent.jid, USER);
});

test('.soundsticker image caption quoting audio combines image + audio', { skip: !hasFfmpeg }, async () => {
  const sock = mockSock({
    async downloadMediaMessage(sourceMsg) {
      return sourceMsg.message.audioMessage ? wavBuffer() : pngImage;
    },
  });
  await handleCommand(makeCtx('.soundsticker', {
    sock,
    message: { imageMessage: {
      caption: '.soundsticker', mimetype: 'image/png',
      contextInfo: { stanzaId: 'q1', participant: USER,
        quotedMessage: { audioMessage: { mimetype: 'audio/ogg; codecs=opus', ptt: true } } },
    } },
  }));
  const sent = sock.sent.find(s => s.content.sticker);
  assert.ok(sent, 'sticker message sent');
  assert.ok(isAnimatedWebp(sent.content.sticker));
  assert.ok(isOggOpus(sent.content.sound));
});

test('.soundsticker with nothing quoted explains how', async () => {
  const sock = mockSock();
  await handleCommand(makeCtx('.soundsticker', { sock }));
  assert.match(texts(sock), /Quote a video with sound/);
  assert.ok(!sock.sent.some(s => s.content.sticker));
});

test('.videonote quoted video sends round PTV in this chat', { skip: !hasFfmpeg }, async () => {
  const sock = mockSock();
  await handleCommand(makeCtx('.videonote', { sock, quotedMessage: quotedVideo }));
  const sent = sock.sent.find(s => s.content.video);
  assert.ok(sent, 'video sent');
  assert.equal(sent.jid, USER);
  assert.equal(sent.content.ptv, true);
  assert.ok(!sent.content.interactive, 'PTV is not converted to a button card');
  assert.equal(sniffExt(sent.content.video), 'mp4');
});

test('.videonoteto / .videonoteperson send PTV to a number (owner only)', { skip: !hasFfmpeg }, async () => {
  const sock = mockSock({
    async onWhatsApp(number) { return [{ exists: true, jid: `${number}@s.whatsapp.net` }]; },
  });
  await handleCommand(makeCtx('.videonoteto +255712345678', { sock, quotedMessage: quotedVideo }));
  const sent = sock.sent.find(s => s.content.video);
  assert.equal(sent.jid, '255712345678@s.whatsapp.net');
  assert.equal(sent.content.ptv, true);
  assert.match(texts(sock), /sent to \+255712345678/);

  const sock2 = mockSock({
    async onWhatsApp(number) { return [{ exists: true, jid: `${number}@s.whatsapp.net` }]; },
  });
  await handleCommand(makeCtx('.videonoteperson 0712345678', { sock: sock2, quotedMessage: quotedVideo }));
  assert.equal(sock2.sent.find(s => s.content.video)?.jid, '255712345678@s.whatsapp.net');

  const sock3 = mockSock({ async onWhatsApp() { return [{ exists: false }]; } });
  await handleCommand(makeCtx('.videonoteperson +255712345678', { sock: sock3, quotedMessage: quotedVideo }));
  assert.match(texts(sock3), /not on WhatsApp/);
  assert.ok(!sock3.sent.some(s => s.content.video));

  const sock4 = mockSock();
  await handleCommand(makeCtx('.videonoteto +255712345678', { sock: sock4, sender: USER, quotedMessage: quotedVideo }));
  assert.match(texts(sock4), /bot owner only/);
  assert.ok(!sock4.sent.some(s => s.content.video));
});

test('.videonotegroup resolves invite link, joins if needed, sends PTV', { skip: !hasFfmpeg }, async () => {
  const joined = [];
  const sock = mockSock({
    async groupGetInviteInfo() {
      return { id: '120363555@g.us', subject: 'Cool Group', participants: [{ id: USER }] };
    },
    async groupAcceptInvite(code) { joined.push(code); return '120363555@g.us'; },
  });
  await handleCommand(makeCtx('.videonotegroup https://chat.whatsapp.com/AbCdEfGhIjKlMnOp',
    { sock, quotedMessage: quotedVideo }));
  const sent = sock.sent.find(s => s.content.video);
  assert.equal(sent.jid, '120363555@g.us');
  assert.equal(sent.content.ptv, true);
  assert.deepEqual(joined, ['AbCdEfGhIjKlMnOp']);
  assert.match(texts(sock), /Cool Group/);
});

test('.videonotechannel by link and main channel; .sendvideonote kinds', { skip: !hasFfmpeg }, async () => {
  const sock = mockSock({
    async newsletterMetadata(type, code) {
      assert.equal(type, 'invite');
      return { id: '120363777@newsletter', name: 'News Chan' };
    },
  });
  await handleCommand(makeCtx('.videonotechannel https://whatsapp.com/channel/0029VbEO2qH8V0trYvsxMw2W',
    { sock, quotedMessage: quotedVideo }));
  let sent = sock.sent.find(s => s.content.video);
  assert.equal(sent.jid, '120363777@newsletter');
  assert.equal(sent.content.ptv, true);
  assert.ok(!sent.content.contextInfo, 'channel post is plain, no forwarded context');

  const sock2 = mockSock();
  await handleCommand(makeCtx('.videonotechannel', { sock: sock2, quotedMessage: quotedVideo }));
  sent = sock2.sent.find(s => s.content.video);
  assert.equal(sent.jid, '120363111@newsletter', 'no link = main channel');

  const sock3 = mockSock({
    async onWhatsApp(number) { return [{ exists: true, jid: `${number}@s.whatsapp.net` }]; },
  });
  await handleCommand(makeCtx('.sendvideonote person +254712345678', { sock: sock3, quotedMessage: quotedVideo }));
  assert.equal(sock3.sent.find(s => s.content.video)?.jid, '254712345678@s.whatsapp.net');

  const sock4 = mockSock();
  await handleCommand(makeCtx('.sendvideonote banana +254712345678', { sock: sock4, quotedMessage: quotedVideo }));
  assert.match(texts(sock4), /Usage: \.sendvideonote person/);
  assert.ok(!sock4.sent.some(s => s.content.video));
});
