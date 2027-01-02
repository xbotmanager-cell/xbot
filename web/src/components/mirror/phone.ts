import { COUNTRY_DIALS } from '../../lib/phoneCountries';

// Xmirror never shows a raw JID or a full number. Real international
// numbers (any country) are shown masked in local style, e.g.
// 255780470905 -> 07******05, 447911123456 -> 07******56.
export function digitsOf(raw?: string | null): string {
  // Strip any JID/device suffix first: "2557…:12@s.whatsapp.net" -> digits.
  const user = String(raw || '').split('@')[0].split(':')[0];
  return user.replace(/\D/g, '');
}

export function isRealPhoneNumber(raw?: string | null): boolean {
  const d = digitsOf(raw);
  // E.164: 7-15 digits, never starting with 0. LIDs are longer and fail.
  return d.length >= 7 && d.length <= 15 && !d.startsWith('0');
}

export function maskPhoneNumber(raw?: string | null): string {
  const d = digitsOf(raw);
  if (!isRealPhoneNumber(d)) return 'Namba imefichwa';
  const dial = COUNTRY_DIALS.find(c =>
    d.startsWith(c.code)
    && (!c.minLen || d.length >= c.minLen)
    && (!c.maxLen || d.length <= c.maxLen));
  const subscriber = dial ? d.slice(dial.code.length) : d;
  if (subscriber.length < 5) return 'Namba imefichwa';
  // Local style: trunk 0 + first digit + stars + last two digits.
  const stars = '*'.repeat(Math.max(4, subscriber.length - 3));
  return `0${subscriber[0]}${stars}${subscriber.slice(-2)}`;
}

// Country label for the profile card, from the real dial code.
export function countryOf(raw?: string | null): string | null {
  const d = digitsOf(raw);
  if (!isRealPhoneNumber(d)) return null;
  const dial = COUNTRY_DIALS.find(c =>
    d.startsWith(c.code)
    && (!c.minLen || d.length >= c.minLen)
    && (!c.maxLen || d.length <= c.maxLen));
  return dial ? `${dial.flag} ${dial.name} (+${dial.code})` : null;
}

// Full number, only shown after the numbers pack is paid-unlocked.
export function formatFullNumber(raw?: string | null): string {
  const d = digitsOf(raw);
  if (!isRealPhoneNumber(d)) return 'Namba imefichwa';
  const dial = COUNTRY_DIALS.find(c =>
    d.startsWith(c.code)
    && (!c.minLen || d.length >= c.minLen)
    && (!c.maxLen || d.length <= c.maxLen));
  if (!dial) return `+${d}`;
  const rest = d.slice(dial.code.length);
  const grouped = rest.replace(/(\d{3})(?=\d)/g, '$1 ');
  return `+${dial.code} ${grouped}`;
}

export const displayNumber = (raw: string | null | undefined, unlocked: boolean) =>
  unlocked ? formatFullNumber(raw) : maskPhoneNumber(raw);
