import test from 'node:test';
import assert from 'node:assert';
import * as baileys from '@whiskeysockets/baileys';
import { useSupabaseAuthState } from '../src/authState.js';

function fakeDb() {
  const rows = new Map(); // session|key -> row
  return {
    rows,
    select: async (t, q = '') => {
      const params = new URLSearchParams(q.replace(/^\?/, ''));
      const sid = params.get('session_id')?.replace(/^eq\./, '');
      const keyEq = params.get('key');
      let out = [...rows.values()].filter(r => !sid || r.session_id === sid);
      if (keyEq?.startsWith('eq.')) out = out.filter(r => r.key === keyEq.slice(3));
      else if (keyEq?.startsWith('in.(')) {
        const wanted = keyEq.slice(4, -1).split(',').map(s => s.replace(/^"|"$/g, ''));
        out = out.filter(r => wanted.includes(r.key));
      }
      return out.map(r => ({ key: r.key, value: r.value }));
    },
    upsert: async (t, list) => { for (const r of list) rows.set(`${r.session_id}|${r.key}`, r); return list; },
    remove: async (t, q = '') => {
      const params = new URLSearchParams(q.replace(/^\?/, ''));
      const sid = params.get('session_id')?.replace(/^eq\./, '');
      const key = params.get('key')?.replace(/^eq\./, '');
      rows.delete(`${sid}|${key}`);
      return null;
    },
  };
}

test('lid-mapping batch stores both directions, deletes via null', async () => {
  const db = fakeDb();
  const { state } = await useSupabaseAuthState(db, 'sess1', baileys);
  // Exact shape Baileys LIDMappingStore writes:
  await state.keys.set({ 'lid-mapping': { '255712345678': '123456789', '123456789_reverse': '255712345678' } });
  const got = await state.keys.get('lid-mapping', ['255712345678', '123456789_reverse', 'missing']);
  assert.equal(got['255712345678'], '123456789');
  assert.equal(got['123456789_reverse'], '255712345678');
  assert.equal(got.missing, null);
  // Delete via null inside transaction (stale remap path):
  await state.keys.set({ 'lid-mapping': { '255712345678': null } });
  const after = await state.keys.get('lid-mapping', ['255712345678']);
  assert.equal(after['255712345678'], null);
});
