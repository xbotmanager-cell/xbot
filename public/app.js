'use strict';
/* XBOT — xbot.lupinverse.site · kila ukurasa faili lake (index/pair/bots/bundles/referral/account/admin/receipt.html), app.js hii ni shared
   Hakuna login: akaunti inatengenezwa kiotomatiki kwa device fingerprint.
   API (JSON):
     POST /api/account/auto      { fingerprint, accountId?, referralCode? }
     POST /api/account/recover   { recoveryCode } au { phone }
     POST /api/sessions          { accountId, phone, method: 'pairing'|'qr' }
     GET  /api/sessions?accountId=…        GET /api/sessions/:id?accountId=…
     DELETE /api/sessions/:id?accountId=…
     GET  /api/bundles
     POST /api/pay               { accountId, bundleId, phone }   (HarakaPay)
     GET  /api/referral?accountId=…
     /api/admin/users|sessions|payments|bundles|settings  (header x-admin-key)
*/

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

const state = {
  account: null,          // { id, recoveryCode, phone, referralCode, trialEndsAt, expiresAt, … }
  bundles: [],
  selectedBundleId: '',
  method: 'pairing',
  pairing: null,          // session inayosubiri kuunganishwa
  pollTimer: null,
  countdownTimer: null,
  adminTab: 'users',
  adminRows: [],
  settings: {},
};

/* ---------- Msaada mdogo ---------- */
const pick = (obj, keys, fallback = '') => {
  if (!obj || typeof obj !== 'object') return fallback;
  for (const k of keys) if (obj[k] !== undefined && obj[k] !== null && obj[k] !== '') return obj[k];
  return fallback;
};
const asArray = (data, keys = []) => {
  if (Array.isArray(data)) return data;
  for (const k of [...keys, 'data', 'items', 'results']) if (Array.isArray(data?.[k])) return data[k];
  return [];
};
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function toast(msg) {
  const el = $('#toast');
  if (!el) return;
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { el.hidden = true; }, 3400);
}
function setMsg(sel, msg, ok = true) {
  const el = typeof sel === 'string' ? $(sel) : sel;
  if (!el) return;
  el.textContent = msg || '';
  el.className = 'form-msg' + (msg ? (ok ? ' ok' : ' err') : '');
}
function showAlert(msg) {
  const el = $('#globalAlert');
  if (!el) return;
  el.textContent = msg || '';
  el.hidden = !msg;
}
async function copyText(text, doneMsg) {
  if (!text || text === '—') return toast('Hakuna cha kunakili bado.');
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text; document.body.appendChild(ta); ta.select();
    document.execCommand('copy'); ta.remove();
  }
  toast(doneMsg || 'Imenakiliwa.');
}

/* Kuunganisha: nchi yoyote na country code (+254…, +256…, +1…).
   Tanzania local 07XX… / 06XX… / 7XX… -> 255… pia inakubalika.
   Malipo (HarakaPay) ni Tanzania tu — isTzPhone inatumika hapo tu. */
