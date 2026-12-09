import {
  DEFAULT_MENU_LANGUAGE,
  isMenuLanguage,
  normalizeMenuLanguage,
  normalizeMenuLanguages,
} from './menu-languages';

describe('menu-languages', () => {
  it('recognizes supported language codes case-insensitively', () => {
    expect(isMenuLanguage('fa')).toBe(true);
    expect(isMenuLanguage('EN')).toBe(true);
    expect(isMenuLanguage('de')).toBe(false);
    expect(isMenuLanguage('')).toBe(false);
  });

  it('normalizes codes to lowercase', () => {
    expect(normalizeMenuLanguage('EN')).toBe('en');
    expect(normalizeMenuLanguage('xx')).toBe(null);
  });

  it('defaults to Persian-only when nothing usable is given', () => {
    expect(normalizeMenuLanguages()).toEqual({
      languages: ['fa'],
      defaultLanguage: 'fa',
    });
    expect(normalizeMenuLanguages(['xx', 42])).toEqual({
      languages: ['fa'],
      defaultLanguage: 'fa',
    });
  });

  it('dedupes and keeps order', () => {
    expect(normalizeMenuLanguages(['en', 'fa', 'en'])).toEqual({
      languages: ['en', 'fa'],
      defaultLanguage: 'en',
    });
  });

  it('forces the default language into the list', () => {
    expect(normalizeMenuLanguages(['en'], 'fa')).toEqual({
      languages: ['en', 'fa'],
      defaultLanguage: 'fa',
    });
  });

  it('falls back to the first language for unknown defaults', () => {
    expect(normalizeMenuLanguages(['en', 'ar'], 'de')).toEqual({
      languages: ['en', 'ar'],
      defaultLanguage: 'en',
    });
  });

  it('exposes fa as the default menu language', () => {
    expect(DEFAULT_MENU_LANGUAGE).toBe('fa');
  });
});
