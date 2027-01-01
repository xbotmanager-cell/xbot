import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { handleCall, parseCallTime, callAnswerActive } from '../src/automation.js';
import { attachCallAnswer } from '../src/callAnswer.js';
import { countCommands, COMMANDS } from '../src/commands.js';

const b64 = s => Buffer.from(s).toString('base64');
const settings = (extra = {}) => ({
  timezone: 'Africa/Dar_es_Salaam',
  session_toggles: { s1: { callanswer: true } },
  session_call_answer: { s1: { song_b64: b64('song'), song_mime: 'audio/mpeg', video_b64: b64('vid'), time: 'always' } },
  ...extra,
});

test('calltime parse + schedule', () => {
  assert.equal(parseCallTime('always'), 'always');
  assert.equal(parseCallTime('night'), 'night');
  assert.equal(parseCallTime('22-6'), '22-6');
  assert.equal(parseCallTime('9-17'), '9-17');
  assert.equal(parseCallTime('banana'), null);
  const night = settings();
  night.session_call_answer.s1.time = 'night';
  // 23:00 EAT = 20:00 UTC -> active; 12:00 EAT = 09:00 UTC -> inactive
  assert.equal(callAnswerActive(night, 's1', new Date('2027-01-01T20:00:00Z')), true);
  assert.equal(callAnswerActive(night, 's1', new Date('2027-01-01T09:00:00Z')), false);
});

test('fallback: reject + song message, group target, cooldown, offline skip', async () => {
  const sent = []; const rejected = [];
  const sock = {
    rejectCall: async (id, from) => rejected.push([id, from]),
    sendMessage: async (jid, content) => sent.push([jid, content]),
  };
  const calls = [{ id: 'c1', from: '255700000001@s.whatsapp.net', status: 'offer', isVideo: false }];
  assert.equal(await handleCall({ sock, settings: settings(), sessionId: 's1', calls, now: 100000 }), 1);
  assert.equal(rejected.length, 1);
  assert.ok(sent.some(([, c]) => c.audio?.toString() === 'song'));
  // repeat within a minute: rejected, no second song
  sent.length = 0;
  await handleCall({ sock, settings: settings(), sessionId: 's1', calls: [{ ...calls[0], id: 'c2' }], now: 110000 });
  assert.equal(sent.length, 0);
  // group video call: video goes to the group
  sent.length = 0;
  await handleCall({
    sock, settings: settings(), sessionId: 's1', now: 300000,
    calls: [{ id: 'c3', from: '255700000002@s.whatsapp.net', status: 'offer', isVideo: true, isGroup: true, groupJid: '120363@g.us' }],
  });
  assert.ok(sent.some(([jid, c]) => jid === '120363@g.us' && c.video?.toString() === 'vid'));
  // offline stale offer ignored
  assert.equal(await handleCall({
    sock, settings: settings(), sessionId: 's1', now: 400000,
    calls: [{ id: 'c4', from: '255700000003@s.whatsapp.net', status: 'offer', offline: true }],
  }), 0);
});

test('voip manager: answers and plays song/video inside call', async () => {
  const played = []; let hungUp = false; let accepted = null;
  class Player extends EventEmitter {
    play(resource) { played.push(resource); setImmediate(() => this.emit('idle')); }
  }
  const voip = {
    CallStatus: { Active: 'active' },
    AudioPlayerStatus: { Idle: 'idle' },
    createCallManager: () => manager,
    entersState: async () => {},
    createAudioPlayer: () => new Player(),
    createVideoPlayer: () => new Player(),
    createAudioResource: stream => ({ kind: 'audio', stream }),
    createVideoResource: (stream, opts) => ({ kind: 'video', stream, opts }),
  };
  const manager = new EventEmitter();
  const sock = {};
  const attached = await attachCallAnswer({
    sock, sessionId: 's1', getSettings: () => settings(), voip, logger: console,
  });
  assert.equal(attached, manager);
  const offer = {
    isVideo: true, isGroup: true, groupJid: '120363@g.us',
    accept: async opts => {
      accepted = opts;
      return { subscribe() {}, hangup: async () => { hungUp = true; } };
    },
    reject: async () => { throw new Error('must not reject'); },
  };
  manager.emit('incoming', offer);
  await new Promise(r => setTimeout(r, 50));
  assert.deepEqual(accepted, { video: true });
  assert.deepEqual(played.map(p => p.kind).sort(), ['audio', 'video']);
  assert.equal(hungUp, true);
});

test('call commands registered, total updated', () => {
  for (const name of ['callanswer', 'setcallsong', 'setcallvideo', 'setcalltext', 'calltime']) {
    assert.ok(COMMANDS.some(c => c.name === name), name);
  }
  assert.equal(countCommands(), 1054);
});
