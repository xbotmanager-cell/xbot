import test from 'node:test';
import assert from 'node:assert';
import { Store } from '../src/store.js';
import { isTzPhone } from '../src/payments.js';
import { DEFAULT_SETTINGS } from '../src/config.js';

function fakeDb() {
  const tables = { xbot_settings: [], xbot_accounts: [], xbot_sessions: [], xbot_payments: [], xbot_referrals: [] };
  const match = (row, q) => [...q.matchAll(/(\w+)=eq\.([^&]+)/g)].every(([, k, v]) => String(row[k]) === decodeURIComponent(v));
  return { tables,
    select: async (t, q = '') => tables[t].filter(r => match(r, q)),
    insert: async (t, row) => { tables[t].push({ id: tables[t].length + 1, ...row }); return [row]; },
    upsert: async (t, rows) => { tables[t].push(...rows); return rows; },
    update: async (t, q, body) => { tables[t].filter(r => match(r, q)).forEach(r => Object.assign(r, body)); return []; },
    remove: async () => null };
}

test('auto account, trial, referral reward once', async () => {
  const store = new Store(fakeDb());
  const a = await store.autoAccount('fp1');
  assert.ok(a.created && a.recovery && store.isActive(a.account));
  const again = await store.autoAccount('fp1');
  assert.equal(again.account.id, a.account.id);
  const b = await store.autoAccount('fp2', a.account.referral_code);
  await store.applyPayment(b.account, DEFAULT_SETTINGS.bundles[1], '255712345678');
  assert.equal((await store.accountById(b.account.id)).paid_number, '255712345678');
  assert.equal((await store.recover('255712345678')).id, b.account.id);
  const referrer = await store.accountById(a.account.id);
  assert.ok(Date.parse(referrer.paid_until) > Date.now());
  assert.equal(store.allowedNumbers(b.account), 1 + 2);
  const recovered = await store.recover(a.recovery);
  assert.equal(recovered.id, a.account.id);
});
test('tz phone only', () => {
  assert.ok(isTzPhone('0712345678'));
  assert.ok(!isTzPhone('254712345678'));
});
