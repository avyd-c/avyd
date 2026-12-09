/**
 * Iranian mobile numbers are stored and compared in one canonical form:
 * `09` + 9 digits. People type the same number as `+98 912 345 6789`,
 * `00989123456789`, `989123456789`, `9123456789`, with Persian digits or
 * separators, and every login/signup endpoint must agree on the result —
 * the OTP key, the `check-phone` lookup and the user row all use it.
 */

import { toLatinDigits } from './digits';

/**
 * Digits only, with the country code folded to the local `0`. Input that still
 * is not a mobile number keeps its digits (or stays untouched when it has none)
 * so the DTO's `@Matches` reports it with `user.phone_invalid` instead of this
 * helper silently emptying the field.
 */
export function normalizeIranPhone(value: unknown): unknown {
  if (typeof value !== 'string') return value;

  const typed = value.trim();
  let digits = toLatinDigits(typed).replace(/\D/g, '');
  if (!digits) return value;

  if (digits.startsWith('0098')) digits = digits.slice(4);
  else if (digits.startsWith('98')) digits = digits.slice(2);

  if (digits.length === 10 && digits.startsWith('9')) return `0${digits}`;
  if (digits.length === 11 && digits.startsWith('0')) return digits;
  return digits;
}
