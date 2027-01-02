import test from 'node:test';
import assert from 'node:assert/strict';
import {
  enableMirror, disableMirror, verifyMirrorLogin, mirrorEnabled,
  appendMirrorEvent, loadMirrorRows, mirrorEventFromMessage,
  deriveMirrorKey, decryptPayload, resolveChatJid, normalizePnJid,
  isRealPhoneNumber, maskPhoneNumber, chatIdentity,
} from '../src/xmirror.js';
import { COMMANDS, countCommands, handleCommand } from '../src/commands.js';

function fakeStore() {
  const settings = { site_domain: 'xbot.lupinverse.site' };
  return {
    settings,
    db: {
      rows: [],
      async insert(table, row) { if (table !== 'xmirror_events') throw new Error('no table'); this.rows.push(row); },
      async select(table) { return table === 'xmirror_events' ? [...this.rows].reverse() : []; },
      async remove() { this.rows = []; },
    },
    async setSetting(k, v) { settings[k] = v; },
  };
}

test('xmirror command registered, total 1054', () => {
  assert.equal(countCommands(), 1054);
  assert.ok(COMMANDS.some(c => c.name === 'wa-mirror' && c.category === 'Owner'));
});

test('enable -> encrypted storage -> login decrypts, wrong password fails', async () => {
  const store = fakeStore();
  const r = await enableMirror({ store, settings: store.settings, sessionId: 'ses1', number: '255780470905' });
  assert.match(r.link, /xbot\.lupinverse\.site\/wa-mirror\/255780470905\/$/);
  assert.ok(r.password.length >= 12);
  assert.equal(mirrorEnabled(store.settings, 'ses1'), true);
  // Supabase state holds salt+verifier only, never the password/key.
  assert.ok(!JSON.stringify(store.settings).includes(r.password));

  const event = { kind: 'message', chatJid: '255712345678@s.whatsapp.net',
    chat: { jid: '255712345678@s.whatsapp.net', number: '255712345678', name: 'Amina', pic: null },
    message: { id: 'M1', fromMe: false, type: 'text', label: null, text: 'Habari siri', status: 0, at: 1 } };
  assert.equal(await appendMirrorEvent({ db: store.db, store, settings: store.settings, sessionId: 'ses1', event }), true);
  const rows = await loadMirrorRows({ db: store.db, settings: store.settings, sessionId: 'ses1' });
  assert.equal(rows.length, 1); // public row only: number secret withheld (locked)
  assert.ok(!rows[0].payload.includes('Habari')); // ciphertext only
  assert.ok(!JSON.stringify(rows[0]).includes('255712345678')); // chat number hashed

  assert.equal(verifyMirrorLogin(store.settings, '255780470905', 'wrong-pass'), null);
  const hit = verifyMirrorLogin(store.settings, '255780470905', r.password);
  assert.equal(hit.sessionId, 'ses1');
  const key = deriveMirrorKey(r.password, hit.salt);
  assert.equal(decryptPayload(key, rows[0].payload).message.text, 'Habari siri');

  await disableMirror({ store, settings: store.settings, sessionId: 'ses1' });
  assert.equal(mirrorEnabled(store.settings, 'ses1'), false);
  assert.equal(verifyMirrorLogin(store.settings, '255780470905', r.password), null);
});

test('mirror extract: DM text/media labels/reaction, group identity', async () => {
  const sock = { profilePictureUrl: async () => 'https://example.com/p.jpg' };
  const contacts = new Map([['255712345678@s.whatsapp.net', { name: 'Amina Juma' }]]);
  const base = { key: { remoteJid: '255712345678@s.whatsapp.net', id: 'A1', fromMe: false }, pushName: 'Amina', messageTimestamp: 1767225600 };
  const text = await mirrorEventFromMessage({ sock, contacts, msg: { ...base, message: { conversation: 'Mambo' } } });
  assert.equal(text.chat.name, 'Amina Juma'); // saved contact name wins
  assert.equal(text.chat.pic, 'https://example.com/p.jpg');
  assert.equal(text.message.text, 'Mambo');

  const voice = await mirrorEventFromMessage({ sock, contacts, msg: { ...base,
    message: { audioMessage: { ptt: true, mimetype: 'audio/ogg' } } } });
  assert.equal(voice.message.type, 'voice');
  assert.equal(voice.message.label, 'Voice note');

  const sticker = await mirrorEventFromMessage({ sock, contacts, msg: { ...base,
    message: { stickerMessage: { mimetype: 'image/webp' } } } });
  assert.equal(sticker.message.label, 'Sticker');

  const reaction = await mirrorEventFromMessage({ sock, contacts, msg: { ...base,
    message: { reactionMessage: { key: { id: 'A1' }, text: '🔥' } } } });
  assert.equal(reaction.kind, 'reaction');
  assert.equal(reaction.emoji, '🔥');

  const group = await mirrorEventFromMessage({ sock: { ...sock, groupMetadata: async () => ({ subject: 'Wadau', participants: [{}, {}] }) }, contacts, msg: {
    key: { remoteJid: '120363@g.us', participant: '255712345678@s.whatsapp.net', id: 'G1', fromMe: false },
    pushName: 'Amina', message: { conversation: 'hi' } } });
  assert.equal(group.kind, 'group-message');
  assert.equal(group.chat.name, 'Wadau');
  assert.equal(group.chat.isGroup, true);
  assert.equal(group.message.senderNumber, '255712345678');

  const lid = await mirrorEventFromMessage({ sock, contacts, msg: {
    key: { remoteJid: '999888@lid', remoteJidAlt: '255712345678@s.whatsapp.net', id: 'L1', fromMe: false },
    pushName: 'Amina', message: { conversation: 'lid hi' } } });
  assert.equal(lid.chat.number, '255712345678'); // LID resolved to number
});

