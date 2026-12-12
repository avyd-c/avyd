/**
 * The three theme choices the appearance page offers. `next-themes` stores
 * exactly this preference (`light`, `dark` or `system`) and resolves `system`
 * against the operating system.
 *
 * PURE BY DESIGN: no React, no `next-themes`, no `window` — the page is the
 * only seam that reads `useTheme()`.
 */

export type ThemeChoice = "light" | "dark" | "system";

/** The choices in display order: روشن، تاریک، خودکار. */
export const THEME_CHOICES: readonly ThemeChoice[] = [
  "light",
  "dark",
  "system",
] as const;

const THEME_CHOICE_LABEL: Record<ThemeChoice, string> = {
  light: "روشن",
  dark: "تاریک",
  system: "خودکار",
};

/**
 * Normalise `next-themes`' stored value to a choice.
 *
 * Returns `undefined` while the provider has not hydrated yet (`theme` is
 * `undefined` on the server and on the first client render) and for any stale
 * value, so the page never claims «خودکار» is selected for a dark-mode user
 * before the real preference is known.
 */
export function parseThemeChoice(value: unknown): ThemeChoice | undefined {
  if (value === "light" || value === "dark" || value === "system") {
    return value;
  }
  return undefined;
}

/** Whether `choice` is the option the stored preference selects. */
export function isThemeChoiceSelected(
  choice: ThemeChoice,
  storedTheme: unknown
): boolean {
  return parseThemeChoice(storedTheme) === choice;
}

/**
 * Persian label for a choice. «خودکار» names the mode the OS currently
 * resolves to, so the selected option reflects the actual current theme even
 * when the stored preference is `system`.
 */
export function themeChoiceLabel(
  choice: ThemeChoice,
  resolvedTheme?: unknown
): string {
  const label = THEME_CHOICE_LABEL[choice];
  if (choice !== "system") return label;
  if (resolvedTheme === "dark") return `${label} (تاریک)`;
  if (resolvedTheme === "light") return `${label} (روشن)`;
  return label;
}
