import { describe, expect, it } from "vitest";
import {
  nextThemeMode,
  parseThemeMode,
  themeModeIcon,
  themeModeLabel,
  THEME_MODES,
  type ThemeMode,
} from "./theme-mode";

/**
 * The toggle is binary (`light` / `dark`): it reads the effective theme and
 * flips it, so the `system` state is never shown on the button. The test
 * locks the rule (exactly two modes, unknown coerces to light, Persian
 * labels, sun/moon icons), not the button mechanics — no DOM setup here.
 */
describe("theme-mode binary toggle", () => {
  it("offers exactly روشن/تیره", () => {
    expect([...THEME_MODES].sort()).toEqual(["dark", "light"]);
    const labels = [...THEME_MODES].map((mode) => themeModeLabel(mode));
    expect(labels).toEqual(["روشن", "تیره"]);
  });

  it("coerces unknown, absent or legacy values to light (toggle feeds it the resolved theme)", () => {
    expect(parseThemeMode(undefined)).toBe("light");
    expect(parseThemeMode(null)).toBe("light");
    expect(parseThemeMode("")).toBe("light");
    expect(parseThemeMode("midnight")).toBe("light");
    expect(parseThemeMode("LIGHT")).toBe("light");
    expect(parseThemeMode("system")).toBe("light");
  });

  it("keeps the two known modes verbatim", () => {
    const modes: ThemeMode[] = ["light", "dark"];
    for (const mode of modes) expect(parseThemeMode(mode)).toBe(mode);
  });

  it("flips light <-> dark so one tap always switches the theme", () => {
    expect(nextThemeMode("light")).toBe("dark");
    expect(nextThemeMode("dark")).toBe("light");
  });

  it("walks back to the start after two taps", () => {
    let mode: ThemeMode = "light";
    for (let i = 0; i < 2; i += 1) mode = nextThemeMode(mode);
    expect(mode).toBe("light");
  });

  it("maps each mode to its Sun/Moon icon name", () => {
    expect(themeModeIcon("light")).toBe("sun");
    expect(themeModeIcon("dark")).toBe("moon");
  });
});