test('kill-switch: mirror ON blocks other commands in dispatcher', async () => {
  const sent = [];
  const ctx = {
    sock: { user: { id: '255780470905@s.whatsapp.net' },
      sendMessage: async (jid, content) => { sent.push(content); } },
    msg: { key: { remoteJid: '255780470905@s.whatsapp.net', fromMe: true } },
    jid: '255780470905@s.whatsapp.net', sender: '255780470905@s.whatsapp.net',
    cmd: 'ping', text: '.ping', args: [], prefix: '.',
    settings: { xmirror: { ses1: { enabled: true, number: '255780470905' } } },
    session: { id: 'ses1', number: '255780470905' },
  };
  assert.equal(await handleCommand(ctx), false);
  assert.equal(sent.length, 0);
});

test('jid resolver: real number any country, never raw jid/lid', async () => {
  // Device suffix + @c.us + bare digits all normalize to the real number.
  assert.equal(normalizePnJid('255780470905:12@s.whatsapp.net'), '255780470905@s.whatsapp.net');
  assert.equal(normalizePnJid('447911123456@c.us'), '447911123456@s.whatsapp.net');
  assert.equal(normalizePnJid('14155552671'), '14155552671@s.whatsapp.net');
  assert.equal(normalizePnJid('123456789012345678@lid'), null);
  assert.equal(normalizePnJid('120363@g.us'), null);
  assert.equal(isRealPhoneNumber('255780470905'), true);
  assert.equal(isRealPhoneNumber('123456789012345678'), false); // LID-length

  // Masked local style, any country.
  assert.equal(maskPhoneNumber('255780470905'), '07******05');
  assert.equal(maskPhoneNumber('254712345689'), '07******89');
  assert.equal(maskPhoneNumber('123456789012345678@lid'), 'Namba imefichwa');

  // LID via saved contact phoneNumber.
  const contacts = new Map([['999888777@lid',
    { id: '999888777@lid', lid: '999888777@lid', phoneNumber: '255712345678@s.whatsapp.net', name: 'Amina Juma' }]]);
  assert.equal(await resolveChatJid({}, '999888777@lid', null, contacts),
    '255712345678@s.whatsapp.net');
  // LID via Baileys lidMapping.
  const sock = { signalRepository: { lidMapping: { getPNForLID: async () => '254712345689@s.whatsapp.net' } } };
  assert.equal(await resolveChatJid(sock, '111222333@lid', null, new Map()),
    '254712345689@s.whatsapp.net');
  // Unresolvable LID: identity carries no number, so UI hides it (no raw JID).
  const who = await chatIdentity({}, new Map(), '123456789012345678@lid',
    { key: { fromMe: false }, pushName: 'Mgeni' });
  assert.equal(who.number, '');
  assert.equal(who.name, 'Mgeni');
  assert.equal(maskPhoneNumber(who.number), 'Namba imefichwa');
});

import { cloudinaryConfig, cloudinaryReady, cloudinarySignature, uploadToCloudinary, resourceTypeFor } from '../src/cloudinary.js';

