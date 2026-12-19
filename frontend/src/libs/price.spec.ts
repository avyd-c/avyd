import { describe, expect, it } from "vitest";
import {
  CHART_LOCALE,
  CURRENCY_SUFFIX,
  PRICE_LOCALE,
  PUBLIC_PRICE_LOCALES,
  formatGroupedInput,
  formatNumber,
  formatNumberFor,
  formatPrice,
  formatPriceFor,
  mapLatinDigits,
  normalizeDigits,
  parseNumericInput,
  publicLocaleFor,
} from "./price";

/**
 * The number formatter's contract, pinned. `price.ts` declares itself the one
 * place in the app that decides how a number looks, so its digit folding and
 * its Persian output are tested here instead of through the pages that call
 * it. Pure helpers only, no DOM.
 */

describe("locale contract", () => {
  it("pins the dashboard locale, the chart locale and the currency suffix", () => {
    expect(PRICE_LOCALE).toBe("fa-IR");
    expect(CHART_LOCALE).toBe("en-US");
    expect(CURRENCY_SUFFIX).toBe(" تومان");
  });

  it("resolves a menu language to an Intl locale, falling back to Persian", () => {
    expect(publicLocaleFor("fa")).toBe("fa-IR");
    expect(publicLocaleFor("en")).toBe("en-US");
    expect(publicLocaleFor("ar")).toBe("ar-EG");
    expect(publicLocaleFor("tr")).toBe("tr-TR");
    expect(publicLocaleFor("de")).toBe("fa-IR");
    expect(publicLocaleFor("")).toBe("fa-IR");
    expect(publicLocaleFor(null)).toBe("fa-IR");
    expect(publicLocaleFor(undefined)).toBe("fa-IR");
  });

  it("has a column for exactly the four menu languages", () => {
    expect(Object.keys(PUBLIC_PRICE_LOCALES).sort()).toEqual([
      "ar",
      "en",
      "fa",
      "tr",
    ]);
  });
});

describe("normalizeDigits", () => {
  it.each([
    ["0123456789", "0123456789"],
    ["۰۱۲۳۴۵۶۷۸۹", "0123456789"],
    ["٠١٢٣٤٥٦٧٨٩", "0123456789"],
    ["١٢٣ mixed ۱۲۳", "123123"],
    ["1,850,000", "1850000"],
    ["۱٬۸۵۰٬۰۰۰", "1850000"],
    ["1 850 000", "1850000"],
    ["1_850", "1850"],
    ["۱٫۵", "1.5"],
    ["-۱٫۵", "-1.5"],
    ["+98912", "98912"],
  ])("folds %s into %s", (input, expected) => {
    expect(normalizeDigits(input)).toBe(expected);
  });

  it("keeps one decimal point and a sign only before the first digit", () => {
    expect(normalizeDigits("1.2.3")).toBe("1.23");
    expect(normalizeDigits("-5")).toBe("-5");
    expect(normalizeDigits("5-")).toBe("5");
    expect(normalizeDigits("--5")).toBe("-5");
  });

  it("returns an empty string when no digit remains", () => {
    expect(normalizeDigits("")).toBe("");
    expect(normalizeDigits("abc")).toBe("");
    expect(normalizeDigits("٬، ")).toBe("");
  });
});

describe("mapLatinDigits", () => {
  it.each([
    ["۰۹۱۲۳۴۵۶۷۸۹", "09123456789"],
    ["٠٩١٢٣٤٥٦٧٨٩", "09123456789"],
    ["+۹۸ ۹۱۲", "+98 912"],
    ["+98 912", "+98 912"],
    ["abc", "abc"],
  ])("maps %s in place to %s", (input, expected) => {
    expect(mapLatinDigits(input)).toBe(expected);
  });

  it("keeps every non-digit character, unlike normalizeDigits", () => {
    expect(mapLatinDigits("۰-۱۲")).toBe("0-12");
    expect(normalizeDigits("۰-۱۲")).toBe("012");
  });
});

describe("parseNumericInput", () => {
  it("reads Persian, Arabic-Indic and grouped input as a real number", () => {
    expect(parseNumericInput("1,850,000")).toBe(1850000);
    expect(parseNumericInput("۱۲۳")).toBe(123);
    expect(parseNumericInput("٠١٢")).toBe(12);
    expect(parseNumericInput("-۱٫۵")).toBe(-1.5);
    expect(parseNumericInput("0")).toBe(0);
  });

  it("is 0 for an empty or unreadable box, never NaN", () => {
    expect(parseNumericInput("")).toBe(0);
    expect(parseNumericInput("   ")).toBe(0);
    expect(parseNumericInput("abc")).toBe(0);
  });
});

describe("formatGroupedInput", () => {
  it("regroups a Latin digit string while the user types", () => {
    expect(formatGroupedInput("1850000")).toBe("1,850,000");
    expect(formatGroupedInput("1850000.5")).toBe("1,850,000.5");
    expect(formatGroupedInput("-1850000")).toBe("-1,850,000");
  });

  it("normalizes Persian input first", () => {
    expect(formatGroupedInput("۱۲۳۴")).toBe("1,234");
    expect(formatGroupedInput("۱٬۲۳۴")).toBe("1,234");
  });

  it("is empty for an empty or unreadable string", () => {
    expect(formatGroupedInput("")).toBe("");
    expect(formatGroupedInput("abc")).toBe("");
  });
});

