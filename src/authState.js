// Baileys auth state stored in Supabase xbot_auth (no disk sessions).
// baileysLib is injected so this is unit-testable with mocks.
export async function useSupabaseAuthState(db, sessionId, baileysLib) {
  const { initAuthCreds, BufferJSON, proto } = baileysLib;
  const read = async key => {
    const rows = await db.select('xbot_auth', `?select=value&session_id=eq.${encodeURIComponent(sessionId)}&key=eq.${encodeURIComponent(key)}`);
    if (!rows?.length) return null;
    return JSON.parse(JSON.stringify(rows[0].value), BufferJSON.reviver);
  };
  const write = async (key, value) => {
    await db.upsert('xbot_auth', [{
      session_id: sessionId, key,
      value: JSON.parse(JSON.stringify(value, BufferJSON.replacer)),
      updated_at: new Date().toISOString(),
    }], 'session_id,key');
  };
  const remove = async key => {
    await db.remove('xbot_auth', `?session_id=eq.${encodeURIComponent(sessionId)}&key=eq.${encodeURIComponent(key)}`);
  };

  const creds = (await read('creds')) || initAuthCreds();
  const state = {
    creds,
    keys: {
      get: async (type, ids) => {
        const out = {};
        await Promise.all(ids.map(async id => {
          let value = await read(`${type}-${id}`);
          if (type === 'app-state-sync-key' && value) value = proto.Message.AppStateSyncKeyData.fromObject(value);
          out[id] = value;
        }));
        return out;
      },
      set: async data => {
        const tasks = [];
        for (const category of Object.keys(data)) {
          for (const id of Object.keys(data[category])) {
            const value = data[category][id];
            tasks.push(value ? write(`${category}-${id}`, value) : remove(`${category}-${id}`));
          }
        }
        await Promise.all(tasks);
      },
    },
  };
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
