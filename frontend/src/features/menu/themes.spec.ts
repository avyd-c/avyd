import { describe, expect, it } from "vitest";
import {
  DEFAULT_MENU_THEME,
  MENU_THEMES,
  MENU_THEME_OPTIONS,
  isDarkMenuTheme,
  isMenuTheme,
  normalizeMenuTheme,
} from "./themes";

/**
 * The theme vocabulary is the base every appearance decision sits on: a wrong
 * normalize or a wrong dark classification repaints a whole public menu.
 */
describe("menu themes", () => {
  it("knows all six themes and nothing else", () => {
    expect([...MENU_THEMES]).toEqual([
      "classic",
      "midnight",
      "garden",
      "ocean",
      "blossom",
      "sunset",
    ]);
    for (const id of MENU_THEMES) {
      expect(isMenuTheme(id)).toBe(true);
      expect(normalizeMenuTheme(id)).toBe(id);
    }
    expect(isMenuTheme("neon")).toBe(false);
    expect(isMenuTheme(undefined)).toBe(false);
    expect(isMenuTheme(42)).toBe(false);
  });

  it("normalizes every unknown value to the default theme", () => {
    expect(normalizeMenuTheme("neon")).toBe(DEFAULT_MENU_THEME);
    expect(normalizeMenuTheme(null)).toBe(DEFAULT_MENU_THEME);
    expect(normalizeMenuTheme("")).toBe(DEFAULT_MENU_THEME);
    expect(normalizeMenuTheme({ theme: "midnight" })).toBe(DEFAULT_MENU_THEME);
  });

  it("is dark only for midnight, for every theme in the catalog", () => {
    for (const id of MENU_THEMES) {
      expect(isDarkMenuTheme(id)).toBe(id === "midnight");
    }
    expect(isDarkMenuTheme(undefined)).toBe(false);
    expect(isDarkMenuTheme("neon")).toBe(false);
  });

  it("has one metadata entry per theme with a tone and a four-colour preview", () => {
    expect(MENU_THEME_OPTIONS.map((option) => option.id)).toEqual([
      ...MENU_THEMES,
    ]);
    for (const option of MENU_THEME_OPTIONS) {
      expect(option.tone).toBe(option.id === "midnight" ? "dark" : "light");
      expect(option.preview.background).toMatch(/^#[0-9a-f]{6}$/i);
      expect(option.preview.surface).toMatch(/^#[0-9a-f]{6}$/i);
      expect(option.preview.text).toMatch(/^#[0-9a-f]{6}$/i);
      expect(option.preview.accent).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });
});