describe("formatNumber", () => {
  it("prints Persian digits and the Persian thousands separator", () => {
    expect(formatNumber(0)).toBe("۰");
    expect(formatNumber(1500)).toBe("۱٬۵۰۰");
    expect(formatNumber(1234567)).toBe("۱٬۲۳۴٬۵۶۷");
    expect(formatNumber(1234567890)).toBe("۱٬۲۳۴٬۵۶۷٬۸۹۰");
  });

  it("prints a fraction with the Persian decimal separator", () => {
    expect(formatNumber(1.5)).toBe("۱٫۵");
  });

  it("never emits a Latin digit", () => {
    for (const value of [0, 7, 1500, 1234.5, -42]) {
      expect(formatNumber(value)).not.toMatch(/[0-9]/);
    }
  });

  it("keeps a negative value negative", () => {
    expect(formatNumber(-42)).toContain("۴۲");
    expect(formatNumber(-42)).toMatch(/[-−]/);
  });

  it("reads a numeric string as the number it names", () => {
    expect(formatNumber("1500")).toBe(formatNumber(1500));
    expect(formatNumber("-42")).toBe(formatNumber(-42));
  });

  it("echoes an unreadable string verbatim instead of hiding it", () => {
    expect(formatNumber("∞")).toBe("∞");
    expect(formatNumber("نامشخص")).toBe("نامشخص");
  });

  it("prints the missing marker when there is nothing to print", () => {
    expect(formatNumber(null)).toBe("—");
    expect(formatNumber(undefined)).toBe("—");
    expect(formatNumber(Number.NaN)).toBe("—");
    expect(formatNumber(Infinity)).toBe("—");
    expect(formatNumber(-Infinity)).toBe("—");
  });

  it("reads an empty string as the zero Number('') gives", () => {
    expect(formatNumber("")).toBe("۰");
  });

  it("round-trips back through normalizeDigits", () => {
    for (const value of [0, 7, 1500, 1234567, 1234.5]) {
      expect(normalizeDigits(formatNumber(value))).toBe(String(value));
    }
  });

  it("round-trips through the numeric field parser", () => {
    // What the user sees can be typed back into a numeric field unchanged.
    for (const value of [0, 7, 1500, 1234.5]) {
      expect(parseNumericInput(formatNumber(value))).toBe(value);
    }
  });

  it("caps fraction digits when a caller asks for it", () => {
    expect(formatNumber(1.26, { maximumFractionDigits: 1 })).toBe("۱٫۳");
    expect(formatNumber(1.234, { maximumFractionDigits: 1 })).toBe("۱٫۲");
    expect(formatNumber(1024, { maximumFractionDigits: 1 })).toBe("۱٬۰۲۴");
  });
});

describe("formatPrice", () => {
  it("appends the toman suffix to the same Persian digits", () => {
    expect(formatPrice(0)).toBe(`۰${CURRENCY_SUFFIX}`);
    expect(formatPrice(1500)).toBe("۱٬۵۰۰ تومان");
    expect(formatPrice(1500)).toBe(`${formatNumber(1500)} تومان`);
  });

  it("keeps the suffix off a missing value", () => {
    expect(formatPrice(null)).toBe("—");
    expect(formatPrice(undefined)).toBe("—");
    expect(formatPrice(Number.NaN)).toBe("—");
  });

  it("echoes an unreadable string with the suffix", () => {
    expect(formatPrice("abc")).toBe("abc تومان");
  });
});

describe("formatNumberFor", () => {
  it("follows the menu language's digits", () => {
    expect(formatNumberFor("fa", 1500)).toBe(formatNumber(1500));
    expect(formatNumberFor("en", 1500)).toBe("1,500");
    expect(formatNumberFor("tr", 1500)).toBe("1.500");
  });

  it("localizes the digits for Arabic as well", () => {
    const out = formatNumberFor("ar", 1500);
    expect(out).not.toMatch(/[0-9]/);
    expect(normalizeDigits(out)).toBe("1500");
  });

  it("falls back to Persian for an unknown language", () => {
    expect(formatNumberFor("de", 1500)).toBe(formatNumber(1500));
    expect(formatNumberFor(null, 1500)).toBe(formatNumber(1500));
    expect(formatNumberFor(undefined, 1500)).toBe(formatNumber(1500));
  });

  it("keeps the same missing and echo rules as formatNumber", () => {
    expect(formatNumberFor("en", null)).toBe("—");
    expect(formatNumberFor("en", "abc")).toBe("abc");
  });
});

describe("formatPriceFor", () => {
  it("uses each language's currency word", () => {
    expect(formatPriceFor("fa", 1500)).toBe("۱٬۵۰۰ تومان");
    expect(formatPriceFor("en", 1500)).toBe("1,500 Toman");
    expect(formatPriceFor("tr", 1500)).toBe("1.500 Toman");
    expect(formatPriceFor("ar", 1500)).toContain("تومان");
  });

  it("dashes a missing value without a suffix", () => {
    expect(formatPriceFor("en", null)).toBe("—");
    expect(formatPriceFor("fa", undefined)).toBe("—");
  });
});