function normalizePhone(raw) {
  let d = String(raw || '').replace(/\D/g, '');
  if (!d) return '';
  if (d.startsWith('00')) d = d.slice(2);
  if (/^0[67]\d{8}$/.test(d)) return '255' + d.slice(1);
  if (/^[67]\d{8}$/.test(d)) return '255' + d;
  if (d.startsWith('255')) return /^255[67]\d{8}$/.test(d) ? d : '';
  if (d.startsWith('0')) return '';
  const trunk = { '254':[9],'256':[9],'250':[9],'234':[10],'233':[9],'27':[9],
    '44':[10],'91':[10],'92':[10],'880':[10],'63':[10],'62':[9,10,11,12],
    '61':[9],'49':[10,11],'33':[9] };
  for (const [cc, lens] of Object.entries(trunk)) {
    if (d.startsWith(cc + '0') && lens.includes(d.length - cc.length - 1)) {
      d = cc + d.slice(cc.length + 1); break;
    }
  }
  for (const [cc, lens] of Object.entries(trunk)) {
    if (d.startsWith(cc)) return lens.includes(d.length - cc.length) ? d : '';
  }
  return /^[1-9]\d{6,14}$/.test(d) ? d : '';
}
const isValidPhone = (p) => Boolean(p);
const isTzPhone = (p) => /^255[67]\d{8}$/.test(p || '');
const prettyPhone = (p) => {
  const n = normalizePhone(p);
  if (!n) return p || '—';
  return isTzPhone(n) ? `+255 ${n.slice(3, 6)} ${n.slice(6, 9)} ${n.slice(9)}` : `+${n}`;
};
const fmtDate = (v) => {
  if (!v) return '—';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? String(v)
    : d.toLocaleString('sw-TZ', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};
const fmtMoney = (v, currency = 'TZS') =>
  `${currency} ${Number(v || 0).toLocaleString('en-US')}`;

/* ---------- API ---------- */
async function api(path, { method = 'GET', body, admin = false } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (admin) {
    const key = sessionStorage.getItem('xbot_admin_key') || '';
    headers['x-admin-key'] = key;
    headers.Authorization = `Bearer ${key}`;
  }
  let res;
  try {
    res = await fetch(path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  } catch {
    throw new Error('Hakuna mtandao au seva haipatikani. Angalia internet yako kisha jaribu tena.');
  }
  const text = await res.text();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch { data = { message: text }; }
  if (!res.ok) {
    throw new Error(pick(data, ['message', 'error', 'detail']) ||
      (res.status === 401 || res.status === 403
        ? 'Huna ruhusa ya kufanya hivi. Angalia taarifa ulizoweka.'
        : `Imeshindikana (HTTP ${res.status}). Jaribu tena baada ya muda mfupi.`));
  }
  return data;
}
const accountQuery = () => `accountId=${encodeURIComponent(state.account?.id || '')}`;

/* ---------- Device fingerprint ---------- */
async function fingerprint() {
  const parts = [
    navigator.userAgent, navigator.language, navigator.platform || '',
    screen.width, screen.height, screen.colorDepth,
    Intl.DateTimeFormat().resolvedOptions().timeZone,
    navigator.hardwareConcurrency || '', navigator.deviceMemory || '',
  ];
  try {
    const c = document.createElement('canvas');
    const ctx = c.getContext('2d');
    ctx.textBaseline = 'top'; ctx.font = '14px Arial';
    ctx.fillText('XBOT fingerprint', 2, 2);
    parts.push(c.toDataURL());
  } catch { /* canvas imezuiwa — endelea bila hiyo */ }
  const raw = parts.join('|');
  try {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    let h = 0;
    for (let i = 0; i < raw.length; i++) h = ((h << 5) - h + raw.charCodeAt(i)) | 0;
    return `fp-${Math.abs(h)}-${raw.length}`;
  }
}

/* ---------- Akaunti ---------- */
function normalizeAccount(data) {
  const a = data?.account || data?.user || data || {};
  return {
    ...a,
    id: pick(a, ['id', 'accountId', 'account_id', '_id']),
    recoveryCode: pick(a, ['recoveryCode', 'recovery_code', 'recovery']),
    phone: pick(a, ['paid_number', 'paidNumber', 'phone', 'pairedNumber', 'paired_number', 'whatsappNumber', 'number']),
    paidNumber: pick(a, ['paid_number', 'paidNumber']),
    referralCode: pick(a, ['referralCode', 'referral_code', 'refCode', 'ref']),
    trialEndsAt: pick(a, ['trialEndsAt', 'trial_ends_at', 'trialEnd', 'trial_expires_at']),
    expiresAt: pick(a, ['expiresAt', 'expires_at', 'subscriptionEndsAt', 'paidUntil', 'activeUntil']),
    plan: pick(a, ['plan', 'bundleName', 'package', 'status']),
    createdAt: pick(a, ['createdAt', 'created_at']),
  };
}
function saveAccount() {
  if (state.account?.id) localStorage.setItem('xbot_account', JSON.stringify(state.account));
}
function storedAccount() {
  try { return JSON.parse(localStorage.getItem('xbot_account') || 'null'); } catch { return null; }
}

async function loadAccount() {
  const ref = new URLSearchParams(location.search).get('ref') || '';
  const saved = storedAccount();
  const data = await api('/api/account/auto', {
    method: 'POST',
    body: {
      fingerprint: await fingerprint(),
      ...(saved?.id ? { accountId: saved.id } : {}),
      ...(ref ? { referralCode: ref, ref } : {}),
    },
  });
  state.account = normalizeAccount(data);
  if (!state.account.id) throw new Error('Seva haijarudisha akaunti. Jaribu ku-refresh ukurasa.');
  // Recovery code isiporudi safari hii, tumia ile tuliyohifadhi.
  if (!state.account.recoveryCode && saved?.id === state.account.id) {
    state.account.recoveryCode = saved.recoveryCode || '';
  }
  saveAccount();
  renderAccount();
  rememberPaidNumber();
  return data;
}

const setText = (sel, txt) => { const el = $(sel); if (el) el.textContent = txt; };
function renderAccount() {
  const a = state.account || {};
  setText('#accountId', a.id || '—');
  setText('#recoveryCode', a.recoveryCode || 'Haionekani — rudisha akaunti au wasiliana na msaada');
  setText('#accountPhone', a.phone ? prettyPhone(a.phone) : 'Bado haijaunganishwa');
  const pill = $('#accountPill');
  if (pill) {
    pill.textContent = a.id ? 'Akaunti iko tayari' : 'Inaandaa akaunti…';
    pill.classList.toggle('pill-muted', !a.id);
  }
  const st = $('#accountState');
  if (st) {
    st.textContent = a.phone ? 'Imeunganishwa' : 'Haijaunganishwa bado';
    st.className = 'pill' + (a.phone ? '' : ' pill-off');
  }
  renderTrial();
  renderReferral();
}

/* ---------- Trial / kifurushi countdown ---------- */
function trialEnd() {
  const a = state.account || {};
  const end = a.expiresAt || a.trialEndsAt;
  const t = end ? new Date(end).getTime() : NaN;
  return Number.isNaN(t) ? null : { end: t, paid: Boolean(a.expiresAt) };
}
function renderTrial() {
  if (!$('#trialStatus')) return; // trial box iko home (index.html) tu
  clearInterval(state.countdownTimer);
  const tick = () => {
    const info = trialEnd();
    const statusEl = $('#trialStatus'), cdEl = $('#trialCountdown'), bar = $('#trialBar');
    if (!info) {
      statusEl.textContent = state.account ? 'Hali haijulikani bado' : 'Inapakia…';
      cdEl.textContent = state.account ? 'Unganisha namba kuanza trial yako.' : 'Subiri kidogo';
      bar.style.width = '0%';
      return;
    }
    const left = info.end - Date.now();
    if (left <= 0) {
      statusEl.textContent = info.paid ? 'Kifurushi kimeisha' : 'Trial imeisha';
      cdEl.textContent = 'Lipa kifurushi hapa chini kuendelea kutumia XBOT.';
      bar.style.width = '0%';
      clearInterval(state.countdownTimer);
      return;
    }
    const s = Math.floor(left / 1000);
    const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600),
          m = Math.floor((s % 3600) / 60), sec = s % 60;
    statusEl.textContent = info.paid ? 'Kifurushi kiko hai' : 'Trial iko hai';
    cdEl.textContent = `Imebaki: ${d ? `${d} siku ` : ''}${h} saa ${m} dakika ${sec} sekunde · inaisha ${fmtDate(info.end)}`;
    const start = state.account?.createdAt ? new Date(state.account.createdAt).getTime() : info.end - 86400000;
    const total = Math.max(info.end - start, 1);
    bar.style.width = `${Math.min(100, Math.max(2, (left / total) * 100))}%`;
  };
  tick();
  state.countdownTimer = setInterval(tick, 1000);
}

/* ---------- Kuunganisha namba ---------- */
function setMethod(method) {
  state.method = method;
  $$('.seg').forEach((b) => {
    const active = b.dataset.method === method;
    b.classList.toggle('is-active', active);
    b.setAttribute('aria-pressed', String(active));
  });
  const cBtn = $('#connectBtn');
  if (cBtn) cBtn.textContent = method === 'qr' ? 'Tengeneza QR code' : 'Tengeneza code ya kuunganisha';
  const step3 = $('#stepThree');
  if (step3) step3.innerHTML = method === 'qr'
    ? 'Elekeza kamera ya WhatsApp kwenye <strong>QR code</strong> hapo juu.'
    : 'Chagua <strong>Unganisha kwa namba ya simu</strong>, kisha weka pairing code hapo juu.';
}

async function connectNumber(e) {
  e.preventDefault();
  const phone = normalizePhone($('#connectPhone').value);
  if (!isValidPhone(phone)) return setMsg('#connectMsg', 'Weka namba sahihi na country code, mfano +254 712 345 678 au Tanzania 0712 345 678.', false);
  if (!state.account?.id) return setMsg('#connectMsg', 'Akaunti bado inaandaliwa — subiri sekunde chache.', false);

  const btn = $('#connectBtn');
  btn.disabled = true;
  setMsg('#connectMsg', 'Inatengeneza code…');
  try {
    const data = await api('/api/sessions', {
      method: 'POST',
      body: { accountId: state.account.id, phone, method: state.method },
    });
    showPairing(data, phone);
    setMsg('#connectMsg', 'Code iko tayari — fuata hatua hapa chini.');
  } catch (err) {
    setMsg('#connectMsg', err.message, false);
  } finally {
    btn.disabled = false;
  }
}

function showPairing(data, phone) {
  const s = data?.session || data || {};
  const code = pick(s, ['pairingCode', 'pairing_code', 'code', 'pairCode']);
  const qr = pick(s, ['qr', 'qrCode', 'qr_code', 'qrImage', 'qrDataUrl']);
  state.pairing = {
    id: pick(s, ['id', 'sessionId', 'session_id', '_id']),
    phone: pick(s, ['phone', 'number'], phone),
    status: pick(s, ['status', 'state'], 'pending'),
  };
  $('#pairResult').hidden = false;
  $('#pairCodeBox').hidden = !(code || state.method === 'pairing');
  $('#qrBox').hidden = !qr;
  if (code) $('#pairCode').textContent = String(code).replace(/(.{4})(?=.)/g, '$1-');
  if (qr) $('#qrImage').src = String(qr).startsWith('data:') || String(qr).startsWith('http')
    ? qr : `data:image/png;base64,${qr}`;
  if (!code && !qr) {
    setMsg('#pairStatus', 'Seva haijarudisha code. Jaribu tena, au badilisha njia ya kuunganisha.', false);
    return;
  }
  $('#connectState').textContent = 'Inasubiri kuunganishwa';
  $('#connectState').className = 'pill';
  setMsg('#pairStatus', `Inasubiri uunganishe ${prettyPhone(state.pairing.phone)} kwenye WhatsApp…`);
  $('#pairResult').scrollIntoView({ behavior: 'smooth', block: 'center' });
  pollPairing();
}

function pollPairing() {
  clearInterval(state.pollTimer);
  if (!state.pairing?.id) return;
  let tries = 0;
  state.pollTimer = setInterval(async () => {
    if (++tries > 60) { // ~dakika 3
      clearInterval(state.pollTimer);
      setMsg('#pairStatus', 'Muda umeisha. Tengeneza code mpya kisha jaribu tena.', false);
      $('#connectState').textContent = 'Muda umeisha';
      $('#connectState').className = 'pill pill-off';
      return;
    }
    try {
      const data = await api(`/api/sessions/${encodeURIComponent(state.pairing.id)}?${accountQuery()}`);
      const s = data?.session || data || {};
      const status = String(pick(s, ['status', 'state'], '')).toLowerCase();
      const qr = pick(s, ['qr', 'qrCode', 'qr_code', 'qrImage', 'qrDataUrl']);
      if (qr && state.method === 'qr') {
        $('#qrBox').hidden = false;
        $('#qrImage').src = String(qr).startsWith('data:') || String(qr).startsWith('http')
          ? qr : `data:image/png;base64,${qr}`;
      }
      if (['connected', 'open', 'active', 'paired', 'online', 'ready'].includes(status)) {
        clearInterval(state.pollTimer);
        setMsg('#pairStatus', 'Hongera! Namba yako imeunganishwa na XBOT inafanya kazi.');
        $('#connectState').textContent = 'Imeunganishwa';
        toast('XBOT imeunganishwa.');
        state.account.phone = state.pairing.phone;
        saveAccount(); renderAccount(); loadBots();
      } else if (['failed', 'error', 'closed', 'disconnected', 'expired'].includes(status)) {
        clearInterval(state.pollTimer);
        setMsg('#pairStatus', 'Kuunganisha kumeshindikana. Tengeneza code mpya kisha jaribu tena.', false);
        $('#connectState').textContent = 'Imeshindikana';
        $('#connectState').className = 'pill pill-off';
      }
    } catch { /* mtandao umeyumba — endelea kusubiri */ }
  }, 3000);
}

/* ---------- Bot / sessions zangu ---------- */
const statusLabel = (raw) => {
  const s = String(raw || '').toLowerCase();
  if (['connected', 'open', 'active', 'paired', 'online', 'ready'].includes(s)) return ['Inafanya kazi', ''];
  if (['pending', 'connecting', 'pairing', 'waiting'].includes(s)) return ['Inaunganishwa…', 'pill-muted'];
  if (['expired'].includes(s)) return ['Muda umeisha', 'pill-off'];
  return ['Haiko hewani', 'pill-off'];
};

async function loadBots() {
  const box = $('#botsList');
  if (!box || !state.account?.id) return; // bots.html tu
  try {
    const data = await api(`/api/sessions?${accountQuery()}`);
    const bots = asArray(data, ['sessions', 'bots']);
    if (!bots.length) {
      box.innerHTML = `<article class="card empty"><div>
        <h3>Bado huna bot</h3>
        <p class="muted">Unganisha namba yako hapo juu — bot yako itaonekana hapa.</p>
        <a class="btn btn-dark" href="/pair">Unganisha namba</a></div></article>`;
      return;
    }
    box.innerHTML = bots.map((b) => {
      const id = pick(b, ['id', 'sessionId', 'session_id', '_id']);
      const phone = pick(b, ['phone', 'number', 'pairedNumber']);
      const [label, cls] = statusLabel(pick(b, ['status', 'state']));
      const expiry = pick(b, ['expiresAt', 'expires_at', 'trialEndsAt', 'trial_ends_at']);
      return `<article class="card bot-card">
        <div class="card-top"><h3>${esc(phone ? prettyPhone(phone) : 'Bot')}</h3>
          <span class="pill ${cls}">${esc(label)}</span></div>
        <div class="meta">
          <span>Session: <b class="mono">${esc(id || '—')}</b></span>
          <span>Ilianzishwa: <b>${esc(fmtDate(pick(b, ['createdAt', 'created_at', 'connectedAt'])))}</b></span>
          ${expiry ? `<span>Inaisha: <b>${esc(fmtDate(expiry))}</b></span>` : ''}
        </div>
        <button class="btn btn-ghost btn-small" type="button" data-disconnect="${esc(id)}">Tenganisha bot hii</button>
      </article>`;
    }).join('');
    $$('[data-disconnect]', box).forEach((btn) => btn.addEventListener('click', () => disconnectBot(btn)));
  } catch (err) {
    box.innerHTML = `<article class="card empty"><div>
      <h3>Imeshindikana kupakia bot zako</h3><p class="muted">${esc(err.message)}</p>
      <button class="btn btn-dark" type="button" onclick="document.querySelector('#refreshBots').click()">Jaribu tena</button>
      </div></article>`;
  }
}

async function disconnectBot(btn) {
  const id = btn.dataset.disconnect;
  if (!id || !confirm('Una uhakika unataka kuitenganisha bot hii?')) return;
  btn.disabled = true; btn.textContent = 'Inatenganisha…';
  try {
    await api(`/api/sessions/${encodeURIComponent(id)}?${accountQuery()}`, { method: 'DELETE' });
    toast('Bot imetenganishwa.');
    loadBots();
  } catch (err) {
    toast(err.message);
    btn.disabled = false; btn.textContent = 'Tenganisha bot hii';
  }
}

/* ---------- Vifurushi ---------- */
const periodLabel = (b) => {
  const p = String(pick(b, ['period', 'type', 'duration'], '')).toLowerCase();
  const days = Number(pick(b, ['days', 'durationDays', 'duration_days'], 0));
  if (p.includes('day') || days === 1) return 'Siku 1';
  if (p.includes('week') || days === 7) return 'Wiki 1 · siku 7';
  if (p.includes('month') || days >= 28) return `Mwezi 1${days ? ` · siku ${days}` : ''}`;
  return days ? `Siku ${days}` : (pick(b, ['period', 'type']) || 'Kifurushi');
};

async function loadBundles() {
  const box = $('#bundlesList');
  if (!box) return; // bundles.html tu
  try {
    const data = await api('/api/bundles');
    state.bundles = asArray(data, ['bundles', 'packages'])
      .filter((b) => pick(b, ['active', 'isActive', 'enabled'], true) !== false);
    if (!state.bundles.length) {
      box.innerHTML = '<article class="card empty"><p class="muted">Hakuna vifurushi kwa sasa. Rudi baadaye kidogo.</p></article>';
      return;
    }
    box.innerHTML = state.bundles.map((b) => {
      const id = pick(b, ['id', 'bundleId', '_id', 'slug']);
      const price = pick(b, ['price', 'amount', 'priceTzs', 'price_tzs'], 0);
      return `<button type="button" class="card bundle-card" data-bundle="${esc(id)}" aria-pressed="false">
        <span class="card-top"><h3>${esc(pick(b, ['name', 'title'], 'Kifurushi'))}</h3>
          <span class="pill pill-muted">${esc(periodLabel(b))}</span></span>
        <span class="price">${esc(fmtMoney(price, pick(b, ['currency'], 'TZS')))}</span>
        <span class="muted">${esc(pick(b, ['description', 'desc'], 'Bot yako iendelee kufanya kazi bila kusimama.'))}</span>
        <span class="meta"><b>Chagua kifurushi hiki →</b></span>
      </button>`;
    }).join('');
    if ($('#payBundle')) $('#payBundle').innerHTML = '<option value="">Chagua kifurushi…</option>' + state.bundles.map((b) =>
      `<option value="${esc(pick(b, ['id', 'bundleId', '_id', 'slug']))}">` +
      `${esc(pick(b, ['name', 'title'], 'Kifurushi'))} — ${esc(fmtMoney(pick(b, ['price', 'amount'], 0)))}</option>`).join('');
    $$('[data-bundle]', box).forEach((card) =>
      card.addEventListener('click', () => selectBundle(card.dataset.bundle, true)));
    if (state.selectedBundleId) selectBundle(state.selectedBundleId, false);
  } catch (err) {
    box.innerHTML = `<article class="card empty"><div>
      <h3>Imeshindikana kupakia vifurushi</h3><p class="muted">${esc(err.message)}</p>
      <button class="btn btn-dark" type="button" onclick="document.querySelector('#refreshBundles').click()">Jaribu tena</button>
      </div></article>`;
  }
}

function selectBundle(id, scroll) {
  state.selectedBundleId = id;
  $$('[data-bundle]').forEach((card) => {
    const active = card.dataset.bundle === String(id);
    card.classList.toggle('is-selected', active);
    card.setAttribute('aria-pressed', String(active));
  });
  if ($('#payBundle')) $('#payBundle').value = id;
  const b = state.bundles.find((x) => String(pick(x, ['id', 'bundleId', '_id', 'slug'])) === String(id));
  const selBox = $('#selectedBundle');
  if (selBox) selBox.textContent = b
    ? `Umechagua: ${pick(b, ['name', 'title'], 'Kifurushi')} (${periodLabel(b)}) — ${fmtMoney(pick(b, ['price', 'amount'], 0))}`
    : 'Hujachagua kifurushi bado — chagua hapo juu.';
  if (scroll && b) $('#payForm')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

/* ---------- Malipo (HarakaPay) ---------- */
async function pay(e) {
  e.preventDefault();
  const bundleId = $('#payBundle').value || state.selectedBundleId;
  const phone = normalizePhone($('#payPhone').value);
  if (!bundleId) return setMsg('#payMsg', 'Chagua kifurushi kwanza hapo juu.', false);
  if (!isTzPhone(phone)) return setMsg('#payMsg', 'Weka namba sahihi ya malipo ya Tanzania, mfano 0712 345 678.', false);
  if (!state.account?.id) return setMsg('#payMsg', 'Akaunti bado inaandaliwa — subiri sekunde chache.', false);

  const btn = $('#payBtn');
  btn.disabled = true; btn.textContent = 'Inatuma ombi la malipo…';
  setMsg('#payMsg', 'Subiri — tunawasiliana na HarakaPay…');
  try {
    const data = await api('/api/pay', {
      method: 'POST',
      body: { accountId: state.account.id, bundleId, phone },
    });
    const msg = pick(data, ['message', 'instructions', 'detail']) ||
      'Ombi limetumwa. Angalia simu yako, thibitisha malipo kwa PIN, kisha kifurushi chako kitaanza chenyewe.';
    setMsg('#payMsg', msg);
    toast('Ombi la malipo limetumwa — angalia simu yako.');
    const paymentId = pick(data?.payment || data, ['id', 'paymentId', 'payment_id']);
    if (paymentId) pollPayment(paymentId);
  } catch (err) {
    setMsg('#payMsg', err.message, false);
  } finally {
    btn.disabled = false; btn.textContent = 'Lipa sasa';
  }
}

/* ---------- Referral ---------- */
function referralLink() {
  const code = state.account?.referralCode || state.account?.id || '';
  return code ? `${location.origin}/?ref=${encodeURIComponent(code)}` : '';
}
function renderReferral(stats) {
  if (!$('#referralLink')) return; // referral.html tu
  const link = referralLink();
  $('#referralLink').value = link || 'Link itaonekana akaunti ikiwa tayari…';
  const text = encodeURIComponent(`Jiunge na XBOT — unganisha namba yako na uendeshe bot yako: ${link}`);
  if ($('#whatsappShare')) $('#whatsappShare').href = `https://wa.me/?text=${text}`;
  const s = stats || state.account?.referralStats || state.account?.referral || {};
  setText('#statInvited', pick(s, ['invited', 'joined', 'total', 'referrals', 'count'], '—'));
  setText('#statPaid', pick(s, ['paid', 'converted', 'paying'], '—'));
  const earned = pick(s, ['earned', 'earnings', 'freeDays', 'free_days', 'bonusDays', 'reward'], '');
  setText('#statEarned', earned === '' ? '—' : earned);
}
async function loadReferral() {
  if (!$('#referralLink') || !state.account?.id) return;
  try {
    const data = await api(`/api/referral?${accountQuery()}`);
    const r = data?.referral || data || {};
    const code = pick(r, ['referralCode', 'referral_code', 'code', 'ref']);
    if (code && !state.account.referralCode) { state.account.referralCode = code; saveAccount(); }
    renderReferral(r.stats || r);
  } catch { renderReferral(); /* takwimu zikikosa, link bado ifanye kazi */ }
}

/* ---------- Kurudisha akaunti ---------- */
async function recover(e) {
  e.preventDefault();
  const recoveryCode = $('#recoverCode').value.trim();
  const phoneRaw = $('#recoverPhone').value.trim();
  if (!recoveryCode && !phoneRaw) {
    return setMsg('#recoverMsg', 'Weka recovery code au namba uliyounganisha.', false);
  }
  const phone = phoneRaw ? normalizePhone(phoneRaw) : '';
  if (phoneRaw && !isValidPhone(phone)) {
    return setMsg('#recoverMsg', 'Namba hiyo haionekani sahihi. Angalia kisha jaribu tena.', false);
  }
  setMsg('#recoverMsg', 'Inatafuta akaunti yako…');
  try {
    const data = await api('/api/account/recover', {
      method: 'POST',
      body: {
        ...(recoveryCode ? { recoveryCode } : {}),
        ...(phone ? { phone } : {}),
        fingerprint: await fingerprint(),
      },
    });
    state.account = normalizeAccount(data);
    if (!state.account.id) throw new Error('Akaunti haikupatikana. Angalia code au namba uliyoweka.');
    if (recoveryCode && !state.account.recoveryCode) state.account.recoveryCode = recoveryCode;
    saveAccount(); renderAccount();
    setMsg('#recoverMsg', 'Karibu tena! Akaunti yako imerudishwa.');
    toast('Akaunti imerudishwa.');
    loadBots(); loadReferral();
  } catch (err) {
    setMsg('#recoverMsg', err.message, false);
  }
}

/* ---------- Admin ---------- */
const ADMIN_TITLES = {
  users: 'Watumiaji', sessions: 'Sessions', payments: 'Malipo',
  bundles: 'Vifurushi', settings: 'Mipangilio', channels: 'Channels',
};
function adminKey() { return sessionStorage.getItem('xbot_admin_key') || ''; }

async function loadAdmin(tab = state.adminTab) {
  state.adminTab = tab;
  $$('.tab').forEach((t) => {
    const active = t.dataset.tab === tab;
    t.classList.toggle('is-active', active);
    t.setAttribute('aria-selected', String(active));
  });
  const box = $('#adminTable');
  if (!box) return; // admin.html tu
  if ($('#channelsPanel')) $('#channelsPanel').hidden = tab !== 'channels';
  if (tab === 'channels') { box.innerHTML = ''; loadChannels(); return; }
  box.innerHTML = `<p class="muted">Inapakia ${esc(ADMIN_TITLES[tab].toLowerCase())}…</p>`;
  try {
    const data = await api(`/api/admin/${tab}`, { admin: true });
    if (tab === 'settings') {
      state.settings = data?.settings || data || {};
      renderSettings();
      state.adminRows = Object.entries(state.settings).map(([key, value]) => ({ key, value }));
    } else {
      state.adminRows = asArray(data, [tab, 'data']);
      if (tab === 'bundles') fillBundleEditorHint();
    }
    renderAdminTable();
    setMsg('#adminMsg', `${ADMIN_TITLES[tab]}: ${state.adminRows.length} rekodi.`);
  } catch (err) {
    box.innerHTML = `<p class="muted">${esc(err.message)}</p>`;
    setMsg('#adminMsg', err.message, false);
    if (/ruhusa|401|403|key/i.test(err.message) && $('#adminBody')) $('#adminBody').hidden = false;
  }
}

function renderAdminTable() {
  const box = $('#adminTable');
  if (!box) return;
  const q = ($('#adminSearch')?.value || '').trim().toLowerCase();
  const rows = state.adminRows.filter((r) =>
    !q || JSON.stringify(r).toLowerCase().includes(q));
  if (!rows.length) {
    box.innerHTML = '<p class="muted">Hakuna rekodi hapa bado.</p>';
    return;
  }
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r || {})))].slice(0, 10);
  const cell = (v) => {
    if (v === null || v === undefined) return '—';
    if (typeof v === 'object') return esc(JSON.stringify(v));
    if (/^\d{4}-\d{2}-\d{2}T/.test(String(v))) return esc(fmtDate(v));
    return esc(v);
  };
  box.innerHTML = `<table><thead><tr>${cols.map((c) => `<th>${esc(c)}</th>`).join('')}` +
    `${state.adminTab === 'bundles' ? '<th>Hariri</th>' : ''}</tr></thead><tbody>` +
    rows.map((r, i) => `<tr>${cols.map((c) => `<td>${cell(r[c])}</td>`).join('')}` +
      `${state.adminTab === 'bundles'
        ? `<td><button class="btn btn-ghost btn-small" type="button" data-edit-bundle="${i}">Hariri</button></td>` : ''}</tr>`).join('') +
    '</tbody></table>';
  $$('[data-edit-bundle]', box).forEach((btn) => btn.addEventListener('click', () => {
    const visible = rows[Number(btn.dataset.editBundle)];
    fillBundleForm(visible);
    $('#bundleForm')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }));
}

