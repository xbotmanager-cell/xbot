import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COMMANDS, countCommands, handleCommand } from '../src/commands.js';
import { sessionToggle } from '../src/automation.js';
import { cacheForAntidelete } from '../src/antidelete.js';
import { handleAutoViewOnce, handleViewOnceReaction } from '../src/viewOnce.js';

const OWNER = '255700000001@s.whatsapp.net';
const USER = '255700000002@s.whatsapp.net';
const GROUP = '120363000000000000@g.us';
const viewOnceImg = { viewOnceMessageV2: { message: { imageMessage: { viewOnce: true, fileLength: 100 } } } };

function mockSock() {
  const sent = [];
  return {
    user: { id: '255700000001:5@s.whatsapp.net' }, sent,
    async sendMessage(jid, content, opts) { sent.push({ jid, content, opts }); return { key: { id: 's1' } }; },
    async downloadMediaMessage() { return Buffer.from('secret-bytes'); },
  };
}
function makeCtx(text, { sock = mockSock(), settings = { prefix: '.' }, sender = OWNER, quotedMessage } = {}) {
  const [cmd, ...args] = text.slice(1).trim().split(/\s+/);
  return {
    sock, jid: GROUP, sender, text, cmd: cmd.toLowerCase(), args, prefix: '.', settings,
    store: { async setSetting(k, v) { settings[k] = v; } },
    session: { id: 'ses_1', number: '255700000001', status: 'connected' },
    msg: {
      key: { remoteJid: GROUP, participant: sender, id: 'm1', fromMe: sender === OWNER },
      message: {
        extendedTextMessage: {
          text,
          ...(quotedMessage ? { contextInfo: { quotedMessage, stanzaId: 'q1', participant: USER } } : {}),
        },
      },
    },
  };
}
const toggles = (ses, map) => ({ session_toggles: { [ses]: map } });
const incoming = (jid = GROUP, extra = {}) => ({
  key: { remoteJid: jid, participant: USER, id: 'vo1', fromMe: false, ...extra },
  message: viewOnceImg,
});

test('vv2/autovv/autovv2 registered, total 1054', () => {
  const names = COMMANDS.map(c => c.name);
  for (const n of ['vv', 'vv2', 'autovv', 'autovv2']) assert.ok(names.includes(n), `missing .${n}`);
  assert.equal(countCommands(), 1054);
});

test('.vv2 sends revealed view-once to owner DM only, not the group', async () => {
  const sock = mockSock();
  await handleCommand(makeCtx('.vv2', { sock, quotedMessage: viewOnceImg }));
  assert.equal(sock.sent.length, 1);
  assert.equal(sock.sent[0].jid, OWNER);
  assert.equal(sock.sent[0].content.image.toString(), 'secret-bytes');
  assert.match(sock.sent[0].content.caption, /View once revealed/);
  assert.match(sock.sent[0].content.caption, new RegExp(GROUP.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));

  // Non-owner cannot trigger a DM reveal.
  const sock2 = mockSock();
  await handleCommand(makeCtx('.vv2', { sock: sock2, sender: USER, quotedMessage: viewOnceImg }));
  assert.ok(!sock2.sent.some(s => s.content.image), 'no media sent for non-owner');
  assert.match(sock2.sent.at(-1).content.text, /owner only/);
});

test('.autovv/.autovv2 toggles are per-session', async () => {
  const settings = { prefix: '.' };
  const sock = mockSock();
  await handleCommand(makeCtx('.autovv on', { sock, settings }));
  await handleCommand(makeCtx('.autovv2 on', { sock, settings }));
  assert.equal(settings.session_toggles.ses_1.autovv, true);
  assert.equal(settings.session_toggles.ses_1.autovv2, true);
  assert.equal(sessionToggle(settings, 'ses_2', 'autovv'), false);
  assert.equal(sessionToggle(settings, 'ses_2', 'autovv2'), false);
  await handleCommand(makeCtx('.autovv off', { sock, settings }));
  assert.equal(sessionToggle(settings, 'ses_1', 'autovv'), false);
  assert.equal(sessionToggle(settings, 'ses_1', 'autovv2'), true);
});

