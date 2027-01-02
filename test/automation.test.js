import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COMMANDS, countCommands, handleCommand, categoryMenu } from '../src/commands.js';
import {
  evaluateGroupMessage, detectBugMessage, moderateGroupMessage,
  handleParticipantsUpdate, handleCall, handleStatus, runDueJobs,
  groupToggle, sessionToggle, moderationAction,
} from '../src/automation.js';

const BOT = '255700000001@s.whatsapp.net';
const ADMIN = '255700000002@s.whatsapp.net';
const USER = '255700000003@s.whatsapp.net';
const KE = '254700000004@s.whatsapp.net';
const GROUP = '120363000000000000@g.us';
let PNG_CACHE = null;
async function testPng() {
  if (!PNG_CACHE) {
    const sharp = (await import('sharp')).default;
    PNG_CACHE = await sharp({ create: { width: 64, height: 64, channels: 4, background: '#336699' } }).png().toBuffer();
  }
  return PNG_CACHE;
}

function mockSock(overrides = {}) {
  const sent = [];
  const calls = [];
  return {
    user: { id: BOT }, sent, calls,
    async sendMessage(jid, content, opts) { sent.push({ jid, content, opts }); return { key: { id: 's1' } }; },
    async groupMetadata() {
      return {
        subject: 'Test Group', creation: 1700000000,
        participants: [
          { id: BOT, admin: 'admin' }, { id: ADMIN, admin: 'admin' },
          { id: USER, admin: null }, { id: KE, admin: null },
        ],
      };
    },
    async groupParticipantsUpdate(jid, targets, action) { calls.push(['participants', jid, targets, action]); },
    async groupRequestParticipantsList() { return [{ jid: USER }]; },
    async groupRequestParticipantsUpdate(jid, jids, action) { calls.push(['requests', jid, jids, action]); },
    async downloadMediaMessage() { return testPng(); },
    async readMessages(keys) { calls.push(['read', keys]); },
    async rejectCall(id, from) { calls.push(['rejectCall', id, from]); },
    async sendPresenceUpdate(p, jid) { calls.push(['presence', p, jid]); },
    async updateProfileName(name) { calls.push(['profileName', name]); },
    async updateProfilePicture(jid, buf) { calls.push(['profilePic', jid, buf.length]); },
    async updateProfileStatus(text) { calls.push(['profileStatus', text]); },
    ...overrides,
  };
}
function makeStore(settings) {
  return {
    settings,
    async setSetting(key, value) { settings[key] = value; },
  };
}
function makeCtx(text, { sock = mockSock(), settings = { prefix: '.' }, jid = GROUP, sender = ADMIN, session, quoted } = {}) {
  const [cmd, ...args] = text.slice(1).trim().split(/\s+/);
  return {
    sock, jid, sender, text, cmd: cmd.toLowerCase(), args, prefix: '.', settings,
    store: makeStore(settings),
    session: session || { id: 'ses_1', number: '255700000001', status: 'connected' },
    msg: {
      key: { remoteJid: jid, participant: sender, id: 'm1', fromMe: sender === BOT },
      message: {
        extendedTextMessage: {
          text,
          ...(quoted ? { contextInfo: { quotedMessage: quoted, stanzaId: 'q1', participant: USER } } : {}),
        },
      },
    },
  };
}
const lastText = sock => [...sock.sent].reverse()
  .map(s => s.content.text || s.content.caption || s.content.interactive?.body || '').find(Boolean) || '';
const groupMsg = (message, sender = USER) => ({
  key: { remoteJid: GROUP, participant: sender, id: `id${Math.random()}`, fromMe: false },
  message,
});

test('1000+ unique commands, no duplicate names or aliases', () => {
  assert.ok(countCommands() >= 1000, `count=${countCommands()}`);
  const names = COMMANDS.map(c => c.name);
  assert.equal(new Set(names).size, names.length);
  const all = [...names, ...COMMANDS.flatMap(c => c.aliases)];
  assert.equal(new Set(all).size, all.length, 'duplicate alias');
  for (const expected of ['antibug', 'antigroupstatus', 'kickall', 'kickcountry', 'modaction',
    'setbotimage', 'rpgprofile', 'quoteimage', 'stickertext', 'prayertimescity', 'redditdl',
    'blurimage', 'enhancephoto', 'schedule', 'remind', 'analytics']) {
    assert.ok(names.includes(expected), `missing ${expected}`);
  }
});