function fillBundleEditorHint() { /* jedwali lenyewe lina kitufe cha Hariri */ }
function fillBundleForm(b) {
  if (!$('#bfId')) return;
  $('#bfId').value = pick(b, ['id', 'bundleId', '_id']);
  $('#bfName').value = pick(b, ['name', 'title']);
  $('#bfPeriod').value = ['day', 'week', 'month'].includes(String(b.period).toLowerCase())
    ? String(b.period).toLowerCase() : 'week';
  $('#bfDays').value = pick(b, ['days', 'durationDays'], '');
  $('#bfPrice').value = pick(b, ['price', 'amount'], '');
  $('#bfDesc').value = pick(b, ['description', 'desc']);
  $('#bfActive').checked = pick(b, ['active', 'isActive', 'enabled'], true) !== false;
  setMsg('#bundleFormMsg', 'Kifurushi kimejazwa — badilisha kisha hifadhi.');
}

async function saveBundle(e) {
  e.preventDefault();
  const id = $('#bfId').value.trim();
  const body = {
    name: $('#bfName').value.trim(),
    period: $('#bfPeriod').value,
    days: Number($('#bfDays').value) || undefined,
    price: Number($('#bfPrice').value),
    description: $('#bfDesc').value.trim(),
    active: $('#bfActive').checked,
  };
  if (!body.name || Number.isNaN(body.price)) {
    return setMsg('#bundleFormMsg', 'Jaza jina na bei ya kifurushi.', false);
  }
  setMsg('#bundleFormMsg', 'Inahifadhi…');
  try {
    if (id) {
      try {
        await api(`/api/admin/bundles/${encodeURIComponent(id)}`, { method: 'PUT', body, admin: true });
      } catch {
        await api(`/api/admin/bundles/${encodeURIComponent(id)}`, { method: 'PATCH', body, admin: true });
      }
    } else {
      await api('/api/admin/bundles', { method: 'POST', body, admin: true });
    }
    setMsg('#bundleFormMsg', 'Kifurushi kimehifadhiwa.');
    toast('Kifurushi kimehifadhiwa.');
    e.target.reset(); $('#bfActive').checked = true;
    loadAdmin('bundles'); loadBundles();
  } catch (err) {
    setMsg('#bundleFormMsg', err.message, false);
  }
}

