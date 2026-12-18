/**
 * The verify button of the six-box OTP form (#370).
 *
 * The boxes are their own form rendered inside a parent `<form>`, so the
 * button is `type="button"` and there is no native submit to gate. Pending
 * therefore comes from outside: the user slice's shared flag for the verify
 * thunks (plus the OTP form's own `isSubmitting` while `handleSubmit` runs).
 * This helper is the single decision for "may this tap fire, and what does the
 * button say".
 *
 * PENDING WINS: while a request is in flight the button stays disabled even
 * for a complete code - that is the double-tap guard. A code is only sendable
 * when it is exactly six ASCII digits, the shape `otpDigits` produces and the
 * backend compares against.
 *
 * PURE BY DESIGN: no React, no Redux - the component renders `label` and puts
 * `disabled` on the button, the spec pins the four states.
 */

export const OTP_PENDING_LABEL = "در حال بررسی...";
export const OTP_SUBMIT_LABEL = "تأیید";

export interface OtpSubmitState {
  /** Set on the button; a disabled button cannot fire a second request. */
  disabled: boolean;
  /** The Persian text the button renders. */
  label: string;
}

export function otpSubmitState(
  otp: string | null | undefined,
  pending: boolean
): OtpSubmitState {
  if (pending) return { disabled: true, label: OTP_PENDING_LABEL };
  return {
    disabled: !/^\d{6}$/.test(otp ?? ""),
    label: OTP_SUBMIT_LABEL,
  };
}
