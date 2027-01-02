// Baileys auth state stored in Supabase xbot_auth (no disk sessions).
// baileysLib is injected so this is unit-testable with mocks.
//
// LID-PN mapping flood fix: on wake Baileys emits lid-mapping.update for
// every contact at once; each store did separate Supabase reads+writes,
// hundreds of concurrent requests, failing as "Failed to store LID-PN
// mapping". Batch get (one query) + batch upsert (one request) +
// makeCacheableSignalKeyStore (Baileys' own cache layer; the socket adds
// transaction capability on top) cut that to a handful of requests.
export async function useSupabaseAuthState(db, sessionId, baileysLib) {
  const { initAuthCreds, BufferJSON, proto, makeCacheableSignalKeyStore } = baileysLib;
  const read = async key => {
    const rows = await db.select('xbot_auth', `?select=value&session_id=eq.${encodeURIComponent(sessionId)}&key=eq.${encodeURIComponent(key)}`);
    if (!rows?.length) return null;
    return JSON.parse(JSON.stringify(rows[0].value), BufferJSON.reviver);
  };
  const writeBatch = async entries => {
    if (!entries.length) return;
    const now = new Date().toISOString();
    await db.upsert('xbot_auth', entries.map(([key, value]) => ({
      session_id: sessionId, key,
      value: JSON.parse(JSON.stringify(value, BufferJSON.replacer)),
      updated_at: now,
    })), 'session_id,key');
  };
  const remove = async key => {
    await db.remove('xbot_auth', `?session_id=eq.${encodeURIComponent(sessionId)}&key=eq.${encodeURIComponent(key)}`);
  };

  const creds = (await read('creds')) || initAuthCreds();
  const rawKeys = {
    get: async (type, ids) => {
      const out = {};
      if (!ids.length) return out;
      // One query for the whole batch (LID mapping reads many ids at once).
      const wanted = ids.map(id => `${type}-${id}`);
      const inList = wanted.map(k => `"${String(k).replace(/"/g, '')}"`).join(',');
      let rows = null;
      try {
        rows = await db.select('xbot_auth',
          `?select=key,value&session_id=eq.${encodeURIComponent(sessionId)}&key=in.(${encodeURIComponent(inList)})`);
      } catch { rows = null; }
      if (Array.isArray(rows)) {
        const byKey = new Map(rows.map(r => [r.key, r.value]));
        for (const id of ids) {
          let value = byKey.has(`${type}-${id}`)
            ? JSON.parse(JSON.stringify(byKey.get(`${type}-${id}`)), BufferJSON.reviver)
            : null;
          if (type === 'app-state-sync-key' && value) value = proto.Message.AppStateSyncKeyData.fromObject(value);
          out[id] = value;
        }
        return out;
      }
      await Promise.all(ids.map(async id => {
        let value = await read(`${type}-${id}`);
        if (type === 'app-state-sync-key' && value) value = proto.Message.AppStateSyncKeyData.fromObject(value);
        out[id] = value;
      }));
      return out;
    },
    set: async data => {
      const writes = [];
      const deletes = [];
      for (const category of Object.keys(data)) {
        for (const id of Object.keys(data[category])) {
          const value = data[category][id];
          if (value) writes.push([`${category}-${id}`, value]);
          else deletes.push(`${category}-${id}`);
        }
      }
      await Promise.all([writeBatch(writes), ...deletes.map(remove)]);
    },
  };
  // Transaction-capable store; fall back to a simple serial queue if an
  // older Baileys build lacks the wrapper.
  let keys;
  if (typeof makeCacheableSignalKeyStore === 'function') {
    keys = makeCacheableSignalKeyStore(rawKeys);
  } else {
    let queue = Promise.resolve();
    keys = {
      ...rawKeys,
      transaction: (work) => {
        const run = queue.catch(() => {}).then(work);
        queue = run.catch(() => {});
        return run;
      },
    };
  }
  const state = { creds, keys };
  let credsQueue = Promise.resolve();
  const saveCreds = update => {
    if (update && typeof update === 'object') Object.assign(creds, update);
    const snapshot = JSON.parse(JSON.stringify(creds, BufferJSON.replacer));
    credsQueue = credsQueue.catch(() => {}).then(() =>
      db.upsert('xbot_auth', [{
        session_id: sessionId, key: 'creds', value: snapshot,
        updated_at: new Date().toISOString(),
      }], 'session_id,key'));
    return credsQueue;
  };
  return { state, saveCreds };
}
