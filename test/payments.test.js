import test from 'node:test';
import assert from 'node:assert';
import { HarakaPay, localTzPhone, cleanPayError } from '../src/payments.js';

const jsonRes = (status, body) => ({ ok: status < 400, status, json: async () => body });

test('collect sends GameX-shaped payload: local 07 phone, amount, description, webhook_url', async () => {
  let seen;
  const pay = new HarakaPay('k', async (url, opts) => {
    seen = { url, opts, body: JSON.parse(opts.body) };
    return jsonRes(200, { success: true, order_id: 'HP123' });
  });
  // .pay day 0780470805 → normalized 255780470805 internally
  const out = await pay.collect({
    phone: '255780470805', amount: 1000,
    description: 'XBOT Siku 1 bundle',
    webhookUrl: 'https://xbot.lupinverse.site/api/pay/webhook',
  });
  assert.equal(seen.url, 'https://harakapay.net/api/v1/collect');
  assert.deepEqual(seen.body, {
    phone: '0780470805', amount: 1000,
    description: 'XBOT Siku 1 bundle',
    webhook_url: 'https://xbot.lupinverse.site/api/pay/webhook',
  });
  assert.equal(seen.opts.headers['X-API-Key'], 'k');
  assert.equal(out.order_id, 'HP123');
});

test('collect accepts local/+255 forms, rejects non-TZ and tiny amounts before calling', async () => {
  assert.equal(localTzPhone('0712345678'), '0712345678');
  assert.equal(localTzPhone('+255712345678'), '0712345678');
  assert.equal(localTzPhone('254712345678'), null);
  let called = 0;
  const pay = new HarakaPay('k', async () => { called++; return jsonRes(200, {}); });
  await assert.rejects(() => pay.collect({ phone: '254712345678', amount: 1000 }), /Tanzania/);
  await assert.rejects(() => pay.collect({ phone: '0712345678', amount: 50 }), /Kiasi/);
  assert.equal(called, 0);
});

test('collect error shows provider detail + HTTP code, no gateway name, no key', async () => {
  const pay = new HarakaPay('secret-key', async () =>
    jsonRes(400, { success: false, message: 'HarakaPay: invalid phone number' }));
  await assert.rejects(
    () => pay.collect({ phone: '0712345678', amount: 1000 }),
    e => /invalid phone number \(HTTP 400\)/.test(e.message)
      && !/haraka/i.test(e.message) && !e.message.includes('secret-key'));
  // success:false on HTTP 200 also fails clearly
  const pay2 = new HarakaPay('k', async () => jsonRes(200, { success: false, error: 'amount too low' }));
  await assert.rejects(() => pay2.collect({ phone: '0712345678', amount: 1000 }), /amount too low/);
  assert.equal(cleanPayError({}, 400), 'Payment service HTTP 400');
});

test('status reads nested payment.status (completed = paid)', async () => {
  const pay = new HarakaPay('k', async url => {
    assert.match(url, /\/status\/HP123$/);
    return jsonRes(200, { payment: { status: 'completed' } });
  });
  const st = await pay.status('HP123');
  assert.equal(st.paid, true);
  const pay2 = new HarakaPay('k', async () => jsonRes(200, { payment: { status: 'pending' } }));
  assert.equal((await pay2.status('HP123')).paid, false);
});