test('cloudinary: env-only keys, signed upload, resource types', async () => {
  assert.equal(cloudinaryReady(cloudinaryConfig({})), false);
  const cfg = cloudinaryConfig({ CLOUDINARY_CLOUD_NAME: 'demo', CLOUDINARY_API_KEY: 'k', CLOUDINARY_API_SECRET: 's' });
  assert.equal(cloudinaryReady(cfg), true);
  assert.equal(resourceTypeFor('sticker', 'image/webp'), 'image');
  assert.equal(resourceTypeFor('voice', 'audio/ogg'), 'video');
  assert.equal(resourceTypeFor('document', 'application/pdf'), 'raw');
  assert.match(cloudinarySignature({ folder: 'xmirror/a', timestamp: 1 }, 's'), /^[a-f0-9]{40}$/);
  let seenUrl = ''; let seenForm = null;
  const fetchImpl = async (url, opts) => {
    seenUrl = url; seenForm = opts.body;
    return { ok: true, json: async () => ({ secure_url: 'https://res.cloudinary.com/demo/image/upload/x.webp', public_id: 'xmirror/a/x', resource_type: 'image', format: 'webp', bytes: 4 }) };
  };
  const up = await uploadToCloudinary(Buffer.from('RIFF'), { type: 'sticker', mime: 'image/webp', folder: 'xmirror/a', cfg, fetchImpl });
  assert.match(seenUrl, /demo\/image\/upload$/);
  assert.ok(seenForm.get('signature'));
  assert.equal(up.url, 'https://res.cloudinary.com/demo/image/upload/x.webp');
  assert.equal(await uploadToCloudinary(Buffer.from('x'), { cfg: cloudinaryConfig({}), fetchImpl }), null);
});

test('xmirror media: uploaded link inside encrypted payload only', async () => {
  const sock = { profilePictureUrl: async () => null };
  const contacts = new Map();
  const msg = { key: { remoteJid: '255712345678@s.whatsapp.net', id: 'V1', fromMe: false },
    pushName: 'Amina', messageTimestamp: 1767225600,
    message: { videoMessage: { mimetype: 'video/mp4', caption: 'Angalia hii', seconds: 12 } } };
  const event = await mirrorEventFromMessage({ sock, contacts, msg,
    download: async () => Buffer.from('fake-mp4'),
    uploadMedia: async (buf, opts) => {
      assert.equal(opts.type, 'video');
      return { url: 'https://res.cloudinary.com/demo/video/upload/v.mp4', publicId: 'v', resourceType: 'video', format: 'mp4', bytes: buf.length, width: 720, height: 1280, duration: 12 };
    } });
  assert.equal(event.message.media.url, 'https://res.cloudinary.com/demo/video/upload/v.mp4');
  assert.equal(event.message.text, 'Angalia hii');
  const store = fakeStore();
  const r = await enableMirror({ store, settings: store.settings, sessionId: 'sesM', number: '255780470905' });
  await appendMirrorEvent({ db: store.db, store, settings: store.settings, sessionId: 'sesM', event });
  let rows = await loadMirrorRows({ db: store.db, settings: store.settings, sessionId: 'sesM' });
  assert.ok(!JSON.stringify(rows).includes('cloudinary')); // locked: secret row withheld
  assert.equal(rows.length, 1);
  const { grantMirrorUnlock } = await import('../src/xmirrorUnlocks.js');
  await grantMirrorUnlock({ store, settings: store.settings, sessionId: 'sesM', packId: 'video' });
  rows = await loadMirrorRows({ db: store.db, settings: store.settings, sessionId: 'sesM' });
  assert.ok(!JSON.stringify(rows).includes('cloudinary')); // link encrypted, not plaintext
  const key = deriveMirrorKey(r.password, verifyMirrorLogin(store.settings, '255780470905', r.password).salt);
  const secret = rows.map(row => decryptPayload(key, row.payload)).find(e => e.kind === 'secret');
  assert.equal(secret.media.url, 'https://res.cloudinary.com/demo/video/upload/v.mp4');
  const pub = rows.map(row => decryptPayload(key, row.payload)).find(e => e.kind === 'message');
  assert.equal(pub.message.media, null); // public row never carries the link
  assert.equal(pub.chat.number, ''); // nor the full number
  // No download function -> label-only, no fake media.
  const bare = await mirrorEventFromMessage({ sock, contacts, msg });
  assert.equal(bare.message.media, null);
  assert.equal(bare.message.label, 'Video');
});

import {
  MIRROR_PACKS, packById, packForFeature, featureForMediaType,
  mirrorUnlockState, grantMirrorUnlock, featureUnlocked,
} from '../src/xmirrorUnlocks.js';
import { splitMirrorEvent, filterLockedRows, callEvent } from '../src/xmirror.js';

