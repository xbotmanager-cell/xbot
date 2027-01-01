export interface CountryDial {
  code: string;
  iso: string;
  name: string;
  flag: string;
  minLen?: number;
  maxLen?: number;
  /** True when multiple countries share the code (e.g. +1) — avoid guessing a specific flag */
  shared?: boolean;
}

// Sorted longest-prefix-first so e.g. 255 matches before 25 / 2.
export const COUNTRY_DIALS: CountryDial[] = [
  // East & Central Africa
  { code: '255', iso: 'TZ', name: 'Tanzania', flag: '🇹🇿', minLen: 12, maxLen: 12 },
  { code: '254', iso: 'KE', name: 'Kenya', flag: '🇰🇪', minLen: 12, maxLen: 12 },
  { code: '256', iso: 'UG', name: 'Uganda', flag: '🇺🇬', minLen: 12, maxLen: 12 },
  { code: '250', iso: 'RW', name: 'Rwanda', flag: '🇷🇼', minLen: 12, maxLen: 12 },
  { code: '257', iso: 'BI', name: 'Burundi', flag: '🇧🇮', minLen: 11, maxLen: 11 },
  { code: '243', iso: 'CD', name: 'DR Congo', flag: '🇨🇩', minLen: 12, maxLen: 12 },
  { code: '242', iso: 'CG', name: 'Congo', flag: '🇨🇬', minLen: 12, maxLen: 12 },
  { code: '251', iso: 'ET', name: 'Ethiopia', flag: '🇪🇹', minLen: 12, maxLen: 12 },
  { code: '252', iso: 'SO', name: 'Somalia', flag: '🇸🇴', minLen: 11, maxLen: 12 },
  { code: '211', iso: 'SS', name: 'Sudan Kusini', flag: '🇸🇸', minLen: 12, maxLen: 12 },
  { code: '249', iso: 'SD', name: 'Sudan', flag: '🇸🇩', minLen: 12, maxLen: 12 },
  // Rest of Africa
  { code: '234', iso: 'NG', name: 'Nigeria', flag: '🇳🇬', minLen: 13, maxLen: 13 },
  { code: '233', iso: 'GH', name: 'Ghana', flag: '🇬🇭', minLen: 12, maxLen: 12 },
  { code: '237', iso: 'CM', name: 'Cameroon', flag: '🇨🇲', minLen: 11, maxLen: 12 },
  { code: '225', iso: 'CI', name: 'Ivory Coast', flag: '🇨🇮', minLen: 11, maxLen: 13 },
  { code: '221', iso: 'SN', name: 'Senegal', flag: '🇸🇳', minLen: 12, maxLen: 12 },
  { code: '260', iso: 'ZM', name: 'Zambia', flag: '🇿🇲', minLen: 12, maxLen: 12 },
  { code: '263', iso: 'ZW', name: 'Zimbabwe', flag: '🇿🇼', minLen: 12, maxLen: 12 },
  { code: '265', iso: 'MW', name: 'Malawi', flag: '🇲🇼', minLen: 12, maxLen: 12 },
  { code: '258', iso: 'MZ', name: 'Msumbiji', flag: '🇲🇿', minLen: 12, maxLen: 12 },
  { code: '267', iso: 'BW', name: 'Botswana', flag: '🇧🇼', minLen: 11, maxLen: 11 },
  { code: '264', iso: 'NA', name: 'Namibia', flag: '🇳🇦', minLen: 12, maxLen: 12 },
  { code: '261', iso: 'MG', name: 'Madagaska', flag: '🇲🇬', minLen: 12, maxLen: 12 },
  { code: '244', iso: 'AO', name: 'Angola', flag: '🇦🇴', minLen: 12, maxLen: 12 },
  { code: '212', iso: 'MA', name: 'Moroko', flag: '🇲🇦', minLen: 12, maxLen: 12 },
  { code: '213', iso: 'DZ', name: 'Algeria', flag: '🇩🇿', minLen: 12, maxLen: 12 },
  { code: '216', iso: 'TN', name: 'Tunisia', flag: '🇹🇳', minLen: 11, maxLen: 11 },
  { code: '218', iso: 'LY', name: 'Libya', flag: '🇱🇾', minLen: 12, maxLen: 12 },
  { code: '20', iso: 'EG', name: 'Misri', flag: '🇪🇬', minLen: 12, maxLen: 12 },
  { code: '27', iso: 'ZA', name: 'Afrika Kusini', flag: '🇿🇦', minLen: 11, maxLen: 11 },
  // Middle East
  { code: '971', iso: 'AE', name: 'UAE', flag: '🇦🇪', minLen: 12, maxLen: 12 },
  { code: '966', iso: 'SA', name: 'Saudi Arabia', flag: '🇸🇦', minLen: 12, maxLen: 12 },
  { code: '974', iso: 'QA', name: 'Qatar', flag: '🇶🇦', minLen: 11, maxLen: 11 },
  { code: '968', iso: 'OM', name: 'Oman', flag: '🇴🇲', minLen: 11, maxLen: 11 },
  { code: '965', iso: 'KW', name: 'Kuwait', flag: '🇰🇼', minLen: 11, maxLen: 11 },
  { code: '973', iso: 'BH', name: 'Bahrain', flag: '🇧🇭', minLen: 11, maxLen: 11 },
  { code: '962', iso: 'JO', name: 'Jordan', flag: '🇯🇴', minLen: 12, maxLen: 12 },
  { code: '961', iso: 'LB', name: 'Lebanon', flag: '🇱🇧', minLen: 10, maxLen: 11 },
  { code: '90', iso: 'TR', name: 'Uturuki', flag: '🇹🇷', minLen: 12, maxLen: 12 },
  // Europe
  { code: '44', iso: 'GB', name: 'Uingereza', flag: '🇬🇧', minLen: 11, maxLen: 12 },
  { code: '49', iso: 'DE', name: 'Ujerumani', flag: '🇩🇪', minLen: 11, maxLen: 14 },
  { code: '33', iso: 'FR', name: 'Ufaransa', flag: '🇫🇷', minLen: 11, maxLen: 11 },
  { code: '39', iso: 'IT', name: 'Italia', flag: '🇮🇹', minLen: 11, maxLen: 13 },
  { code: '34', iso: 'ES', name: 'Hispania', flag: '🇪🇸', minLen: 11, maxLen: 11 },
  { code: '31', iso: 'NL', name: 'Uholanzi', flag: '🇳🇱', minLen: 11, maxLen: 11 },
  { code: '32', iso: 'BE', name: 'Ubelgiji', flag: '🇧🇪', minLen: 11, maxLen: 11 },
  { code: '41', iso: 'CH', name: 'Uswisi', flag: '🇨🇭', minLen: 11, maxLen: 11 },
  { code: '43', iso: 'AT', name: 'Austria', flag: '🇦🇹', minLen: 11, maxLen: 13 },
  { code: '46', iso: 'SE', name: 'Uswidi', flag: '🇸🇪', minLen: 10, maxLen: 12 },
  { code: '47', iso: 'NO', name: 'Norway', flag: '🇳🇴', minLen: 10, maxLen: 10 },
  { code: '45', iso: 'DK', name: 'Denmark', flag: '🇩🇰', minLen: 10, maxLen: 10 },
  { code: '358', iso: 'FI', name: 'Finland', flag: '🇫🇮', minLen: 11, maxLen: 13 },
  { code: '351', iso: 'PT', name: 'Ureno', flag: '🇵🇹', minLen: 12, maxLen: 12 },
  { code: '353', iso: 'IE', name: 'Ireland', flag: '🇮🇪', minLen: 11, maxLen: 12 },
  { code: '48', iso: 'PL', name: 'Poland', flag: '🇵🇱', minLen: 11, maxLen: 11 },
  { code: '30', iso: 'GR', name: 'Ugiriki', flag: '🇬🇷', minLen: 12, maxLen: 12 },
  { code: '7', iso: 'INTL', name: 'Urusi / Kazakhstan', flag: '🌐', shared: true, minLen: 11, maxLen: 11 },
  // Asia & Oceania
  { code: '91', iso: 'IN', name: 'India', flag: '🇮🇳', minLen: 12, maxLen: 12 },
  { code: '92', iso: 'PK', name: 'Pakistan', flag: '🇵🇰', minLen: 12, maxLen: 12 },
  { code: '880', iso: 'BD', name: 'Bangladesh', flag: '🇧🇩', minLen: 13, maxLen: 13 },
  { code: '86', iso: 'CN', name: 'Uchina', flag: '🇨🇳', minLen: 13, maxLen: 13 },
  { code: '81', iso: 'JP', name: 'Japan', flag: '🇯🇵', minLen: 12, maxLen: 12 },
  { code: '82', iso: 'KR', name: 'Korea Kusini', flag: '🇰🇷', minLen: 11, maxLen: 12 },
  { code: '60', iso: 'MY', name: 'Malaysia', flag: '🇲🇾', minLen: 11, maxLen: 12 },
  { code: '65', iso: 'SG', name: 'Singapore', flag: '🇸🇬', minLen: 10, maxLen: 10 },
  { code: '62', iso: 'ID', name: 'Indonesia', flag: '🇮🇩', minLen: 11, maxLen: 14 },
  { code: '63', iso: 'PH', name: 'Ufilipino', flag: '🇵🇭', minLen: 12, maxLen: 12 },
  { code: '66', iso: 'TH', name: 'Thailand', flag: '🇹🇭', minLen: 11, maxLen: 11 },
  { code: '84', iso: 'VN', name: 'Vietnam', flag: '🇻🇳', minLen: 11, maxLen: 12 },
  { code: '61', iso: 'AU', name: 'Australia', flag: '🇦🇺', minLen: 11, maxLen: 11 },
  { code: '64', iso: 'NZ', name: 'New Zealand', flag: '🇳🇿', minLen: 10, maxLen: 12 },
  // Americas
  { code: '55', iso: 'BR', name: 'Brazil', flag: '🇧🇷', minLen: 12, maxLen: 13 },
  { code: '52', iso: 'MX', name: 'Mexico', flag: '🇲🇽', minLen: 12, maxLen: 12 },
  { code: '54', iso: 'AR', name: 'Argentina', flag: '🇦🇷', minLen: 12, maxLen: 13 },
  { code: '57', iso: 'CO', name: 'Colombia', flag: '🇨🇴', minLen: 12, maxLen: 12 },
  { code: '56', iso: 'CL', name: 'Chile', flag: '🇨🇱', minLen: 11, maxLen: 11 },
  { code: '51', iso: 'PE', name: 'Peru', flag: '🇵🇪', minLen: 11, maxLen: 11 },
  // Shared North American Numbering Plan — do NOT guess US vs Canada
  { code: '1', iso: 'NANP', name: 'Amerika Kaskazini (+1)', flag: '🌐', shared: true, minLen: 11, maxLen: 11 },
].sort((a, b) => b.code.length - a.code.length);

