import test from 'node:test';
import assert from 'node:assert';
import { Store } from '../src/store.js';
import { DEFAULT_SETTINGS } from '../src/config.js';
import { handleCommand } from '../src/commands.js';

function fakeDb() {
  const tables = {
    xbot_settings: [], xbot_accounts: [], xbot_sessions: [],
    xbot_payments: [], xbot_referrals: [], xbot_used_numbers: [],
  };
  const match = (row, q) => [...String(q).matchAll(/(\w+)=eq\.([^&]+)/g)]
    .every(([, k, v]) => String(row[k]) === decodeURIComponent(v));
  return {
    tables,
    select: async (t, q = '') => structuredClone(tables[t].filter(r => match(r, q))),
    insert: async (t, row) => { tables[t].push(structuredClone(row)); return [row]; },
    upsert: async (t, rows, onConflict) => {
      for (const row of rows) {
        const i = tables[t].findIndex(r => r[onConflict] === row[onConflict]);
        if (i >= 0) Object.assign(tables[t][i], structuredClone(row));
        else tables[t].push(structuredClone(row));
      }
      return rows;
    },
    update: async (t, q, body) => {
      const hit = tables[t].filter(r => match(r, q));
      hit.forEach(r => Object.assign(r, structuredClone(body)));
      return structuredClone(hit);
    },
    remove: async (t, q) => { tables[t] = tables[t].filter(r => !match(r, q)); return null; },
  };
}
const NUMBER = '255712345678';

test('used number: one free trial ever, then must pay', async () => {
  const db = fakeDb();
  const store = new Store(db);
  store.settings = { ...DEFAULT_SETTINGS };
  const { account } = await store.autoAccount('fp-used');
  const started = await store.activateTrialIfUnstarted(account.id, NUMBER);
  assert.equal(started.started, true);
  assert.equal(db.tables.xbot_used_numbers.length, 1);
  assert.equal(db.tables.xbot_used_numbers[0].number, NUMBER);

  // Trial still running: re-pair allowed, inherits same end (no reset).
  const again = await store.canPairNumber(account, NUMBER);
  assert.equal(again.ok, true);

  // Trial ends: session/account dies, same number cannot pair free again.
  const past = new Date(Date.now() - 1000).toISOString();
  db.tables.xbot_used_numbers[0].trial_ends_at = past;
  db.tables.xbot_accounts[0].trial_ends_at = past;
  assert.equal(store.isActive(db.tables.xbot_accounts[0]), false);
  assert.equal((await store.canPairNumber(db.tables.xbot_accounts[0], NUMBER)).ok, false);

  // Fresh account, same number: still blocked, no new trial.
  const fresh = await store.autoAccount('fp-fresh');
  assert.equal((await store.canPairNumber(fresh.account, NUMBER)).ok, false);
  const blocked = await store.activateTrialIfUnstarted(fresh.account.id, NUMBER);
  assert.equal(blocked.blocked, true);
  assert.equal(store.isActive(blocked.account), false);

  // Paid account: same number pairs again.
  await store.applyPayment(fresh.account, DEFAULT_SETTINGS.bundles[1], NUMBER);
  const paidAccount = await store.accountById(fresh.account.id);
  assert.equal((await store.canPairNumber(paidAccount, NUMBER)).ok, true);
  // Trial end on the used record never moved.
  assert.equal(db.tables.xbot_used_numbers[0].trial_ends_at, past);
});

function mockSock() {
  const sent = [];
  return {
    sent,
    user: { id: '255700000001@s.whatsapp.net' },
    sendMessage: async (jid, content) => { sent.push(content); return {}; },
  };
}
const ctxFor = (text, extra) => {
  const [cmd, ...args] = text.slice(1).split(/\s+/);
  return {
    sock: mockSock(), jid: '255700000002@s.whatsapp.net', sender: '255700000002@s.whatsapp.net',
    text, cmd, args, prefix: '.', settings: { ...DEFAULT_SETTINGS, buttons_enabled: false },
    msg: { key: { remoteJid: '255700000002@s.whatsapp.net', fromMe: true }, message: { conversation: text } },
    ...extra,
  };
};
const textOf = sock => sock.sent.map(c => c.text || c.caption || '').join('\n');