test('xmirror packs: exact prices, 7 days, feature mapping', () => {
  assert.deepEqual(MIRROR_PACKS.map(p => [p.id, p.price_tzs, p.days]), [
    ['numbers', 5000, 7], ['video', 10000, 7], ['media', 15000, 7],
    ['all_media', 30000, 7], ['groups_calls', 20000, 7], ['everything', 50000, 7],
  ]);
  assert.deepEqual(packById('media').features, ['audio', 'sticker', 'image', 'document']);
  assert.equal(packForFeature('numbers').id, 'numbers');
  assert.equal(packForFeature('video').id, 'video');
  assert.equal(packForFeature('sticker').id, 'media');
  assert.equal(packForFeature('groups').id, 'groups_calls');
  assert.equal(packForFeature('calls').id, 'groups_calls');
  assert.equal(featureForMediaType('voice'), 'audio');
  assert.equal(featureForMediaType('video'), 'video');
  assert.equal(featureForMediaType('text'), null);
});

test('xmirror unlocks: per-session expiry, stacking, isolation', async () => {
  const store = fakeStore();
  const now = Date.parse('2027-01-01T00:00:00Z');
  let state = await grantMirrorUnlock({ store, settings: store.settings, sessionId: 'sesA', packId: 'numbers', now });
  assert.equal(state.features.numbers.unlocked, true);
  assert.equal(state.features.video.unlocked, false);
  assert.equal(Date.parse(state.features.numbers.expires_at), now + 7 * 864e5);
  // Other session untouched.
  assert.equal(featureUnlocked(store.settings, 'sesB', 'numbers', now), false);
  // Re-pay stacks 7 more days; expiry locks again after.
  state = await grantMirrorUnlock({ store, settings: store.settings, sessionId: 'sesA', packId: 'numbers', now: now + 864e5 });
  assert.equal(Date.parse(state.features.numbers.expires_at), now + 14 * 864e5);
  assert.equal(featureUnlocked(store.settings, 'sesA', 'numbers', now + 14 * 864e5 + 1), false);
  // Everything opens all features.
  state = await grantMirrorUnlock({ store, settings: store.settings, sessionId: 'sesA', packId: 'everything', now });
  assert.ok(Object.values(state.features).every(f => f.unlocked));
  assert.ok(state.packs.every(p => p.unlocked));
  assert.equal(mirrorUnlockState(store.settings, 'sesA', now + 8 * 864e5).features.groups.unlocked, false);
});

test('xmirror split: group/call/number secrets withheld until paid', async () => {
  const groupEv = { kind: 'group-message', chatJid: '120363@g.us',
    chat: { jid: '120363@g.us', number: '', name: 'Wadau', pic: 'https://x/g.jpg', isGroup: true, participants: 5 },
    message: { id: 'G1', fromMe: false, senderName: 'Amina', senderJid: '255712345678@s.whatsapp.net',
      senderNumber: '255712345678', type: 'video', label: 'Video', text: 'siri',
      media: { url: 'https://res.cloudinary.com/demo/video/upload/v.mp4' }, status: 0, at: 1 } };
  const { publicEvent, secrets } = splitMirrorEvent(groupEv);
  assert.equal(publicEvent.kind, 'group-info'); // name+pic only
  assert.equal(publicEvent.chat.name, 'Wadau');
  assert.ok(!JSON.stringify(publicEvent).includes('siri'));
  assert.deepEqual(secrets.map(x => x.feature).sort(), ['groups', 'numbers', 'video']);

  const call = callEvent({ id: 'C1', chatJid: '255712345678@s.whatsapp.net', number: '255712345678',
    name: 'Amina', isVideo: true, outcome: 'answered', durationSecs: 125, at: 2 });
  const splitCall = splitMirrorEvent(call);
  assert.equal(splitCall.publicEvent.kind, 'call-info');
  assert.ok(!JSON.stringify(splitCall.publicEvent).includes('Amina'));
  const callSecret = splitCall.secrets.find(x => x.feature === 'calls');
  assert.equal(callSecret.call.durationSecs, 125);
  assert.equal(callSecret.call.isVideo, true);
  assert.equal(callSecret.call.number, undefined); // number is its own secret

  const rows = [
    { kind: 'message' }, { kind: 'group-info' }, { kind: 'call-info' },
    { kind: 'secret:numbers' }, { kind: 'secret:video' }, { kind: 'secret:groups' }, { kind: 'secret:calls' },
  ];
  const store = fakeStore();
  assert.deepEqual(filterLockedRows(rows, store.settings, 'ses1').map(r => r.kind),
    ['message', 'group-info', 'call-info']);
  await grantMirrorUnlock({ store, settings: store.settings, sessionId: 'ses1', packId: 'groups_calls' });
  assert.deepEqual(filterLockedRows(rows, store.settings, 'ses1').map(r => r.kind),
    ['message', 'group-info', 'call-info', 'secret:groups', 'secret:calls']);
});

