/**
 * Pure pagination math for the public blog lists.
 *
 * `paginationWindow` returns at most 7 page numbers around the current page
 * (clamped at both ends, no ellipsis markers — the pages render exactly
 * what this returns). `pageHref` keeps page 1 on the clean path so every
 * list has exactly one URL per page.
 */

export const BLOG_PAGE_SIZE = 12;

export function paginationWindow(page: number, totalPages: number): number[] {
  if (!Number.isFinite(page) || !Number.isFinite(totalPages)) return [];
  const total = Math.floor(totalPages);
  if (total <= 0) return [];

  const current = Math.min(total, Math.max(1, Math.floor(page)));
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }

  const start = Math.min(total - 6, Math.max(1, current - 3));
  return Array.from({ length: 7 }, (_, i) => start + i);
}

export function pageHref(basePath: string, page: number): string {
  if (!Number.isFinite(page) || page <= 1) return basePath;
  return `${basePath}?page=${Math.floor(page)}`;
}
