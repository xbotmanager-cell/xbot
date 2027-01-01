// Super admin / platform owner: unlimited forever, never expires.
// No trial, no paid-until date, no number limit, no used-number block.
export const SUPER_ADMIN_NUMBER = '255780470905';

export const digitsOf = v => String(v || '').split('@')[0].split(':')[0].replace(/\D/g, '');
export const isSuperAdminNumber = v => digitsOf(v) === SUPER_ADMIN_NUMBER;
// An account is super-admin when its paid/known number is the owner's, or
// when the session/number being checked is the owner's number.
export const isSuperAdminAccount = (account, number = null) =>
  isSuperAdminNumber(number) || isSuperAdminNumber(account?.paid_number)
  || isSuperAdminNumber(account?.phone);
