import { describe, expect, it } from "vitest";
import { formatNumber, formatPrice } from "./format";

describe("formatNumber", () => {
  it("formats a number in Persian digits with the thousands separator", () => {
    expect(formatNumber(1234567)).toBe("۱٬۲۳۴٬۵۶۷");
  });

  it("formats zero as the Persian digit", () => {
    expect(formatNumber(0)).toBe("۰");
  });

  it("formats a numeric string", () => {
    expect(formatNumber("1850000")).toBe("۱٬۸۵۰٬۰۰۰");
  });

  it("echoes a non-numeric string verbatim", () => {
    expect(formatNumber("abc")).toBe("abc");
  });

  it("prints the missing-value dash for null/undefined", () => {
    expect(formatNumber(null)).toBe("—");
    expect(formatNumber(undefined)).toBe("—");
  });
});

describe("formatPrice", () => {
  it("appends the تومان suffix to the formatted number", () => {
    expect(formatPrice(1850000)).toBe("۱٬۸۵۰٬۰۰۰ تومان");
  });

  it("prints the missing-value dash when there is no value", () => {
    expect(formatPrice(null)).toBe("—");
    expect(formatPrice(undefined)).toBe("—");
  });

  it("echoes a non-numeric string with the suffix", () => {
    expect(formatPrice("abc")).toBe("abc تومان");
  });
});
