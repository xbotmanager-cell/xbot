import { normalizePhone } from './phone.js';
// HarakaPay Tanzania only. USSD push collect + status check.
export class HarakaPay {
  constructor(apiKey, fetchFn = fetch) { this.key = apiKey; this.fetch = fetchFn; }
  async collect({ phone, amount, orderId }) {
    if (!this.key) throw new Error('Malipo hayajawekwa bado');
    const res = await this.fetch('https://harakapay.net/api/v1/collect', {
      method: 'POST',
      headers: { 'X-API-Key': this.key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone, amount, order_id: orderId, currency: 'TZS' }),
      signal: AbortSignal.timeout(30000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.message || `HarakaPay HTTP ${res.status}`);
    return data;
  }
  async status(orderId) {
    const res = await this.fetch(`https://harakapay.net/api/v1/status/${encodeURIComponent(orderId)}`, {
      headers: { 'X-API-Key': this.key }, signal: AbortSignal.timeout(30000),
    });
    const data = await res.json().catch(() => ({}));
    const s = String(data.status || data.state || '').toLowerCase();
    return { paid: ['paid', 'success', 'successful', 'completed'].includes(s), raw: data };
  }
}
export const normalizeTz = p => {
  const n = normalizePhone(p);
  return n && /^255[67]\d{8}$/.test(n) ? n : String(p ?? '').replace(/\D/g, '');
};
export const isTzPhone = p => /^255[67]\d{8}$/.test(normalizePhone(p) || '');
