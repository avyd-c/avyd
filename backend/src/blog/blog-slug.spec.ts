import { BLOG_SLUG_PATTERN, isValidBlogSlug } from './blog-slug';

describe('isValidBlogSlug', () => {
  it.each(['hello-world', 'a', 'post-123', 'a1-b2', 'x'.repeat(80)])(
    'accepts %j as a slug',
    (slug) => {
      expect(isValidBlogSlug(slug)).toBe(true);
      expect(BLOG_SLUG_PATTERN.test(slug)).toBe(true);
    },
  );

  it.each([
    '',
    'Hello',
    '-leading-hyphen',
    'trailing-',
    'double--hyphen',
    'under_score',
    'with space',
    'with/slash',
    'پست',
    'x'.repeat(81),
  ])('rejects %j as a slug', (slug) => {
    expect(isValidBlogSlug(slug)).toBe(false);
  });

  it('rejects non-string input', () => {
    expect(isValidBlogSlug(undefined)).toBe(false);
    expect(isValidBlogSlug(42)).toBe(false);
    expect(isValidBlogSlug(null)).toBe(false);
  });
});
