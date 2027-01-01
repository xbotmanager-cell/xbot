import test from 'node:test';
import assert from 'node:assert';
import { Cluster, normalizeServiceId } from '../src/cluster.js';

// In-memory PostgREST-ish fake: eq / in / is.null / lt / or=(...) filters.
function fakeDb(seed = {}) {
  const tables = { xbot_services: [], xbot_sessions: [], ...structuredClone(seed) };
  const matchOne = (row, expr) => {
    const m = expr.match(/^(\w+)[=.](eq|lt|is|in)\.(.+)$/);
    if (!m) return true;
    const [, k, op, raw] = m;
    const v = decodeURIComponent(raw);
    if (op === 'is') return v === 'null' ? row[k] == null : String(row[k]) === v;
    if (op === 'in') return v.replace(/^\(|\)$/g, '').split(',').includes(String(row[k]));
    if (op === 'lt') return row[k] != null && String(row[k]) < v;
    return String(row[k]) === v;
  };
  const match = (row, q) => {
    const query = q.replace(/^\?/, '');
    for (const part of query.split('&')) {
      if (!part || part.startsWith('select=') || part.startsWith('order=') || part.startsWith('limit=')) continue;
      if (part.startsWith('or=(') && part.endsWith(')')) {
        const exprs = part.slice(4, -1).split(/,(?=\w+[=.](?:eq|lt|is|in)\.)/);
        if (!exprs.some(e => matchOne(row, e))) return false;
      } else if (!matchOne(row, part)) return false;
    }
    return true;
  };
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
    remove: async (t, q) => {
      tables[t] = tables[t].filter(r => !match(r, q));
      return null;
    },
  };
}
const silent = { log() {}, error() {} };
const mk = (db, id, now) => new Cluster({ db, serviceId: id, capacity: 2, heartbeatMs: 1000, leaseMs: 5000, logger: silent, now });

test('normalizeServiceId', () => {
  assert.equal(normalizeServiceId(' XBOT 2 '), 'xbot-2');
  assert.equal(normalizeServiceId(''), 'xbot-1');
});

test('claim: only one service wins a session, takeover after lease expiry', async () => {
  let now = 1_000_000;
  const db = fakeDb({ xbot_sessions: [{ id: 'ses_1', status: 'connected', service_id: null, lease_expires_at: null }] });
  const a = mk(db, 'xbot-1', () => now);
  const b = mk(db, 'xbot-2', () => now);
  assert.equal(await a.claim('ses_1'), true);
  assert.equal(await b.claim('ses_1'), false); // lease still valid: no duplicate
  assert.equal(db.tables.xbot_sessions[0].service_id, 'xbot-1');
  now += 6000; // xbot-1 dies, lease expires
  assert.equal(await b.claim('ses_1'), true);
  assert.equal(db.tables.xbot_sessions[0].service_id, 'xbot-2');
  assert.equal(await a.claim('ses_1'), false);
});

test('renew reports lost leases; release frees the session', async () => {
  let now = 2_000_000;
  const db = fakeDb({ xbot_sessions: [{ id: 'ses_1', status: 'connected', service_id: null, lease_expires_at: null }] });
  const a = mk(db, 'xbot-1', () => now);
  const b = mk(db, 'xbot-2', () => now);
  await a.claim('ses_1');
  assert.deepEqual(await a.renew(['ses_1']), []);
  now += 6000;
  await b.claim('ses_1');
  assert.deepEqual(await a.renew(['ses_1']), ['ses_1']);
  await b.release('ses_1');
  assert.equal(db.tables.xbot_sessions[0].service_id, null);
  assert.equal(await a.claim('ses_1'), true);
});

test('assignService picks least-loaded alive service, skips dead', async () => {
  const now = 3_000_000;
  const db = fakeDb({
    xbot_services: [
      { id: 'xbot-1', capacity: 2, session_count: 2, last_heartbeat_at: new Date(now).toISOString() },
      { id: 'xbot-2', capacity: 2, session_count: 0, last_heartbeat_at: new Date(now).toISOString() },
      { id: 'xbot-3', capacity: 2, session_count: 0, last_heartbeat_at: new Date(now - 60000).toISOString() },
    ],
    xbot_sessions: [
      { id: 's1', status: 'connected', service_id: 'xbot-1' },
      { id: 's2', status: 'connected', service_id: 'xbot-1' },
    ],
  });
  const a = mk(db, 'xbot-1', () => now);
  assert.equal(await a.assignService(), 'xbot-2');
  const services = await a.listServices();
  assert.equal(services.find(s => s.id === 'xbot-3').alive, false);
  assert.equal(services.find(s => s.id === 'xbot-1').self, true);
});

test('workQueue: mine + unassigned + expired lease only', async () => {
  const now = 4_000_000;
  const db = fakeDb({
    xbot_sessions: [
      { id: 'mine', status: 'pairing', service_id: 'xbot-1', lease_expires_at: new Date(now + 5000).toISOString() },
      { id: 'theirs', status: 'connected', service_id: 'xbot-2', lease_expires_at: new Date(now + 5000).toISOString() },
      { id: 'orphan', status: 'connected', service_id: 'xbot-2', lease_expires_at: new Date(now - 1).toISOString() },
      { id: 'free', status: 'connected', service_id: null, lease_expires_at: null },
      { id: 'done', status: 'stopped', service_id: null, lease_expires_at: null },
    ],
  });
  const a = mk(db, 'xbot-1', () => now);
  const queue = await a.workQueue();
  assert.deepEqual(queue.map(r => r.id).sort(), ['free', 'mine', 'orphan']);
});

test('missing 004 tables degrade to single-service', async () => {
  const db = {
    select: async () => { throw Object.assign(new Error('Could not find the table xbot_services'), { status: 404 }); },
    upsert: async () => { throw Object.assign(new Error('xbot_services does not exist'), { status: 404 }); },
    update: async () => { throw Object.assign(new Error('column service_id does not exist'), { status: 400 }); },
  };
  const a = mk(db, 'xbot-1', () => Date.now());
  assert.equal(await a.heartbeat(0), false);
  assert.equal(a.available, false);
  assert.equal(await a.assignService(), 'xbot-1');
  assert.equal(await a.claim('ses_1'), true);
  assert.equal(await a.workQueue(), null);
});
