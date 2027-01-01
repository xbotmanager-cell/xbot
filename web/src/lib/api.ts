export interface ApiOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  adminToken?: string | null;
}

export async function apiRequest<T = Record<string, unknown>>(
  path: string,
  options: ApiOptions = {},
): Promise<T> {
  const { method = 'GET', body, adminToken } = options;
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (adminToken) headers.Authorization = `Bearer ${adminToken}`;

  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error('Hakuna muunganiko wa mtandao au seva haipatikani. Jaribu tena.');
  }

  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { message: text };
  }

  if (!res.ok) {
    const message =
      (typeof data.error === 'string' && data.error) ||
      (typeof data.message === 'string' && data.message) ||
      (res.status === 401 || res.status === 403
        ? 'Huna ruhusa ya kufanya kitendo hiki.'
        : `Imeshindikana (HTTP ${res.status}). Jaribu tena.`);
    const err = new Error(message) as Error & { status?: number; payload?: Record<string, unknown> };
    err.status = res.status;
    err.payload = data;
    throw err;
  }

  return data as T;
}

export async function buildDeviceFingerprint(): Promise<string> {
  const parts: string[] = [
    navigator.userAgent,
    navigator.language,
    String(screen.width),
    String(screen.height),
    String(screen.colorDepth),
    Intl.DateTimeFormat().resolvedOptions().timeZone || '',
    String(navigator.hardwareConcurrency || ''),
  ];

  try {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.textBaseline = 'top';
      ctx.font = '14px Arial';
      ctx.fillText('xbot-identity', 2, 2);
      parts.push(canvas.toDataURL());
    }
  } catch {
    // Canvas blocked in privacy browser — proceed without it
  }

  const raw = parts.join('|');
  try {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
    return Array.from(new Uint8Array(buf))
      .map(b => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    let h = 0;
    for (let i = 0; i < raw.length; i++) {
      h = ((h << 5) - h + raw.charCodeAt(i)) | 0;
    }
    return `fp-${Math.abs(h)}-${raw.length}`;
  }
}

export function normalizePhoneClient(raw: string): string | null {
  let d = String(raw || '').replace(/\D/g, '');
  if (!d) return null;
  if (d.startsWith('00')) d = d.slice(2);
  if (/^0[67]\d{8}$/.test(d)) return `255${d.slice(1)}`;
  if (/^[67]\d{8}$/.test(d)) return `255${d}`;
  if (d.startsWith('255')) return /^255[67]\d{8}$/.test(d) ? d : null;
  if (d.startsWith('0')) return null;
  if (/^[1-9]\d{6,14}$/.test(d)) return d;
  return null;
}

export function isTzPhoneClient(raw: string): boolean {
  const n = normalizePhoneClient(raw);
  return Boolean(n && /^255[67]\d{8}$/.test(n));
}

export function formatPhone(raw?: string | null): string {
  if (!raw) return '—';
  const d = String(raw).replace(/\D/g, '');
  if (/^255[67]\d{8}$/.test(d)) {
    return `+255 ${d.slice(3, 6)} ${d.slice(6, 9)} ${d.slice(9)}`;
  }
  return d ? `+${d}` : String(raw);
}

export function formatTzs(amount?: number | string | null): string {
  return `TZS ${Number(amount || 0).toLocaleString('en-US')}`;
}

export function formatDateTime(value?: string | number | null): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleString('sw-TZ', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDateShort(value?: string | number | null): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString('sw-TZ', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function formatRemaining(endMs: number, nowMs: number): string {
  const diff = endMs - nowMs;
  if (diff <= 0) return 'Muda umeisha';
  const totalSec = Math.floor(diff / 1000);
  const d = Math.floor(totalSec / 86400);
  const h = Math.floor((totalSec % 86400) / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const parts: string[] = [];
  if (d > 0) parts.push(`${d}s`);
  parts.push(`${String(h).padStart(2, '0')}h`);
  parts.push(`${String(m).padStart(2, '0')}d`);
  parts.push(`${String(s).padStart(2, '0')}sek`);
  return parts.join(' ');
}

export async function copyToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      return true;
    } catch {
      return false;
    }
  }
}

export function sessionStatusInfo(raw?: string | null): {
  label: string;
  tone: 'ok' | 'warn' | 'err' | 'muted';
} {
  const s = String(raw || '').toLowerCase();
  if (['connected', 'open', 'active', 'paired', 'online', 'ready'].includes(s)) {
    return { label: 'Imeunganishwa', tone: 'ok' };
  }
  if (['pairing', 'connecting', 'pending', 'waiting'].includes(s)) {
    return { label: 'Inaunganishwa', tone: 'warn' };
  }
  if (s === 'expired') {
    return { label: 'Muda umeisha', tone: 'err' };
  }
  if (['failed', 'error', 'logged_out', 'closed'].includes(s)) {
    return { label: 'Imekatika', tone: 'err' };
  }
  return { label: 'Haiko hewani', tone: 'muted' };
}

export function paymentStatusInfo(raw?: string | null): {
  label: string;
  tone: 'ok' | 'warn' | 'err';
} {
  const s = String(raw || '').toLowerCase();
  if (['paid', 'success', 'successful', 'completed'].includes(s)) {
    return { label: 'Malipo yamefanikiwa', tone: 'ok' };
  }
  if (['failed', 'cancelled', 'expired'].includes(s)) {
    return { label: 'Malipo hayajakamilika', tone: 'err' };
  }
  return { label: 'Inasubiri malipo', tone: 'warn' };
}

export function bundlePeriodLabel(days?: number): string {
  const n = Number(days || 0);
  if (n === 1) return 'Siku 1';
  if (n === 7) return 'Wiki 1 · Siku 7';
  if (n >= 28 && n <= 31) return `Mwezi 1 · Siku ${n}`;
  return n > 0 ? `Siku ${n}` : 'Kifurushi';
}
