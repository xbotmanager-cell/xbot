import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { COMMANDS, countCommands, handleCommand, buttonIdForCommand } from '../src/commands.js';
import {
  unwrapMessage, isViewOnce, safeHttpUrl, sniffExt, VOICE_EFFECTS,
  friendlyDownloadError, ffmpegPath,
} from '../src/downloaders.js';

const BOT = '255700000001@s.whatsapp.net';
const USER = '255700000002@s.whatsapp.net';
const hasFfmpeg = fs.existsSync(await ffmpegPath());

function mockSock(overrides = {}) {
  const sent = [];
  return {
    user: { id: BOT },
    sent,
    async sendMessage(jid, content, opts) { sent.push({ jid, content, opts }); return { key: { id: 'sent1' } }; },
    async downloadMediaMessage() { return Buffer.from('media-bytes'); },
    ...overrides,
  };
}
function makeCtx(text, { sock = mockSock(), quotedMessage, ...rest } = {}) {
  const [cmd, ...args] = text.slice(1).trim().split(/\s+/);
  return {
    sock, jid: USER, sender: USER, text, cmd: cmd.toLowerCase(), args, prefix: '.',
    settings: { prefix: '.', bot_name: 'XBOT', buttons_enabled: true },
    session: { number: '255700000001', status: 'connected' },
    msg: {
      key: { remoteJid: USER, participant: USER, id: 'msg1', fromMe: false },
      message: {
        extendedTextMessage: {
          text,
          ...(quotedMessage ? { contextInfo: { quotedMessage, stanzaId: 'q1', participant: USER } } : {}),
        },
      },
    },
    ...rest,
  };
}
const lastText = sock => [...sock.sent].reverse()
  .map(s => s.content.text || s.content.caption || s.content.interactive?.body || '').find(Boolean) || '';
// Media replies carry buttons: image/video live in the interactive header.
const mediaSent = (sock, kind) => sock.sent.map(s => s.content)
  .map(c => (c[kind] ? c : c.interactive?.header?.[kind]
    ? { ...c, [kind]: c.interactive.header[kind], caption: c.interactive.body } : c))
  .find(c => c[kind]);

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
const quoted = (type, extra = {}) => ({ [type]: { mimetype: 'application/octet-stream', ...extra } });

test('media/downloader commands exist (vv, tt, ig, yts, play, effects…)', () => {
  const names = COMMANDS.map(c => c.name);
  for (const name of ['vv', 'toaudio', 'tovideo', 'tomp3', 'togif', 'tosticker', 'tovoice',
    'tt', 'ig', 'fb', 'twitter', 'yt', 'ytaudio', 'yts', 'play', 'songdl', 'videodl',
    'download', 'spotify', 'screenshot', 'bass', 'nightcore', 'squirrel', 'hd', 'todocument']) {
    assert.ok(names.includes(name), `missing .${name}`);
  }
  assert.ok(countCommands() >= 600, `count=${countCommands()}`);
  assert.equal(COMMANDS.filter(c => c.category === 'Media').length, 47);
});

test('unwrap view-once wrappers; URL safety; error mapping', () => {
  const inner = { imageMessage: { viewOnce: true } };
  const wrapped = { viewOnceMessageV2: { message: inner } };
  assert.equal(unwrapMessage(wrapped), inner);
  assert.equal(isViewOnce(wrapped), true);
  assert.equal(isViewOnce({ imageMessage: {} }), false);
  assert.equal(safeHttpUrl('see https://vt.tiktok.com/abc/ now'), 'https://vt.tiktok.com/abc/');
  assert.equal(safeHttpUrl('http://localhost:3000/x'), null);
  assert.equal(safeHttpUrl('http://192.168.1.1/x'), null);
  assert.equal(safeHttpUrl('no link here'), null);
  assert.match(friendlyDownloadError(new Error('ERROR: Private video. Sign in')), /private or needs login/);
  assert.match(friendlyDownloadError(new Error('Unsupported URL')), /not supported/);
  assert.equal(sniffExt(wavBuffer(0.01)), 'wav');
  assert.ok(Object.keys(VOICE_EFFECTS).length >= 12);
});

test('vv reveals quoted view-once image and video', async () => {
  const sock = mockSock({ async downloadMediaMessage() { return Buffer.from('secret-image'); } });
  await handleCommand(makeCtx('.vv', {
    sock, quotedMessage: { viewOnceMessageV2: { message: { imageMessage: { viewOnce: true } } } },
  }));
  const img = mediaSent(sock, 'image');
  assert.ok(img, 'revealed image sent');
  assert.equal(img.image.toString(), 'secret-image');
  assert.match(img.caption, /View once revealed/);

  const sock2 = mockSock({ async downloadMediaMessage() { return Buffer.from('secret-video'); } });
  await handleCommand(makeCtx('.viewonce', {
    sock: sock2, quotedMessage: { viewOnceMessage: { message: { videoMessage: { viewOnce: true } } } },
  }));
  assert.equal(mediaSent(sock2, 'video')?.video.toString(), 'secret-video');

  const sock3 = mockSock();
  await handleCommand(makeCtx('.vv', { sock: sock3 }));
  assert.match(lastText(sock3), /Quote a view-once/);
});