function renderSettings() {
  const box = $('#settingsFields');
  if (!box) return;
  const entries = Object.entries(state.settings || {})
    .filter(([, v]) => v === null || typeof v !== 'object');
  if (!entries.length) {
    box.innerHTML = '<p class="muted">Hakuna mipangilio iliyorudishwa na seva.</p>';
    return;
  }
  box.innerHTML = entries.map(([key, value]) => `
    <label><span>${esc(key)}</span>
      <input type="text" data-setting="${esc(key)}" value="${esc(value ?? '')}" autocomplete="off">
    </label>`).join('');
}

async function saveSettings(e) {
  e.preventDefault();
  const settings = {};
  $$('[data-setting]').forEach((input) => {
    const raw = input.value.trim();
    const original = state.settings[input.dataset.setting];
    settings[input.dataset.setting] =
      typeof original === 'number' && raw !== '' && !Number.isNaN(Number(raw)) ? Number(raw)
      : typeof original === 'boolean' ? ['true', '1', 'ndiyo', 'yes'].includes(raw.toLowerCase())
      : raw;
  });
  if (!Object.keys(settings).length) return setMsg('#settingsMsg', 'Hakuna mipangilio ya kuhifadhi.', false);
  setMsg('#settingsMsg', 'Inahifadhi mipangilio…');
  try {
    try {
      await api('/api/admin/settings', { method: 'PUT', body: { settings }, admin: true });
    } catch {
      await api('/api/admin/settings', { method: 'POST', body: settings, admin: true });
    }
    state.settings = { ...state.settings, ...settings };
    setMsg('#settingsMsg', 'Mipangilio imehifadhiwa.');
    toast('Mipangilio imehifadhiwa.');
    loadAdmin('settings');
  } catch (err) {
    setMsg('#settingsMsg', err.message, false);
  }
}


