// Xmirror paid unlocks — per-session, expiry in Supabase
// (xbot_settings.xmirror_unlocks[sessionId][feature] = ISO expiry, or
// 'forever' for send). Viewing packs are 7 days each; sending messages
// from the browser is TZS 50,000 FOREVER (one payment, never expires).
// Prices (TZS): numbers 5,000 · video 10,000 · audio/sticker/image
// 15,000 · all media+numbers 30,000 · groups+call logs 20,000 ·
// everything to view 50,000/7 days · send messages 50,000 forever.
// Payment uses the same gateway as bundles; the gateway name is never
// shown to users (they only see "Lipa").
export const UNLOCK_DAYS = 7;
export const FOREVER = 'forever';
export const VIEW_FEATURES = ['numbers', 'video', 'audio', 'sticker', 'image', 'document', 'groups', 'calls'];
export const MIRROR_FEATURES = [...VIEW_FEATURES, 'send'];

export const MIRROR_PACKS = [
  { id: 'numbers', label: 'Namba kamili', price_tzs: 5000, days: UNLOCK_DAYS,
    features: ['numbers'], blurb: 'Ona namba zote bila ***' },
  { id: 'video', label: 'Video', price_tzs: 10000, days: UNLOCK_DAYS,
    features: ['video'], blurb: 'Ona na cheza video zote' },
  { id: 'media', label: 'Sauti, sticker na picha', price_tzs: 15000, days: UNLOCK_DAYS,
    features: ['audio', 'sticker', 'image', 'document'], blurb: 'Sikiliza sauti, ona sticker, picha na document' },
  { id: 'all_media', label: 'Media yote + namba', price_tzs: 30000, days: UNLOCK_DAYS,
    features: ['numbers', 'video', 'audio', 'sticker', 'image', 'document'], blurb: 'Namba, video, sauti, sticker na picha' },
  { id: 'groups_calls', label: 'Groups + call logs', price_tzs: 20000, days: UNLOCK_DAYS,
    features: ['groups', 'calls'], blurb: 'Messages za groups na historia ya simu' },
  { id: 'everything', label: 'Kila kitu cha kuona', price_tzs: 50000, days: UNLOCK_DAYS,
    features: [...VIEW_FEATURES], blurb: 'Vitu vyote vya kuona kwa siku 7' },
  { id: 'send_messages', label: 'Tuma messages', price_tzs: 50000, days: null, forever: true,
    features: ['send'], blurb: 'Tuma messages kutoka browser · milele' },
];

export const packById = id => MIRROR_PACKS.find(p => p.id === id) || null;

// Which paid feature gates a media message type. Voice notes = audio.
export function featureForMediaType(type) {
  if (type === 'video') return 'video';
  if (type === 'voice' || type === 'audio') return 'audio';
  if (type === 'sticker') return 'sticker';
  if (type === 'image') return 'image';
  if (type === 'document') return 'document';
  return null;
}
// Smallest pack that opens a feature (for the locked-item click).
export function packForFeature(feature) {
  const hits = MIRROR_PACKS.filter(p => p.features.includes(feature));
  return hits.sort((a, b) => a.price_tzs - b.price_tzs)[0] || null;
}

const expiryOf = (settings, sessionId, feature) =>
  settings?.xmirror_unlocks?.[sessionId]?.[feature] || null;

export function featureUnlocked(settings, sessionId, feature, now = Date.now(), free = false) {
  if (free) return true; // super admin / owner number: everything free forever
  const exp = expiryOf(settings, sessionId, feature);
  return exp === FOREVER || Boolean(exp && Date.parse(exp) > now);
}

// Public unlock state for the website: features + packs with expiry.
export function mirrorUnlockState(settings, sessionId, now = Date.now(), { free = false } = {}) {
  const features = {};
  for (const f of MIRROR_FEATURES) {
    const raw = free ? null : expiryOf(settings, sessionId, f);
    const forever = free || raw === FOREVER;
    const expiresAt = forever ? null : raw;
    features[f] = { unlocked: forever || Boolean(expiresAt && Date.parse(expiresAt) > now),
      expires_at: expiresAt, forever, free };
  }
  return {
    free,
    features,
    packs: MIRROR_PACKS.map(p => {
      const exps = p.features.map(f => features[f].expires_at).filter(Boolean);
      return {
        ...p,
        unlocked: p.features.every(f => features[f].unlocked),
        forever: Boolean(p.forever),
        expires_at: p.forever ? null : (exps.length ? exps.sort()[0] : null),
      };
    }),
  };
}

// Grant a pack: timed features extend from max(now, current expiry), so
// re-paying before expiry stacks. The send pack is forever: one grant,
// stored as 'forever', never expires and never needs re-paying.
export async function grantMirrorUnlock({ store, settings, sessionId, packId, now = Date.now() }) {
  const pack = packById(packId);
  if (!pack) throw new Error('Kifurushi si sahihi');
  const all = { ...(settings?.xmirror_unlocks || {}) };
  const mine = { ...(all[sessionId] || {}) };
  for (const f of pack.features) {
    if (pack.forever || f === 'send') { mine[f] = FOREVER; continue; }
    const base = Math.max(now, Date.parse(mine[f] || 0) || 0);
    mine[f] = new Date(base + pack.days * 864e5).toISOString();
  }
  all[sessionId] = mine;
  await store.setSetting('xmirror_unlocks', all);
  settings.xmirror_unlocks = all;
  return mirrorUnlockState(settings, sessionId, now);
}

// Admin manual grant/set/revoke of picked features for one session.
// mode: 'grant' stacks days, 'set' exact days from now, 'revoke' locks now.
export async function setMirrorUnlockFeatures({ store, settings, sessionId, features, days = UNLOCK_DAYS, mode = 'grant', now = Date.now() }) {
  const picked = [...new Set((features || []).filter(f => MIRROR_FEATURES.includes(f)))];
  if (!sessionId || !picked.length) throw new Error('Chagua session na access angalau moja');
  const d = Number(days);
  const onlySend = picked.every(f => f === 'send');
  if (mode !== 'revoke' && !onlySend && (!Number.isFinite(d) || d <= 0 || d > 3650)) throw new Error('Weka siku sahihi (1-3650)');
  const all = { ...(settings?.xmirror_unlocks || {}) };
  const mine = { ...(all[sessionId] || {}) };
  for (const f of picked) {
    if (mode === 'revoke') delete mine[f];
    else if (f === 'send') mine[f] = FOREVER; // sending access never expires
    else {
      const base = mode === 'set' ? now : Math.max(now, Date.parse(mine[f] || 0) || 0);
      mine[f] = new Date(base + d * 864e5).toISOString();
    }
  }
  all[sessionId] = mine;
  await store.setSetting('xmirror_unlocks', all);
  settings.xmirror_unlocks = all;
  return mirrorUnlockState(settings, sessionId, now);
}

// ---- mirror payment records (Supabase settings, per session) ----
export async function saveMirrorPayment({ store, settings, payment }) {
  const all = { ...(settings?.xmirror_payments || {}) };
  all[payment.id] = payment;
  await store.setSetting('xmirror_payments', all);
  settings.xmirror_payments = all;
  return payment;
}
export const mirrorPaymentById = (settings, id) =>
  settings?.xmirror_payments?.[id] || null;
export const mirrorPaymentByRef = (settings, ref) =>
  Object.values(settings?.xmirror_payments || {}).find(p => p.provider_ref && p.provider_ref === ref) || null;
