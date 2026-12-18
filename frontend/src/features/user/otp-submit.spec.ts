import { describe, expect, it } from "vitest";
import {
  OTP_PENDING_LABEL,
  OTP_SUBMIT_LABEL,
  otpSubmitState,
} from "./otp-submit";

const OTP = "123456";

describe("otpSubmitState (#370)", () => {
  it("idle: a complete code enables the verify button", () => {
    expect(otpSubmitState(OTP, false)).toEqual({
      disabled: false,
      label: OTP_SUBMIT_LABEL,
    });
  });

  it("pending: the button is disabled and shows the Persian pending text", () => {
    expect(otpSubmitState(OTP, true)).toEqual({
      disabled: true,
      label: OTP_PENDING_LABEL,
    });
  });

  it("double-tap guard: only the first tap of a sequence can fire", () => {
    // A tap fires only while the button is enabled. The first tap starts the
    // request; every later tap in the sequence lands while it is pending.
    const fired = [false, true, true, true].map(
      (pending) => !otpSubmitState(OTP, pending).disabled
    );
    expect(fired).toEqual([true, false, false, false]);
  });

  it("invalid OTP: empty, short, long, non-digit and missing are disabled", () => {
    for (const otp of [
      "",
      "12345",
      "1234567",
      "12345a",
      "abcdef",
      // The boxes fold Persian digits to ASCII via `otpDigits`; a raw Persian
      // code never reaches the wire.
      "۱۲۳۴۵۶",
      null,
      undefined,
    ]) {
      expect(otpSubmitState(otp, false)).toEqual({
        disabled: true,
        label: OTP_SUBMIT_LABEL,
      });
    }
  });

  it("pending with an incomplete code still reads as pending", () => {
    expect(otpSubmitState("12", true)).toEqual({
      disabled: true,
      label: OTP_PENDING_LABEL,
    });
  });
});
