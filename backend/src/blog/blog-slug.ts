/**
 * Blog slugs are lowercase URL segments: letters, digits and single
 * hyphens, never leading/trailing/doubled. The same pattern guards the
 * create/change DTOs (`@Matches`) and the public reads, where an invalid
 * slug must answer 404 — never a redirect guess.
 */
export const BLOG_SLUG_MAX_LENGTH = 80;

export const BLOG_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function isValidBlogSlug(slug: unknown): slug is string {
  return (
    typeof slug === 'string' &&
    slug.length >= 1 &&
    slug.length <= BLOG_SLUG_MAX_LENGTH &&
    BLOG_SLUG_PATTERN.test(slug)
  );
}
