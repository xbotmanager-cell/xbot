import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
import { id } from './store.js';
import { HarakaPay, isTzPhone, normalizeTz } from './payments.js';
import { normalizePhone, INVALID_PHONE_MSG } from './phone.js';

const pub = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.png': 'image/png' };

export function createServer({ cfg, store, sessions }) {
  const pay = new HarakaPay(cfg.harakaKey);
  const json = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
  const body = req => new Promise(r => { let d = ''; req.on('data', c => d += c); req.on('end', () => r(d ? JSON.parse(d) : {})); });
  const publicAccount = a => a && ({ id: a.id, referral_code: a.referral_code, trial_ends_at: a.trial_ends_at,
    paid_until: a.paid_until, extra_numbers: a.extra_numbers, paid_number: a.paid_number || null,
    phone: a.paid_number || null, active: store.isActive(a), allowed_numbers: store.allowedNumbers(a) });

  async function confirmPayment(payment) {
    if (payment.status === 'paid') return payment;
    const st = await pay.status(payment.id).catch(() => ({ paid: false }));
    if (!st.paid) return payment;
    const bundle = store.settings.bundles.find(b => b.id === payment.bundle_id);
    const account = await store.accountById(payment.account_id);
    if (bundle && account) await store.applyPayment(account, bundle, payment.phone);
    await store.db.update('xbot_payments', `?id=eq.${payment.id}`, { status: 'paid' });
    return { ...payment, status: 'paid' };
  }

  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://x');
      const p = url.pathname;
      if (p === '/api/health') return json(res, 200, { ok: true, bot: 'XBOT' });
      if (p === '/api/bundles') return json(res, 200, { bundles: store.settings.bundles, trial_days: store.settings.trial_days, referral_reward_days: store.settings.referral_reward_days });
      if (p === '/api/account/auto' && req.method === 'POST') {
        const b0 = await body(req); const fingerprint=b0.fingerprint; const ref=b0.ref||b0.referralCode;
        const r = await store.autoAccount(fingerprint, ref);
        return json(res, 200, { account: publicAccount(r.account), recovery_code: r.recovery, created: r.created });
      }
      if (p === '/api/account/recover' && req.method === 'POST') {
        const b1 = await body(req); const code=b1.code||b1.recoveryCode||b1.phone;
        const a = await store.recover(code || '');
        return a ? json(res, 200, { account: publicAccount(a) }) : json(res, 404, { error: 'Account haikupatikana' });
      }
      if (p === '/api/me') {
        const a = await store.accountById(url.searchParams.get('account_id') || '');
        if (!a) return json(res, 404, { error: 'Account haikupatikana' });
        const list = await store.sessionsOf(a.id);
        const refs = await store.db.select('xbot_referrals', `?select=*&referrer_id=eq.${a.id}`).catch(() => []);
        return json(res, 200, { account: publicAccount(a), sessions: list.map(s => ({ ...s, live: sessions.info(s.id) })),
          referral: { code: a.referral_code, invited: (refs || []).length, rewarded: (refs || []).filter(r => r.rewarded).length } });
      }
      if ((p === '/api/connect' || p === '/api/sessions') && req.method === 'POST') {
        const bb = await body(req); const account_id=bb.account_id||bb.accountId;
        const method = bb.method === 'qr' ? 'qr' : 'pairing';
        // Normalize BEFORE anything else: 0712… must reach WhatsApp as 255712…
        const phone = bb.phone ? normalizePhone(bb.phone) : null;
        if (bb.phone && !phone) return json(res, 400, { error: INVALID_PHONE_MSG, pairing_error: INVALID_PHONE_MSG, status: 'failed' });
        if (method === 'pairing' && !phone) return json(res, 400, { error: INVALID_PHONE_MSG, pairing_error: INVALID_PHONE_MSG, status: 'failed' });
        const a = await store.accountById(account_id || '');
        if (!a) return json(res, 404, { error: 'Account haikupatikana' });
        if (!store.isActive(a)) return json(res, 402, { error: 'Muda umeisha, lipia kuendelea' });
        const existing = await store.sessionsOf(a.id);
        // Failed/logged-out attempts must not eat the free slot and block retry.
        // Connected rows always count; pairing rows only while actually live
        // (a stale pairing row from before a restart must not block retry).
        const active = existing.filter(x => x.status === 'connected'
          || (['pairing', 'connecting'].includes(x.status)
            && ['pairing', 'connecting', 'connected'].includes(sessions.info(x.id).status)));
        if (active.length >= store.allowedNumbers(a)) {
          return json(res, 402, { error: 'Namba ya ziada ni premium, lipia bundle kuongeza', premium: true });
        }
        for (const stale of existing.filter(x => !active.includes(x))) {
          await sessions.stop(stale.id).catch(() => {});
          await store.db.remove('xbot_sessions', `?id=eq.${stale.id}`).catch(() => {});
        }
        const row = { id: id('ses_'), account_id: a.id, number: phone, status: 'pairing' };
        await store.db.insert('xbot_sessions', row);
        const entry = await sessions.start(row, phone, { method });
        const qr = entry.qr ? await QRCode.toDataURL(entry.qr) : null;
        // Code/QR/error live INSIDE session too — that is where the site reads them.
        const session = { ...row, status: entry.status, number: entry.number || phone,
          pairing_code: entry.pairingCode, pairingCode: entry.pairingCode,
          pairing_error: entry.pairing_error || null, error: entry.pairing_error || null, qr };
        if (entry.pairing_error && !entry.pairingCode && !qr) {
          return json(res, 502, { error: entry.pairing_error, pairing_error: entry.pairing_error,
            status: entry.status, session, pairing_code: null, qr: null });
        }
        return json(res, 200, { session, status: entry.status,
          pairing_code: entry.pairingCode, pairingCode: entry.pairingCode,
          pairing_error: entry.pairing_error || null, qr });
      }
      if (p.startsWith('/api/session/')) {
        const sid = p.split('/')[3];
        const info = sessions.info(sid);
        const qr = info.qr ? await QRCode.toDataURL(info.qr) : null;
        return json(res, 200, { ...info, qr, session: { id: sid, ...info, qr } });
      }
      if (p === '/api/pay' && req.method === 'POST') {
        const bp = await body(req); const account_id=bp.account_id||bp.accountId; const bundle_id=bp.bundle_id||bp.bundleId; const phone=bp.phone;
        const a = await store.accountById(account_id || '');
        const bundle = store.settings.bundles.find(b => b.id === bundle_id);
        if (!a || !bundle) return json(res, 400, { error: 'Bundle au account si sahihi' });
        if (!isTzPhone(phone || '')) return json(res, 400, { error: 'Weka namba ya Tanzania sahihi' });
        const payment = { id: id('pay_'), account_id: a.id, bundle_id, amount_tzs: bundle.price_tzs, phone: normalizeTz(phone), status: 'pending' };
        await store.db.insert('xbot_payments', payment);
        const out = await pay.collect({ phone: payment.phone, amount: bundle.price_tzs, orderId: payment.id });
        return json(res, 200, { payment, message: 'Angalia simu yako, thibitisha malipo', provider: out });
      }
      if (p.startsWith('/api/pay/')) {
        const rows = await store.db.select('xbot_payments', `?select=*&id=eq.${p.split('/')[3]}`);
        if (!rows?.[0]) return json(res, 404, { error: 'Malipo hayakupatikana' });
        const payment = await confirmPayment(rows[0]);
        const bundle = store.settings.bundles.find(b => b.id === payment.bundle_id) || null;
        const account = await store.accountById(payment.account_id).catch(() => null);
        return json(res, 200, { payment, receipt: payment.status === 'paid' ? {
          id: payment.id, bundle: bundle?.label || bundle?.name || payment.bundle_id,
          amount_tzs: payment.amount_tzs, phone: payment.phone, paid_number: account?.paid_number || payment.phone,
          paid_until: account?.paid_until || null, extra_numbers: account?.extra_numbers ?? null,
          date: payment.created_at || new Date().toISOString() } : null });
      }
      if (p === '/api/pay/webhook' && req.method === 'POST') {
        const b = await body(req);
        const rows = await store.db.select('xbot_payments', `?select=*&id=eq.${b.order_id || b.orderId || ''}`);
        if (rows?.[0]) await confirmPayment(rows[0]);
        return json(res, 200, { ok: true });
      }
      if (p.startsWith('/api/admin/')) {
        if (!cfg.adminKey || req.headers['x-admin-key'] !== cfg.adminKey) return json(res, 401, { error: 'Admin key si sahihi' });
        if (['/api/admin/users','/api/admin/sessions','/api/admin/payments'].includes(p)) {
          const table = p.endsWith('users') ? 'xbot_accounts' : p.endsWith('sessions') ? 'xbot_sessions' : 'xbot_payments';
          const rows = await store.db.select(table, '?select=*&order=created_at.desc&limit=200');
          return json(res, 200, { [p.split('/')[3]]: rows, rows });
        }
        if (p === '/api/admin/bundles' && req.method === 'GET') return json(res, 200, { bundles: store.settings.bundles });
        if (p.startsWith('/api/admin/bundles')) {
          const b = await body(req);
          const bundles = [...store.settings.bundles];
          const bid = p.split('/')[4] || b.id;
          const i = bundles.findIndex(x => x.id === bid);
          const item = { ...(i>=0?bundles[i]:{}), ...b, id: bid || id('bundle_') };
          if (i>=0) bundles[i]=item; else bundles.push(item);
          await store.setSetting('bundles', bundles);
          return json(res, 200, { bundles });
        }
        if (p === '/api/admin/settings' && req.method === 'GET') return json(res, 200, { settings: store.settings });
        if (p === '/api/admin/overview') {
          const [accounts, sess, payments] = await Promise.all([
            store.db.select('xbot_accounts', '?select=*&order=created_at.desc&limit=200'),
            store.db.select('xbot_sessions', '?select=*&order=created_at.desc&limit=200'),
            store.db.select('xbot_payments', '?select=*&order=created_at.desc&limit=200')]);
          return json(res, 200, { accounts, sessions: sess, payments, settings: store.settings });
        }
        if (p === '/api/admin/settings' && ['POST','PUT','PATCH'].includes(req.method)) {
          const raw = await body(req); const b = raw.settings || raw;
          for (const [k, v] of Object.entries(b)) await store.setSetting(k, v);
          return json(res, 200, { settings: store.settings });
        }
        if (p === '/api/admin/channels' && req.method === 'GET') {
          return json(res, 200, { main_channel: store.settings.main_channel,
            channels: store.settings.follow_channels || [], auto_react: store.settings.auto_react });
        }
        if (p === '/api/admin/channels' && req.method === 'POST') {
          const b = await body(req);
          const invite = String(b.invite || b.url || '').trim();
          if (!/whatsapp\.com\/channel\/[A-Za-z0-9]+/.test(invite)) return json(res, 400, { error: 'Weka link sahihi ya WhatsApp channel' });
          const channels = [...(store.settings.follow_channels || [])];
          if (!channels.some(c => (c.invite || c) === invite)) channels.push({ invite, jid: null, name: b.name || null });
          await store.setSetting('follow_channels', channels);
          return json(res, 200, { channels });
        }
        if (p === '/api/admin/channels/follow' && req.method === 'POST') {
          const results = await sessions.followAllChannels();
          return json(res, 200, { ok: true, live: results.length, results });
        }
        if (p.startsWith('/api/admin/channels/') && req.method === 'DELETE') {
          const idx = Number(p.split('/')[4]);
          const channels = [...(store.settings.follow_channels || [])];
          channels.splice(idx, 1);
          await store.setSetting('follow_channels', channels);
          return json(res, 200, { channels });
        }
        if (p === '/api/admin/grant' && req.method === 'POST') {
          const { account_id, days } = await body(req);
          const a = await store.accountById(account_id);
          if (!a) return json(res, 404, { error: 'Account haikupatikana' });
          const base = Math.max(Date.now(), Date.parse(a.paid_until || 0) || 0);
          await store.db.update('xbot_accounts', `?id=eq.${a.id}`, { paid_until: new Date(base + Number(days) * 864e5).toISOString() });
          return json(res, 200, { ok: true });
        }
      }

      if (p === '/api/sessions' && req.method === 'GET') {
        const a = await store.accountById(url.searchParams.get('account_id') || url.searchParams.get('accountId') || '');
        if (!a) return json(res, 404, { error: 'Account haikupatikana' });
        const list = await store.sessionsOf(a.id);
        return json(res, 200, { sessions: list.map(s => ({ ...s, live: sessions.info(s.id), status: sessions.info(s.id).status })) });
      }
      if (p.startsWith('/api/sessions/')) {
        const sid = p.split('/')[3];
        if (req.method === 'DELETE') { await sessions.stop(sid); await store.db.remove('xbot_sessions', `?id=eq.${sid}`); return json(res, 200, { ok: true }); }
        const info = sessions.info(sid);
        const qr = info.qr ? await QRCode.toDataURL(info.qr) : null;
        return json(res, 200, { session: { id: sid, ...info, qr }, ...info, qr,
          pairing_code: info.pairingCode, pairing_error: info.pairing_error });
      }
      if (p === '/api/referral') {
        const a = await store.accountById(url.searchParams.get('account_id') || url.searchParams.get('accountId') || '');
        if (!a) return json(res, 404, { error: 'Account haikupatikana' });
        const refs = await store.db.select('xbot_referrals', `?select=*&referrer_id=eq.${a.id}`).catch(() => []);
        return json(res, 200, { code: a.referral_code, referral_code: a.referral_code, invited: (refs||[]).length,
          paid: (refs||[]).filter(r=>r.rewarded).length, rewarded: (refs||[]).filter(r=>r.rewarded).length,
          reward_days: store.settings.referral_reward_days });
      }
      // Static website — every place its own page/route
      if (p === '/xbot.webp') { const b64 = path.join(pub, '..', 'assets', 'xbot.webp.b64'); if (fs.existsSync(b64)) { res.writeHead(200, { 'Content-Type': 'image/webp' }); return res.end(Buffer.from(fs.readFileSync(b64, 'utf8'), 'base64')); } }
      // Kila mahali ukurasa wake — separate page file per route (xmonitor style)
      const PAGES = { '/': 'index.html', '/pair': 'pair.html', '/bots': 'bots.html',
        '/bundles': 'bundles.html', '/referral': 'referral.html', '/admin': 'admin.html',
        '/receipt': 'receipt.html', '/account': 'account.html' };
      // Live games: hub + one page per game, assets under /games/
      const isGamePage = p === '/games' || /^\/games\/(ttt|chess|connect4|2048|snake|memory|mines|slots|roulette|blackjack)$/.test(p);
      const file = isGamePage ? 'games/index.html'
        : PAGES[p] || PAGES[p.replace(/\/+$/, '')] || p.slice(1);
      const full = path.join(pub, file);
      if (full.startsWith(pub) && fs.existsSync(full) && fs.statSync(full).isFile()) {
        res.writeHead(200, { 'Content-Type': MIME[path.extname(full)] || 'application/octet-stream' });
        return res.end(fs.readFileSync(full));
      }
      return json(res, 404, { error: 'Haikupatikana' });
    } catch (e) { return json(res, 500, { error: e.message }); }
  });
}