test('autovv reveals in same chat, autovv2 to owner DM, both/off/fromMe/status', async () => {
  const download = async () => Buffer.from('vo-bytes');

  const s1 = mockSock();
  assert.equal(await handleAutoViewOnce({
    sock: s1, msg: incoming(), settings: toggles('ses_1', { autovv: true }),
    sessionId: 'ses_1', sessionNumber: '255700000001', download,
  }), 1);
  assert.equal(s1.sent[0].jid, GROUP);
  assert.equal(s1.sent[0].content.image.toString(), 'vo-bytes');
  assert.equal(s1.sent[0].opts.quoted.key.id, 'vo1');

  const s2 = mockSock();
  assert.equal(await handleAutoViewOnce({
    sock: s2, msg: incoming(), settings: toggles('ses_1', { autovv2: true }),
    sessionId: 'ses_1', sessionNumber: '255700000001', download,
  }), 1);
  assert.equal(s2.sent[0].jid, OWNER);

  const s3 = mockSock();
  assert.equal(await handleAutoViewOnce({
    sock: s3, msg: incoming(), settings: toggles('ses_1', { autovv: true, autovv2: true }),
    sessionId: 'ses_1', sessionNumber: '255700000001', download,
  }), 2);
  assert.deepEqual(s3.sent.map(s => s.jid), [GROUP, OWNER]);

  // Other session's toggle does not leak; OFF default; own view-once skipped.
  const s4 = mockSock();
  assert.equal(await handleAutoViewOnce({
    sock: s4, msg: incoming(), settings: toggles('ses_2', { autovv: true, autovv2: true }),
    sessionId: 'ses_1', sessionNumber: '255700000001', download,
  }), 0);
  assert.equal(await handleAutoViewOnce({
    sock: s4, msg: incoming(GROUP, { fromMe: true }), settings: toggles('ses_1', { autovv: true }),
    sessionId: 'ses_1', sessionNumber: '255700000001', download,
  }), 0);
  assert.equal(s4.sent.length, 0);

  // Status view-once: autovv2 (anywhere) -> DM; autovv alone never posts to status.
  const s5 = mockSock();
  assert.equal(await handleAutoViewOnce({
    sock: s5, msg: incoming('status@broadcast'), settings: toggles('ses_1', { autovv: true, autovv2: true }),
    sessionId: 'ses_1', sessionNumber: '255700000001', download,
  }), 1);
  assert.equal(s5.sent[0].jid, OWNER);
});

test('owner emoji reaction on view-once sends revealed copy to owner DM', async () => {
  const settings = toggles('ses_1', { antidelete: false });
  const cache = new Map();
  // Cached even with antidelete OFF, so the reaction reveal has the bytes.
  await cacheForAntidelete(cache,
    { key: { remoteJid: GROUP, participant: USER, id: 'vo1' }, message: viewOnceImg },
    settings, async () => Buffer.from('react-bytes'), 'ses_1');
  const reaction = (participant, text, fromMe = participant === OWNER) => ({
    key: { remoteJid: GROUP, participant, id: `r-${text}-${participant}`, fromMe },
    message: { reactionMessage: { key: { remoteJid: GROUP, id: 'vo1', participant: USER }, text } },
  });
  const args = sock => ({
    sock, cache, settings, sessionId: 'ses_1', sessionNumber: '255700000001',
  });

  const sock = mockSock();
  assert.equal(await handleViewOnceReaction({ ...args(sock), msg: reaction(OWNER, '🔥') }), true);
  assert.equal(sock.sent.length, 1);
  assert.equal(sock.sent[0].jid, OWNER);
  assert.equal(sock.sent[0].content.image.toString(), 'react-bytes');

  // Any emoji works; stranger reaction and reaction removal do nothing.
  const sock2 = mockSock();
  assert.equal(await handleViewOnceReaction({ ...args(sock2), msg: reaction(USER, '❤️') }), false);
  assert.equal(await handleViewOnceReaction({ ...args(sock2), msg: reaction(OWNER, '') }), false);
  assert.equal(sock2.sent.length, 0);

  // Reacting to a normal (non-view-once) message does nothing.
  await cacheForAntidelete(cache,
    { key: { remoteJid: GROUP, participant: USER, id: 'n1' }, message: { imageMessage: { fileLength: 10 } } },
    {}, async () => Buffer.from('normal'), 'ses_1');
  const sock3 = mockSock();
  const normalReaction = reaction(OWNER, '👍');
  normalReaction.message.reactionMessage.key.id = 'n1';
  assert.equal(await handleViewOnceReaction({ ...args(sock3), msg: normalReaction }), false);
  assert.equal(sock3.sent.length, 0);
});
