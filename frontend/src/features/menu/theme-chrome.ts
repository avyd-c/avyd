import { isDarkMenuTheme } from "./themes";

export type MenuColorScheme = "light" | "dark";

export interface MenuThemeChrome {
  /** `color-scheme` for the native controls and scrollbars inside the menu. */
  colorScheme: MenuColorScheme;
  /**
   * Root class that makes the menu independent of the visitor's OS:
   * `menu-theme-light` opts every descendant out of `dark:` utilities (see the
   * `dark` variant in `app/globals.css`), while a genuinely dark theme carries
   * `dark` itself so its widgets stay dark even in a light OS.
   */
  className: "menu-theme-light" | "dark";
}

/**
 * Browser chrome for a public-menu theme.
 *
 * The theme is the restaurant owner's choice, so `prefers-color-scheme` must
 * never repaint it: only midnight is dark, and it is dark because the owner
 * picked it, not because the visitor's OS is.
 */
export function menuThemeChrome(theme: unknown): MenuThemeChrome {
  return isDarkMenuTheme(theme)
    ? { colorScheme: "dark", className: "dark" }
    : { colorScheme: "light", className: "menu-theme-light" };
}
