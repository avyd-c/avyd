import { describe, expect, it } from "vitest";
import {
  appearanceChanged,
  appearanceFromMenu,
  appearanceSummary,
  appearanceUpdatePayload,
  previewItemsFor,
  resolvedAccentOf,
  resolvedCardStyleOf,
  withAlpha,
} from "./appearance-state";
import { THEME_DEFAULT_ACCENT, THEME_DEFAULT_CARD_STYLE } from "@/features/menu/appearance";

/**
 * The appearance editors decide what the owner sees and what is sent, so the
 * normalization and the omitted-vs-explicit rule are pinned here: one wrong
 * normalize silently repaints a menu, one wrong payload overwrites an override.
 */

describe("appearanceFromMenu", () => {
  it("reads a loaded menu as its normalized selection", () => {
    expect(
      appearanceFromMenu({
        theme: "midnight",
        accent: "rose",
        cardStyle: "compact",
      })
    ).toEqual({ theme: "midnight", accent: "rose", cardStyle: "compact" });
  });

  it("reads unknown values as following the theme", () => {
    expect(
      appearanceFromMenu({
        theme: "neon",
        accent: "neon",
        cardStyle: "masonry",
      })
    ).toEqual({ theme: "classic", accent: null, cardStyle: null });
  });

  it("treats a missing menu like a fresh classic one", () => {
    expect(appearanceFromMenu(null)).toEqual({
      theme: "classic",
      accent: null,
      cardStyle: null,
    });
    expect(appearanceFromMenu(undefined)).toEqual(appearanceFromMenu({}));
  });
});

describe("resolvedAccentOf / resolvedCardStyleOf", () => {
  it("falls back to the theme default while the selection follows the theme", () => {
    expect(resolvedAccentOf({ theme: "garden", accent: null })).toBe(
      THEME_DEFAULT_ACCENT.garden
    );
    expect(resolvedCardStyleOf({ theme: "garden", cardStyle: null })).toBe(
      THEME_DEFAULT_CARD_STYLE.garden
    );
  });

  it("keeps an explicit pick over the theme default", () => {
    expect(resolvedAccentOf({ theme: "garden", accent: "plum" })).toBe("plum");
    expect(resolvedCardStyleOf({ theme: "garden", cardStyle: "compact" })).toBe(
      "compact"
    );
  });
});

describe("appearanceChanged", () => {
  const base = appearanceFromMenu({
    theme: "classic",
    accent: "sky",
    cardStyle: "grid",
  });

  it("is false for an identical selection", () => {
    expect(appearanceChanged({ ...base }, base)).toBe(false);
  });

  it("is true for a theme, accent or card-style move", () => {
    expect(appearanceChanged({ ...base, theme: "ocean" }, base)).toBe(true);
    expect(appearanceChanged({ ...base, accent: "plum" }, base)).toBe(true);
    expect(appearanceChanged({ ...base, cardStyle: "list" }, base)).toBe(true);
  });

  it("counts going back to following the theme as a change", () => {
    expect(appearanceChanged({ ...base, accent: null }, base)).toBe(true);
    expect(
      appearanceChanged({ ...base, cardStyle: null }, base)
    ).toBe(true);
  });
});

describe("appearanceUpdatePayload", () => {
  it("always sends the theme and spells a reset as auto", () => {
    const payload = appearanceUpdatePayload("menu-1", {
      theme: "sunset",
      accent: null,
      cardStyle: null,
    });
    // `auto` is the clear operation: omitting the fields would keep a stored
    // override the owner just reset to the theme default.
    expect(payload).toEqual({
      id: "menu-1",
      theme: "sunset",
      accent: "auto",
      cardStyle: "auto",
    });
  });

  it("carries explicit picks verbatim", () => {
    expect(
      appearanceUpdatePayload("menu-1", {
        theme: "midnight",
        accent: "saffron",
        cardStyle: "grid",
      })
    ).toEqual({
      id: "menu-1",
      theme: "midnight",
      accent: "saffron",
      cardStyle: "grid",
    });
  });

  it("never echoes translations: the wire field is optional and stale rows would replace", () => {
    const payload = appearanceUpdatePayload("menu-1", {
      theme: "classic",
      accent: "espresso",
      cardStyle: "list",
    });
    expect("translations" in payload).toBe(false);
  });
});

describe("appearanceSummary", () => {
  it("prints the resolved labels and flags what was overridden", () => {
    expect(
      appearanceSummary({ theme: "ocean", accent: null, cardStyle: null })
    ).toMatchObject({
      theme: "ocean",
      accent: THEME_DEFAULT_ACCENT.ocean,
      cardStyle: THEME_DEFAULT_CARD_STYLE.ocean,
      themeLabel: "اقیانوس",
      accentLabel: "آسمانی",
      cardStyleLabel: "شبکه‌ای",
      accentOverridden: false,
      cardStyleOverridden: false,
    });
  });

  it("reports an explicit override even when it equals another theme's default", () => {
    expect(
      appearanceSummary({ theme: "classic", accent: "saffron", cardStyle: "grid" })
    ).toMatchObject({
      accent: "saffron",
      accentOverridden: true,
      cardStyleOverridden: true,
    });
  });
});

describe("withAlpha", () => {
  it("appends the alpha byte to a six-digit hex", () => {
    expect(withAlpha("#6f4a32", 0.2)).toBe("#6f4a3233");
    expect(withAlpha("#6f4a32", 1)).toBe("#6f4a32ff");
    expect(withAlpha("#6F4A32", 0)).toBe("#6F4A3200");
  });

  it("replaces an existing alpha instead of stacking another", () => {
    expect(withAlpha("#6f4a32ff", 0.5)).toBe("#6f4a3280");
  });

  it("clamps out-of-range alpha", () => {
    expect(withAlpha("#000000", -1)).toBe("#00000000");
    expect(withAlpha("#000000", 2)).toBe("#000000ff");
  });

  it("returns a non-hex value unchanged rather than guessing", () => {
    expect(withAlpha("red", 0.5)).toBe("red");
    expect(withAlpha("#fff", 0.5)).toBe("#fff");
  });
});

describe("previewItemsFor", () => {
  const cappuccino = { name: "کاپوچینو", price: 85000 };
  const latte = { name: "لاته", price: 95000 };
  const mocha = { name: "موکا", price: 105000 };

  it("falls back to the two sample items only when the category is empty", () => {
    const fallback = previewItemsFor(undefined);
    expect(fallback.map((item) => item.name)).toEqual(["کاپوچینو", "لاته"]);
    expect(previewItemsFor([])).toEqual(fallback);
    expect(previewItemsFor(null)).toEqual(fallback);
  });

  it("renders exactly one real item and never appends a sample", () => {
    expect(previewItemsFor([cappuccino])).toEqual([cappuccino]);
  });

  it("keeps the first two real items", () => {
    expect(previewItemsFor([latte, mocha])).toEqual([latte, mocha]);
    expect(previewItemsFor([latte, mocha, cappuccino])).toEqual([latte, mocha]);
  });

  it("returns a new array and leaves the caller's list untouched", () => {
    const items = [latte, mocha, cappuccino];
    const preview = previewItemsFor(items);
    expect(preview).not.toBe(items);
    expect(items).toEqual([latte, mocha, cappuccino]);
  });
});
