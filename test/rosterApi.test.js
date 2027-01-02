import test from 'node:test'; import assert from 'node:assert';
import { apiKeyOk, validateSend, receiptStatus, signWebhook, sendViaXbot, sessionStatus } from '../src/rosterApi.js';
test('auth + validate + receipts', () => {
  assert.ok(apiKeyOk({ headers: { 'x-api-key': 'k1' } }, 'k1'));
  assert.ok(!apiKeyOk({ headers: { 'x-api-key': 'no' } }, 'k1'));
  assert.equal(validateSend({ to: '0712345678', text: 'hi', session_number: '0780000000' }).to, '255712345678');
  assert.throws(() => validateSend({ to: 'x', text: '' }));
  assert.equal(receiptStatus(3), 'delivered'); assert.equal(receiptStatus(4), 'read');
  assert.ok(signWebhook('k', '{}').startsWith('sha256='));
});
test('send via connected session + idempotency', async () => {
  let calls = 0;
  const sessions = { live: new Map([['s1', { status: 'connected', number: '255780000000',
    sock: { sendMessage: async () => { calls++; return { key: { id: 'MID1' } }; } } }]]) };
  const store = { settings: {}, db: { select: async () => [] },
    setSetting: async (k, v) => { store.settings[k] = v; } };
  const a = await sendViaXbot({ sessions, store, payload: { to: '0712345678', text: 'Shift', session_number: '0780000000', idempotency_key: 'job1' } });
  const b = await sendViaXbot({ sessions, store, payload: { to: '0712345678', text: 'Shift', session_number: '0780000000', idempotency_key: 'job1' } });
  assert.equal(a.provider_message_id, 'MID1'); assert.equal(b.duplicate, true); assert.equal(calls, 1);
  const st = await sessionStatus({ sessions, store, number: '0780000000' });
  assert.equal(st.connected, true);
});

test('per-supervisor: no fallback to another number', async () => {
  const sessions = { live: new Map([
    ['s1', { status: 'connected', number: '255780000001', sock: { sendMessage: async () => ({ key: { id: 'A' } }) } }],
    ['s2', { status: 'connected', number: '255780000002', sock: { sendMessage: async () => ({ key: { id: 'B' } }) } }],
  ]) };
  const store = { settings: {}, db: { select: async () => [] }, setSetting: async (k, v) => { store.settings[k] = v; } };
  // supervisor 2 sends from own number even though supervisor 1 also connected
  const r = await sendViaXbot({ sessions, store, payload: { to: '0712345678', text: 'hi', session_number: '0780000002' } });
  assert.equal(r.provider_message_id, 'B'); assert.equal(r.session_number, '255780000002');
  // missing session_number rejected
  await assert.rejects(() => sendViaXbot({ sessions, store, payload: { to: '0712345678', text: 'hi' } }), /session_number/);
  // supervisor 3 not paired: error, NOT sent via 1 or 2
  await assert.rejects(() => sendViaXbot({ sessions, store, payload: { to: '0712345678', text: 'hi', session_number: '0780000003' } }), /haijaunganishwa/);
});

test('verification code: boss first, fallback any, copy button, none connected 503', async () => {
  const sent = [];
  const mk = (number, id) => ({ status: 'connected', number,
    sock: { sendMessage: async (jid, content) => { sent.push({ number, content }); return { key: { id } }; } } });
  const store = { settings: {}, db: { select: async () => [] }, setSetting: async (k, v) => { store.settings[k] = v; } };
  const payload = { to: '0712345678', text: 'Code: 123456', copy_code: '123456', sender_priority: 'admin_first' };
  // boss connected (not first in map) -> boss sends, with copy button
  let sessions = { live: new Map([['s1', mk('255780000001', 'A')], ['boss', mk('255780470905', 'BOSS')]]) };
  let r = await sendViaXbot({ sessions, store, payload });
  assert.equal(r.session_number, '255780470905');
  assert.equal(sent[0].content.interactive.nativeFlow.buttons[0].type, 'cta_copy');
  assert.equal(sent[0].content.interactive.nativeFlow.buttons[0].code, '123456');
  // boss offline -> any connected session
  sessions = { live: new Map([['s1', mk('255780000001', 'A')]]) };
  r = await sendViaXbot({ sessions, store, payload });
  assert.equal(r.session_number, '255780000001');
  // none connected -> 503 SESSION_OFFLINE (roster skips, verify later)
  sessions = { live: new Map() };
  await assert.rejects(() => sendViaXbot({ sessions, store, payload }),
    e => e.status === 503 && e.code === 'SESSION_OFFLINE');
  // normal message still requires session_number (no fallback leak)
  assert.throws(() => validateSend({ to: '0712345678', text: 'hi', copy_code: '123456' }), /session_number/);
});
