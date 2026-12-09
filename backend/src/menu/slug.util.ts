import { randomBytes } from 'crypto';

export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const MIN_SLUG_LENGTH = 3;
export const MAX_SLUG_LENGTH = 60;

function randomSuffix(length = 6): string {
  return randomBytes(Math.ceil(length / 2))
    .toString('hex')
    .slice(0, length)
    .toLowerCase();
}

/** Normalize a raw slug/name into a URL-safe slug (ascii, lowercase). */
export function normalizeSlug(input: string): string {
  const normalized = (input ?? '')
    .toString()
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
  return normalized.slice(0, MAX_SLUG_LENGTH).replace(/-+$/, '');
}

/** Build a short unique-friendly slug from a menu name. */
export function generateSlugFromName(name: string): string {
  const base = normalizeSlug(name);
  // Keep auto slugs short: a trimmed stem plus a random suffix.
  // Non-latin names (empty base) fall back to `menu-xxxxxx`.
  const stem = (base || 'menu').slice(0, 20).replace(/-+$/, '') || 'menu';
  return `${stem}-${randomSuffix(6)}`;
}

/** Normalize a user-supplied slug, falling back to a generated one if empty. */
export function resolveSlug(rawSlug: string | undefined, name: string): string {
  if (typeof rawSlug === 'string' && rawSlug.trim() !== '') {
    const normalized = normalizeSlug(rawSlug);
    if (normalized.length >= MIN_SLUG_LENGTH) return normalized;
  }
  return generateSlugFromName(name);
}

export function isValidSlugFormat(slug: string): boolean {
  return (
    typeof slug === 'string' &&
    slug.length >= MIN_SLUG_LENGTH &&
    slug.length <= MAX_SLUG_LENGTH &&
    SLUG_PATTERN.test(slug)
  );
}