/* ---------- Kila mahali ukurasa wake — faili tofauti, page inatambulika kwa pathname ---------- */
const PAGES = { '/': 'home', '/index.html': 'home', '/pair': 'pair', '/pair.html': 'pair',
  '/bots': 'bots', '/bots.html': 'bots', '/bundles': 'bundles', '/bundles.html': 'bundles',
  '/referral': 'referral', '/referral.html': 'referral', '/admin': 'admin', '/admin.html': 'admin',
  '/receipt': 'receipt', '/receipt.html': 'receipt', '/account': 'account', '/account.html': 'account' };
function currentPage() { return PAGES[location.pathname.replace(/\/+$/, '') || '/'] || 'home'; }
function applyPage() {
  const page = currentPage();
  $$('[data-nav]').forEach((a) => a.classList.toggle('is-active', a.dataset.nav === page));
  if (page === 'admin' && adminKey() && $('#adminBody')) { $('#adminBody').hidden = false; loadAdmin(); }
  if (page === 'receipt') renderReceipt();
}

/* ---------- Namba ya malipo inakumbukwa ---------- */
function rememberPaidNumber() {
  const num = state.account?.paidNumber || state.account?.phone;
  if (!num) return;
  // Namba iliyolipa ni ya Tanzania (malipo); ya kuunganisha inaweza kuwa nchi yoyote.
  const payEl = $('#payPhone');
  if (payEl && !payEl.value && isTzPhone(normalizePhone(num))) payEl.value = prettyPhone(num);
  const connectEl = $('#connectPhone');
  if (connectEl && !connectEl.value) connectEl.value = prettyPhone(num);
}

