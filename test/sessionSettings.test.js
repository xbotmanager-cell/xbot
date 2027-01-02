import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleCommand } from '../src/commands.js';
import { groupToggle, sessionToggle, callAnswerConfig, evaluateGroupMessage } from '../src/automation.js';
import { forwardEnabled } from '../src/channels.js';
import { antideleteEnabled } from '../src/antidelete.js';
import { sessionSetting } from '../src/sessionSettings.js';

const BOT = '255700000001@s.whatsapp.net';
const USER = '255700000003@s.whatsapp.net';
const GROUP = '120363000000000000@g.us';
const A = { id: 'ses_a', number: '255700000001', status: 'connected' };
const B = { id: 'ses_b', number: '255700000009', status: 'connected' };

function mockSock() {
  const sent = [];
  return {
    user: { id: BOT }, sent,
    async sendMessage(jid, content) { sent.push({ jid, content }); return { key: { id: 's1' } }; },
    async groupMetadata() {
      return { subject: 'G', participants: [{ id: BOT, admin: 'admin' }, { id: USER, admin: null }] };
    },
    async groupParticipantsUpdate() {},
    async updateProfileName() {}, async updateProfilePicture() {}, async updateProfileStatus() {},
    async downloadMediaMessage() { return Buffer.from('fake-audio'); },
  };
}
function ctx(text, settings, session, { jid = BOT, sender = BOT } = {}) {
  const [cmd, ...args] = text.slice(1).trim().split(/\s+/);
  return {
    sock: mockSock(), jid, sender, text, cmd: cmd.toLowerCase(), args, prefix: '.',
    settings, session,
    store: { settings, async setSetting(k, v) { settings[k] = v; } },
    msg: { key: { remoteJid: jid, participant: sender, id: 'm1', fromMe: sender === BOT },
      message: { extendedTextMessage: { text } } },
  };
}
const lastText = c => [...c.sock.sent].reverse()
  .map(s => s.content.text || s.content.caption || s.content.interactive?.body || s.content.list?.body || '')
  .find(Boolean) || '';

test('one session changing prefix/buttons/mode/ban/name does not change another', async () => {
  const settings = {};
  await handleCommand(ctx('.setprefix !', settings, A));
  await handleCommand(ctx('.buttons on', settings, A));
  await handleCommand(ctx('.mode private', settings, A));
  await handleCommand(ctx('.ban 255700000003', settings, A));
  await handleCommand(ctx('.setbotname AlphaBot', settings, A));
  await handleCommand(ctx('.antidelete off', settings, A));
  await handleCommand(ctx('.forward off', settings, A));

  // Stored keyed by sessionId in Supabase maps, never as globals.
  assert.equal(settings.session_settings.ses_a.prefix, '!');
  assert.equal(settings.session_settings.ses_a.buttons_enabled, true);
  assert.equal(settings.session_settings.ses_a.mode, 'private');
  assert.deepEqual(settings.session_settings.ses_a.banned_numbers, ['255700000003']);
  assert.equal(settings.session_branding.ses_a.bot_name, 'AlphaBot');
  assert.equal(settings.prefix, undefined);
  assert.equal(settings.buttons_enabled, undefined);
  assert.equal(settings.mode, undefined);
  assert.equal(settings.bot_name, undefined);

  // Session B sees defaults, not A's values.
  assert.equal(sessionSetting(settings, 'ses_b', 'prefix', '.'), '.');
  assert.equal(sessionSetting(settings, 'ses_b', 'buttons_enabled', false), false);
  assert.equal(sessionSetting(settings, 'ses_b', 'mode', 'public'), 'public');
  assert.equal(sessionToggle(settings, 'ses_b', 'antidelete'), true);
  assert.equal(antideleteEnabled(settings, 'ses_b'), true);
  assert.equal(antideleteEnabled(settings, 'ses_a'), false);
  assert.equal(forwardEnabled(settings, 'ses_a'), false);
  assert.equal(forwardEnabled(settings, 'ses_b'), true);

  // B's menu is plain XBOT (no buttons, no AlphaBot); A's is buttons.
  const bMenu = ctx('.menu', settings, B);
  await handleCommand(bMenu);
  assert.ok(lastText(bMenu).includes('𝙸𝙽𝙵𝙾 𝙱𝙾𝚃'));
  assert.ok(!lastText(bMenu).includes('AlphaBot'));
  assert.equal(bMenu.sock.sent[0].content.list, undefined);
  const aMenu = ctx('!menu', settings, A);
  aMenu.cmd = 'menu'; aMenu.args = [];
  await handleCommand(aMenu);
  assert.ok(aMenu.sock.sent.some(s => s.content.list), 'A buttons menu');
});

