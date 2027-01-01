import { describe, it, expect } from "vitest";
import { matchesSearchText, normalizeSearchText } from "./search-text";

describe("normalizeSearchText", () => {
  it("trims and collapses whitespace", () => {
    expect(normalizeSearchText("  قهوه   تلخ  ")).toBe("قهوه تلخ");
    expect(normalizeSearchText("\t نسکافه\n")).toBe("نسکافه");
  });

  it("maps Arabic yeh and kaf to their Persian forms", () => {
    // ي (U+064A) -> ی (U+06CC), ك (U+0643) -> ک (U+06A9)
    expect(normalizeSearchText("يك قهوه")).toBe("یک قهوه");
    expect(normalizeSearchText("كافه")).toBe("کافه");
  });

  it("turns ZWNJ into a space and collapses the result", () => {
    expect(normalizeSearchText("می‌خواهم قهوه")).toBe("می خواهم قهوه");
    expect(normalizeSearchText("نیم‌فاصله")).toBe("نیم فاصله");
  });

  it("lowercases Latin letters", () => {
    expect(normalizeSearchText("LaTTe")).toBe("latte");
    expect(normalizeSearchText("  ESPRESSO ")).toBe("espresso");
  });

  it("reads nullish input as empty", () => {
    expect(normalizeSearchText(null)).toBe("");
    expect(normalizeSearchText(undefined)).toBe("");
    expect(normalizeSearchText("")).toBe("");
    expect(normalizeSearchText("   ")).toBe("");
  });
});

describe("matchesSearchText", () => {
  it("matches after normalization on both sides", () => {
    expect(matchesSearchText("كافه لاته", "کافه")).toBe(true);
    expect(matchesSearchText("نیم‌فاصله", "نیم فاصله")).toBe(true);
    expect(matchesSearchText("Latte", "LAT")).toBe(true);
  });

  it("matches everything for an empty query and nothing else for a miss", () => {
    expect(matchesSearchText("قهوه", "")).toBe(true);
    expect(matchesSearchText("قهوه", "چای")).toBe(false);
  });
});

describe("normalizeSearchText digits and tatweel", () => {
  it("folds Persian and Arabic-Indic digits to Latin", () => {
    expect(normalizeSearchText("پیتزا ۲ نفره")).toBe("پیتزا 2 نفره");
    expect(normalizeSearchText("پیتزا ٢ نفره")).toBe("پیتزا 2 نفره");
    expect(matchesSearchText("پیتزا 2 نفره", "پیتزا ۲")).toBe(true);
  });

  it("drops tatweel so stretched text still matches", () => {
    const stretched = "قه" + String.fromCharCode(0x640) + String.fromCharCode(0x640) + "وه";
    expect(normalizeSearchText(stretched)).toBe("قهوه");
    expect(matchesSearchText("قهوه لاته", stretched)).toBe(true);
  });
});
