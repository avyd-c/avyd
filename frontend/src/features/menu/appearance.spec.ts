import { describe, expect, it } from "vitest";
import { MENU_THEMES } from "./themes";
import {
  MENU_ACCENTS,
  MENU_ACCENT_INPUTS,
  MENU_ACCENT_OPTIONS,
  MENU_APPEARANCE_AUTO,
  MENU_CARD_STYLES,
  MENU_CARD_STYLE_INPUTS,
  MENU_CARD_STYLE_OPTIONS,
  THEME_DEFAULT_ACCENT,
  THEME_DEFAULT_CARD_STYLE,
  appearanceAfterThemeChange,
  isMenuAccent,
  isMenuCardStyle,
  menuAccentMeta,
  menuCardStyleMeta,
  normalizeMenuAccent,
  normalizeMenuCardStyle,
  resolveMenuAppearance,
} from "./appearance";

/**
 * The appearance resolver is what every renderer and every editor reads, so
 * its fallbacks are pinned here: one wrong normalize repaints a menu, one
 * wrong override flag silently resets an owner's choice.
 */

const UNKNOWN_VALUES: unknown[] = [
  "neon",
  "",
  " ",
  "ESPRESSO",
  null,
  undefined,
  42,
  {},
  ["sky"],
];

describe("guards and normalization", () => {
  it("recognizes only catalog ids", () => {
    for (const id of MENU_ACCENTS) expect(isMenuAccent(id)).toBe(true);
    for (const id of MENU_CARD_STYLES) expect(isMenuCardStyle(id)).toBe(true);
    expect(isMenuAccent("neon")).toBe(false);
    expect(isMenuAccent(null)).toBe(false);
    expect(isMenuCardStyle("cards")).toBe(false);
    expect(isMenuCardStyle(undefined)).toBe(false);
  });

  it("normalizes unknown or blank values to null", () => {
    for (const value of UNKNOWN_VALUES) {
      expect(normalizeMenuAccent(value)).toBeNull();
      expect(normalizeMenuCardStyle(value)).toBeNull();
    }
    for (const id of MENU_ACCENTS) expect(normalizeMenuAccent(id)).toBe(id);
    for (const id of MENU_CARD_STYLES) {
      expect(normalizeMenuCardStyle(id)).toBe(id);
    }
  });

  it("treats the auto write sentinel as following the theme, never as an id", () => {
    expect(MENU_ACCENT_INPUTS).toContain(MENU_APPEARANCE_AUTO);
    expect(MENU_CARD_STYLE_INPUTS).toContain(MENU_APPEARANCE_AUTO);
    expect(isMenuAccent(MENU_APPEARANCE_AUTO)).toBe(false);
    expect(isMenuCardStyle(MENU_APPEARANCE_AUTO)).toBe(false);
    expect(normalizeMenuAccent(MENU_APPEARANCE_AUTO)).toBeNull();
    expect(normalizeMenuCardStyle(MENU_APPEARANCE_AUTO)).toBeNull();
  });

  it("normalizes null and an empty string alike, so a cleared field is no override", () => {
    expect(normalizeMenuAccent("")).toBe(normalizeMenuAccent(null));
    expect(normalizeMenuCardStyle("")).toBe(normalizeMenuCardStyle(null));
  });
});

describe("resolveMenuAppearance", () => {
  it("falls back to each theme's default accent and card style", () => {
    for (const theme of MENU_THEMES) {
      const resolved = resolveMenuAppearance({ theme });
      expect(resolved.theme).toBe(theme);
      expect(resolved.accent).toBe(THEME_DEFAULT_ACCENT[theme]);
      expect(resolved.cardStyle).toBe(THEME_DEFAULT_CARD_STYLE[theme]);
      expect(resolved.accentOverridden).toBe(false);
      expect(resolved.cardStyleOverridden).toBe(false);

      const meta = menuAccentMeta(THEME_DEFAULT_ACCENT[theme]);
      expect(resolved.accentHex).toBe(meta.hex);
      expect(resolved.accentOn).toBe(meta.on);
      expect(resolved.accentOnHex).toBe(meta.onHex);
    }
  });

  it("carries the theme's tone: dark only for midnight", () => {
    for (const theme of MENU_THEMES) {
      expect(resolveMenuAppearance({ theme }).tone).toBe(
        theme === "midnight" ? "dark" : "light"
      );
    }
    expect(resolveMenuAppearance({ theme: "neon" }).tone).toBe("light");
  });

  it("falls back to the classic defaults for a stale theme", () => {
    expect(resolveMenuAppearance({ theme: "neon" })).toMatchObject({
      theme: "classic",
      accent: "espresso",
      cardStyle: "list",
    });
    expect(resolveMenuAppearance({})).toMatchObject({
      theme: "classic",
      accent: "espresso",
      cardStyle: "list",
    });
  });

  it("lets an explicit accent and card style win over the theme defaults", () => {
    const resolved = resolveMenuAppearance({
      theme: "classic",
      accent: "sky",
      cardStyle: "grid",
    });
    expect(resolved.accent).toBe("sky");
    expect(resolved.accentHex).toBe("#0369a1");
    expect(resolved.cardStyle).toBe("grid");
    // An override can equal another theme's default and still be an override.
    expect(
      resolveMenuAppearance({ theme: "classic", accent: "saffron" }).accent
    ).toBe("saffron");
  });

  it("reports exactly which values were overridden", () => {
    expect(resolveMenuAppearance({ theme: "garden" })).toMatchObject({
      accentOverridden: false,
      cardStyleOverridden: false,
    });
    expect(
      resolveMenuAppearance({ theme: "garden", accent: "plum" })
    ).toMatchObject({ accentOverridden: true, cardStyleOverridden: false });
    expect(
      resolveMenuAppearance({ theme: "garden", cardStyle: "compact" })
    ).toMatchObject({ accentOverridden: false, cardStyleOverridden: true });
    // An invalid value follows the theme, so it is not an override.
    expect(
      resolveMenuAppearance({ theme: "garden", accent: "neon", cardStyle: "" })
    ).toMatchObject({
      accent: THEME_DEFAULT_ACCENT.garden,
      cardStyle: THEME_DEFAULT_CARD_STYLE.garden,
      accentOverridden: false,
      cardStyleOverridden: false,
    });
  });
});

