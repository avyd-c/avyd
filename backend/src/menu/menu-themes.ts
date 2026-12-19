export const MENU_THEMES = [
  'classic',
  'midnight',
  'garden',
  'ocean',
  'blossom',
  'sunset',
] as const;

export type MenuThemeId = (typeof MENU_THEMES)[number];

export const DEFAULT_MENU_THEME: MenuThemeId = 'classic';

export function isMenuTheme(value: unknown): value is MenuThemeId {
  return (
    typeof value === 'string' &&
    (MENU_THEMES as readonly string[]).includes(value)
  );
}
