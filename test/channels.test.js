import test from 'node:test';
import assert from 'node:assert';
import { channelsToFollow, followChannels, reactToChannelPost, forwardedFromChannel, withForwardedFromChannel, forwardEnabled, MAIN_CHANNEL_INVITE } from '../src/channels.js';

const settings = { main_channel: { invite: MAIN_CHANNEL_INVITE, jid: null, name: 'XBOT' },
  follow_channels: [{ invite: 'https://whatsapp.com/channel/ABC1234567' }],
  auto_react: { enabled: true } };

test('main channel always first, admin channels included, deduped', () => {
  const list = channelsToFollow(settings);
  assert.equal(list.length, 2);
  assert.equal(list[0].main, true);
  assert.equal(channelsToFollow({ follow_channels: [{ invite: MAIN_CHANNEL_INVITE }] }).length, 1);
});
test('follow resolves invite and follows every channel', async () => {
  const followed = [];
  const sock = {
    newsletterMetadata: async (type, code) => ({ id: `120363${code.length}@newsletter`, name: 'Chan' }),
    newsletterFollow: async jid => followed.push(jid),
  };
  const results = await followChannels(sock, settings, { error() {} });
  assert.equal(followed.length, 2);
  assert.ok(results.every(r => r.ok));
});
test('auto-react on channel posts only', async () => {
  const reactions = [];
  const sock = { newsletterReactMessage: async (...a) => reactions.push(a) };
  const msg = { key: { remoteJid: '1203631@newsletter', server_id: '42', fromMe: false } };
  assert.equal(await reactToChannelPost(sock, msg, settings, () => 0), true);
  assert.equal(await reactToChannelPost(sock, msg, settings, () => 0.999), true);
  assert.equal(reactions[0][2], '❤️');
  assert.notEqual(reactions[1][2], reactions[0][2]); // random, not one emoji
  assert.equal(await reactToChannelPost(sock, { key: { remoteJid: '2557@s.whatsapp.net', server_id: '1' } }, settings), false);
});
test('forwarded-from-channel context when jid known', () => {
  const ctx = forwardedFromChannel({ main_channel: { jid: '1203631@newsletter', name: 'XBOT' } });
  assert.equal(ctx.forwardedNewsletterMessageInfo.newsletterJid, '1203631@newsletter');
  assert.equal(ctx.isForwarded, true);
});

test('withForwardedFromChannel merges mentions, skips delete/react', () => {
  const s = { main_channel: { jid: '1203631@newsletter', name: 'XBOT' } };
  const out = withForwardedFromChannel(s, { text: 'hi', mentions: ['2557@s.whatsapp.net'] });
  assert.equal(out.contextInfo.forwardingScore, 999);
  assert.deepEqual(out.contextInfo.mentionedJid, ['2557@s.whatsapp.net']);
  assert.equal(out.contextInfo.forwardedNewsletterMessageInfo.newsletterJid, '1203631@newsletter');
  assert.equal(withForwardedFromChannel(s, { delete: { id: '1' } }).contextInfo, undefined);
  assert.equal(withForwardedFromChannel(s, { react: { text: '❤️' } }).contextInfo, undefined);
  // No JID yet: still forwarded many times, newsletter info added once resolved+stored.
  const early = withForwardedFromChannel({}, { text: 'hi' });
  assert.equal(early.contextInfo.isForwarded, true);
  assert.equal(early.contextInfo.forwardingScore, 999);
});

test('.forward toggle: default ON, per-session off strips forwarded marks only for that session', () => {
  const s = { main_channel: { jid: '1203631@newsletter', name: 'XBOT' },
    session_toggles: { ses_1: { forward: false }, ses_2: { forward: true } } };
  assert.equal(forwardEnabled({}, 'ses_9'), true); // default ON
  assert.equal(forwardEnabled(s, 'ses_1'), false);
  assert.equal(forwardEnabled(s, 'ses_2'), true);
  const off = withForwardedFromChannel(s, { text: 'hi', mentions: ['2557@s.whatsapp.net'] }, 'ses_1');
  assert.equal(off.contextInfo, undefined);
  assert.deepEqual(off.mentions, ['2557@s.whatsapp.net']);
  const on = withForwardedFromChannel(s, { text: 'hi' }, 'ses_2');
  assert.equal(on.contextInfo.forwardingScore, 999);
  assert.equal(on.contextInfo.forwardedNewsletterMessageInfo.newsletterJid, '1203631@newsletter');
  // Pre-marked content is stripped when off, other contextInfo kept.
  const stripped = withForwardedFromChannel(s,
    { text: 'hi', contextInfo: { isForwarded: true, forwardingScore: 999, mentionedJid: ['2557@s.whatsapp.net'] } }, 'ses_1');
  assert.deepEqual(stripped.contextInfo, { mentionedJid: ['2557@s.whatsapp.net'] });
});

test('addfollowers: follow + react latest + followers count; command super-admin only', async () => {
  const { followAndReactChannel, channelFollowers } = await import('../src/channels.js');
  const calls = [];
  const mkSock = () => ({
    user: { id: '255780470905@s.whatsapp.net' },
    newsletterMetadata: async () => ({ id: '12036399@newsletter', name: 'My Chan' }),
    newsletterFollow: async jid => calls.push(['follow', jid]),
    newsletterFetchMessages: async () => ({ content: [{ tag: 'messages', content: [{ tag: 'message', attrs: { server_id: '777' } }] }] }),
    newsletterReactMessage: async (...a) => calls.push(['react', ...a]),
    newsletterSubscribers: async () => ({ subscribers: 1234 }),
    async sendMessage(jid, content) { calls.push(['send', jid, content]); return { key: { id: 'x' } }; },
  });
  const r = await followAndReactChannel(mkSock(), { invite: 'https://whatsapp.com/channel/ABC1234567' }, settings, () => 0);
  assert.equal(r.ok, true); assert.equal(r.reacted, true); assert.equal(r.followers, 1234);
  assert.equal(await channelFollowers(mkSock(), '12036399@newsletter'), 1234);

  const { handleCommand } = await import('../src/commands.js');
  const sent = [];
  const sock = mkSock();
  sock.sendMessage = async (jid, content) => { sent.push(content); return { key: { id: 'x' } }; };
  const other = mkSock();
  const ctx = {
    sock, jid: '255780470905@s.whatsapp.net', sender: '255780470905@s.whatsapp.net',
    cmd: 'addfollowers', text: '.addfollowers https://whatsapp.com/channel/ABC1234567',
    args: ['https://whatsapp.com/channel/ABC1234567'], prefix: '.',
    settings: { prefix: '.', follow_channels: [] },
    store: { async setSetting(k, v) { ctx.settings[k] = v; } },
    session: { id: 'ses_1', number: '255780470905' },
    sessions: { live: new Map([
      ['ses_1', { status: 'connected', sock, number: '255780470905' }],
      ['ses_2', { status: 'connected', sock: other, number: '255700000009' }],
    ]) },
    msg: { key: { remoteJid: '255780470905@s.whatsapp.net', fromMe: true, id: 'm1' }, message: { conversation: '.addfollowers x' } },
  };
  await handleCommand(ctx);
  const text = sent.map(c => c.text || '').join('\n');
  assert.match(text, /Followed: 2\/2/);
  assert.match(text, /Followers: 1,234/);
  assert.equal(ctx.settings.follow_channels.length, 1, 'persisted for other services/new connects');
  assert.ok(ctx.settings.channel_follow_request?.jid);
});
