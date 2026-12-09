import {
  generateSlugFromName,
  isValidSlugFormat,
  normalizeSlug,
  resolveSlug,
} from './slug.util';

describe('slug.util', () => {
  describe('normalizeSlug', () => {
    it('lowercases and converts spaces to hyphens', () => {
      expect(normalizeSlug('Lunch Menu')).toBe('lunch-menu');
    });

    it('strips unsupported characters (e.g. Persian)', () => {
      expect(normalizeSlug('منوی ناهار')).toBe('');
      expect(normalizeSlug('Lunch_منو 123')).toBe('lunch-123');
    });

    it('collapses and trims hyphens', () => {
      expect(normalizeSlug('  --a__b--  ')).toBe('a-b');
    });
  });

  describe('generateSlugFromName', () => {
    it('always returns a valid slug, even for non-latin names', () => {
      for (const name of ['منوی ناهار', 'Lunch', '  ']) {
        const slug = generateSlugFromName(name);
        expect(isValidSlugFormat(slug)).toBe(true);
      }
    });

    it('keeps auto-generated slugs short', () => {
      const slug = generateSlugFromName(
        'An Extremely Long Restaurant Menu Name That Goes On Forever',
      );
      expect(slug.length).toBeLessThanOrEqual(28);
      expect(isValidSlugFormat(slug)).toBe(true);
    });

    it('uses a short menu-xxxxxx form when the name has no latin characters', () => {
      const slug = generateSlugFromName('منوی ناهار');
      expect(slug).toMatch(/^menu-[a-z0-9]{6}$/);
    });

    it('generates unique slugs on every call', () => {
      const slugs = new Set(
        Array.from({ length: 20 }, () => generateSlugFromName('Lunch')),
      );
      expect(slugs.size).toBe(20);
    });
  });

  describe('resolveSlug', () => {
    it('prefers a normalized user slug', () => {
      expect(resolveSlug('My_Slug!', 'Lunch')).toBe('my-slug');
    });

    it('falls back to a generated slug when blank or too short', () => {
      expect(isValidSlugFormat(resolveSlug(undefined, 'Lunch'))).toBe(true);
      expect(isValidSlugFormat(resolveSlug('ab', 'Lunch'))).toBe(true);
    });
  });
});