test('.pair generates pairing code in WhatsApp; used number blocked', async () => {
  const db = fakeDb();
  const store = new Store(db);
  store.settings = { ...DEFAULT_SETTINGS };
  const { account } = await store.autoAccount('fp-pair');
  const sessions = { start: async () => ({ pairingCode: 'ABCD-1234', pairing_error: null }) };
  const ctx = ctxFor(`.pair ${NUMBER}`, { store, account, sessions, cluster: null });
  await handleCommand(ctx);
  assert.match(textOf(ctx.sock), /ABCD-1234/);
  assert.equal(db.tables.xbot_sessions.length, 1);
  assert.equal(db.tables.xbot_sessions[0].number, NUMBER);

  // Mark trial used + expired: .pair refuses, must pay.
  await store.recordUsedNumber(NUMBER, account.id, new Date(Date.now() - 1000).toISOString());
  db.tables.xbot_used_numbers[0].trial_ends_at = new Date(Date.now() - 1000).toISOString();
  const ctx2 = ctxFor(`.pair ${NUMBER}`, { store, account, sessions, cluster: null });
  await handleCommand(ctx2);
  assert.match(textOf(ctx2.sock), /already used its free trial/);
});

test('.pay/.buy sends Pay USSD prompt, confirms, extends, receipt; TZ only', async () => {
  const db = fakeDb();
  const store = new Store(db);
  store.settings = { ...DEFAULT_SETTINGS };
  const { account } = await store.autoAccount('fp-pay');
  const calls = [];
  const harakaPay = {
    key: 'test-key',
    collect: async ({ phone, amount, description, webhookUrl }) => { calls.push(['collect', phone, amount, description, webhookUrl]); return { order_id: 'HP-REF1' }; },
    status: async orderId => { calls.push(['status', orderId]); return { paid: true, raw: { payment: { status: 'completed' } } }; },
  };
  const ctx = ctxFor('.buy week 0712345678', { store, account, harakaPay, payPollMs: 1, payPollAttempts: 3 });
  await handleCommand(ctx);
  const out = textOf(ctx.sock);
  assert.match(out, /Payment Prompt Sent/);
  assert.match(out, /Receipt — Payment Confirmed/);
  assert.match(out, /Paid until:/);
  assert.equal(calls[0][1], NUMBER);
  assert.equal(calls[0][2], 5000);
  assert.match(calls[0][3], /XBOT .* bundle/);
  assert.match(calls[0][4], /\/api\/pay\/webhook$/);
  // status polled with the provider order_id, not the internal pay_ id
  assert.equal(calls.find(c => c[0] === 'status')[1], 'HP-REF1');
  assert.ok(!/haraka/i.test(out));
  assert.equal(db.tables.xbot_payments[0].status, 'paid');
  const after = await store.accountById(account.id);
  assert.ok(Date.parse(after.paid_until) > Date.now() + 6 * 864e5);
  assert.equal(after.paid_number, NUMBER);

  // Non-Tanzania number rejected, no prompt sent.
  const ctx2 = ctxFor('.pay week 254712345678', { store, account: after, harakaPay, payPollMs: 1 });
  await handleCommand(ctx2);
  assert.match(textOf(ctx2.sock), /Tanzania numbers only/);
  assert.equal(calls.filter(c => c[0] === 'collect').length, 1);

  // No bundle: clean vertical list (day / 7 days / month / any days).
  const ctx3 = ctxFor('.pay', { store, account: after, harakaPay });
  await handleCommand(ctx3);
  const list = textOf(ctx3.sock);
  assert.match(list, /BUNDLES/);
  assert.match(list, /\.pay day\n│\s+1 day — TZS 1,000/);
  assert.match(list, /\.pay week\n│\s+7 days — TZS 5,000/);
  assert.match(list, /\.pay month\n│\s+30 days — TZS 15,000/);
  assert.match(list, /\.pay <days>/);

  // Any days: .pay 14 priced per day from cheapest bundle (15000/30=500/day).
  const ctx4 = ctxFor('.pay 14 0712345678', { store, account: after, harakaPay, payPollMs: 1, payPollAttempts: 3 });
  await handleCommand(ctx4);
  assert.match(textOf(ctx4.sock), /14 days/);
  assert.equal(calls.filter(c => c[0] === 'collect').at(-1)[2], 7000);
});
