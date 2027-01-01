/**
 * Markdown safety gate for blog bodies.
 *
 * Article bodies are markdown rendered by the storefront; raw HTML must
 * never reach it. The check is deliberately conservative and returns a
 * short reason string (the service maps any reason to
 * `BadRequestException('blog.content_unsafe')`):
 *
 * - any HTML tag (`<div>`, `</div>`) or `<` followed by a letter, `!` or
 *   `?` (comments, CDATA, processing instructions, autolinks);
 * - link targets that do not start with `/` (but not `//`) or `https://`
 *   — this rejects `javascript:`, `data:`, plain `http://` and
 *   protocol-relative URLs in one rule;
 * - image targets that are not exactly `/blog-media/<uuid>`, the only
 *   media the platform serves.
 *
 * A bare comparison such as `a < b` stays legal: the `<` is followed by a
 * space, not a letter.
 */

const HTML_TAG = /<\/?[a-zA-Z][^>]*>/;
const HTML_LIKE = /<[a-zA-Z!?]/;
const BLOG_MEDIA_IMAGE =
  /^\/blog-media\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MARKDOWN_TARGET =
  /(!?)\[[^\]]*\]\(\s*([^\s)]+)(?:\s+["'][^"']*["'])?\s*\)/g;
const REFERENCE_DEFINITION = /^\s{0,3}\[[^\]]+\]:\s*(\S+)/gm;
const BLOG_MEDIA_REFERENCE =
  /\/blog-media\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/gi;

function isSafeLinkTarget(target: string): boolean {
  if (target.startsWith('//')) return false;
  return target.startsWith('/') || target.startsWith('https://');
}

/**
 * Returns `null` when the body is safe to store, otherwise a short reason
 * code (`html_tag`, `unsafe_link`, `unsafe_image`).
 */
export function validateBlogMarkdown(body: string): string | null {
  if (HTML_TAG.test(body) || HTML_LIKE.test(body)) {
    return 'html_tag';
  }

  for (const match of body.matchAll(MARKDOWN_TARGET)) {
    const [, bang, target] = match;
    if (bang === '!') {
      if (!BLOG_MEDIA_IMAGE.test(target)) return 'unsafe_image';
    } else if (!isSafeLinkTarget(target)) {
      return 'unsafe_link';
    }
  }

  // Reference-style definitions carry the same risk as inline targets.
  for (const match of body.matchAll(REFERENCE_DEFINITION)) {
    if (!isSafeLinkTarget(match[1])) return 'unsafe_link';
  }

  return null;
}

/** Every `/blog-media/<uuid>` id referenced in the body, de-duplicated. */
export function extractBlogMediaAssetIds(body: string): string[] {
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const match of body.matchAll(BLOG_MEDIA_REFERENCE)) {
    const id = match[1].toLowerCase();
    if (!seen.has(id)) {
      seen.add(id);
      ids.push(id);
    }
  }
  return ids;
}
