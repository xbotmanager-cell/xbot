// Phone normalization for WhatsApp pairing — ANY country.
// WhatsApp needs full international digits: 255712345678 (no +, no leading 0).
// Tanzanian local forms 0712… / 0612… / 712… become 255…; every other
// country must include its country code (+254…, 00254…, 254…, +1…, +44…).
// A trunk 0 written after a known country code (+254 0712…) is dropped.
const TRUNK_ZERO = { // country code -> subscriber digits (after dropping 0)
  '254': [9], '256': [9], '250': [9], '255': [9], '234': [10], '233': [9],
  '27': [9], '44': [10], '91': [10], '92': [10], '880': [10], '63': [10],
  '62': [9, 10, 11, 12], '61': [9], '49': [10, 11], '33': [9],
};

export function normalizePhone(raw) {
  if (raw === null || raw === undefined) return null;
  let d = String(raw).replace(/\D/g, '');
  if (!d) return null;
  if (d.startsWith('00')) d = d.slice(2); // 00255… -> 255…
  // Tanzania local: 07XXXXXXXX / 06XXXXXXXX (10 digits)
  if (/^0[67]\d{8}$/.test(d)) return '255' + d.slice(1);
  // Tanzania without trunk or country code: 7XXXXXXXX / 6XXXXXXXX (9 digits)
  if (/^[67]\d{8}$/.test(d)) return '255' + d;
  // Tanzania international must be exactly 255 + [67] + 8 digits
  if (d.startsWith('255')) return /^255[67]\d{8}$/.test(d) ? d : null;
  // Any other leading 0 is a local number we cannot place — reject rather
  // than send WhatsApp a number that can never pair.
  if (d.startsWith('0')) return null;
  for (const [cc, lens] of Object.entries(TRUNK_ZERO)) {
    if (d.startsWith(cc + '0') && lens.includes(d.length - cc.length - 1)) {
      d = cc + d.slice(cc.length + 1);
      break;
    }
  }
  if (d.startsWith('255')) return /^255[67]\d{8}$/.test(d) ? d : null;
  // Known country codes must have a complete subscriber number.
  for (const [cc, lens] of Object.entries(TRUNK_ZERO)) {
    if (d.startsWith(cc)) return lens.includes(d.length - cc.length) ? d : null;
  }
  // Other countries, international digits only (E.164: 7–15 digits).
  if (/^[1-9]\d{6,14}$/.test(d)) return d;
  return null;
}

export const isValidPhone = raw => normalizePhone(raw) !== null;

export const INVALID_PHONE_MSG =
  'Weka namba sahihi ya WhatsApp na country code, mfano +254 712 345 678, +256 712 345 678 au Tanzania 0712 345 678.';

// Turn a Baileys/WhatsApp pairing failure into a clear Swahili message,
// keeping the raw detail at the end so the real cause is never hidden.
export function pairingErrorMessage(err) {
  const raw = String(err?.message || err || '').trim();
  const status = err?.output?.statusCode ?? err?.statusCode ?? err?.status;
  const low = raw.toLowerCase();
  let msg;
  if (err?.code === 'INVALID_PHONE' || /bad-request|bad request/.test(low) || status === 400) {
    msg = 'WhatsApp imekataa namba hii. Hakikisha namba ni sahihi na ina WhatsApp, kisha jaribu tena.';
  } else if (/rate-overlimit|rate|too many/.test(low) || status === 429) {
    msg = 'WhatsApp imezuia maombi kwa muda (umajaribu mara nyingi). Subiri dakika 5–10 kisha jaribu tena.';
  } else if (status === 401 || /logged out|unauthorized/.test(low)) {
    msg = 'WhatsApp imeondoa kifaa hiki. Tengeneza code mpya kisha unganisha tena.';
  } else if (err?.code === 'SOCKET_CLOSED' || /connection closed|connection terminated|websocket/.test(low)) {
    msg = 'Muunganiko wa WhatsApp umekatika kabla code haijatengenezwa. Jaribu tena.';
  } else if (err?.code === 'READY_TIMEOUT' || /timed out|timeout|qr refs/.test(low) || status === 408) {
    msg = 'Muda umeisha WhatsApp haijajibu. Angalia mtandao wa seva kisha jaribu tena.';
  } else {
    msg = 'Imeshindikana kutengeneza code ya kuunganisha. Jaribu tena baada ya muda mfupi.';
  }
  return raw && !msg.includes(raw) ? `${msg} (${raw})` : msg;
}

export function isRetryablePairingError(err) {
  const raw = String(err?.message || '').toLowerCase();
  const status = err?.output?.statusCode ?? err?.statusCode ?? err?.status;
  if (err?.code === 'INVALID_PHONE' || err?.code === 'SOCKET_CLOSED') return false;
  if (/bad-request|bad request|rate-overlimit/.test(raw) || status === 400 || status === 429 || status === 401) return false;
  return true; // timeouts / transient query failures: try again on the live socket
}