test('ffmpeg conversions: toaudio, tomp3, tovoice, bass effect', { skip: !hasFfmpeg }, async () => {
  const wav = wavBuffer();
  const sock = mockSock({ async downloadMediaMessage() { return wav; } });
  await handleCommand(makeCtx('.toaudio', { sock, quotedMessage: quoted('videoMessage') }));
  const audio = mediaSent(sock, 'audio');
  assert.ok(audio?.audio.length > 500, 'mp3 audio produced');
  assert.equal(sniffExt(audio.audio), 'mp3');

  const sock2 = mockSock({ async downloadMediaMessage() { return wav; } });
  await handleCommand(makeCtx('.tomp3', { sock: sock2, quotedMessage: quoted('audioMessage') }));
  assert.equal(mediaSent(sock2, 'document')?.fileName, 'xbot-audio.mp3');

  const sock3 = mockSock({ async downloadMediaMessage() { return wav; } });
  await handleCommand(makeCtx('.tovoice', { sock: sock3, quotedMessage: quoted('audioMessage') }));
  const voice = mediaSent(sock3, 'audio');
  assert.equal(voice.ptt, true);
  assert.equal(sniffExt(voice.audio), 'ogg');

  const sock4 = mockSock({ async downloadMediaMessage() { return wav; } });
  await handleCommand(makeCtx('.bass', { sock: sock4, quotedMessage: quoted('audioMessage') }));
  assert.equal(sniffExt(mediaSent(sock4, 'audio').audio), 'mp3');
});

test('ffmpeg conversions: tovideo, togif, tosticker chain', { skip: !hasFfmpeg }, async () => {
  const sticker = Buffer.from(fs.readFileSync(new URL('../assets/xbot.webp.b64', import.meta.url), 'utf8'), 'base64');
  const sock = mockSock({ async downloadMediaMessage() { return sticker; } });
  await handleCommand(makeCtx('.tovideo', { sock, quotedMessage: quoted('stickerMessage') }));
  const video = mediaSent(sock, 'video');
  assert.ok(video?.video.length > 1000, 'mp4 produced from sticker');
  assert.equal(sniffExt(video.video), 'mp4');

  const sock2 = mockSock({ async downloadMediaMessage() { return video.video; } });
  await handleCommand(makeCtx('.togif', { sock: sock2, quotedMessage: quoted('videoMessage') }));
  const gif = mediaSent(sock2, 'video');
  assert.equal(gif.gifPlayback, true);
  assert.equal(sniffExt(gif.video), 'gif');

  const sock3 = mockSock({ async downloadMediaMessage() { return video.video; } });
  await handleCommand(makeCtx('.tosticker', { sock: sock3, quotedMessage: quoted('videoMessage') }));
  assert.equal(sniffExt(mediaSent(sock3, 'sticker').sticker), 'webp');
});

test('downloader commands send real media; failures are clear', async () => {
  const calls = [];
  const downloader = async (target, opts) => {
    calls.push([target, opts]);
    return { buffer: Buffer.from('video-bytes'), title: 'Test Clip', ext: opts.audioOnly ? 'mp3' : 'mp4' };
  };
  const sock = mockSock();
  await handleCommand(makeCtx('.tt https://vt.tiktok.com/abc/', { sock, downloader }));
  assert.equal(mediaSent(sock, 'video')?.video.toString(), 'video-bytes');
  assert.match(mediaSent(sock, 'video').caption, /Test Clip/);
  assert.equal(calls[0][1].audioOnly, false);

  const sock2 = mockSock();
  await handleCommand(makeCtx('.ig https://example.com/reel/1', { sock: sock2, downloader }));
  assert.match(lastText(sock2), /not a Instagram link/);

  const sock3 = mockSock();
  await handleCommand(makeCtx('.fb https://fb.watch/xyz', {
    sock: sock3, downloader: async () => { throw new Error('That post is private or needs login. Send a public link.'); },
  }));
  assert.match(lastText(sock3), /❌ That post is private/);
});

test('play/songdl search then download audio; yts list picks yt', async () => {
  const searchYouTube = async () => [
    { id: 'long1', title: '3 hour mix', duration: 10800, uploader: 'A', url: 'https://www.youtube.com/watch?v=long1' },
    { id: 'song1', title: 'Real Song', duration: 210, uploader: 'B', url: 'https://www.youtube.com/watch?v=song1' },
  ];
  const targets = [];
  const downloader = async (target, opts) => {
    targets.push([target, opts.audioOnly]);
    return { buffer: Buffer.from('mp3-bytes'), title: 'Real Song', ext: 'mp3' };
  };
  const sock = mockSock();
  await handleCommand(makeCtx('.play Real Song', { sock, searchYouTube, downloader }));
  assert.deepEqual(targets, [['https://www.youtube.com/watch?v=song1', true]]);
  assert.equal(mediaSent(sock, 'audio')?.audio.toString(), 'mp3-bytes');

  const sock2 = mockSock();
  await handleCommand(makeCtx('.yts lofi', { sock: sock2, searchYouTube }));
  const list = sock2.sent.map(s => s.content.list).find(Boolean);
  assert.ok(list, 'yts sends a pick list');
  const rows = list.sections.flatMap(s => s.rows);
  assert.equal(rows[1].id, buttonIdForCommand('yt https://www.youtube.com/watch?v=song1'));

  const sock3 = mockSock();
  await handleCommand(makeCtx('.spotify Real Song', { sock: sock3, searchYouTube, downloader }));
  assert.ok(mediaSent(sock3, 'audio'), 'spotify name search downloads audio');
});

test('screenshot sends the captured image; bad link is usage', async () => {
  const sock = mockSock();
  await handleCommand(makeCtx('.screenshot example.com', {
    sock, fetchScreenshot: async url => Buffer.from(`shot:${url}`),
  }));
  assert.match(mediaSent(sock, 'image').image.toString(), /shot:https:\/\/example\.com\//);

  const sock2 = mockSock();
  await handleCommand(makeCtx('.ss', { sock: sock2 }));
  assert.match(lastText(sock2), /Usage: \.screenshot/);
});
