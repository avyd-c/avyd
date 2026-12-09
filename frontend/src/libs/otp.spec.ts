import { describe, expect, it } from "vitest";
import { otpDigits } from "./otp";

describe("otpDigits", () => {
  it.each([
    ["۱۲۳۴۵۶", "123456"],
    ["١٢٣٤٥٦", "123456"],
    ["123456", "123456"],
    ["۱۲۳ ۴۵۶", "123456"],
    ["۱۲-۳۴-۵۶", "123456"],
    [" ۱۲۳۴۵۶ ", "123456"],
  ])("folds %s to six ASCII digits", (input, expected) => {
    expect(otpDigits(input)).toBe(expected);
  });

  it("takes one digit for a single box and keeps the limit", () => {
    expect(otpDigits("۵")).toBe("5");
    expect(otpDigits("۵", 1)).toBe("5");
    expect(otpDigits("۱۲۳۴۵۶۷", 6)).toBe("123456");
  });

  it("returns nothing for input with no digit", () => {
    expect(otpDigits("")).toBe("");
    expect(otpDigits("abc")).toBe("");
    expect(otpDigits("٪")).toBe("");
  });
});
