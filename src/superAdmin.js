// Super admin / platform owner: unlimited forever, never expires.
// No trial, no paid-until date, no number limit, no used-number block.
// Empowered numbers (.empower, stored in Supabase xbot_settings key
// 'empowered_numbers') are super admins too — unlimited everywhere.
// The cached set below is loaded from settings (Store.loadSettings /
// setSetting, and at the start of every command) so every existing
// isSuperAdmin* check (sessions expiry, numbers limit, Xmirror free,
// owner commands, view-once, moderation exemption) covers them.
export const SUPER_ADMIN_NUMBER = '255780470905';

export const digitsOf = v => String(v || '').split('@')[0].split(':')[0].replace(/\D/g, '');
export const isRootSuperAdminNumber = v => digitsOf(v) === SUPER_ADMIN_NUMBER;

let empowered = new Set();
export function setEmpoweredNumbers(list) {
  empowered = new Set((Array.isArray(list) ? list : [])
    .map(digitsOf).filter(n => n && n !== SUPER_ADMIN_NUMBER));
  return [...empowered];
}
// Sync the cache from a settings object. Only when the key is present, so
// a bare ctx.settings in tests/tools never wipes a loaded list.
export function syncEmpoweredFromSettings(settings) {
  if (settings && Object.prototype.hasOwnProperty.call(settings, 'empowered_numbers')) {
    setEmpoweredNumbers(settings.empowered_numbers);
  }
  return [...empowered];
}
export const empoweredNumbers = () => [...empowered];
export const isEmpoweredNumber = v => empowered.has(digitsOf(v));

export const isSuperAdminNumber = v => isRootSuperAdminNumber(v) || isEmpoweredNumber(v);
// An account is super-admin when its paid/known number is the owner's (or
// an empowered number's), or when the session/number being checked is.
export const isSuperAdminAccount = (account, number = null) =>
  isSuperAdminNumber(number) || isSuperAdminNumber(account?.paid_number)
  || isSuperAdminNumber(account?.phone);
