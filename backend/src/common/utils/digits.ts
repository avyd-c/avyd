/**
 * Convert Persian (۰-۹) and Arabic-Indic (٠-٩) digits to ASCII (0-9).
 *
 * A Persian keyboard produces Persian digits, which a `\d` regex or a string
 * comparison against a generated code rejects. Normalizing at the input edge is
 * what keeps the rule itself ASCII-only.
 */
export function toLatinDigits(value: string): string;
export function toLatinDigits(value: unknown): unknown;
export function toLatinDigits(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  return value
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
}

/**
 * A one-time code as the server compares it: Latin digits only. Separators,
 * bidi marks (a Persian/Windows keyboard can paste an LRM) and any other
 * character are removed, so `«۱۲۳ ۴۵۶»` and `«123\u200f456»` both reach
 * `OtpService.verifyOtp` as `123456`.
 */
export function otpDigits(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  return toLatinDigits(value).replace(/\D/g, '');
}