export interface DetectedPhone {
  digits: string;
  country: CountryDial | null;
  display: string;
  valid: boolean;
  ambiguous: boolean;
}

/**
 * Intelligently detects country and validates any international WhatsApp number
 * without changing the underlying digits sent to the server.
 */
export function inspectInternationalPhone(raw: string): DetectedPhone {
  const trimmed = String(raw || '').trim();
  let digits = trimmed.replace(/\D/g, '');

  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }

  // Only treat local 06/07... as Tanzania if the user didn't start with "+"
  if (!trimmed.startsWith('+') && /^0[67]\d{8}$/.test(digits)) {
    digits = `255${digits.slice(1)}`;
  }

  if (!digits) {
    return { digits: '', country: null, display: '', valid: false, ambiguous: false };
  }

  // Match longest international dialing prefix strictly
  const country = COUNTRY_DIALS.find(c => digits.startsWith(c.code)) || null;

  // Format display cleanly without modifying real digits
  let display = `+${digits}`;
  if (country) {
    const rest = digits.slice(country.code.length);
    const groups = rest.match(/.{1,3}/g) || [];
    display = groups.length ? `+${country.code} ${groups.join(' ')}` : `+${country.code}`;
  } else {
    const groups = digits.match(/.{1,3}/g) || [];
    display = `+${groups.join(' ')}`;
  }

  // Validate E.164 international phone length rules
  let valid = /^[1-9]\d{6,14}$/.test(digits);
  if (country && valid) {
    if (country.minLen && digits.length < country.minLen) valid = false;
    if (country.maxLen && digits.length > country.maxLen) valid = false;
  }

  // If the user typed a short ambiguous leading zero without "+", don't guess
  const ambiguous = Boolean(!trimmed.startsWith('+') && digits.startsWith('0'));
  if (ambiguous) valid = false;

  return {
    digits: valid ? digits : digits,
    country: ambiguous ? null : country,
    display,
    valid,
    ambiguous,
  };
}
