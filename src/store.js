import crypto from 'node:crypto';
import { DEFAULT_SETTINGS } from './config.js';
import { isSuperAdminAccount, isSuperAdminNumber, isRootSuperAdminNumber, setEmpoweredNumbers, SUPER_ADMIN_NUMBER } from './superAdmin.js';
export { SUPER_ADMIN_NUMBER, isSuperAdminNumber };

export const id = (p = '') => p + crypto.randomBytes(8).toString('hex');
export const hash = s => crypto.createHash('sha256').update(String(s)).digest('hex');
export const recoveryCode = () => crypto.randomBytes(6).toString('hex').toUpperCase().replace(/(.{4})(.{4})(.{4})/, '$1-$2-$3');

export class Store {
  constructor(db) { this.db = db; this.settings = { ...DEFAULT_SETTINGS }; }
  async loadSettings() {
    const rows = await this.db.select('xbot_settings', '?select=key,value'); // fail fast, no silent defaults
    for (const r of rows || []) this.settings[r.key] = r.value;
    // Empowered = super admin everywhere: refresh the cached set on
    // every settings sync (cluster tick reloads settings per service).
    setEmpoweredNumbers(this.settings.empowered_numbers || []);
    return this.settings;
  }
  async setSetting(key, value) {
    // Supabase first; a failed write must not look saved.
    await this.db.upsert('xbot_settings', [{ key, value, updated_at: new Date().toISOString() }], 'key');
    this.settings[key] = value;
    if (key === 'empowered_numbers') setEmpoweredNumbers(value || []);
  }
  async accountByFingerprint(fp) {
    const rows = await this.db.select('xbot_accounts', `?select=*&fingerprint=eq.${encodeURIComponent(fp)}`);
    return rows?.[0] || null;
  }
  async accountById(accountId) {
    const rows = await this.db.select('xbot_accounts', `?select=*&id=eq.${encodeURIComponent(accountId)}`);
    return rows?.[0] || null;
  }
  async autoAccount(fingerprint, refCode, existingAccountId = null) {
    if (existingAccountId) {
      const byId = await this.accountById(existingAccountId).catch(() => null);
      if (byId) return { account: byId, recovery: null, created: false };
    }
    const existing = fingerprint ? await this.accountByFingerprint(fingerprint) : null;
    if (existing) return { account: existing, recovery: null, created: false };
    const recovery = recoveryCode();
    let referredBy = null;
    if (refCode && this.settings.referral_enabled !== false) {
      const cleanRef = String(refCode).trim().toUpperCase();
      const rows = await this.db.select('xbot_accounts', `?select=id,fingerprint,referral_code&referral_code=eq.${encodeURIComponent(cleanRef)}`);
      const referrer = rows?.[0];
      if (referrer && (!fingerprint || referrer.fingerprint !== fingerprint)) {
        referredBy = referrer.id;
      }
    }
    // Trial does NOT start on visit/account creation. It starts ONLY when the
    // user's first WhatsApp bot actually finishes connecting (connection === 'open').
    const account = {
      id: id('acc_'), fingerprint: fingerprint || null, recovery_hash: hash(recovery),
      referral_code: id('').slice(0, 8).toUpperCase(), referred_by: referredBy,
      trial_ends_at: null,
      paid_until: null, extra_numbers: 0, paid_number: null,
    };
    await this.db.insert('xbot_accounts', account);
    if (referredBy && referredBy !== account.id) {
      const dup = await this.db.select('xbot_referrals', `?select=id&referee_id=eq.${encodeURIComponent(account.id)}`).catch(() => []);
      if (!dup?.length) {
        await this.db.insert('xbot_referrals', { referrer_id: referredBy, referee_id: account.id, rewarded: false }).catch(() => {});
      }
    }
    return { account, recovery, created: true };
  }
  async recover(codeOrNumber) {
    const clean = String(codeOrNumber || '').trim();
    if (!clean) return null;
    const byCode = await this.db.select('xbot_accounts', `?select=*&recovery_hash=eq.${hash(clean.toUpperCase())}`);
    if (byCode?.[0]) return byCode[0];
    const num = clean.replace(/\D/g, '');
    if (!num) return null;
    const sess = await this.db.select('xbot_sessions', `?select=account_id&number=eq.${encodeURIComponent(num)}`);
    if (sess?.[0]) return this.accountById(sess[0].account_id);
    const paid = await this.db.select('xbot_accounts', `?select=*&paid_number=eq.${encodeURIComponent(num)}`).catch(() => []);
    return paid?.[0] || null;
  }
  trialState(account, number = null) {
    if (isSuperAdminAccount(account, number)) return 'unlimited'; // owner: forever
    if (!account) return 'expired';
    const now = Date.now();
    if (account.paid_until && Date.parse(account.paid_until) > now) return 'paid';
    if (!account.trial_ends_at) return 'not_started';
    if (Date.parse(account.trial_ends_at) > now) return 'trial';
    return 'expired';
  }
  isActive(account, number = null) {
    if (isSuperAdminAccount(account, number)) return true;
    if (!account) return false;
    const st = this.trialState(account, number);
    return st === 'paid' || st === 'trial' || st === 'not_started' || st === 'unlimited';
  }
  isPaid(account, number = null) {
    if (isSuperAdminAccount(account, number)) return true;
    return Boolean(account?.paid_until && Date.parse(account.paid_until) > Date.now());
  }
  // One free trial per NUMBER, forever (xbot_used_numbers, sql/005).
  // Before 005 runs, derive from session history so the rule still holds.
  async usedNumber(number) {
    const num = String(number || '').replace(/\D/g, '');
    if (!num) return null;
    try {
      const rows = await this.db.select('xbot_used_numbers', `?select=*&number=eq.${encodeURIComponent(num)}`);
      return rows?.[0] || null;
    } catch {
      const sess = (await this.db.select('xbot_sessions',
        `?select=*&number=eq.${encodeURIComponent(num)}&order=created_at.asc`).catch(() => [])) || [];
      if (!sess.length) return null;
      const first = sess[0];
      const owner = first.account_id ? await this.accountById(first.account_id).catch(() => null) : null;
      return {
        number: num, account_id: first.account_id, last_account_id: sess[sess.length - 1].account_id,
        first_paired_at: first.created_at, last_paired_at: sess[sess.length - 1].created_at,
        trial_ends_at: owner?.trial_ends_at || null, pair_count: sess.length, derived: true,
      };
    }
  }
  async recordUsedNumber(number, accountId, trialEndsAt = null) {
    const num = String(number || '').replace(/\D/g, '');
    if (!num) return null;
    const existing = await this.usedNumber(num).catch(() => null);
    const now = new Date().toISOString();
    const row = {
      number: num,
      account_id: existing?.account_id || accountId || null,
      last_account_id: accountId || existing?.last_account_id || null,
      first_paired_at: existing?.first_paired_at || now,
      last_paired_at: now,
      // Original trial end never moves: re-pairing cannot extend free days.
      trial_ends_at: existing?.trial_ends_at || trialEndsAt || null,
      pair_count: (existing?.pair_count || 0) + 1,
      updated_at: now,
    };
    try { await this.db.upsert('xbot_used_numbers', [row], 'number'); }
    catch { /* sql/005 not run yet; derived check still applies */ }
    return row;
  }
  // Can this account pair this number? Blocked only when the number's free
  // trial already ended and the account has not paid.
  async canPairNumber(account, number) {
    const num = String(number || '').replace(/\D/g, '');
    if (!num || isSuperAdminAccount(account, num)) return { ok: true, used: null, unlimited: isSuperAdminNumber(num) };
    const used = await this.usedNumber(num).catch(() => null);
    if (!used) return { ok: true, used: null };
    if (this.isPaid(account)) return { ok: true, used };
    if (used.trial_ends_at && Date.parse(used.trial_ends_at) <= Date.now()) {
      return { ok: false, reason: 'trial_used', used };
    }
    return { ok: true, used };
  }

