import test from 'node:test';
import assert from 'node:assert';
import { EventEmitter } from 'node:events';
import { normalizePhone, pairingErrorMessage } from '../src/phone.js';
import { loadProcessed, claimMessage, _resetDedupe } from '../src/dedupe.js';
import { Store } from '../src/store.js';
import { isTzPhone, normalizeTz } from '../src/payments.js';
import { SessionManager, waitForSocketReady, requestPairingCodeWithRetry } from '../src/sessions.js';
import { createServer } from '../src/server.js';

const silent = { log() {}, error() {} };

test('normalizePhone: TZ local/international forms -> 255…', () => {
  for (const [input, expected] of [
    ['0712345678', '255712345678'],
    ['0612345678', '255612345678'],
    ['0712 345 678', '255712345678'],
    ['+255 712 345 678', '255712345678'],
    ['255712345678', '255712345678'],
    ['00255712345678', '255712345678'],
    ['712345678', '255712345678'],
    ['+254712345678', '254712345678'], // Kenya international passes through
    ['+254 712 345 678', '254712345678'],
    ['00254712345678', '254712345678'],
    ['+254 0712 345 678', '254712345678'], // trunk 0 after country code dropped
    ['+256712345678', '256712345678'], // Uganda
    ['+250788123456', '250788123456'], // Rwanda
    ['+2348031234567', '2348031234567'], // Nigeria
    ['+1 415 555 2671', '14155552671'], // USA
    ['+44 7123 456789', '447123456789'], // UK
    ['+91 98765 43210', '919876543210'], // India
  ]) assert.equal(normalizePhone(input), expected, input);
  for (const bad of ['', null, '0712', '12345', '25571234567', '255512345678', 'abcdefghij', '07123456789', '0712345678'.slice(0,9), '+25471234567'.slice(0,10)]) {
    assert.equal(normalizePhone(bad), null, String(bad));
  }
});

test('payments TZ helpers share the same normalization (00255 regression)', () => {
  assert.equal(normalizeTz('00255712345678'), '255712345678');
  assert.equal(normalizeTz('0712345678'), '255712345678');
  assert.ok(isTzPhone('+255712345678'));
  assert.ok(!isTzPhone('254712345678'));
});

function fakeSock({ onPairing } = {}) {
  const sock = { ev: new EventEmitter(), user: null, pairingCalls: [], qrEmitted: false,
    end() {}, sendMessage: async () => {} };
  sock.requestPairingCode = async phone => {
    sock.pairingCalls.push({ phone, afterQr: sock.qrEmitted });
    if (onPairing) return onPairing(phone);
    return 'ABCD1234';
  };
  sock.emitQr = () => { sock.qrEmitted = true; sock.ev.emit('connection.update', { qr: 'qr-data' }); };
  return sock;
}

test('waitForSocketReady resolves on QR, rejects on close and on timeout', async () => {
  const a = fakeSock(); setTimeout(() => a.emitQr(), 20);
  await waitForSocketReady(a, { timeoutMs: 1000 });

  const b = fakeSock();
  setTimeout(() => b.ev.emit('connection.update',
    { connection: 'close', lastDisconnect: { error: new Error('Connection Closed') } }), 20);
  await assert.rejects(waitForSocketReady(b, { timeoutMs: 1000 }), /Connection Closed/);

  const c = fakeSock();
  await assert.rejects(waitForSocketReady(c, { timeoutMs: 30 }),
    e => e.code === 'READY_TIMEOUT');
});

test('requestPairingCode waits for QR and sends normalized 255 number', async () => {
  const sock = fakeSock();
  setTimeout(() => sock.emitQr(), 40);
  const code = await requestPairingCodeWithRetry(sock, '0712 345 678',
    { timeoutMs: 2000, retryDelayMs: 1, logger: silent });
  assert.equal(code, 'ABCD1234');
  assert.deepEqual(sock.pairingCalls, [{ phone: '255712345678', afterQr: true }]);
});

test('pairing retries transient errors, fails fast on bad-request, rejects bad phone', async () => {
  let n = 0;
  const flaky = fakeSock({ onPairing: () => { if (++n < 3) throw new Error('timed out'); return 'WXYZ9876'; } });
  flaky.emitQr();
  assert.equal(await requestPairingCodeWithRetry(flaky, '255712345678',
    { timeoutMs: 2000, retryDelayMs: 1, logger: silent, isReady: () => true }), 'WXYZ9876');
  assert.equal(flaky.pairingCalls.length, 3);

  const rejected = fakeSock({ onPairing: () => { throw new Error('bad-request'); } });
  rejected.emitQr();
  await assert.rejects(requestPairingCodeWithRetry(rejected, '255712345678',
    { timeoutMs: 2000, retryDelayMs: 1, logger: silent, isReady: () => true }), /bad-request/);
  assert.equal(rejected.pairingCalls.length, 1);
  assert.match(pairingErrorMessage(new Error('bad-request')), /WhatsApp imekataa namba/);
  assert.match(pairingErrorMessage(Object.assign(new Error('rate-overlimit'), {})), /Subiri dakika/);

  const never = fakeSock();
  await assert.rejects(requestPairingCodeWithRetry(never, '0712', { logger: silent }),
    e => e.code === 'INVALID_PHONE');
  assert.equal(never.pairingCalls.length, 0);
});

