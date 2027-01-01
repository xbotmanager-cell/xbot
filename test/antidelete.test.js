import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cacheForAntidelete, handleAntidelete, antideleteEnabled } from '../src/antidelete.js';
import { handleCommand } from '../src/commands.js';

const OWNER = '255700000001@s.whatsapp.net';
const USER = '255700000002@s.whatsapp.net';
const GROUP = '120363000000000000@g.us';
function mockSock() {
  const sent = [];
  return { user: { id: '255700000001:5@s.whatsapp.net' }, sent,
    async sendMessage(jid, content) { sent.push({ jid, content }); } };
}
const revoke = (remoteJid, id, participant) => ({
  key: { remoteJid, participant, id: 'revoke1' },
  message: { protocolMessage: { type: 0, key: { remoteJid, id, participant } } },
});

test('antidelete ON by default; deleted text/image/status resent to paired number', async () => {
  assert.equal(antideleteEnabled({}), true);
  assert.equal(antideleteEnabled({ antidelete: false }), false);
  const sock = mockSock(); const cache = new Map();
  await cacheForAntidelete(cache, { key: { remoteJid: GROUP, participant: USER, id: 'm1' },
    message: { conversation: 'secret text' } }, {}, null);
  assert.equal(await handleAntidelete(sock, cache, revoke(GROUP, 'm1', USER), { buttons_enabled: true }), true);
  assert.equal(sock.sent[0].jid, OWNER);
  assert.match(sock.sent[0].content.interactive.body, /deleted message/);
  assert.match(sock.sent[0].content.interactive.body, /secret text/);
  assert.match(sock.sent[0].content.interactive.body, /255700000002/);
  assert.equal(sock.sent[0].content.contextInfo.forwardingScore, 999);

  const sock2 = mockSock(); const cache2 = new Map();
  await cacheForAntidelete(cache2, { key: { remoteJid: USER, id: 'm2' },
    message: { imageMessage: { caption: 'photo cap', fileLength: 100 } } }, {},
    async () => Buffer.from('img-bytes'));
  await handleAntidelete(sock2, cache2, revoke(USER, 'm2', USER), { buttons_enabled: true });
  assert.ok(Buffer.isBuffer(sock2.sent[0].content.interactive.header.image));
  assert.match(sock2.sent[0].content.interactive.body, /deleted image/);
  assert.match(sock2.sent[0].content.interactive.body, /photo cap/);

  const sock3 = mockSock(); const cache3 = new Map();
  await cacheForAntidelete(cache3, { key: { remoteJid: 'status@broadcast', participant: USER, id: 's1' },
    message: { videoMessage: { caption: 'my status', fileLength: 100 } } }, {},
    async () => Buffer.from('vid-bytes'));
  await handleAntidelete(sock3, cache3, revoke('status@broadcast', 's1', USER), { buttons_enabled: true });
  assert.match(sock3.sent[0].content.interactive.body, /deleted Status/);
  assert.ok(Buffer.isBuffer(sock3.sent[0].content.interactive.header.video));

  // OFF: nothing resent
  const sock4 = mockSock();
  assert.equal(await handleAntidelete(sock4, cache, revoke(GROUP, 'm1', USER), { antidelete: false }), false);
  assert.equal(sock4.sent.length, 0);
});

test('.antidelete on/off owner command persists', async () => {
  const settings = { prefix: '.', owner_numbers: ['255700000002'], buttons_enabled: true };
  const store = { async setSetting(k, v) { settings[k] = v; } };
  const sent = [];
  const sock = { user: { id: OWNER }, async sendMessage(jid, content) { sent.push(content); } };
  const ctx = text => ({ sock, jid: USER, sender: USER, text, cmd: 'antidelete',
    args: text.split(' ').slice(1), prefix: '.', settings, store,
    session: { number: '255700000001' }, msg: { key: { remoteJid: USER, id: 'x' }, message: { conversation: text } } });
  await handleCommand(ctx('.antidelete off'));
  assert.equal(settings.antidelete, false);
  await handleCommand(ctx('.antidelete on'));
  assert.equal(settings.antidelete, true);
  await handleCommand(ctx('.antidelete'));
  assert.match(sent.at(-1).interactive.body, /Antidelete: ON/);
});