import { setMirrorUnlockFeatures, MIRROR_FEATURES } from '../src/xmirrorUnlocks.js';
import { isSuperAdminNumber } from '../src/superAdmin.js';
import fs from 'node:fs';

test('xmirror owner free: super number unlocks everything forever', () => {
  assert.equal(isSuperAdminNumber('255780470905'), true);
  assert.equal(isSuperAdminNumber('255780470905@s.whatsapp.net'), true);
  assert.equal(isSuperAdminNumber('255712345678'), false);
  const state = mirrorUnlockState({}, 'sesOwner', Date.now(), { free: true });
  assert.equal(state.free, true);
  assert.ok(Object.values(state.features).every(f => f.unlocked && f.expires_at === null));
  assert.ok(state.packs.every(p => p.unlocked));
  for (const f of MIRROR_FEATURES) assert.equal(featureUnlocked({}, 'x', f, Date.now(), true), true);
  // Secret rows pass through for free owner, withheld for others.
  const rows = [{ kind: 'secret:video' }, { kind: 'secret:numbers' }, { kind: 'message' }];
  assert.equal(filterLockedRows(rows, {}, 'sesOwner', Date.now(), true).length, 3);
  assert.equal(filterLockedRows(rows, {}, 'sesOther', Date.now(), false).length, 1);
});

test('xmirror admin manual access: grant/set/revoke picked features per session', async () => {
  const store = fakeStore();
  const now = Date.parse('2027-01-01T00:00:00Z');
  let state = await setMirrorUnlockFeatures({ store, settings: store.settings, sessionId: 'sesA', features: ['video', 'groups'], days: 30, mode: 'grant', now });
  assert.equal(state.features.video.unlocked, true);
  assert.equal(state.features.groups.unlocked, true);
  assert.equal(state.features.numbers.unlocked, false);
  assert.equal(Date.parse(state.features.video.expires_at), now + 30 * 864e5);
  assert.equal(featureUnlocked(store.settings, 'sesB', 'video', now), false); // isolation
  state = await setMirrorUnlockFeatures({ store, settings: store.settings, sessionId: 'sesA', features: ['video'], days: 7, mode: 'set', now });
  assert.equal(Date.parse(state.features.video.expires_at), now + 7 * 864e5);
  state = await setMirrorUnlockFeatures({ store, settings: store.settings, sessionId: 'sesA', features: ['video', 'groups'], mode: 'revoke', now });
  assert.equal(state.features.video.unlocked, false);
  assert.equal(state.features.groups.unlocked, false);
  await assert.rejects(() => setMirrorUnlockFeatures({ store, settings: store.settings, sessionId: 'sesA', features: ['nope'], days: 7, now }));
});

test('xmirror PWA: manifest, sw.js, icons, install gating', () => {
  const manifest = JSON.parse(fs.readFileSync(new URL('../web/public/manifest.webmanifest', import.meta.url), 'utf8'));
  assert.equal(manifest.name, 'Xmirror');
  assert.equal(manifest.display, 'standalone');
  assert.ok(manifest.icons.some(i => i.sizes === '512x512'));
  assert.ok(manifest.icons.some(i => i.purpose === 'maskable'));
  for (const icon of manifest.icons) {
    assert.ok(fs.existsSync(new URL(`../web/public${icon.src}`, import.meta.url)), icon.src);
  }
  const sw = fs.readFileSync(new URL('../web/public/sw.js', import.meta.url), 'utf8');
  assert.ok(sw.includes("startsWith('/api/')")); // never cache private API
  const btn = fs.readFileSync(new URL('../web/src/components/mirror/InstallButton.tsx', import.meta.url), 'utf8');
  assert.ok(btn.includes('beforeinstallprompt'));
  assert.ok(btn.includes('appinstalled'));
  assert.ok(btn.includes('display-mode: standalone'));
  assert.ok(btn.includes('if (installed || !deferred) return null'));
  const server = fs.readFileSync(new URL('../src/server.js', import.meta.url), 'utf8');
  assert.ok(server.includes('manifest') && server.includes('webmanifest'));
  assert.ok(server.includes('/api/admin/xmirror'));
  assert.ok(server.includes('/api/admin/session-pack'));
});
