/**
 * Parses the `?page=` search param of the public blog list pages.
 *
 * The clean URLs are `/blog` and `/blog/category/<slug>` (page 1 has no
 * query), so an explicit `?page=1` is a permanent redirect to the clean
 * path rather than a duplicate page, and anything unparsable is a real 404
 * — never a silently clamped page.
 */

export type BlogPageParam =
  | { kind: "ok"; page: number }
  | { kind: "page-one" }
  | { kind: "invalid" };

export const BLOG_PAGE_MAX = 100000;

const ASCII_DIGITS = /^[0-9]+$/;

export function parseBlogPageParam(
  raw: string | string[] | undefined
): BlogPageParam {
  if (raw === undefined) return { kind: "ok", page: 1 };
  // A repeated `?page=` reaches Next as an array — ambiguous, reject it.
  if (Array.isArray(raw)) return { kind: "invalid" };
  if (typeof raw !== "string") return { kind: "invalid" };
  if (!ASCII_DIGITS.test(raw)) return { kind: "invalid" };
  // "01"/"00" are not the canonical spelling of their page.
  if (raw.length > 1 && raw.startsWith("0")) return { kind: "invalid" };

  const page = Number(raw);
  if (!Number.isInteger(page) || page < 1 || page > BLOG_PAGE_MAX) {
    return { kind: "invalid" };
  }
  if (page === 1) return { kind: "page-one" };
  return { kind: "ok", page };
}
