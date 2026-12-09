import { describe, expect, it } from "vitest";
import { latinDigits, normalizeIranPhone } from "./phone";

describe("normalizeIranPhone", () => {
  it.each([
    ["09123456789", "09123456789"],
    ["۰۹۱۲۳۴۵۶۷۸۹", "09123456789"],
    ["٠٩١٢٣٤٥٦٧٨٩", "09123456789"],
    ["+989123456789", "09123456789"],
    ["+98 912 345 6789", "09123456789"],
    ["+98-912-345-6789", "09123456789"],
    ["+9809123456789", "09123456789"],
    ["00989123456789", "09123456789"],
    ["0098 912 345 6789", "09123456789"],
    ["989123456789", "09123456789"],
    ["9123456789", "09123456789"],
    [" 0912 345 6789 ", "09123456789"],
  ])("folds %s into the canonical 09 form", (input, expected) => {
    expect(normalizeIranPhone(input)).toBe(expected);
  });

  it("leaves an input that is still incomplete for the schema to reject", () => {
    expect(normalizeIranPhone("+98912")).toBe("912");
    expect(normalizeIranPhone("+9891234567890")).toBe("91234567890");
    expect(normalizeIranPhone("0912345678")).toBe("0912345678");
    expect(normalizeIranPhone("abc")).toBe("abc");
    expect(normalizeIranPhone("")).toBe("");
  });
});

describe("latinDigits", () => {
  it.each([
    ["۰۹۱۲۳۴۵۶۷۸۹", "09123456789"],
    ["٠٩١٢٣٤٥٦٧٨٩", "09123456789"],
    ["+۹۸ ۹۱۲ ۳۴۵", "+98 912 345"],
    ["+98 912 345", "+98 912 345"],
  ])("maps %s in place", (input, expected) => {
    expect(latinDigits(input)).toBe(expected);
  });

  it("leaves separators and letters alone", () => {
    expect(latinDigits("۰۹-۱۲ abc")).toBe("09-12 abc");
    expect(latinDigits("")).toBe("");
  });
});
