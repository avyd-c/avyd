import { describe, expect, it } from "vitest";
import {
  isThemeChoiceSelected,
  parseThemeChoice,
  themeChoiceLabel,
  THEME_CHOICES,
} from "./theme-choice";

/**
 * The appearance page reads the theme from `next-themes` instead of local
 * state, so these lock the rules that keep the selected option honest: the
 * stored preference wins, nothing is pressed before hydration, and «خودکار»
 * names the mode the OS resolved to.
 */
describe("appearance theme choice", () => {
  it("offers exactly روشن/تاریک/خودکار in display order", () => {
    expect([...THEME_CHOICES]).toEqual(["light", "dark", "system"]);
    expect(THEME_CHOICES.map((choice) => themeChoiceLabel(choice))).toEqual([
      "روشن",
      "تاریک",
      "خودکار",
    ]);
  });

  it("keeps a stored preference verbatim", () => {
    for (const choice of THEME_CHOICES) {
      expect(parseThemeChoice(choice)).toBe(choice);
    }
  });

  it("returns undefined before hydration or for a stale value", () => {
    expect(parseThemeChoice(undefined)).toBeUndefined();
    expect(parseThemeChoice(null)).toBeUndefined();
    expect(parseThemeChoice("")).toBeUndefined();
    expect(parseThemeChoice("midnight")).toBeUndefined();
    expect(parseThemeChoice("LIGHT")).toBeUndefined();
  });

  it("selects exactly the stored option", () => {
    expect(isThemeChoiceSelected("dark", "dark")).toBe(true);
    expect(isThemeChoiceSelected("light", "dark")).toBe(false);
    expect(isThemeChoiceSelected("system", "dark")).toBe(false);
    expect(isThemeChoiceSelected("system", "system")).toBe(true);
  });

  it("presses nothing until the provider reports the theme", () => {
    for (const choice of THEME_CHOICES) {
      expect(isThemeChoiceSelected(choice, undefined)).toBe(false);
    }
  });

  it("names the resolved mode on خودکار", () => {
    expect(themeChoiceLabel("system", "dark")).toBe("خودکار (تاریک)");
    expect(themeChoiceLabel("system", "light")).toBe("خودکار (روشن)");
    expect(themeChoiceLabel("system", undefined)).toBe("خودکار");
    expect(themeChoiceLabel("dark", "light")).toBe("تاریک");
    expect(themeChoiceLabel("light", "dark")).toBe("روشن");
  });
});