describe("appearanceAfterThemeChange", () => {
  it("drops a selection that was the old theme's default", () => {
    expect(
      appearanceAfterThemeChange(
        { theme: "classic", accent: "espresso", cardStyle: "list" },
        "midnight"
      )
    ).toEqual({ theme: "midnight", accent: null, cardStyle: null });
  });

  it("keeps an explicit non-default selection", () => {
    expect(
      appearanceAfterThemeChange(
        { theme: "classic", accent: "sky", cardStyle: "compact" },
        "midnight"
      )
    ).toEqual({ theme: "midnight", accent: "sky", cardStyle: "compact" });
  });

  it("keeps null null: following the theme stays following it", () => {
    expect(
      appearanceAfterThemeChange(
        { theme: "garden", accent: null, cardStyle: null },
        "ocean"
      )
    ).toEqual({ theme: "ocean", accent: null, cardStyle: null });
  });

  it("only compares against the old theme's default, not the new one's", () => {
    // `saffron` is midnight's default; picked on classic it is explicit, so
    // switching to midnight keeps it rather than collapsing it.
    expect(
      appearanceAfterThemeChange(
        { theme: "classic", accent: "saffron", cardStyle: null },
        "midnight"
      )
    ).toEqual({ theme: "midnight", accent: "saffron", cardStyle: null });
  });

  it("resolves to the new theme's defaults once the defaults are dropped", () => {
    const next = appearanceAfterThemeChange(
      { theme: "ocean", accent: "sky", cardStyle: "grid" },
      "sunset"
    );
    expect(resolveMenuAppearance(next)).toMatchObject({
      theme: "sunset",
      accent: THEME_DEFAULT_ACCENT.sunset,
      cardStyle: THEME_DEFAULT_CARD_STYLE.sunset,
      accentOverridden: false,
      cardStyleOverridden: false,
    });
  });
});

describe("catalog integrity", () => {
  it("has unique ids, unique accent hexes, and one meta per id", () => {
    expect(new Set(MENU_ACCENTS).size).toBe(MENU_ACCENTS.length);
    expect(new Set(MENU_CARD_STYLES).size).toBe(MENU_CARD_STYLES.length);
    expect(MENU_ACCENT_OPTIONS.map((option) => option.id)).toEqual([
      ...MENU_ACCENTS,
    ]);
    expect(MENU_CARD_STYLE_OPTIONS.map((option) => option.id)).toEqual([
      ...MENU_CARD_STYLES,
    ]);
    expect(new Set(MENU_ACCENT_OPTIONS.map((option) => option.hex)).size).toBe(
      MENU_ACCENT_OPTIONS.length
    );
  });

  it("gives every accent a Persian label, a hex and a matching text colour", () => {
    for (const option of MENU_ACCENT_OPTIONS) {
      expect(option.label).not.toBe("");
      expect(option.description).not.toBe("");
      expect(option.hex).toMatch(/^#[0-9a-f]{6}$/i);
      expect(option.onHex).toBe(option.on === "light" ? "#ffffff" : "#1c1917");
      expect(menuAccentMeta(option.id)).toBe(option);
    }
    for (const option of MENU_CARD_STYLE_OPTIONS) {
      expect(option.label).not.toBe("");
      expect(option.description).not.toBe("");
      expect(menuCardStyleMeta(option.id)).toBe(option);
    }
  });

  it("defaults every theme to a catalog accent and card style", () => {
    expect(Object.keys(THEME_DEFAULT_ACCENT).sort()).toEqual(
      [...MENU_THEMES].sort()
    );
    expect(Object.keys(THEME_DEFAULT_CARD_STYLE).sort()).toEqual(
      [...MENU_THEMES].sort()
    );
    for (const theme of MENU_THEMES) {
      expect(MENU_ACCENTS).toContain(THEME_DEFAULT_ACCENT[theme]);
      expect(MENU_CARD_STYLES).toContain(THEME_DEFAULT_CARD_STYLE[theme]);
    }
  });
});

/* ------------------------------------------------- text contrast (WCAG AA) */

/** Relative luminance of `#rrggbb`; pure and local to the spec. */
function luminance(hex: string): number {
  const channel = (raw: number) => {
    const c = raw / 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe("accent text contrast", () => {
  it("keeps every accent readable as small text on a white surface", () => {
    for (const accent of MENU_ACCENT_OPTIONS) {
      // 4.5:1 is WCAG AA for normal text; the price line is small text.
      expect(contrast(accent.textHex, "#ffffff"), accent.id).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("keeps the on-accent text readable on the accent fill", () => {
    for (const accent of MENU_ACCENT_OPTIONS) {
      expect(contrast(accent.onHex, accent.hex), accent.id).toBeGreaterThanOrEqual(3);
    }
  });
});