test('automation menu is vertical, one command per line', () => {
  const menu = categoryMenu(makeCtx('.menu automation'), 'Automation');
  assert.ok(menu.includes('┃𖤍│➣ .antisticker\n'));
  assert.ok(menu.includes('┃𖤍│➣ .antibug\n'));
  assert.ok(!menu.includes('· .'), 'no horizontal dot list');
});

test('group + session toggles persist per group/session in Supabase settings', async () => {
  const settings = { prefix: '.' };
  const sock = mockSock();
  await handleCommand(makeCtx('.antisticker on', { sock, settings }));
  assert.equal(settings.group_antisticker.ses_1[GROUP], true);
  assert.equal(groupToggle(settings, 'antisticker', GROUP, 'ses_1'), true);
  assert.equal(groupToggle(settings, 'antisticker', GROUP, 'ses_2'), false);
  assert.equal(groupToggle(settings, 'antisticker', 'other@g.us'), false);
  await handleCommand(makeCtx('.autotyping on', { sock, settings, sender: BOT, jid: BOT }));
  assert.equal(settings.session_toggles.ses_1.autotyping, true);
  assert.equal(sessionToggle(settings, 'ses_1', 'autotyping'), true);
  assert.equal(sessionToggle(settings, 'ses_2', 'autotyping'), false);
  // antibug ON by default everywhere, can be turned off per group
  assert.equal(groupToggle(settings, 'antibug', GROUP), true);
  await handleCommand(makeCtx('.antibug off', { sock, settings }));
  assert.equal(groupToggle(settings, 'antibug', GROUP, 'ses_1'), false);
});

test('modaction: only bot owner changes it, not group admin', async () => {
  const settings = { prefix: '.' };
  const sock = mockSock();
  await handleCommand(makeCtx('.modaction kick', { sock, settings, sender: ADMIN }));
  assert.match(lastText(sock), /owner only/);
  assert.equal(moderationAction(settings, 'ses_1'), 'warn');
  await handleCommand(makeCtx('.modaction kick', { sock, settings, sender: BOT, jid: BOT }));
  assert.equal(settings.session_moderation_action.ses_1, 'kick');
  assert.equal(moderationAction(settings, 'ses_1'), 'kick');
  assert.equal(moderationAction(settings, 'ses_2'), 'warn');
});

test('evaluate: sticker/group-status/badword/viewonce/tag violations', () => {
  const settings = {
    group_antisticker: { [GROUP]: true },
    group_antigroupstatus: { [GROUP]: true },
    group_antibadword: { [GROUP]: true },
    group_antiviewonce: { [GROUP]: true },
    group_antitag: { [GROUP]: true },
  };
  const check = msg => evaluateGroupMessage({ settings, jid: GROUP, sender: USER, msg, botNumber: BOT })?.feature ?? null;
  assert.equal(check(groupMsg({ stickerMessage: {} })), 'antisticker');
  assert.equal(check(groupMsg({ groupStatusMessageV2: { message: { conversation: 'hi' } } })), 'antigroupstatus');
  assert.equal(check(groupMsg({ conversation: 'you are a bitch' })), 'antibadword');
  assert.equal(check(groupMsg({ viewOnceMessageV2: { message: { imageMessage: {} } } })), 'antiviewonce');
  assert.equal(check(groupMsg({
    extendedTextMessage: {
      text: 'hi all',
      contextInfo: { mentionedJid: [USER, KE, ADMIN, BOT, '255700000009@s.whatsapp.net'] },
    },
  })), 'antitag');
  assert.equal(check(groupMsg({ conversation: 'hello everyone' })), null);
});

