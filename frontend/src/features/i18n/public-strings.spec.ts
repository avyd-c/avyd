import { describe, it, expect } from "vitest";
import {
  PUBLIC_STRINGS,
  formatString,
  publicStrings,
} from "./public-strings";

/**
 * The customer-facing dictionary: four columns that must never drift apart.
 * A key missing in `en`/`ar`/`tr` renders `undefined` on that surface, and a
 * missing placeholder value must show up — not disappear. Pure helpers only —
 * see `CONVENTIONS-frontend.md`.
 */

const LOCALES = ["fa", "en", "ar", "tr"] as const;

describe("PUBLIC_STRINGS", () => {
  it("covers the same keys in all four locales", () => {
    const reference = Object.keys(PUBLIC_STRINGS.fa).sort();
    expect(reference.length).toBeGreaterThan(0);

    for (const locale of LOCALES) {
      expect(Object.keys(PUBLIC_STRINGS[locale]).sort()).toEqual(reference);
    }
  });

  it("has no empty value in any locale", () => {
    for (const locale of LOCALES) {
      for (const [key, value] of Object.entries(PUBLIC_STRINGS[locale])) {
        expect(value, `${locale}.${key}`).not.toBe("");
      }
    }
  });

  it("has no leftover Persian in the non-fa locales", () => {
    const persian = /[\u0600-\u06FF]/;
    for (const locale of ["en", "ar", "tr"] as const) {
      for (const [key, value] of Object.entries(PUBLIC_STRINGS[locale])) {
        // Arabic shares the script with Persian, so this guard only applies to
        // the two Latin-script locales.
        if (locale === "ar") continue;
        expect(value, `${locale}.${key}`).not.toMatch(persian);
      }
    }
  });

  it("derives the same placeholders per key across locales", () => {
    const placeholders = (template: string) =>
      [...template.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();

    for (const key of Object.keys(PUBLIC_STRINGS.fa)) {
      const expected = placeholders(
        PUBLIC_STRINGS.fa[key as keyof (typeof PUBLIC_STRINGS)["fa"]]
      );
      for (const locale of LOCALES) {
        expect(
          placeholders(
            PUBLIC_STRINGS[locale][
              key as keyof (typeof PUBLIC_STRINGS)[typeof locale]
            ]
          ),
          `${locale}.${key}`
        ).toEqual(expected);
      }
    }
  });
});

describe("publicStrings", () => {
  it("returns the requested locale", () => {
    expect(publicStrings("en")).toBe(PUBLIC_STRINGS.en);
    expect(publicStrings("tr")).toBe(PUBLIC_STRINGS.tr);
  });

  it("falls back to fa for unknown, empty or missing languages", () => {
    expect(publicStrings("xx")).toBe(PUBLIC_STRINGS.fa);
    expect(publicStrings("")).toBe(PUBLIC_STRINGS.fa);
    expect(publicStrings(null)).toBe(PUBLIC_STRINGS.fa);
    expect(publicStrings(undefined)).toBe(PUBLIC_STRINGS.fa);
  });
});

describe("formatString", () => {
  it("replaces every placeholder", () => {
    expect(formatString("«{name}» از سبد حذف شد", { name: "پیتزا" })).toBe(
      "«پیتزا» از سبد حذف شد"
    );
  });

  it("leaves a placeholder with no value in place, so a typo shows up", () => {
    expect(formatString("{count} آیتم", {})).toBe("{count} آیتم");
  });

  it("prints numbers as-is", () => {
    expect(formatString("{count} items", { count: 3 })).toBe("3 items");
  });
});
