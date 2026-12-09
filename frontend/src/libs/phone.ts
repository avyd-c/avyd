/**
 * Iranian mobile numbers are stored and compared in one canonical form:
 * `09` + 9 digits. People type the same number as `+98 912 345 6789`,
 * `00989123456789`, `989123456789`, `9123456789`, with Persian digits or
 * separators; the login form folds all of them before the first request so
 * `check-phone`, the OTP and the user lookup see the same value.
 */

import { mapLatinDigits, normalizeDigits } from "@/libs/price";

/**
 * Persian/Arabic-Indic digits → ASCII, leaving `+`, spaces and dashes in place.
 * For the live phone field: the user sees Latin digits while typing, and
 * `normalizeIranPhone` does the wire-level folding on submit.
 */
export function latinDigits(value: string): string {
  return mapLatinDigits(value);
}

export function normalizeIranPhone(value: string): string {
  const typed = value.trim();
  let digits = normalizeDigits(typed).replace(/\D/g, "");
  if (!digits) return value;

  if (digits.startsWith("0098")) digits = digits.slice(4);
  else if (digits.startsWith("98")) digits = digits.slice(2);

  if (digits.length === 10 && digits.startsWith('9')) return `0${digits}`;
  if (digits.length === 11 && digits.startsWith('0')) return digits;
  return digits;
}