test('group toggles/warnings/bad-words are per session in the same group', async () => {
  const settings = {};
  const adminA = ctx('.antilink on', settings, A, { jid: GROUP, sender: BOT });
  await handleCommand(adminA);
  assert.equal(groupToggle(settings, 'antilink', GROUP, 'ses_a'), true);
  assert.equal(groupToggle(settings, 'antilink', GROUP, 'ses_b'), false);
  assert.equal(settings.group_antilink.ses_a[GROUP], true);

  await handleCommand(ctx('.addbadword zzzbad', settings, A));
  const msg = { key: { remoteJid: GROUP, participant: USER, id: 'x1' },
    message: { conversation: 'hello zzzbad there' } };
  const base = { settings, jid: GROUP, sender: USER, msg, botNumber: BOT, state: { recent: new Map() } };
  // B has neither antilink/antibadword on nor A's bad word.
  assert.equal(evaluateGroupMessage({ ...base, sessionId: 'ses_b' }), null);
  await handleCommand(ctx('.antibadword on', settings, A, { jid: GROUP, sender: BOT }));
  assert.equal(evaluateGroupMessage({ ...base, sessionId: 'ses_a' })?.feature, 'antibadword');
  assert.equal(evaluateGroupMessage({ ...base, sessionId: 'ses_b' }), null);
});

test('default call song + dancing-cat video embedded; user can change/reset own only', async () => {
  const settings = {};
  const cfgA = callAnswerConfig(settings, 'ses_a');
  assert.equal(cfgA.song_default, true);
  assert.equal(cfgA.video_default, true);
  assert.ok(Buffer.from(cfgA.song_b64, 'base64').length > 400 * 1024, 'default song embedded');
  assert.ok(Buffer.from(cfgA.video_b64, 'base64').length > 300 * 1024, 'default cat video embedded');
  assert.match(cfgA.song_mime, /opus/);
  assert.equal(cfgA.video_mime, 'video/mp4');

  const show = ctx('.calltime', settings, A);
  await handleCommand(show);
  assert.match(lastText(show), /default song/);
  assert.match(lastText(show), /dancing cat/);

  // A sets own song (quoted audio), B still gets the default.
  const set = ctx('.setcallsong', settings, A);
  set.msg.message.extendedTextMessage.contextInfo = {
    stanzaId: 'q1', participant: BOT,
    quotedMessage: { audioMessage: { mimetype: 'audio/mpeg', fileLength: 10 } },
  };
  await handleCommand(set);
  assert.equal(callAnswerConfig(settings, 'ses_a').song_default, false);
  assert.equal(callAnswerConfig(settings, 'ses_b').song_default, true);

  await handleCommand(ctx('.setcallsong default', settings, A));
  assert.equal(callAnswerConfig(settings, 'ses_a').song_default, true);
});

test('super admin unlimited forever + .timeleft + sudo permit', async () => {
  const { Store } = await import('../src/store.js');
  const store = new Store({});
  const expired = { paid_until: '2020-01-01T00:00:00Z', trial_ends_at: '2020-01-01T00:00:00Z', paid_number: null };
  assert.equal(store.trialState(expired, '255780470905'), 'unlimited');
  assert.equal(store.isActive(expired, '255780470905'), true);
  assert.equal(store.isPaid(expired, '255780470905'), true);
  assert.equal(store.allowedNumbers(expired, '255780470905'), 9999);
  assert.equal(store.isActive({ ...expired, paid_number: '255780470905' }), true);
  assert.equal(store.isActive(expired, '255700000003'), false);
  assert.equal((await store.canPairNumber(expired, '255780470905')).ok, true);

  const settings = {};
  const superSession = { id: 'ses_super', number: '255780470905', status: 'connected' };
  const tl = ctx('.timeleft', settings, superSession, { jid: '255780470905@s.whatsapp.net', sender: '255780470905@s.whatsapp.net' });
  tl.account = expired;
  await handleCommand(tl);
  assert.match(lastText(tl), /Unlimited forever/);
  const tl2 = ctx('.remaining', settings, A);
  tl2.account = { trial_ends_at: new Date(Date.now() + 2 * 864e5 + 3.5 * 36e5).toISOString(), paid_until: null };
  await handleCommand(tl2);
  assert.match(lastText(tl2), /2 day\(s\), 3 hour\(s\)/);

  // Owner grants sudo; sudo user can run owner commands, cannot grant sudo.
  await handleCommand(ctx('.sudo 255700000003', settings, A));
  assert.deepEqual(settings.session_settings.ses_a.sudo_numbers, ['255700000003']);
  const sudoCtx = ctx('.buttons on', settings, A, { jid: USER, sender: USER });
  await handleCommand(sudoCtx);
  assert.equal(settings.session_settings.ses_a.buttons_enabled, true);
  const escalate = ctx('.sudo 255700000004', settings, A, { jid: USER, sender: USER });
  await handleCommand(escalate);
  assert.match(lastText(escalate), /Only the bot owner/);
  assert.deepEqual(settings.session_settings.ses_a.sudo_numbers, ['255700000003']);
  // Sudo is per-session: same user has no permit on session B.
  const bCtx = ctx('.buttons on', settings, B, { jid: USER, sender: USER });
  await handleCommand(bCtx);
  assert.match(lastText(bCtx), /owner only/);
  const permit = ctx('.sudopermit 255700000003', settings, A);
  await handleCommand(permit);
  assert.match(lastText(permit), /Sudo permit — owner commands allowed/);
  await handleCommand(ctx('.unsudo 255700000003', settings, A));
  assert.deepEqual(settings.session_settings.ses_a.sudo_numbers, []);
});
