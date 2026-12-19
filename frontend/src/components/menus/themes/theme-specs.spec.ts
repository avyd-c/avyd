import { describe, expect, it } from "vitest";
import { MENU_THEMES, MENU_THEME_OPTIONS } from "@/features/menu/themes";
import { MENU_CARD_STYLES } from "@/features/menu/appearance";
import { PUBLIC_STRINGS } from "@/features/i18n/public-strings";
import { THEME_SPECS, itemCardLayout, themeSpec } from "./theme-specs";

/**
 * The theme catalog is the renderer's only palette source, so its invariants
 * are pinned purely: one spec per theme, every token a real class string, every
 * footer key translated in all four locales, and one layout per card style.
 */

const LOCALES = ["fa", "en", "ar", "tr"] as const;

/** Tokens the renderer reads unconditionally; none may be blank. */
const REQUIRED_TOKENS = [
  "page",
  "container",
  "header",
  "headerInner",
  "heroFrame",
  "heroFallback",
  "kicker",
  "title",
  "description",
  "searchBox",
  "searchInput",
  "searchIcon",
  "filterBar",
  "pillActive",
  "pillIdle",
  "main",
  "section",
  "sectionHeader",
  "sectionTitle",
  "sectionCount",
  "categoryImage",
  "categoryFallback",
  "cardSurface",
  "itemHover",
  "rowAccent",
  "divider",
  "heading",
  "muted",
  "thumb",
  "thumbFallback",
  "unavailable",
  "footer",
  "footerText",
  "footerKey",
] as const;

describe("THEME_SPECS", () => {
  it("has exactly one spec per theme, with no extras", () => {
    expect(Object.keys(THEME_SPECS).sort()).toEqual([...MENU_THEMES].sort());
    for (const id of MENU_THEMES) {
      expect(THEME_SPECS[id].id).toBe(id);
      expect(themeSpec(id)).toBe(THEME_SPECS[id]);
    }
  });

  it("falls back to classic for stale or missing values, like normalizeMenuTheme", () => {
    expect(themeSpec("neon")).toBe(THEME_SPECS.classic);
    expect(themeSpec(undefined)).toBe(THEME_SPECS.classic);
    expect(themeSpec(null)).toBe(THEME_SPECS.classic);
  });

  it("carries the catalog's tone, so midnight stays the only dark theme", () => {
    for (const id of MENU_THEMES) {
      const meta = MENU_THEME_OPTIONS.find((option) => option.id === id);
      expect(THEME_SPECS[id].tone, id).toBe(meta?.tone);
    }
    expect(
      MENU_THEMES.filter((id) => THEME_SPECS[id].tone === "dark")
    ).toEqual(["midnight"]);
  });

  it("gives every theme a non-empty value for every required token", () => {
    for (const id of MENU_THEMES) {
      const spec = THEME_SPECS[id];
      for (const token of REQUIRED_TOKENS) {
        expect(String(spec[token]).trim(), `${id}.${token}`).not.toBe("");
      }
      // Every string-valued field is real too (no accidental "").
      for (const [key, value] of Object.entries(spec)) {
        if (typeof value === "string") {
          expect(value.trim(), `${id}.${key}`).not.toBe("");
        }
      }
      expect(spec.filterMinCategories, `${id}.filterMinCategories`).toBeGreaterThanOrEqual(1);
    }
  });

  it("points every footer key at an existing, translated footer line", () => {
    for (const id of MENU_THEMES) {
      const spec = THEME_SPECS[id];
      for (const locale of LOCALES) {
        const template = PUBLIC_STRINGS[locale][spec.footerKey];
        expect(template, `${locale}.${spec.footerKey}`).toBeTruthy();
        expect(template, `${locale}.${spec.footerKey}`).toContain("{name}");
      }
    }
    // One footer per theme: no theme silently reuses another's line.
    expect(
      new Set(MENU_THEMES.map((id) => THEME_SPECS[id].footerKey)).size
    ).toBe(MENU_THEMES.length);
  });

  it("points every kicker at an existing dictionary key", () => {
    for (const id of MENU_THEMES) {
      const key = THEME_SPECS[id].kickerKey;
      if (key) expect(PUBLIC_STRINGS.fa[key], `${id}.${key}`).toBeTruthy();
    }
  });

  it("keeps the six themes visually distinct and covers all three header compositions", () => {
    expect(new Set(MENU_THEMES.map((id) => THEME_SPECS[id].page)).size).toBe(
      MENU_THEMES.length
    );
    expect(
      new Set(MENU_THEMES.map((id) => THEME_SPECS[id].headerLayout))
    ).toEqual(new Set(["centered", "banner", "overlay"]));
  });
});

describe("itemCardLayout", () => {
  it("maps each card style to its own variant", () => {
    for (const style of MENU_CARD_STYLES) {
      const layout = itemCardLayout(style);
      expect(layout.variant).toBe(style);
      expect(layout.items).not.toBe("");
      expect(layout.card).not.toBe("");
      expect(layout.thumbnail).not.toBe("");
      expect(layout.description).not.toBe("");
      expect(layout.thumbnailWidth).toBeGreaterThan(0);
      expect(layout.thumbnailHeight).toBeGreaterThan(0);
    }
  });

  it("pins the three layouts the contract names", () => {
    expect(itemCardLayout("grid").items).toBe(
      "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4"
    );
    expect(itemCardLayout("list").thumbnail).toContain("w-20 h-20");
    expect(itemCardLayout("compact").thumbnail).toContain("w-12 h-12");
    expect(itemCardLayout("compact").description).toBe("line-clamp-1");
  });

  it("returns a stable object, so a memoized row is not invalidated per render", () => {
    expect(itemCardLayout("grid")).toBe(itemCardLayout("grid"));
  });
});