test('evaluate: antispam repeat + antiflood burst', () => {
  const settings = { group_antispam: { [GROUP]: true }, group_antiflood: { [GROUP]: true } };
  const state = { recent: new Map() };
  let hit = null;
  for (let i = 0; i < 3; i++) {
    hit = evaluateGroupMessage({
      settings, jid: GROUP, sender: USER, state,
      msg: groupMsg({ conversation: 'buy now' }), botNumber: BOT, now: 1000 + i,
    });
  }
  assert.equal(hit?.feature, 'antispam');
  const state2 = { recent: new Map() };
  hit = null;
  for (let i = 0; i < 10; i++) {
    hit = evaluateGroupMessage({
      settings, jid: GROUP, sender: USER, state: state2,
      msg: groupMsg({ conversation: `msg ${i}` }), botNumber: BOT, now: 2000 + i,
    }) || hit;
  }
  assert.equal(hit?.feature, 'antiflood');
});

test('antibug detection: invisible chars, exe file, mass mentions, clean passes', () => {
  assert.ok(detectBugMessage(groupMsg({ conversation: 'hi' + '\u200B'.repeat(30) })));
  assert.ok(detectBugMessage(groupMsg({ documentMessage: { fileName: 'bug.exe', fileLength: 100 } })));
  assert.ok(detectBugMessage(groupMsg({
    extendedTextMessage: {
      text: 'x',
      contextInfo: { mentionedJid: Array.from({ length: 60 }, (_, i) => `2557000000${i}@s.whatsapp.net`) },
    },
  })));
  assert.equal(detectBugMessage(groupMsg({ conversation: 'hello group' })), null);
  assert.equal(detectBugMessage(groupMsg({ imageMessage: { width: 800, height: 600 } })), null);
});

test('moderation warn repeat -> auto-kick when bot is group admin; admin exempt', async () => {
  const settings = { prefix: '.', group_antisticker: { ses_1: { [GROUP]: true } }, session_settings: { ses_1: { warn_limit: 2 } }, warnings: {} };
  const sock = mockSock();
  const entry = { number: '255700000001' };
  const store = makeStore(settings);
  const run = sender => moderateGroupMessage({
    sock, entry, settings, store, sessionId: 'ses_1',
    msg: groupMsg({ stickerMessage: {} }, sender),
  });
  assert.equal(await run(ADMIN), false, 'group admin exempt');
  assert.equal(await run(USER), true);
  assert.match(lastText(sock), /warning 1\/2/);
  assert.equal(await run(USER), true);
  assert.match(lastText(sock), /removed/);
  assert.ok(sock.calls.some(c => c[0] === 'participants' && c[3] === 'remove' && c[2].includes(USER)));
  assert.ok(sock.sent.some(s => s.content.delete), 'message deleted');
});

test('moderation action delete = no warn; kick = immediate; antibug kicks', async () => {
  const entry = { number: '255700000001' };
  // delete only
  let settings = {
    group_antisticker: { ses_1: { [GROUP]: true } }, warnings: {},
    session_moderation_action: { ses_1: 'delete' },
  };
  let sock = mockSock();
  await moderateGroupMessage({
    sock, entry, settings, store: makeStore(settings), sessionId: 'ses_1',
    msg: groupMsg({ stickerMessage: {} }),
  });
  assert.deepEqual(settings.warnings, {});
  assert.ok(!sock.calls.some(c => c[0] === 'participants'));
  // kick immediately
  settings = {
    group_antisticker: { ses_1: { [GROUP]: true } }, warnings: {},
    session_moderation_action: { ses_1: 'kick' },
  };
  sock = mockSock();
  await moderateGroupMessage({
    sock, entry, settings, store: makeStore(settings), sessionId: 'ses_1',
    msg: groupMsg({ stickerMessage: {} }),
  });
  assert.ok(sock.calls.some(c => c[0] === 'participants' && c[3] === 'remove'));
  // antibug kicks even in warn mode
  settings = { warnings: {} };
  sock = mockSock();
  const handled = await moderateGroupMessage({
    sock, entry, settings, store: makeStore(settings), sessionId: 'ses_1',
    msg: groupMsg({ conversation: 'crash' + '\u200B'.repeat(40) }),
  });
  assert.equal(handled, true);
  assert.ok(sock.calls.some(c => c[0] === 'participants' && c[3] === 'remove' && c[2].includes(USER)));
});

