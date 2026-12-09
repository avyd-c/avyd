/**
 * Build a fetchable URL for a backend-served upload path.
 * Backend serves `./uploads/...` at `/uploads/...`, and behind Nginx the
 * frontend talks to the backend through the `/api` prefix, so paths stay
 * relative — never hardcode a host here.
 *
 * Old rows record `./uploads/...`, new ones `uploads/...`: both spellings map
 * to the same URL. Every consumer renders backend bytes with plain `<img>` or
 * `unoptimized` next/image (the optimizer cannot fetch them: a relative src
 * is refetched internally by the Next server, which has no /api route).
 */
export function getUploadUrl(path: string | null | undefined): string {
  if (!path) return "";
  const base = process.env.NEXT_PUBLIC_API_URL ?? "";
  const withoutDot = path.startsWith("./") ? path.slice(2) : path;
  const normalized = withoutDot.startsWith("/")
    ? withoutDot.slice(1)
    : withoutDot;
  if (!base) return `/${normalized}`;
  const trimmedBase = base.endsWith("/") ? base.slice(0, -1) : base;
  return `${trimmedBase}/${normalized}`;
}

/** The derivative sizes the upload pipeline writes next to every original (#266). */
export type UploadVariant = "thumb" | "medium";

function withVariantSuffix(path: string, suffix: string): string {
  const slash = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  const dot = path.lastIndexOf(".");
  if (dot <= slash) return `${path}.${suffix}`;
  return `${path.slice(0, dot)}.${suffix}${path.slice(dot)}`;
}

/**
 * URL for a stored image's `thumb` (320px) or `medium` (800px) sibling.
 *
 * Deterministic, not a new column: the backend writes `<uuid>.thumb.<ext>`
 * next to `<uuid>.<ext>`, so the stored path alone is enough. Files uploaded
 * before the variants existed have no sibling — callers must fall back to
 * `getUploadUrl(path)` (see `UploadedImage`).
 *
 * MIRROR: `backend/src/upload/image-variants.ts` applies the same rule when it
 * writes the files. Change both sides together.
 */
export function getUploadVariantUrl(
  path: string | null | undefined,
  variant: UploadVariant
): string {
  if (!path) return "";
  return getUploadUrl(withVariantSuffix(path, variant));
}

/** Public storefront URL for a menu slug (relative, works behind Nginx). */
export function getPublicMenuUrl(slug: string, table?: number | string): string {
  const base = `/menu/${encodeURIComponent(slug)}`;
  if (table === undefined || table === null || String(table).trim() === "") {
    return base;
  }
  return `${base}?table=${encodeURIComponent(String(table).trim())}`;
}
