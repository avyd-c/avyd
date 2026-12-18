import { forgotPasswordSchema } from "./schemas";

/** The two visible steps of `ChangePasswordForm`. */
export type PasswordStep = "setPassword" | "forgotPassword";

/** The wire body of `POST /auth/forgot-password`. */
export interface ForgotPasswordBody {
  phonenumber: string;
  otp: string;
  password: string;
}

export type ForgotPasswordDecision =
  | { ready: true; body: ForgotPasswordBody }
  | { ready: false; message: string };

/**
 * The forgot-password DTO names the new password `password`, but this step's
 * form field is `newPassword` (#367). Map server field errors onto the field
 * that is actually rendered; every other name passes through untouched
 * (`otp`/`phonenumber` belong to the OTP boxes or the form root).
 */
export function forgotPasswordFieldName(name: string): string {
  return name === "password" ? "newPassword" : name;
}

/**
 * What a submit on the forgot-password step should do (#367).
 *
 * The OTP boxes are their own form, so the new-password form only knows the
 * code through `ValidationOtp`'s `onChange`. A submit can therefore arrive
 * with a partial code; block it with a message instead of dispatching a
 * request the backend will reject. PURE BY DESIGN: no React, no Redux - the
 * form renders `message` and dispatches `body` when `ready`.
 */
export function forgotPasswordSubmit(
  phonenumber: string,
  otp: string,
  newPassword: string
): ForgotPasswordDecision {
  if (!/^\d{6}$/.test(otp)) {
    return { ready: false, message: "کد ۶ رقمی را وارد کنید" };
  }
  const parsed = forgotPasswordSchema.safeParse({ newPassword });
  if (!parsed.success) {
    return {
      ready: false,
      message: parsed.error.issues[0]?.message ?? "رمز عبور جدید معتبر نیست",
    };
  }
  return {
    ready: true,
    body: { phonenumber, otp, password: parsed.data.newPassword },
  };
}
