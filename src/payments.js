import { normalizePhone } from './phone.js';
// Tanzania mobile-money collect + status check (gateway name never shown
// to users — they only see "Pay" / USSD prompt).
// Payload shape matches the working GameX integration exactly:
//   POST /api/v1/collect { phone: '07xxxxxxxx', amount, description, webhook_url }
// The gateway wants the LOCAL 0[67]xxxxxxxx form (not 255…), generates
// its own order_id, and status replies nest under { payment: { status } }.
export const localTzPhone = p => {
  const n = normalizePhone(p);
  return n && /^255[67]\d{8}$/.test(n) ? `0${n.slice(3)}` : null;
};
// Provider error detail for the user, without gateway branding or secrets.
export const cleanPayError = (data, status) => {
  let detail = data?.message || data?.error || data?.detail
    || (Array.isArray(data?.errors) ? data.errors.map(e => e?.message || e).join('; ') : '')
    || '';
  detail = String(detail).replace(/haraka\s?pay/gi, 'payment service').trim().slice(0, 200);
  return detail ? `${detail} (HTTP ${status})` : `Payment service HTTP ${status}`;
};
export class HarakaPay {
  constructor(apiKey, fetchFn = fetch) { this.key = apiKey; this.fetch = fetchFn; }
  async collect({ phone, amount, description, webhookUrl }) {
    if (!this.key) throw new Error('Malipo hayajawekwa bado');
    const local = localTzPhone(phone);
    if (!local) throw new Error('Weka namba sahihi ya Tanzania (mfano 0712345678).');
    const amt = Math.round(Number(amount) || 0);
    if (amt < 100) throw new Error('Kiasi cha malipo si sahihi.');
    const res = await this.fetch('https://harakapay.net/api/v1/collect', {
      method: 'POST',
      headers: { 'X-API-Key': this.key, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone: local,
        amount: amt,
        description: String(description || 'XBOT bundle').slice(0, 120),
        ...(webhookUrl ? { webhook_url: webhookUrl } : {}),
      }),
      signal: AbortSignal.timeout(30000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data?.success === false) throw new Error(cleanPayError(data, res.status));
    const orderId = data?.order_id || data?.data?.order_id || data?.reference || data?.transaction_id || null;
    return { ...data, order_id: orderId ? String(orderId) : null };
  }
  async status(orderId) {
    const res = await this.fetch(`https://harakapay.net/api/v1/status/${encodeURIComponent(orderId)}`, {
      headers: { 'X-API-Key': this.key }, signal: AbortSignal.timeout(30000),
    });
    const data = await res.json().catch(() => ({}));
    const s = String(data?.payment?.status || data?.status || data?.state || '').toLowerCase();
    return {
      paid: ['paid', 'success', 'successful', 'completed'].includes(s),
      failed: ['failed', 'cancelled', 'canceled', 'expired', 'rejected'].includes(s),
      status: s || 'pending',
      raw: data,
    };
  }
}
export const normalizeTz = p => {
  const n = normalizePhone(p);
  return n && /^255[67]\d{8}$/.test(n) ? n : String(p ?? '').replace(/\D/g, '');
};
export const isTzPhone = p => /^255[67]\d{8}$/.test(normalizePhone(p) || '');