test('participants: custom welcome, promote notify, anti-join kick', async () => {
  const settings = {
    group_welcome: { [GROUP]: true },
    group_welcome_text: { [GROUP]: 'Karibu {user} to {group}!' },
    group_autopromote: { [GROUP]: true },
  };
  const sock = mockSock();
  await handleParticipantsUpdate({ sock, settings, update: { id: GROUP, action: 'add', participants: [USER] } });
  assert.match(lastText(sock), /Karibu @255700000003 to Test Group!/);
  await handleParticipantsUpdate({ sock, settings, update: { id: GROUP, action: 'promote', participants: [USER] } });
  assert.match(lastText(sock), /now a group admin/);
  settings.group_antijoin = { [GROUP]: true };
  await handleParticipantsUpdate({ sock, settings, update: { id: GROUP, action: 'add', participants: [KE] } });
  assert.ok(sock.calls.some(c => c[0] === 'participants' && c[3] === 'remove' && c[2].includes(KE)));
});

test('anticall rejects, status auto-view + auto-react', async () => {
  const settings = { session_toggles: { ses_1: { anticall: true, autoviewstatus: true, autoreactstatus: true } } };
  const sock = mockSock();
  const rejected = await handleCall({
    sock, settings, sessionId: 'ses_1',
    calls: [{ id: 'call1', from: USER, status: 'offer' }],
  });
  assert.equal(rejected, 1);
  assert.ok(sock.calls.some(c => c[0] === 'rejectCall'));
  const msg = {
    key: { remoteJid: 'status@broadcast', participant: USER, id: 'st1', fromMe: false },
    message: { imageMessage: {} },
  };
  assert.equal(await handleStatus({ sock, settings, sessionId: 'ses_1', msg }), true);
  assert.ok(sock.calls.some(c => c[0] === 'read'));
  assert.ok(sock.sent.some(s => s.jid === 'status@broadcast' && s.content.react));
});

test('schedule + remind persist and run when due', async () => {
  const settings = { prefix: '.' };
  const sock = mockSock();
  await handleCommand(makeCtx('.schedule 1m Hello group', { sock, settings }));
  assert.equal(settings.scheduled_messages.length, 1);
  assert.equal(settings.scheduled_messages[0].session_id, 'ses_1');
  await handleCommand(makeCtx('.remind 1m Drink water', { sock, settings }));
  assert.equal(settings.reminders.length, 1);
  const live = new Map([['ses_1', { sock, status: 'connected' }]]);
  const sent = await runDueJobs({
    live, settings, store: makeStore(settings), now: Date.now() + 120000,
  });
  assert.equal(sent, 2);
  assert.equal(settings.scheduled_messages.length, 0);
  assert.ok(sock.sent.some(s => (s.content.text || '').includes('Hello group')));
  assert.ok(sock.sent.some(s => (s.content.text || '').includes('Reminder: Drink water')));
});

test('kickall/kickcountry safeguards: confirm + admins/owner/bot protected', async () => {
  const settings = { prefix: '.' };
  const sock = mockSock();
  await handleCommand(makeCtx('.kickall', { sock, settings }));
  assert.match(lastText(sock), /kickall confirm/);
  assert.ok(!sock.calls.some(c => c[0] === 'participants'));
  await handleCommand(makeCtx('.kickall confirm', { sock, settings }));
  const removed = sock.calls.find(c => c[0] === 'participants')[2];
  assert.deepEqual(removed.sort(), [KE, USER].sort());
  const sock2 = mockSock();
  await handleCommand(makeCtx('.kickcountry 254 confirm', { sock: sock2, settings }));
  assert.deepEqual(sock2.calls.find(c => c[0] === 'participants')[2], [KE]);
  // non-admin cannot
  const sock3 = mockSock();
  await handleCommand(makeCtx('.kickall confirm', { sock: sock3, settings, sender: USER }));
  assert.match(lastText(sock3), /admins only/);
});

