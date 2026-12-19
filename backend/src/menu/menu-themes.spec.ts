import { DEFAULT_MENU_THEME, isMenuTheme, MENU_THEMES } from './menu-themes';

describe('menu-themes', () => {
  it('exposes at least two themes with a valid default', () => {
    expect(MENU_THEMES.length).toBeGreaterThanOrEqual(2);
    expect(isMenuTheme(DEFAULT_MENU_THEME)).toBe(true);
  });

  it('validates theme ids', () => {
    expect(isMenuTheme('classic')).toBe(true);
    expect(isMenuTheme('midnight')).toBe(true);
    expect(isMenuTheme('neon')).toBe(false);
    expect(isMenuTheme(undefined)).toBe(false);
  });

  it('accepts every listed theme, including the newest ones', () => {
    for (const theme of MENU_THEMES) expect(isMenuTheme(theme)).toBe(true);
    expect(isMenuTheme('ocean')).toBe(true);
    expect(isMenuTheme('blossom')).toBe(true);
    expect(isMenuTheme('sunset')).toBe(true);
  });
});