/* ---------- Risiti 3D ---------- */
function renderReceipt() {
  let r = null;
  try { r = JSON.parse(localStorage.getItem('xbot_receipt') || 'null'); } catch { r = null; }
  if (r) {
    setText('#receiptAmount', fmtMoney(r.amount_tzs || r.amount));
    setText('#receiptBundle', r.bundle || '—');
    setText('#receiptPhone', prettyPhone(r.paid_number || r.phone));
    setText('#receiptUntil', fmtDate(r.paid_until));
    setText('#receiptId', r.id || '—');
    setText('#receiptDate', fmtDate(r.date));
  }
  const card = $('#receiptCard');
  if (!card || card.dataset.tilt) return;
  card.dataset.tilt = '1';
  const move = (e) => {
    const b = card.getBoundingClientRect();
    const x = ((e.touches?.[0]?.clientX ?? e.clientX) - b.left) / b.width;
    const y = ((e.touches?.[0]?.clientY ?? e.clientY) - b.top) / b.height;
    card.style.setProperty('--gx', `${x * 100}%`);
    card.style.setProperty('--gy', `${y * 100}%`);
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      card.style.transform = `perspective(1200px) rotateX(${((0.5 - y) * 10).toFixed(2)}deg) rotateY(${((x - 0.5) * 12).toFixed(2)}deg)`;
    }
  };
  card.addEventListener('pointermove', move);
  card.addEventListener('touchmove', move, { passive: true });
  card.addEventListener('pointerleave', () => { card.style.transform = ''; });
}
async function pollPayment(paymentId) {
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 3000));
    try {
      const data = await api(`/api/pay/${encodeURIComponent(paymentId)}`);
      if (data.receipt) {
        localStorage.setItem('xbot_receipt', JSON.stringify(data.receipt));
        if (state.account) { state.account.paidNumber = data.receipt.paid_number; state.account.phone = data.receipt.paid_number; saveAccount(); }
        rememberPaidNumber();
        toast('Malipo yamekamilika — risiti yako iko hapa.');
        location.href = '/receipt';
        return;
      }
    } catch { /* endelea kusubiri */ }
  }
  setMsg('#payMsg', 'Bado tunasubiri uthibitisho wa malipo. Ukishalipa, refresh ukurasa huu.');
}