test('per-session bot name + image stored in Supabase branding', async () => {
  const settings = { prefix: '.' };
  const sock = mockSock();
  await handleCommand(makeCtx('.setbotname SimbaBot', { sock, settings, sender: BOT, jid: BOT }));
  assert.equal(settings.session_branding.ses_1.bot_name, 'SimbaBot');
  assert.ok(sock.calls.some(c => c[0] === 'profileName' && c[1] === 'SimbaBot'));
  await handleCommand(makeCtx('.setbotimage', {
    sock, settings, sender: BOT, jid: BOT,
    quoted: { imageMessage: { mimetype: 'image/png' } },
  }));
  assert.ok(settings.session_branding.ses_1.menu_image_b64.length > 50);
  assert.ok(sock.calls.some(c => c[0] === 'profilePic'));
  await handleCommand(makeCtx('.botimage', { sock, settings, sender: BOT, jid: BOT }));
  assert.ok(sock.sent.some(s => s.content.image && /SimbaBot/.test(s.content.caption || '')));
});

test('new categories work: RPG, canvas card, sticker, photo edit, tools, islamic', async () => {
  const settings = { prefix: '.' };
  const sock = mockSock();
  await handleCommand(makeCtx('.rpgprofile', { sock, settings, sender: USER, jid: USER }));
  assert.match(lastText(sock), /RPG Profile/);
  assert.ok(settings.rpg_profiles['ses_1:255700000003']);
  await handleCommand(makeCtx('.dailyreward', { sock, settings, sender: USER, jid: USER }));
  assert.match(lastText(sock), /Daily reward/);
  await handleCommand(makeCtx('.quoteimage Stay strong', { sock, settings, sender: USER, jid: USER }));
  assert.ok(sock.sent.some(s => s.content.image));
  await handleCommand(makeCtx('.stickertext Hello', { sock, settings, sender: USER, jid: USER }));
  assert.ok(sock.sent.some(s => s.content.sticker));
  await handleCommand(makeCtx('.blurimage', {
    sock, settings, sender: USER, jid: USER,
    quoted: { imageMessage: { mimetype: 'image/png' } },
  }));
  assert.ok(sock.sent.filter(s => s.content.image).length >= 2);
  await handleCommand(makeCtx('.jsonformat {"a":1}', { sock, settings, sender: USER, jid: USER }));
  assert.match(lastText(sock), /"a": 1/);
  await handleCommand(makeCtx('.salahrakats', { sock, settings, sender: USER, jid: USER }));
  assert.match(lastText(sock), /Fajr/);
  await handleCommand(makeCtx('.analytics', { sock, settings, sender: BOT, jid: BOT }));
  assert.match(lastText(sock), /ANALYTICS/);
});