function fakeDb() {
  const calls = { updates: [], inserts: [], removes: [], upserts: [] };
  return { calls,
    select: async () => [],
    insert: async (t, row) => { calls.inserts.push([t, row]); return [row]; },
    upsert: async (t, rows, onConflict) => { calls.upserts.push([t, rows, onConflict]); return rows; },
    update: async (t, q, body) => { calls.updates.push([t, q, body]); return []; },
    remove: async (t, q) => { calls.removes.push([t, q]); return null; } };
}

function fakeBaileys(sock) {
  return {
    default: () => sock,
    Browsers: { ubuntu: b => ['Ubuntu', b, '22.04.4'] },
    DisconnectReason: { loggedOut: 401 },
    initAuthCreds: () => ({ registered: false }),
    BufferJSON: { replacer: (k, v) => v, reviver: (k, v) => v },
    proto: { Message: { AppStateSyncKeyData: { fromObject: x => x } } },
  };
}
const fakeStore = { settings: {}, accountById: async () => null, isActive: () => true, setSetting: async () => {} };

test('SessionManager.start: 07xx number pairs with normalized number, code in info()', async () => {
  const sock = fakeSock();
  const db = fakeDb();
  const sm = new SessionManager({ db, store: fakeStore, settings: {}, onMessage: async () => {},
    logger: silent, loadBaileys: async () => fakeBaileys(sock), pairingRetryDelayMs: 1 });
  setTimeout(() => sock.emitQr(), 20);
  const entry = await sm.start({ id: 'ses_1', account_id: 'acc_1', number: '255712345678' }, '0712345678');
  assert.equal(entry.pairingCode, 'ABCD1234');
  assert.equal(entry.pairing_error, null);
  assert.deepEqual(sock.pairingCalls, [{ phone: '255712345678', afterQr: true }]);
  const info = sm.info('ses_1');
  assert.equal(info.pairing_code, 'ABCD1234');
  assert.equal(info.pairing_error, null);
  assert.equal(info.status, 'pairing');
});

test('SessionManager.start: WhatsApp rejection surfaces pairing_error + failed status', async () => {
  const sock = fakeSock({ onPairing: () => { throw new Error('bad-request'); } });
  const db = fakeDb();
  const sm = new SessionManager({ db, store: fakeStore, settings: {}, onMessage: async () => {},
    logger: silent, loadBaileys: async () => fakeBaileys(sock), pairingRetryDelayMs: 1 });
  setTimeout(() => sock.emitQr(), 20);
  const entry = await sm.start({ id: 'ses_2', account_id: 'acc_1', number: null }, '0712345678');
  assert.equal(entry.status, 'failed');
  assert.equal(entry.pairingCode, null);
  assert.match(entry.pairing_error, /WhatsApp imekataa namba/);
  assert.equal(sm.info('ses_2').pairing_error, entry.pairing_error);
  assert.ok(db.calls.updates.some(([, , body]) => body.status === 'failed'));
});

test('SessionManager.start: QR method never requests a pairing code', async () => {
  const sock = fakeSock();
  const sm = new SessionManager({ db: fakeDb(), store: fakeStore, settings: {}, onMessage: async () => {},
    logger: silent, loadBaileys: async () => fakeBaileys(sock), pairingRetryDelayMs: 1 });
  setTimeout(() => sock.emitQr(), 20);
  const entry = await sm.start({ id: 'ses_3', account_id: 'acc_1', number: '255712345678' },
    '0712345678', { method: 'qr' });
  assert.equal(entry.qr, 'qr-data');
  assert.equal(sock.pairingCalls.length, 0);
});

