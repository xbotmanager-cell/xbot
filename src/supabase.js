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
        if (attempt < 4) await new Promise(r => setTimeout(r, attempt * 200));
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

// In-memory fallback used only when SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are unset.
export class MemoryDb {
  constructor() {
    this.tables = new Map();
    this._seq = 0;
  }
  _table(name) {
    if (!this.tables.has(name)) this.tables.set(name, []);
    return this.tables.get(name);
  }
  _parseQuery(query = '') {
    const raw = query.startsWith('?') ? query.slice(1) : query;
    const params = new URLSearchParams(raw);
    const filters = [];
    let order = null;
    let limit = null;
    let onConflict = null;
    for (const [k, v] of params.entries()) {
      if (k === 'select') continue;
      if (k === 'order') {
        const [col, dir] = v.split('.');
        order = { col, desc: dir === 'desc' };
      } else if (k === 'limit') {
        const n = Number(v);
        if (Number.isFinite(n) && n >= 0) limit = n;
      } else if (k === 'on_conflict') {
        onConflict = v.split(',').map(s => s.trim()).filter(Boolean);
      } else if (v.startsWith('eq.')) {
        filters.push([k, v.slice(3)]);
      }
    }
    return { filters, order, limit, onConflict };
  }
  _matches(row, filters) {
    return filters.every(([k, expected]) => String(row?.[k] ?? '') === expected);
  }
  async request(method, table, { query = '', body, prefer = '' } = {}) {
    if (method === 'GET') return this.select(table, query);
    if (method === 'POST') {
      if (prefer.includes('resolution=merge-duplicates') || prefer.includes('resolution=ignore-duplicates')) {
        const { onConflict } = this._parseQuery(query);
        return this.upsert(table, body, onConflict?.join(','));
      }
      return this.insert(table, body);
    }
    if (method === 'PATCH') return this.update(table, query, body);
    if (method === 'DELETE') return this.remove(table, query);
    return null;
  }
  async select(table, query = '?select=*') {
    const { filters, order, limit } = this._parseQuery(query);
    let rows = this._table(table).filter(r => this._matches(r, filters)).map(r => ({ ...r }));
    if (order) {
      rows.sort((a, b) => {
        const av = a[order.col] ?? '';
        const bv = b[order.col] ?? '';
        if (av === bv) return 0;
        const cmp = av < bv ? -1 : 1;
        return order.desc ? -cmp : cmp;
      });
    }
    if (limit !== null) rows = rows.slice(0, limit);
    return rows;
  }
  async upsert(table, rows, onConflict) {
    const list = this._table(table);
    const items = Array.isArray(rows) ? rows : [rows];
    const keys = onConflict ? String(onConflict).split(',').map(s => s.trim()).filter(Boolean) : ['id'];
    const out = [];
    for (const item of items) {
      const idx = list.findIndex(existing =>
        keys.every(k => item[k] !== undefined && String(existing[k]) === String(item[k]))
      );
      if (idx >= 0) {
        list[idx] = { ...list[idx], ...item };
        out.push({ ...list[idx] });
      } else {
        const row = { created_at: new Date().toISOString(), ...item };
        if (row.id === undefined && !keys.includes('key') && !keys.includes('session_id')) row.id = ++this._seq;
        list.push(row);
        out.push({ ...row });
      }
    }
    return out;
  }
  async insert(table, row) {
    const list = this._table(table);
    const items = Array.isArray(row) ? row : [row];
    const out = [];
    for (const item of items) {
      const record = { id: ++this._seq, created_at: new Date().toISOString(), ...item };
      list.push(record);
      out.push({ ...record });
    }
    return out;
  }
  async update(table, query, body) {
    const { filters } = this._parseQuery(query);
    const list = this._table(table);
    const updated = [];
    for (const row of list) {
      if (this._matches(row, filters)) {
        Object.assign(row, body);
        updated.push({ ...row });
      }
    }
    return updated;
  }
  async remove(table, query) {
    const { filters } = this._parseQuery(query);
    const list = this._table(table);
    const kept = list.filter(row => !this._matches(row, filters));
    this.tables.set(table, kept);
    return null;
  }
  async log() { /* no-op in memory mode */ }
}