test('system notices: group status mention never triggers antibug/reply/react', async () => {
  const { systemMessageKind } = await import('../src/messageEngine.js');
  const { SessionManager } = await import('../src/sessions.js');
  const { reactToChannelPost } = await import('../src/channels.js');
  const mention = groupMsg({
    groupStatusMentionMessage: { message: { protocolMessage: {
      key: { remoteJid: 'status@broadcast', id: 'st1' }, type: 'STATUS_MENTION_MESSAGE',
    } } },
  });
  assert.equal(systemMessageKind(mention), 'group-status-mention');
  assert.equal(systemMessageKind(groupMsg({ protocolMessage: { type: 14 } })), 'protocol');
  assert.equal(systemMessageKind(groupMsg({ reactionMessage: { text: '❤️' } })), 'reaction');
  assert.equal(systemMessageKind({ key: { remoteJid: 'status@broadcast' }, message: { imageMessage: {} } }), 'status-broadcast');
  assert.equal(systemMessageKind({ key: { remoteJid: '1203631@newsletter' }, message: { conversation: 'post' } }), 'newsletter');
  assert.equal(systemMessageKind(groupMsg({ conversation: '.menu' })), null, 'real command is content');

  // The screenshot bug: antibug is ON by default and the unknown mention
  // shape used to be flagged as a bug payload -> delete + warn in group.
  assert.equal(detectBugMessage(mention), null);
  assert.equal(evaluateGroupMessage({
    settings: {}, jid: GROUP, sender: USER, msg: mention, botNumber: BOT,
  }), null, 'antigroupstatus off: no violation');

  // Full incoming path with auto-read/react/reply ON: bot sends nothing,
  // reads nothing, reacts to nothing, and never reaches command dispatch.
  let dispatched = 0;
  const settings = {
    prefix: '.', warnings: {},
    session_toggles: { ses_1: { autoread: true, autoreact: true, autoreply: true, antiprivate: true } },
  };
  const store = { settings, isActive: () => true, accountById: async () => ({ id: 'a1' }),
    async setSetting(k, v) { settings[k] = v; } };
  const manager = new SessionManager({
    db: {}, store, settings, onMessage: async () => { dispatched += 1; },
  });
  const entry = { number: '255700000001', antideleteCache: new Map() };
  const sessionRow = { id: 'ses_1', account_id: 'a1', number: '255700000001' };
  for (const msg of [
    mention,
    groupMsg({ statusMentionMessage: { message: { protocolMessage: { type: 'STATUS_MENTION_MESSAGE' } } } }),
    groupMsg({ protocolMessage: { type: 14, key: { id: 'x' } } }), // edit notice
    groupMsg({ reactionMessage: { text: '🔥', key: { id: 'x' } } }),
    groupMsg({ groupStatusMessageV2: { message: { conversation: '.menu' } } }),
    { key: { remoteJid: 'status@broadcast', participant: USER, id: 's9', fromMe: false },
      message: { protocolMessage: { type: 0, key: { id: 's8' } } } },
  ]) {
    const sock = mockSock();
    await manager.handleIncoming(sock, entry, sessionRow, {}, msg);
    assert.equal(sock.sent.length, 0, `no send for ${systemMessageKind(msg)}`);
    assert.equal(sock.calls.length, 0, `no read/react for ${systemMessageKind(msg)}`);
  }
  assert.equal(dispatched, 0, 'system notices never dispatch commands');

  // A real command still reaches dispatch.
  const sockCmd = mockSock();
  await manager.handleIncoming(sockCmd, entry, sessionRow, {}, groupMsg({ conversation: '.menu' }));
  assert.equal(dispatched, 1);

  // Antigroupstatus ON: a status MENTION notice is still never touched —
  // deleting that protocol notice leaves "Waiting for this message"
  // placeholders in the group. Bot sends/reads/reacts to nothing.
  const settingsOn = { prefix: '.', warnings: {}, group_antigroupstatus: { ses_1: { [GROUP]: true } },
    session_toggles: { ses_1: { autoread: true, autoreact: true } } };
  const storeOn = { settings: settingsOn, isActive: () => true, accountById: async () => ({ id: 'a1' }),
    async setSetting(k, v) { settingsOn[k] = v; } };
  const managerOn = new SessionManager({ db: {}, store: storeOn, settings: settingsOn, onMessage: async () => {} });
  const sockOn = mockSock();
  await managerOn.handleIncoming(sockOn, { number: '255700000001', antideleteCache: new Map() },
    sessionRow, {}, mention);
  assert.equal(sockOn.sent.length, 0, 'mention never deleted/warned, even antigroupstatus on');
  assert.equal(sockOn.calls.length, 0, 'mention never read/reacted to');
  assert.equal(evaluateGroupMessage({
    settings: settingsOn, jid: GROUP, sender: USER, msg: mention, botNumber: BOT, sessionId: 'ses_1',
  }), null, 'mention is never a violation');

  // Antigroupstatus ON + a real group status POST: still deleted + warned.
  const sockPost = mockSock();
  await managerOn.handleIncoming(sockPost, { number: '255700000001', antideleteCache: new Map() },
    sessionRow, {}, groupMsg({ groupStatusMessageV2: { message: { conversation: 'hi' } } }));
  assert.ok(sockPost.sent.some(s => s.content.delete), 'group status post deleted when antigroupstatus on');
  assert.match(lastText(sockPost), /warning 1\/3/);

  // Status/newsletter dedicated handlers ignore protocol notices.
  const sockStatus = mockSock();
  const statusSettings = { session_toggles: { ses_1: { autoviewstatus: true, autoreactstatus: true } } };
  assert.equal(await handleStatus({
    sock: sockStatus, settings: statusSettings, sessionId: 'ses_1',
    msg: { key: { remoteJid: 'status@broadcast', participant: USER, id: 'sp1', fromMe: false },
      message: { reactionMessage: { text: '❤️' } } },
  }), false);
  assert.equal(sockStatus.sent.length + sockStatus.calls.length, 0);
  const reactions = [];
  assert.equal(await reactToChannelPost(
    { newsletterReactMessage: async (...a) => reactions.push(a) },
    { key: { remoteJid: '1203631@newsletter', server_id: '42', fromMe: false },
      message: { protocolMessage: { type: 14 } } },
    { main_channel: { jid: '1203631@newsletter' } },
  ), false);
  assert.equal(reactions.length, 0);
});