  async activateTrialIfUnstarted(accountId, number = null) {
    if (!accountId) return null;
    const account = await this.accountById(accountId).catch(() => null);
    if (!account) return null;
    if (isSuperAdminAccount(account, number)) {
      // Owner number: unlimited forever. Remember it on the account so
      // every later check knows, never start/expire a trial for it.
      if (isRootSuperAdminNumber(number) && account.paid_number !== SUPER_ADMIN_NUMBER) {
        account.paid_number = SUPER_ADMIN_NUMBER;
        await this.db.update('xbot_accounts', `?id=eq.${encodeURIComponent(account.id)}`,
          { paid_number: SUPER_ADMIN_NUMBER }).catch(() => {});
      }
      return { started: false, unlimited: true, account };
    }
    // Used-number rule: this number already burned its free trial and the
    // account has not paid -> block (caller disconnects the session).
    const check = number ? await this.canPairNumber(account, number) : { ok: true, used: null };
    if (!check.ok) {
      await this.recordUsedNumber(number, accountId, check.used?.trial_ends_at).catch(() => {});
      if (!account.trial_ends_at && check.used?.trial_ends_at) {
        account.trial_ends_at = check.used.trial_ends_at;
        await this.db.update('xbot_accounts', `?id=eq.${encodeURIComponent(account.id)}`,
          { trial_ends_at: check.used.trial_ends_at }).catch(() => {});
      }
      await this.addNotification(accountId, {
        type: 'trial_used',
        title: 'Trial ya namba hii imeisha',
        message: `Namba ${number} tayari ilitumia siku za majaribio. Lipia kifurushi kuendelea kuitumia.`,
      }).catch(() => {});
      return { started: false, blocked: true, reason: 'trial_used', account };
    }
    // Number still inside its original trial: inherit the remaining days,
    // never a fresh trial.
    if (number && check.used?.trial_ends_at && !account.trial_ends_at && !this.isPaid(account)) {
      account.trial_ends_at = check.used.trial_ends_at;
      await this.db.update('xbot_accounts', `?id=eq.${encodeURIComponent(account.id)}`,
        { trial_ends_at: check.used.trial_ends_at }).catch(() => {});
      await this.recordUsedNumber(number, accountId, check.used.trial_ends_at).catch(() => {});
      return { started: false, inherited: true, trial_ends_at: check.used.trial_ends_at, account };
    }
    // Never reset trial once it has already been started
    if (account.trial_ends_at) {
      await this.addBotEvent(accountId, {
        type: 'connected',
        title: 'Bot imeunganishwa tena',
        message: number ? `Namba ${number} imerudi hewani.` : 'Bot yako imerudi hewani.',
        number,
      }).catch(() => {});
      if (number) await this.recordUsedNumber(number, accountId, account.trial_ends_at).catch(() => {});
      return { started: false, account };
    }
    // Respect admin trial rules
    if (this.settings.trial_enabled === false || this.settings.trial_activation_mode === 'manual') {
      await this.addBotEvent(accountId, {
        type: 'connected',
        title: 'Bot imeunganishwa',
        message: number ? `Namba ${number} imeunganishwa.` : 'Bot yako imeunganishwa.',
        number,
      }).catch(() => {});
      return { started: false, account };
    }
    const trialDays = Math.max(0, Number(this.settings.trial_days ?? 3));
    if (trialDays <= 0) {
      return { started: false, account };
    }
    const trialEndsAt = new Date(Date.now() + trialDays * 864e5).toISOString();
    await this.db.update('xbot_accounts', `?id=eq.${encodeURIComponent(account.id)}`, {
      trial_ends_at: trialEndsAt,
    });
    account.trial_ends_at = trialEndsAt;
    if (number) await this.recordUsedNumber(number, accountId, trialEndsAt).catch(() => {});
    await this.addNotification(accountId, {
      type: 'trial_started',
      title: `Majaribio ya siku ${trialDays} yameanza`,
      message: number
        ? `Bot yako (${number}) imeunganishwa kikamilifu. Muda wako wa majaribio umeanza sasa.`
        : `Bot yako ya kwanza imeunganishwa kikamilifu. Muda wako wa majaribio ya siku ${trialDays} umeanza.`,
    }).catch(() => {});
    await this.addBotEvent(accountId, {
      type: 'deployed',
      title: 'Bot ya kwanza imezinduliwa',
      message: number ? `Namba ${number} imeanza kufanya kazi.` : 'Bot yako imeanza kufanya kazi.',
      number,
    }).catch(() => {});
    return { started: true, trial_ends_at: trialEndsAt, account };
  }
  allowedNumbers(account, number = null) { return isSuperAdminAccount(account, number) ? 9999 : this.settings.free_numbers + (account?.extra_numbers || 0); }
  async sessionsOf(accountId) {
    return (await this.db.select('xbot_sessions', `?select=*&account_id=eq.${encodeURIComponent(accountId)}&order=created_at.asc`)) || [];
  }
  async paymentsOf(accountId) {
    return (await this.db.select('xbot_payments', `?select=*&account_id=eq.${encodeURIComponent(accountId)}&order=created_at.desc&limit=100`)) || [];
  }
  async paymentById(paymentId) {
    const rows = await this.db.select('xbot_payments', `?select=*&id=eq.${encodeURIComponent(paymentId)}`);
    return rows?.[0] || null;
  }
  async _getJsonBucket(key, fallback) {
    try {
      const rows = await this.db.select('xbot_settings', `?select=value&key=eq.${encodeURIComponent(key)}`);
      return rows?.[0]?.value ?? fallback;
    } catch {
      return fallback;
    }
  }
  async _setJsonBucket(key, value) {
    await this.db.upsert('xbot_settings', [{ key, value, updated_at: new Date().toISOString() }], 'key');
  }
  async notificationsOf(accountId) {
    const list = await this._getJsonBucket(`notif:${accountId}`, []);
    return Array.isArray(list) ? list : [];
  }
  async addNotification(accountId, { type, title, message, meta = null }) {
    if (!accountId) return null;
    const list = await this.notificationsOf(accountId);
    const entry = {
      id: id('ntf_'),
      type: type || 'info',
      title: String(title || ''),
      message: String(message || ''),
      meta,
      read: false,
      created_at: new Date().toISOString(),
    };
    const next = [entry, ...list].slice(0, 50);
    await this._setJsonBucket(`notif:${accountId}`, next);
    return entry;
  }
  async markNotificationsRead(accountId, notificationId = null) {
    const list = await this.notificationsOf(accountId);
    const next = list.map(item =>
      !notificationId || item.id === notificationId ? { ...item, read: true } : item,
    );
    await this._setJsonBucket(`notif:${accountId}`, next);
    return next;
  }
  async botEventsOf(accountId, sessionId = null) {
    const list = await this._getJsonBucket(`events:${accountId}`, []);
    const arr = Array.isArray(list) ? list : [];
    return sessionId ? arr.filter(e => e.session_id === sessionId) : arr;
  }
  async addBotEvent(accountId, { sessionId = null, type = 'info', title, message, number = null }) {
    if (!accountId) return null;
    const list = await this.botEventsOf(accountId);
    const entry = {
      id: id('evt_'),
      session_id: sessionId,
      type,
      title: String(title || ''),
      message: String(message || ''),
      number: number || null,
      created_at: new Date().toISOString(),
    };
    const next = [entry, ...list].slice(0, 80);
    await this._setJsonBucket(`events:${accountId}`, next);
    return entry;
  }
  async preferencesOf(accountId) {
    const defaults = {
      bot_events: true,
      payment_alerts: true,
      expiry_reminders: true,
      referral_alerts: true,
    };
    const saved = await this._getJsonBucket(`prefs:${accountId}`, {});
    return { ...defaults, ...(saved && typeof saved === 'object' ? saved : {}) };
  }
  async setPreferences(accountId, patch) {
    const current = await this.preferencesOf(accountId);
    const next = {
      bot_events: patch.bot_events !== undefined ? Boolean(patch.bot_events) : current.bot_events,
      payment_alerts: patch.payment_alerts !== undefined ? Boolean(patch.payment_alerts) : current.payment_alerts,
      expiry_reminders: patch.expiry_reminders !== undefined ? Boolean(patch.expiry_reminders) : current.expiry_reminders,
      referral_alerts: patch.referral_alerts !== undefined ? Boolean(patch.referral_alerts) : current.referral_alerts,
    };
    await this._setJsonBucket(`prefs:${accountId}`, next);
    return next;
  }
  publicSettings() {
    const copy = {};
    for (const [k, v] of Object.entries(this.settings)) {
      if (k === 'admin_key_hash' || k === 'empowered_numbers' || k.startsWith('notif:') || k.startsWith('events:') || k.startsWith('prefs:')) continue;
      copy[k] = v;
    }
    return copy;
  }
  async applyPayment(account, bundle, phone = null) {
    const base = Math.max(Date.now(), Date.parse(account.paid_until || 0) || 0);
    const paidUntil = new Date(base + Number(bundle.days || 0) * 864e5).toISOString();
    const extra = Math.max(account.extra_numbers || 0, Number(bundle.extra_numbers || 0));
    account.paid_until = paidUntil; account.extra_numbers = extra;
    const patch = { paid_until: paidUntil, extra_numbers: extra };
    if (phone) { account.paid_number = phone; patch.paid_number = phone; }
    await this.db.update('xbot_accounts', `?id=eq.${encodeURIComponent(account.id)}`, patch);
    await this.addNotification(account.id, {
      type: 'payment_paid',
      title: 'Malipo yamethibitishwa',
      message: `Kifurushi chako cha ${bundle.label || bundle.name || bundle.id} kimewashwa kikamilifu.`,
    }).catch(() => {});
    // Referral reward, once, when referee first pays (respects admin campaign settings & limits).
    if (this.settings.referral_enabled !== false) {
      const refs = await this.db.select('xbot_referrals', `?select=*&referee_id=eq.${encodeURIComponent(account.id)}&rewarded=eq.false`);
      if (refs?.[0] && refs[0].referrer_id !== account.id) {
        const referrer = await this.accountById(refs[0].referrer_id);
        if (referrer) {
          const maxRewards = Math.max(0, Number(this.settings.referral_max_rewards ?? 0));
          const alreadyRewardedRows = maxRewards > 0
            ? (await this.db.select('xbot_referrals', `?select=id&referrer_id=eq.${encodeURIComponent(referrer.id)}&rewarded=eq.true`).catch(() => [])) || []
            : [];
          if (maxRewards === 0 || alreadyRewardedRows.length < maxRewards) {
            const rewardDays = Math.max(0, Number(this.settings.referral_reward_days ?? 7));
            if (rewardDays > 0) {
              const rBase = Math.max(Date.now(), Date.parse(referrer.paid_until || 0) || 0, Date.parse(referrer.trial_ends_at || 0) || 0);
              await this.db.update('xbot_accounts', `?id=eq.${encodeURIComponent(referrer.id)}`,
                { paid_until: new Date(rBase + rewardDays * 864e5).toISOString() });
              await this.addNotification(referrer.id, {
                type: 'referral_reward',
                title: `Umezawadiwa siku ${rewardDays}`,
                message: `Rafiki uliyemwalika amelipia kifurushi. Siku ${rewardDays} za bure zimeongezwa kwenye akaunti yako.`,
              }).catch(() => {});
            }
            await this.db.update('xbot_referrals', `?id=eq.${encodeURIComponent(refs[0].id)}`, { rewarded: true });
          }
        }
      }
    }
    return paidUntil;
  }
}
