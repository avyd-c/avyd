import { describe, expect, it } from "vitest";
import { otpBoxLabel, shouldSubmitOtpOnEnter } from "./login-a11y";

describe("otpBoxLabel", () => {
  it("names each box in Persian, one-based out of six", () => {
    expect(otpBoxLabel(0)).toBe("رقم ۱ از ۶");
    expect(otpBoxLabel(2)).toBe("رقم ۳ از ۶");
    expect(otpBoxLabel(5)).toBe("رقم ۶ از ۶");
  });

  it("keeps the total configurable", () => {
    expect(otpBoxLabel(0, 4)).toBe("رقم ۱ از ۴");
  });
});

describe("shouldSubmitOtpOnEnter", () => {
  it("submits only when six digits are present", () => {
    expect(shouldSubmitOtpOnEnter("123456")).toBe(true);
    expect(shouldSubmitOtpOnEnter("12345")).toBe(false);
    expect(shouldSubmitOtpOnEnter("")).toBe(false);
    expect(shouldSubmitOtpOnEnter(undefined)).toBe(false);
  });

  it("folds Persian digits before deciding", () => {
    expect(shouldSubmitOtpOnEnter("۱۲۳۴۵۶")).toBe(true);
    expect(shouldSubmitOtpOnEnter("۱۲۳۴۵")).toBe(false);
  });

  it("ignores extra digits beyond the code length", () => {
    expect(shouldSubmitOtpOnEnter("1234567")).toBe(true);
  });
});
