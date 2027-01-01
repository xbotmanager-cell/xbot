// Minimal Supabase PostgREST client (service_role). All bot data lives here.
export class Supabase {
  constructor(url, key, fetchFn = fetch) {
    this.url = url.replace(/\/$/, '');
    this.key = key;
    this.fetch = fetchFn;
  }
  headers(extra = {}) {
    // sb_secret_ keys go in apikey header only, never Bearer.
    const h = { apikey: this.key, 'Content-Type': 'application/json', ...extra };
    if (!this.key.startsWith('sb_secret_')) h.Authorization = `Bearer ${this.key}`;
    return h;
  }
  async request(method, table, { query = '', body, prefer } = {}) {
    let lastErr;
    for (let attempt = 1; attempt <= 4; attempt++) {
      try {
        const res = await this.fetch(`${this.url}/rest/v1/${table}${query}`, {
          method,
          headers: this.headers(prefer ? { Prefer: prefer } : {}),
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: AbortSignal.timeout(30000),
        });
        const text = await res.text();
        if (!res.ok) {
          const err = new Error(`Supabase ${method} ${table} HTTP ${res.status} ${text.slice(0, 200)}`);
          err.status = res.status;
          throw err;
        }
        return text ? JSON.parse(text) : null;
      } catch (e) {
        lastErr = e;
        const retryable = !e.status || e.status === 429 || e.status >= 500;
        if (!retryable) throw e;
        if (attempt < 4) await new Promise(r => setTimeout(r, attempt * 1000));
      }
    }
    throw lastErr;
  }
  select(table, query = '?select=*') { return this.request('GET', table, { query }); }
  upsert(table, rows, onConflict) {
    return this.request('POST', table, {
      query: onConflict ? `?on_conflict=${onConflict}` : '',
      body: rows,
      prefer: 'resolution=merge-duplicates,return=representation',
    });
  }
  insert(table, row) { return this.request('POST', table, { body: row, prefer: 'return=representation' }); }
  update(table, query, body) { return this.request('PATCH', table, { query, body, prefer: 'return=representation' }); }
  remove(table, query) { return this.request('DELETE', table, { query }); }
  async log(level, message, meta) {
    try { await this.insert('bot_logs', { level, message, meta: meta || null }); } catch { /* never crash on log */ }
  }
}