/* ---------- Admin: channels ---------- */
async function loadChannels() {
  const box = $('#channelsList');
  if (!box) return;
  try {
    const data = await api('/api/admin/channels', { admin: true });
    const rows = [
      { ...(data.main_channel || {}), main: true },
      ...asArray(data, ['channels']),
    ];
    box.innerHTML = rows.map((c, i) => `<div class="channel-row">
      <span class="pill ${c.main ? '' : 'pill-muted'}">${c.main ? 'Channel kuu' : 'Channel'}</span>
      <span class="grow"><b>${esc(c.name || 'WhatsApp Channel')}</b><br>
      <span class="muted break">${esc(c.invite || c.jid || '')}</span></span>
      ${c.main ? '<span class="muted">Auto-follow + auto-react</span>'
        : `<button class="btn btn-ghost btn-small" type="button" data-del-channel="${i - 1}">Ondoa</button>`}
    </div>`).join('');
    $$('[data-del-channel]', box).forEach((btn) => btn.addEventListener('click', async () => {
      await api(`/api/admin/channels/${btn.dataset.delChannel}`, { method: 'DELETE', admin: true });
      loadChannels();
    }));
  } catch (err) { box.innerHTML = `<p class="muted">${esc(err.message)}</p>`; }
}
async function addChannel(e) {
  e.preventDefault();
  const invite = $('#channelInvite').value.trim();
  try {
    await api('/api/admin/channels', { method: 'POST', body: { invite }, admin: true });
    $('#channelInvite').value = '';
    setMsg('#channelsMsg', 'Channel imeongezwa. Bonyeza Follow kuifanya sessions zote ziifollow.');
    loadChannels();
  } catch (err) { setMsg('#channelsMsg', err.message, false); }
}
async function followChannelsNow() {
  const btn = $('#followChannels');
  btn.disabled = true; btn.textContent = 'Inafollow…';
  try {
    const data = await api('/api/admin/channels/follow', { method: 'POST', body: {}, admin: true });
    setMsg('#channelsMsg', `Sessions live: ${data.live}. Channels zimefollowiwa na auto-react iko hai.`);
  } catch (err) { setMsg('#channelsMsg', err.message, false); }
  btn.disabled = false; btn.textContent = 'Follow kwa sessions zote';
}

