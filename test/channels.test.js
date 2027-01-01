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
