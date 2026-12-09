import { normalizeDigits } from "@/libs/price";

/**
 * The OTP is six ASCII digits. A Persian/Arabic keyboard (or a pasted
 * «۱۲۳ ۴۵۶») must not be rejected at the input, so fold it to Latin and keep
 * at most `limit` digits — one box takes one, a paste takes six.
 */
export function otpDigits(value: string, limit = 6): string {
  return normalizeDigits(value).replace(/\D/g, "").slice(0, limit);
}
