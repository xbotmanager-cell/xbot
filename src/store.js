import crypto from 'node:crypto';
import { DEFAULT_SETTINGS } from './config.js';
import { normalizePhone } from './phone.js';

export const id = (p = '') => p + crypto.randomBytes(8).toString('hex');
export const hash = s => crypto.createHash('sha256').update(String(s)).digest('hex');
export const recoveryCode = () => crypto.randomBytes(6).toString('hex').toUpperCase().replace(/(.{4})(.{4})(.{4})/, '$1-$2-$3');

export class Store {
  constructor(db) { this.db = db; this.settings = { ...DEFAULT_SETTINGS }; }
  async loadSettings() {
    // No disk/memory fallback: if Supabase cannot be read, fail fast.
    const rows = await this.db.select('xbot_settings', '?select=key,value');
    for (const r of rows || []) this.settings[r.key] = r.value;
    return this.settings;
  }
  async setSetting(key, value) {
    // Supabase first; only then update the in-memory copy, so a failed
    // write never looks saved and nothing lives only in memory/disk.
    await this.db.upsert('xbot_settings', [{ key, value, updated_at: new Date().toISOString() }], 'key');
    this.settings[key] = value;
  }
  async accountByFingerprint(fp) {
    const rows = await this.db.select('xbot_accounts', `?select=*&fingerprint=eq.${encodeURIComponent(fp)}`);
    return rows?.[0] || null;
  }
  async accountById(accountId) {
    const rows = await this.db.select('xbot_accounts', `?select=*&id=eq.${encodeURIComponent(accountId)}`);
    return rows?.[0] || null;
  }
  async autoAccount(fingerprint, refCode) {
    const existing = fingerprint ? await this.accountByFingerprint(fingerprint) : null;
    if (existing) return { account: existing, recovery: null, created: false };
    const recovery = recoveryCode();
    let referredBy = null;
    if (refCode) {
      const rows = await this.db.select('xbot_accounts', `?select=id&referral_code=eq.${encodeURIComponent(refCode)}`);
      referredBy = rows?.[0]?.id || null;
    }
    const account = {
      id: id('acc_'), fingerprint: fingerprint || null, recovery_hash: hash(recovery),
      referral_code: id('').slice(0, 8).toUpperCase(), referred_by: referredBy,
      trial_ends_at: new Date(Date.now() + this.settings.trial_days * 864e5).toISOString(),
      paid_until: null, extra_numbers: 0,
    };
    await this.db.insert('xbot_accounts', account);
    if (referredBy) await this.db.insert('xbot_referrals', { referrer_id: referredBy, referee_id: account.id, rewarded: false }).catch(() => {});
    return { account, recovery, created: true };
  }
  async recover(codeOrNumber) {
    const byCode = await this.db.select('xbot_accounts', `?select=*&recovery_hash=eq.${hash(String(codeOrNumber).trim().toUpperCase())}`);
    if (byCode?.[0]) return byCode[0];
    const num = normalizePhone(codeOrNumber) || String(codeOrNumber).replace(/\D/g, '');
    const sess = await this.db.select('xbot_sessions', `?select=account_id&number=eq.${num}`);
    if (sess?.[0]) return this.accountById(sess[0].account_id);
    const paid = await this.db.select('xbot_accounts', `?select=*&paid_number=eq.${num}`).catch(() => []);
    return paid?.[0] || null;
  }
  isActive(account) {
    const now = Date.now();
    return (account.trial_ends_at && Date.parse(account.trial_ends_at) > now) ||
           (account.paid_until && Date.parse(account.paid_until) > now);
  }
  allowedNumbers(account) { return this.settings.free_numbers + (account.extra_numbers || 0); }
  async sessionsOf(accountId) {
    return (await this.db.select('xbot_sessions', `?select=*&account_id=eq.${encodeURIComponent(accountId)}&order=created_at.asc`)) || [];
  }
  async applyPayment(account, bundle, phone = null) {
    const base = Math.max(Date.now(), Date.parse(account.paid_until || 0) || 0);
    const paidUntil = new Date(base + bundle.days * 864e5).toISOString();
    const extra = Math.max(account.extra_numbers || 0, bundle.extra_numbers || 0);
    account.paid_until = paidUntil; account.extra_numbers = extra;
    const patch = { paid_until: paidUntil, extra_numbers: extra };
    if (phone) { account.paid_number = phone; patch.paid_number = phone; } // remember paid number
    await this.db.update('xbot_accounts', `?id=eq.${account.id}`, patch);
    // Referral reward, once, when referee first pays.
    const refs = await this.db.select('xbot_referrals', `?select=*&referee_id=eq.${account.id}&rewarded=eq.false`);
    if (refs?.[0]) {
      const referrer = await this.accountById(refs[0].referrer_id);
      if (referrer) {
        const rBase = Math.max(Date.now(), Date.parse(referrer.paid_until || 0) || 0, Date.parse(referrer.trial_ends_at || 0) || 0);
        await this.db.update('xbot_accounts', `?id=eq.${referrer.id}`,
          { paid_until: new Date(rBase + this.settings.referral_reward_days * 864e5).toISOString() });
      }
      await this.db.update('xbot_referrals', `?id=eq.${refs[0].id}`, { rewarded: true });
    }
    return paidUntil;
  }
}
