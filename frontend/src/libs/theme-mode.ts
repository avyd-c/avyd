/**
 * Binary theme choice for `next-themes` (`light` / `dark`).
 *
 * PURE BY DESIGN: no React, no `next-themes`, no `window`. `ThemeToggle` is
 * the only React seam — it reads the *effective* theme (`resolvedTheme`,
 * falling back to the stored `theme`) and writes `nextThemeMode(current)`.
 *
 * THE ONE RULE: the button never shows a `system` state. Anything that is
 * not explicitly `dark` coerces to `light`; the toggle feeds this function
 * the resolved theme, so an OS-following visitor still sees the correct
 * Sun/Moon icon until their first tap pins an explicit choice.
 */

export type ThemeMode = "light" | "dark";

/** The two modes the toggle flips between, in display order. */
export const THEME_MODES: readonly ThemeMode[] = ["light", "dark"] as const;

/** Persian label for each mode, shown in the toggle's `aria-label`/`title`. */
export const THEME_MODE_LABEL: Record<ThemeMode, string> = {
  light: "روشن",
  dark: "تیره",
};

/**
 * Icon name for each mode. Returns a string (not a component) so this module
 * stays DOM-free and testable with plain vitest.
 */
export function themeModeIcon(mode: ThemeMode): "sun" | "moon" {
  if (mode === "dark") return "moon";
  return "sun";
}

/** Persian label for a mode. */
export function themeModeLabel(mode: ThemeMode): string {
  return THEME_MODE_LABEL[mode] ?? THEME_MODE_LABEL.light;
}

/**
 * Normalise an unknown stored value to a `ThemeMode`. Anything that is not
 * explicitly `dark` — `null`, `undefined`, a stale string, a legacy
 * `"system"` — is `light`.
 */
export function parseThemeMode(value: unknown): ThemeMode {
  if (value === "dark") return "dark";
  return "light";
}

/**
 * The flip `light <-> dark`. One tap always switches the theme; a second
 * tap returns to the start.
 */
export function nextThemeMode(current: ThemeMode): ThemeMode {
  if (current === "dark") return "light";
  return "dark";
}