// --- API surface -----------------------------------------------------------
async function withServer(sessions, fn) {
  const inserted = [];
  const store = {
    settings: { bundles: [], trial_days: 3, referral_reward_days: 7 },
    accountById: async () => ({ id: 'acc_1', referral_code: 'X', extra_numbers: 0 }),
    isActive: () => true, allowedNumbers: () => 1,
    sessionsOf: async () => [],
    db: { insert: async (t, row) => { inserted.push(row); return [row]; },
          remove: async () => null, select: async () => [], update: async () => [] },
  };
  const server = createServer({ cfg: { harakaKey: '', adminKey: 'k' }, store, sessions });
  await new Promise(r => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try { await fn(base, inserted); } finally { server.close(); }
}
const post = (base, body) => fetch(`${base}/api/sessions`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

test('POST /api/sessions: code inside session, normalized phone passed to start', async () => {
  let seenPhone, seenMethod;
  const sessions = {
    info: () => ({ status: 'pairing', pairingCode: 'ABCD1234', pairing_code: 'ABCD1234', pairing_error: null, qr: null, number: '255712345678' }),
    start: async (row, phone, opts) => { seenPhone = phone; seenMethod = opts.method;
      return { status: 'pairing', pairingCode: 'ABCD1234', pairing_error: null, qr: null, number: phone }; },
    stop: async () => {},
  };
  await withServer(sessions, async (base) => {
    const res = await post(base, { accountId: 'acc_1', phone: '0712 345 678', method: 'pairing' });
    const data = await res.json();
    assert.equal(res.status, 200);
    assert.equal(seenPhone, '255712345678');
    assert.equal(seenMethod, 'pairing');
    assert.equal(data.session.pairing_code, 'ABCD1234'); // where the website reads it
    assert.equal(data.pairing_code, 'ABCD1234');
    assert.equal(data.session.number, '255712345678');
  });
});

test('POST /api/sessions: invalid phone 400 before insert; pairing failure 502 with pairing_error', async () => {
  const sessions = {
    info: id => ({ status: 'failed', pairingCode: null, pairing_code: null,
      pairing_error: 'WhatsApp imekataa namba hii. (bad-request)', error: 'x', qr: null, number: '255712345678' }),
    start: async (row, phone) => ({ status: 'failed', pairingCode: null,
      pairing_error: 'WhatsApp imekataa namba hii. (bad-request)', qr: null, number: phone }),
    stop: async () => {},
  };
  await withServer(sessions, async (base, inserted) => {
    const bad = await post(base, { accountId: 'acc_1', phone: '0712', method: 'pairing' });
    assert.equal(bad.status, 400);
    assert.match((await bad.json()).pairing_error, /Weka namba sahihi/);
    assert.equal(inserted.length, 0);

    const res = await post(base, { accountId: 'acc_1', phone: '0712345678', method: 'pairing' });
    const data = await res.json();
    assert.equal(res.status, 502);
    assert.equal(data.status, 'failed');
    assert.match(data.pairing_error, /imekataa/);
    assert.equal(data.session.pairing_error, data.pairing_error);

    const poll = await (await fetch(`${base}/api/sessions/${data.session.id}`)).json();
    assert.equal(poll.status, 'failed');
    assert.match(poll.pairing_error, /imekataa/);
    assert.match(poll.session.pairing_error, /imekataa/);
  });
});

test('any-country pairing via API; payments stay Tanzania only', async () => {
  let seenPhone;
  const sessions = {
    info: () => ({ status: 'pairing', pairingCode: 'ABCD1234', pairing_code: 'ABCD1234', pairing_error: null, qr: null, number: seenPhone }),
    start: async (row, phone) => { seenPhone = phone;
      return { status: 'pairing', pairingCode: 'ABCD1234', pairing_error: null, qr: null, number: phone }; },
    stop: async () => {},
  };
  await withServer(sessions, async (base, inserted) => {
    const res = await post(base, { accountId: 'acc_1', phone: '+254 0712 345 678', method: 'pairing' });
    assert.equal(res.status, 200);
    assert.equal(seenPhone, '254712345678');
    assert.equal(inserted[0].number, '254712345678');
    // HarakaPay: Kenyan number rejected, Tanzanian accepted by validator
    assert.equal(isTzPhone('+254712345678'), false);
    assert.equal(isTzPhone('0712345678'), true);
  });
});

test('no disk: settings fail fast, setSetting writes Supabase before memory, processed preloads', async () => {
  const failing = new Store({ select: async () => { throw new Error('supabase down'); } });
  await assert.rejects(failing.loadSettings(), /supabase down/);
  let stored = null;
  const store = new Store({ upsert: async (t, rows) => { stored = [t, rows]; return rows; } });
  await store.setSetting('prefix', '!');
  assert.equal(stored[0], 'xbot_settings');
  assert.equal(store.settings.prefix, '!');
  const failingWrite = new Store({ upsert: async () => { throw new Error('write failed'); } });
  await assert.rejects(failingWrite.setSetting('prefix', '?'), /write failed/);
  assert.notEqual(failingWrite.settings.prefix, '?'); // never memory-only
  _resetDedupe();
  const n = await loadProcessed({ select: async () => [{ id: 's1:123@s.whatsapp.net:m1' }] });
  assert.equal(n, 1);
  assert.equal(claimMessage('s1', { key: { remoteJid: '123@s.whatsapp.net', id: 'm1' } }), false);
  _resetDedupe();
});
