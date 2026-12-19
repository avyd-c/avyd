import {
  isMenuAccent,
  isMenuCardStyle,
  MENU_ACCENT_INPUTS,
  MENU_ACCENTS,
  MENU_APPEARANCE_AUTO,
  MENU_CARD_STYLE_INPUTS,
  MENU_CARD_STYLES,
} from './menu-appearance';

describe('menu-appearance', () => {
  it('exposes the accent and card-style vocabularies', () => {
    expect(MENU_ACCENTS.length).toBeGreaterThanOrEqual(2);
    expect(MENU_CARD_STYLES.length).toBeGreaterThanOrEqual(2);
    expect(new Set(MENU_ACCENTS).size).toBe(MENU_ACCENTS.length);
    expect(new Set(MENU_CARD_STYLES).size).toBe(MENU_CARD_STYLES.length);
  });

  it('validates accent ids', () => {
    expect(isMenuAccent('espresso')).toBe(true);
    expect(isMenuAccent('saffron')).toBe(true);
    expect(isMenuAccent('neon')).toBe(false);
    expect(isMenuAccent(undefined)).toBe(false);
  });

  it('validates card-style ids', () => {
    expect(isMenuCardStyle('list')).toBe(true);
    expect(isMenuCardStyle('grid')).toBe(true);
    expect(isMenuCardStyle('compact')).toBe(true);
    expect(isMenuCardStyle('masonry')).toBe(false);
    expect(isMenuCardStyle(null)).toBe(false);
  });

  it('accepts the auto sentinel on writes but never as a stored id', () => {
    expect(MENU_ACCENT_INPUTS).toContain(MENU_APPEARANCE_AUTO);
    expect(MENU_CARD_STYLE_INPUTS).toContain(MENU_APPEARANCE_AUTO);
    expect(isMenuAccent(MENU_APPEARANCE_AUTO)).toBe(false);
    expect(isMenuCardStyle(MENU_APPEARANCE_AUTO)).toBe(false);
  });
});