test('.forward on|off: owner only, per session, default ON, reply reflects new state', async () => {
  const settings = { prefix: '.' };
  const sock = mockSock();
  // Default ON, and the status reply itself carries the forwarded effect.
  await handleCommand(makeCtx('.forward', { sock, settings, sender: BOT, jid: BOT }));
  assert.match(lastText(sock), /Channel-forward: ON/);
  assert.equal(sock.sent.at(-1).content.contextInfo.forwardingScore, 999);
  // Non-owner cannot change it.
  await handleCommand(makeCtx('.forward off', { sock, settings, sender: ADMIN, jid: BOT }));
  assert.equal(settings.session_toggles, undefined);
  // Owner turns it off for this session only; confirmation is already plain.
  await handleCommand(makeCtx('.forward off', { sock, settings, sender: BOT, jid: BOT }));
  assert.equal(settings.session_toggles.ses_1.forward, false);
  assert.equal(sessionToggle(settings, 'ses_1', 'forward'), false);
  assert.equal(sessionToggle(settings, 'ses_2', 'forward'), true);
  assert.match(lastText(sock), /Channel-forward: OFF/);
  assert.equal(sock.sent.at(-1).content.contextInfo, undefined);
  // Later replies on this session stay plain; another session still forwarded.
  await handleCommand(makeCtx('.ping', { sock, settings, sender: BOT, jid: BOT }));
  assert.equal(sock.sent.at(-1).content.contextInfo, undefined);
  const other = makeCtx('.ping', { sock, settings, sender: BOT, jid: BOT });
  other.session = { id: 'ses_2', number: '255700000009', status: 'connected' };
  await handleCommand(other);
  assert.equal(sock.sent.at(-1).content.contextInfo.forwardingScore, 999);
  // Back on.
  await handleCommand(makeCtx('.forward on', { sock, settings, sender: BOT, jid: BOT }));
  assert.equal(settings.session_toggles.ses_1.forward, true);
  assert.equal(sock.sent.at(-1).content.contextInfo.forwardingScore, 999);
});

test('auto defaults: all auto OFF except antidelete', async () => {
  const { SESSION_FEATURES } = await import('../src/automation.js');
  for (const f of SESSION_FEATURES) {
    if (f.name.startsWith('auto') || f.name === 'anticall' || f.name === 'callanswer' || f.name === 'antiprivate') {
      assert.equal(sessionToggle({}, 'ses_1', f.name), false, `${f.name} off by default`);
    }
  }
  assert.equal(sessionToggle({}, 'ses_1', 'antidelete'), true, 'antidelete ON by default');
  const { autoReactSettings } = await import('../src/channels.js');
  assert.equal(autoReactSettings({}).enabled, true, 'channel auto-react ON (channel only)');
  assert.equal(autoReactSettings({ auto_react: { enabled: false } }).enabled, false, 'admin can turn it off');
});
