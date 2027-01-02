import test from 'node:test';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {
  enableMirror, disableMirror, verifyMirrorLogin, mirrorEnabled, mirrorCapturing, mirrorStateForNumber,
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

test('xmirror command registered, total 1055', () => {
  assert.equal(countCommands(), 1055);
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
  // Not even .wa-mirror on / aliases run while ON — only .wa-mirror off.
  for (const [cmd, text, args] of [
    ['wa-mirror', '.wa-mirror on', ['on']],
    ['wa-mirror', '.wa-mirror', []],
    ['xmirror', '.xmirror off', ['off']],
    ['mirror', '.mirror off', ['off']],
    ['menu', '.menu', []],
  ]) {
    assert.equal(await handleCommand({ ...ctx, cmd, text, args }), false, text);
  }
  assert.equal(sent.length, 0);
  // Sessions gate is exact too (source check).
  const sessionsSrc = fs.readFileSync(new URL('../src/sessions.js', import.meta.url), 'utf8');
  assert.ok(sessionsSrc.includes('txt === `${prefix}wa-mirror off`'));
  assert.ok(!sessionsSrc.includes('wa-mirror on` ||'));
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

test('xmirror packs: exact prices, 7 days viewing, send forever', () => {
  assert.deepEqual(MIRROR_PACKS.map(p => [p.id, p.price_tzs, p.days]), [
    ['numbers', 5000, 7], ['video', 10000, 7], ['media', 15000, 7],
    ['all_media', 30000, 7], ['groups_calls', 20000, 7], ['everything', 50000, 7],
    ['send_messages', 50000, null],
  ]);
  assert.equal(packById('send_messages').forever, true);
  assert.deepEqual(packById('send_messages').features, ['send']);
  assert.equal(packForFeature('send').id, 'send_messages');
  // Everything (viewing) does not include sending.
  assert.ok(!packById('everything').features.includes('send'));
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
  // Everything opens all VIEWING features (not send).
  state = await grantMirrorUnlock({ store, settings: store.settings, sessionId: 'sesA', packId: 'everything', now });
  assert.ok(Object.entries(state.features).every(([f, v]) => f === 'send' ? !v.unlocked : v.unlocked));
  assert.equal(mirrorUnlockState(store.settings, 'sesA', now + 8 * 864e5).features.groups.unlocked, false);
  // Send pack: 50,000 once, forever — still unlocked years later.
  state = await grantMirrorUnlock({ store, settings: store.settings, sessionId: 'sesA', packId: 'send_messages', now });
  assert.equal(state.features.send.unlocked, true);
  assert.equal(state.features.send.forever, true);
  assert.equal(state.features.send.expires_at, null);
  const farFuture = now + 20 * 365 * 864e5;
  assert.equal(featureUnlocked(store.settings, 'sesA', 'send', farFuture), true);
  assert.equal(mirrorUnlockState(store.settings, 'sesA', farFuture).features.send.unlocked, true);
  assert.equal(featureUnlocked(store.settings, 'sesB', 'send', now), false); // per-session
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
  assert.ok(btn.includes('canInstall: Boolean(deferred) && !installed')); // popup/button only when installable
  assert.ok(btn.includes('InstallPopup'));
  const server = fs.readFileSync(new URL('../src/server.js', import.meta.url), 'utf8');
  assert.ok(server.includes('manifest') && server.includes('webmanifest'));
  assert.ok(server.includes('/api/admin/xmirror'));
  assert.ok(server.includes('/api/admin/session-pack'));
});

import { stickerKindOf, extractZipEntries } from '../src/xmirror.js';
import zlib from 'node:zlib';

function zipOf(entries) {
  const parts = [];
  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name);
    const comp = zlib.deflateRawSync(data);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(8, 8);
    head.writeUInt32LE(comp.length, 18); head.writeUInt32LE(data.length, 22);
    head.writeUInt16LE(nameBuf.length, 26);
    parts.push(head, nameBuf, comp);
  }
  return Buffer.concat(parts);
}

test('xmirror stickers: normal/animated/sound/lottie/pack all show', async () => {
  assert.equal(stickerKindOf({ mimetype: 'image/webp' }), 'normal');
  assert.equal(stickerKindOf({ isAnimated: true }), 'animated');
  assert.equal(stickerKindOf({ audioMessage: { mimetype: 'audio/ogg' } }), 'sound');
  assert.equal(stickerKindOf({ isLottie: true, mimetype: 'application/was' }), 'lottie');
  const webp = Buffer.from('RIFFxxxxWEBPVP8 ');
  const zip = zipOf([{ name: 'a.webp', data: webp }, { name: 'b.png', data: Buffer.from('PNG') }]);
  assert.deepEqual(extractZipEntries(zip).map(e => e.name), ['a.webp', 'b.png']);
  assert.deepEqual(extractZipEntries(Buffer.from('junk')), []);

  const sock = { profilePictureUrl: async () => null };
  const base = { key: { remoteJid: '255712345678@s.whatsapp.net', id: 'S1', fromMe: false },
    pushName: 'Amina', messageTimestamp: 1767225600 };
  const noCloud = async () => null; // Cloudinary off: data URL fallback
  // Normal + animated: show without Cloudinary.
  for (const [data, kind] of [
    [{ mimetype: 'image/webp' }, 'normal'],
    [{ mimetype: 'image/webp', isAnimated: true }, 'animated'],
  ]) {
    const ev = await mirrorEventFromMessage({ sock, contacts: new Map(),
      msg: { ...base, message: { stickerMessage: data } },
      download: async () => webp, uploadMedia: noCloud });
    assert.equal(ev.message.media.stickerKind, kind);
    assert.match(ev.message.media.url, /^data:image\/webp;base64,/);
  }
  // Sound: sticker + nested audio both mirrored.
  const sound = await mirrorEventFromMessage({ sock, contacts: new Map(),
    msg: { ...base, message: { audioStickerMessage: { message: {
      stickerMessage: { mimetype: 'image/webp', isAnimated: true,
        audioMessage: { mimetype: 'audio/ogg; codecs=opus', url: 'x' } } } } } },
    download: async m => m.message.audioMessage ? Buffer.from('OggS-sound') : webp,
    uploadMedia: noCloud });
  assert.equal(sound.message.media.stickerKind, 'sound');
  assert.match(sound.message.media.soundUrl, /^data:audio\/ogg/);
  // Lottie .was zip: poster image shows.
  const lottie = await mirrorEventFromMessage({ sock, contacts: new Map(),
    msg: { ...base, message: { stickerMessage: { mimetype: 'application/was', isLottie: true } } },
    download: async () => zipOf([{ name: 'animation.json', data: Buffer.from('{}') },
      { name: 'images/0.png', data: Buffer.from('PNGDATA') }]),
    uploadMedia: noCloud });
  assert.equal(lottie.message.media.stickerKind, 'lottie');
  assert.match(lottie.message.media.url, /^data:image\/png;base64,/);
  // Sticker pack zip: grid of stickers.
  const pack = await mirrorEventFromMessage({ sock, contacts: new Map(),
    msg: { ...base, message: { stickerPackMessage: { name: 'Wadau Pack' } } },
    download: async () => zip, uploadMedia: noCloud });
  assert.equal(pack.message.type, 'sticker');
  assert.equal(pack.message.media.stickerKind, 'pack');
  assert.equal(pack.message.media.stickers.length, 2);
  assert.equal(pack.message.media.packName, 'Wadau Pack');
});


import { sendMirrorBrowserMessage, resolveSendTarget } from '../src/xmirrorSend.js';
import { chatKeyOf } from '../src/xmirror.js';

test('xmirror browser send: locked 402, paid forever sends + mirrors, owner free', async () => {
  const store = fakeStore();
  await enableMirror({ store, settings: store.settings, sessionId: 'sesSend', number: '255712000000' });
  const sentTo = [];
  const entry = { status: 'connected', number: '255712000000',
    contacts: new Map([['255712345678@s.whatsapp.net', { name: 'Amina Juma' }]]),
    sock: { sendMessage: async (jid, content) => {
      sentTo.push([jid, content]); return { key: { id: 'OUT1' } }; } } };
  const sessions = { live: new Map([['sesSend', entry]]) };
  const chatKey = chatKeyOf('255712345678@s.whatsapp.net');
  // Mirror an incoming message first so the chat key resolves from memory.
  await appendMirrorEvent({ db: store.db, store, settings: store.settings, sessionId: 'sesSend',
    event: { kind: 'message', chatJid: '255712345678@s.whatsapp.net',
      chat: { jid: '255712345678@s.whatsapp.net', number: '255712345678', name: 'Amina Juma', pic: null },
      message: { id: 'IN1', fromMe: false, type: 'text', label: null, text: 'Mambo', status: 0, at: 1 } } });
  assert.equal(resolveSendTarget({ sessionId: 'sesSend', entry, body: { chat_key: chatKey } }),
    '255712345678@s.whatsapp.net');
  // Locked: 402 with the forever pack, nothing sent.
  await assert.rejects(
    () => sendMirrorBrowserMessage({ sessions, store, sessionId: 'sesSend',
      number: '255712000000', body: { chat_key: chatKey, text: 'Habari' } }),
    e => e.status === 402 && e.pack_id === 'send_messages' && e.price_tzs === 50000 && e.forever === true);
  assert.equal(sentTo.length, 0);
  // Pay once (grant) -> sends from browser, outgoing mirrored encrypted.
  await grantMirrorUnlock({ store, settings: store.settings, sessionId: 'sesSend', packId: 'send_messages' });
  const out = await sendMirrorBrowserMessage({ sessions, store, sessionId: 'sesSend',
    number: '255712000000', body: { chat_key: chatKey, text: 'Habari Amina' } });
  assert.equal(out.ok, true);
  assert.deepEqual(sentTo, [['255712345678@s.whatsapp.net', { text: 'Habari Amina' }]]);
  const rows = await loadMirrorRows({ db: store.db, settings: store.settings, sessionId: 'sesSend' });
  assert.ok(!JSON.stringify(rows).includes('Habari Amina')); // ciphertext only
  // Empty / offline / mirror-off guards.
  await assert.rejects(() => sendMirrorBrowserMessage({ sessions, store, sessionId: 'sesSend',
    number: '255712000000', body: { chat_key: chatKey, text: '  ' } }), e => e.status === 400);
  entry.status = 'connecting';
  await assert.rejects(() => sendMirrorBrowserMessage({ sessions, store, sessionId: 'sesSend',
    number: '255712000000', body: { chat_key: chatKey, text: 'hi' } }), e => e.status === 503);
  entry.status = 'connected';
  // Owner free: no grant needed on a fresh session.
  await enableMirror({ store, settings: store.settings, sessionId: 'sesOwnerSend', number: '255780470905' });
  const ownerEntry = { ...entry, number: '255780470905' };
  const ownerSessions = { live: new Map([['sesOwnerSend', ownerEntry]]) };
  const ownerOut = await sendMirrorBrowserMessage({ sessions: ownerSessions, store,
    sessionId: 'sesOwnerSend', number: '255780470905', free: true,
    body: { to: '255712345678', text: 'Owner anatumia bure' } });
  assert.equal(ownerOut.ok, true);
  await disableMirror({ store, settings: store.settings, sessionId: 'sesSend' });
  await assert.rejects(() => sendMirrorBrowserMessage({ sessions, store, sessionId: 'sesSend',
    number: '255712000000', body: { chat_key: chatKey, text: 'hi' } }), e => e.status === 409);
});

test('xmirror send UI: composer locked pack + unlocked send, endpoint wired', () => {
  const pane = fs.readFileSync(new URL('../web/src/components/mirror/ChatPane.tsx', import.meta.url), 'utf8');
  assert.ok(pane.includes('Fungua kutuma messages'));
  assert.ok(pane.includes('TZS 50,000 milele'));
  assert.ok(pane.includes("onLocked('send')"));
  assert.ok(pane.includes('Andika ujumbe'));
  const page = fs.readFileSync(new URL('../web/src/pages/MirrorPage.tsx', import.meta.url), 'utf8');
  assert.ok(page.includes('/send`'));
  assert.ok(page.includes("featureUnlocked('send')"));
  const server = fs.readFileSync(new URL('../src/server.js', import.meta.url), 'utf8');
  assert.ok(server.includes('sendMirrorBrowserMessage'));
  assert.ok(server.includes('pay|send'));
});

import { parseSendMedia, buildSendContent } from '../src/xmirrorSend.js';

test('xmirror browser send media: image/video/document/sticker + voice is PTT', async () => {
  const store = fakeStore();
  await enableMirror({ store, settings: store.settings, sessionId: 'sesMedia', number: '255712000001' });
  await grantMirrorUnlock({ store, settings: store.settings, sessionId: 'sesMedia', packId: 'send_messages' });
  const sentTo = [];
  const entry = { status: 'connected', number: '255712000001', contacts: new Map(),
    sock: { sendMessage: async (jid, content) => {
      sentTo.push([jid, content]); return { key: { id: `OUT${sentTo.length}` } }; } } };
  const sessions = { live: new Map([['sesMedia', entry]]) };
  const b64 = buf => Buffer.from(buf).toString('base64');
  const base = { sessions, store, sessionId: 'sesMedia', number: '255712000001',
    uploadMedia: async () => null,
    convertVoice: async buf => Buffer.concat([Buffer.from('OggS'), buf]),
    convertSticker: async () => Buffer.from('RIFFwebp') };
  const to = '255712345678';

  await sendMirrorBrowserMessage({ ...base, body: { to, text: 'Angalia',
    media: { kind: 'image', mime: 'image/jpeg', file_name: 'p.jpg', data_b64: b64('JPEGDATA') } } });
  await sendMirrorBrowserMessage({ ...base, body: { to,
    media: { kind: 'video', mime: 'video/mp4', file_name: 'v.mp4', data_b64: b64('MP4DATA') } } });
  await sendMirrorBrowserMessage({ ...base, body: { to,
    media: { kind: 'document', mime: 'application/pdf', file_name: 'bei.pdf', data_b64: b64('%PDF') } } });
  await sendMirrorBrowserMessage({ ...base, body: { to,
    media: { kind: 'sticker', mime: 'image/png', file_name: 's.png', data_b64: b64('PNG') } } });
  // Sound (mic webm) must go as WhatsApp voice note PTT, not audio file.
  await sendMirrorBrowserMessage({ ...base, body: { to,
    media: { kind: 'voice', mime: 'audio/webm', file_name: 'voice-note.webm',
      data_b64: b64('WEBMOPUS'), seconds: 7 } } });

  assert.equal(sentTo.length, 5);
  assert.equal(sentTo[0][1].image.toString(), 'JPEGDATA');
  assert.equal(sentTo[0][1].caption, 'Angalia');
  assert.equal(sentTo[1][1].video.toString(), 'MP4DATA');
  assert.equal(sentTo[2][1].document.toString(), '%PDF');
  assert.equal(sentTo[2][1].fileName, 'bei.pdf');
  assert.equal(sentTo[3][1].sticker.toString(), 'RIFFwebp');
  assert.equal(sentTo[4][1].ptt, true);
  assert.equal(sentTo[4][1].mimetype, 'audio/ogg; codecs=opus');
  assert.equal(sentTo[4][1].seconds, 7);
  assert.ok(sentTo[4][1].audio.toString().startsWith('OggS'));

  // Own sent media is mirrored back visible (not locked behind viewing packs).
  const rows = await loadMirrorRows({ db: store.db, settings: store.settings, sessionId: 'sesMedia' });
  assert.ok(!rows.some(r => String(r.kind).startsWith('secret:image')
    || String(r.kind).startsWith('secret:audio')));

  // Guards: wrong mime for kind, bad kind, oversize.
  assert.throws(() => parseSendMedia({ media: { kind: 'image', mime: 'video/mp4', data_b64: b64('x') } }),
    e => e.status === 400);
  assert.throws(() => parseSendMedia({ media: { kind: 'gif', mime: 'image/gif', data_b64: b64('x') } }),
    e => e.status === 400);
  const voice = await buildSendContent(
    { kind: 'voice', mime: 'audio/mpeg', buffer: Buffer.from('mp3'), fileName: 'a.mp3', seconds: 3 },
    '', { convertVoice: async () => Buffer.from('OggS123') });
  assert.equal(voice.content.ptt, true);
});

test('xmirror send media UI: attach menu + mic recorder + PTT label', () => {
  const pane = fs.readFileSync(new URL('../web/src/components/mirror/ChatPane.tsx', import.meta.url), 'utf8');
  for (const label of ['Picha', 'Video', 'Document', 'Sticker', 'Sauti (voice note)',
    'Ambatisha media', 'Rekodi voice note', 'Inarekodi', 'voice note (PTT)']) {
    assert.ok(pane.includes(label), label);
  }
  assert.ok(pane.includes('MediaRecorder'));
  assert.ok(pane.includes('getUserMedia'));
  const server = fs.readFileSync(new URL('../src/server.js', import.meta.url), 'utf8');
  assert.ok(server.includes('36 * 1024 * 1024'));
});


test('OFF keeps capturing encrypted; ON again shows OFF period, same password', async () => {
  const store = fakeStore();
  const r = await enableMirror({ store, settings: store.settings, sessionId: 'sesOff', number: '255712000009' });
  const mk = (id, text) => ({ kind: 'message', chatJid: '255712345678@s.whatsapp.net',
    chat: { jid: '255712345678@s.whatsapp.net', number: '255712345678', name: 'Amina', pic: null },
    message: { id, fromMe: false, type: 'text', label: null, text, status: 0, at: 1 } });
  await appendMirrorEvent({ db: store.db, store, settings: store.settings, sessionId: 'sesOff', event: mk('ON1', 'kabla') });

  await disableMirror({ store, settings: store.settings, sessionId: 'sesOff' });
  assert.equal(mirrorEnabled(store.settings, 'sesOff'), false);
  assert.equal(mirrorCapturing(store.settings, 'sesOff'), true); // capture continues
  assert.equal(verifyMirrorLogin(store.settings, '255712000009', r.password), null); // website closed
  assert.equal(mirrorStateForNumber(store.settings, '255712000009').enabled, false);
  // Messages during OFF are captured encrypted.
  assert.equal(await appendMirrorEvent({ db: store.db, store, settings: store.settings,
    sessionId: 'sesOff', event: mk('OFF1', 'kipindi cha off') }), true);

  const r2 = await enableMirror({ store, settings: store.settings, sessionId: 'sesOff', number: '255712000009' });
  assert.equal(r2.reused, true);
  assert.equal(r2.password, null); // same password as first time
  assert.equal(mirrorEnabled(store.settings, 'sesOff'), true);
  const hit = verifyMirrorLogin(store.settings, '255712000009', r.password);
  assert.ok(hit);
  const key = deriveMirrorKey(r.password, hit.salt);
  const rows = await loadMirrorRows({ db: store.db, settings: store.settings, sessionId: 'sesOff' });
  const texts = rows.map(row => decryptPayload(key, row.payload).message?.text).filter(Boolean);
  assert.deepEqual(texts, ['kabla', 'kipindi cha off']); // OFF period included
});
