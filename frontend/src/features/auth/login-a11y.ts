import { otpDigits } from "@/libs/otp";
import { formatNumber } from "@/libs/price";

/**
 * Pure decisions behind the login page's OTP accessibility. Kept out of the
 * page so they can be tested without a DOM harness (see `login-a11y.spec.ts`).
 */

/** Accessible name of one OTP box: «رقم ۱ از ۶» (one-based, Persian digits). */
export function otpBoxLabel(index: number, total = 6): string {
  return `رقم ${formatNumber(index + 1)} از ${formatNumber(total)}`;
}

/**
 * Enter in an OTP box submits only once the whole code is present; with fewer
 * digits the handler keeps the field focused instead. The value is folded like
 * every other OTP input, so a Persian-keyboard code counts as complete too.
 */
export function shouldSubmitOtpOnEnter(
  otp: string | null | undefined,
  length = 6
): boolean {
  return otpDigits(otp ?? "", length).length === length;
}