/* ---------- Kuanza ---------- */
function bindEvents() {
  const on = (sel, ev, fn) => { const el = $(sel); if (el) el.addEventListener(ev, fn); };
  $$('.seg').forEach((b) => b.addEventListener('click', () => setMethod(b.dataset.method)));
  on('#connectForm', 'submit', connectNumber);
  on('#recoverForm', 'submit', recover);
  on('#payForm', 'submit', pay);
  on('#payBundle', 'change', (e) => selectBundle(e.target.value, false));
  on('#refreshBots', 'click', loadBots);
  on('#refreshBundles', 'click', loadBundles);
  on('#copyRecovery', 'click', () =>
    copyText(state.account?.recoveryCode, 'Recovery code imenakiliwa — ihifadhi mahali salama.'));
  on('#copyPair', 'click', () =>
    copyText(($('#pairCode')?.textContent || '').replace(/-/g, ''), 'Pairing code imenakiliwa.'));
  on('#copyReferral', 'click', () => copyText(referralLink(), 'Link ya kualika imenakiliwa.'));
  on('#shareReferral', 'click', async () => {
    const link = referralLink();
    if (!link) return setMsg('#refMsg', 'Link bado inaandaliwa — subiri kidogo.', false);
    if (navigator.share) {
      try { await navigator.share({ title: 'XBOT', text: 'Jiunge na XBOT — unganisha namba yako na uendeshe bot yako.', url: link }); }
      catch { /* mtumiaji amefunga */ }
    } else {
      copyText(link, 'Link imenakiliwa — itume kwa rafiki yako.');
    }
  });
  on('#themeToggle', 'click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('xbot_theme', next); } catch { /* ignore */ }
  });

  on('#adminKeyForm', 'submit', (e) => {
    e.preventDefault();
    const key = $('#adminKey').value.trim();
    if (!key) return setMsg('#adminMsg', 'Weka admin key kwanza.', false);
    sessionStorage.setItem('xbot_admin_key', key);
    $('#adminKey').value = '';
    if ($('#adminBody')) $('#adminBody').hidden = false;
    setMsg('#adminMsg', 'Inakagua admin key…');
    loadAdmin('users');
  });
  on('#adminLogout', 'click', () => {
    sessionStorage.removeItem('xbot_admin_key');
    if ($('#adminBody')) $('#adminBody').hidden = true;
    setMsg('#adminMsg', 'Admin key imeondolewa kwenye session hii.');
  });
  $$('.tab').forEach((t) => t.addEventListener('click', () => loadAdmin(t.dataset.tab)));
  on('#adminRefresh', 'click', () => loadAdmin());
  on('#adminSearch', 'input', renderAdminTable);
  on('#channelForm', 'submit', addChannel);
  on('#followChannels', 'click', followChannelsNow);
  on('#bundleForm', 'submit', saveBundle);
  on('#settingsForm', 'submit', saveSettings);
}

async function init() {
  bindEvents();
  applyPage();
  if ($('.seg')) setMethod('pairing');
  renderTrial();
  loadBundles();
  try {
    await loadAccount();
    showAlert('');
    loadBots();
    loadReferral();
  } catch (err) {
    const saved = storedAccount();
    if (saved?.id) { state.account = normalizeAccount(saved); renderAccount(); loadBots(); loadReferral(); }
    showAlert(`Akaunti haikuweza kuandaliwa: ${err.message} Bonyeza refresh kujaribu tena.`);
    setText('#accountPill', 'Tatizo la mtandao');
  }
}

document.addEventListener('DOMContentLoaded', init);
