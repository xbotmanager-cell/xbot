// Multi-service cluster: many Render services (xbot-1, xbot-2, ...) share one
// Supabase. Each WhatsApp session is owned by exactly one service through a
// lease on xbot_sessions (service_id + lease_expires_at). Services heartbeat
// into xbot_services; a dead service stops heartbeating, its leases expire,
// and another service takes its sessions over. A conditional UPDATE is the
// claim, so two services can never both win the same session.
//
// Requires sql/004_multi_service.sql. Until it is run, every cluster call
// degrades to single-service behaviour (this service owns everything) so a
// deploy before the SQL still works exactly as before.

export const ACTIVE_STATUSES = ['pairing', 'connecting', 'connected'];
const enc = encodeURIComponent;
const iso = ms => new Date(ms).toISOString();

export function normalizeServiceId(raw, fallback = 'xbot-1') {
  const clean = String(raw || '').trim().toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
  return clean || fallback;
}

export class Cluster {
  constructor({ db, serviceId = 'xbot-1', capacity = 50, heartbeatMs = 15000, leaseMs = 45000, logger = console, now = () => Date.now() } = {}) {
    this.db = db;
    this.serviceId = normalizeServiceId(serviceId);
    this.capacity = Math.max(1, Number(capacity) || 50);
    this.heartbeatMs = heartbeatMs;
    this.leaseMs = Math.max(leaseMs, heartbeatMs * 2);
    this.logger = logger;
    this.now = now;
    this.available = null; // null = unknown, false = SQL not run yet
    this.timer = null;
  }

  isMissingTable(e) {
    return e?.status === 404 || /xbot_services|service_id|lease_expires_at|pairing_code|PGRST20[45]|does not exist|Could not find/i.test(e?.message || '');
  }

  async heartbeat(sessionCount = 0) {
    try {
      await this.db.upsert('xbot_services', [{
        id: this.serviceId,
        status: 'online',
        capacity: this.capacity,
        session_count: sessionCount,
        last_heartbeat_at: iso(this.now()),
        updated_at: iso(this.now()),
      }], 'id');
      if (this.available === false) this.logger.log?.(`[cluster] ${this.serviceId}: multi-service tables found, cluster mode on`);
      this.available = true;
      return true;
    } catch (e) {
      if (this.isMissingTable(e)) {
        if (this.available !== false) this.logger.error?.('[cluster] xbot_services missing — run sql/004_multi_service.sql. Running single-service for now.');
        this.available = false;
        return false;
      }
      this.logger.error?.('[cluster] heartbeat', e.message);
      return false;
    }
  }

  async listServices() {
    if (this.available === false) return [{ id: this.serviceId, status: 'online', capacity: this.capacity, session_count: 0, alive: true, self: true }];
    try {
      const rows = (await this.db.select('xbot_services', '?select=*&order=id.asc')) || [];
      this.available = true;
      const cutoff = this.now() - this.leaseMs;
      return rows.map(r => ({
        ...r,
        alive: Date.parse(r.last_heartbeat_at || 0) > cutoff,
        self: r.id === this.serviceId,
      }));
    } catch (e) {
      if (this.isMissingTable(e)) { this.available = false; return this.listServices(); }
      throw e;
    }
  }

  // Least-loaded alive service (by active sessions assigned in Supabase,
  // not by self-reported counts, so a stale heartbeat cannot skew it).
  async assignService() {
    const services = await this.listServices().catch(() => []);
    const alive = services.filter(s => s.alive);
    if (!alive.length) return this.serviceId;
    let load = new Map(alive.map(s => [s.id, 0]));
    try {
      const rows = (await this.db.select('xbot_sessions',
        `?select=service_id,status&status=in.(${ACTIVE_STATUSES.join(',')})&limit=5000`)) || [];
      for (const r of rows) if (load.has(r.service_id)) load.set(r.service_id, load.get(r.service_id) + 1);
    } catch (e) {
      if (this.isMissingTable(e)) { this.available = false; return this.serviceId; }
      // fall back to heartbeat-reported counts
      load = new Map(alive.map(s => [s.id, Number(s.session_count || 0)]));
    }
    const ranked = alive
      .map(s => ({ id: s.id, load: load.get(s.id) || 0, capacity: Math.max(1, Number(s.capacity || this.capacity)) }))
      .sort((a, b) => (a.load / a.capacity) - (b.load / b.capacity) || a.load - b.load || a.id.localeCompare(b.id));
    const underCapacity = ranked.find(s => s.load < s.capacity);
    return (underCapacity || ranked[0]).id;
  }

  // Claim/renew ownership. Wins only if unassigned, already ours, or the
  // previous lease has expired. Returns true when this service owns it.
  async claim(sessionId) {
    if (this.available === false) return true;
    const nowIso = iso(this.now());
    const patch = { service_id: this.serviceId, lease_expires_at: iso(this.now() + this.leaseMs), updated_at: nowIso };
    try {
      const rows = await this.db.update('xbot_sessions',
        `?id=eq.${enc(sessionId)}&or=(service_id.is.null,service_id.eq.${enc(this.serviceId)},lease_expires_at.is.null,lease_expires_at.lt.${enc(nowIso)})`,
        patch);
      this.available = true;
      return Array.isArray(rows) && rows.length > 0;
    } catch (e) {
      if (this.isMissingTable(e)) { this.available = false; return true; }
      throw e;
    }
  }

  async renew(sessionIds) {
    if (this.available === false || !sessionIds.length) return [];
    const lost = [];
    for (const sessionId of sessionIds) {
      try {
        const rows = await this.db.update('xbot_sessions',
          `?id=eq.${enc(sessionId)}&service_id=eq.${enc(this.serviceId)}`,
          { lease_expires_at: iso(this.now() + this.leaseMs), updated_at: iso(this.now()) });
        if (!Array.isArray(rows) || !rows.length) lost.push(sessionId);
      } catch (e) {
        if (this.isMissingTable(e)) { this.available = false; return []; }
        this.logger.error?.('[cluster] renew', e.message);
      }
    }
    return lost;
  }

  async release(sessionId, { clearOwner = true } = {}) {
    if (this.available === false) return;
    try {
      await this.db.update('xbot_sessions',
        `?id=eq.${enc(sessionId)}&service_id=eq.${enc(this.serviceId)}`,
        clearOwner
          ? { service_id: null, lease_expires_at: null, updated_at: iso(this.now()) }
          : { lease_expires_at: iso(this.now()), updated_at: iso(this.now()) });
    } catch (e) {
      if (this.isMissingTable(e)) this.available = false;
    }
  }

  // Sessions this service should run now: assigned to me and not started,
  // unassigned active sessions, and active sessions whose owner lease died.
  async workQueue() {
    if (this.available === false) return null; // caller falls back to legacy restore
    try {
      const rows = (await this.db.select('xbot_sessions',
        `?select=*&status=in.(${ACTIVE_STATUSES.join(',')})&order=created_at.asc&limit=1000`)) || [];
      this.available = true;
      const now = this.now();
      return rows.filter(r =>
        r.service_id === this.serviceId
        || !r.service_id
        || !r.lease_expires_at
        || Date.parse(r.lease_expires_at) <= now);
    } catch (e) {
      if (this.isMissingTable(e)) { this.available = false; return null; }
      throw e;
    }
  }

  async sessionRow(sessionId) {
    const rows = await this.db.select('xbot_sessions', `?select=*&id=eq.${enc(sessionId)}`).catch(() => []);
    return rows?.[0] || null;
  }
}
