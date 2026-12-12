/**
 * Pagination windowing (issue #127).
 *
 * A pager must never render one button per page: 100 pages would render 100
 * buttons and overflow a phone. This helper is pure so it is covered by
 * `pagination-window.spec.ts` (no DOM).
 */

/** A page number or an ellipsis marker in the pager window. */
export type PaginationItem = number | "ellipsis";

/** Maximum page items rendered, ellipsis included. */
export const PAGINATION_MAX_ITEMS = 7;

/**
 * Build the page buttons for a pager: at most {@link PAGINATION_MAX_ITEMS}
 * items, always keeping the first page, the last page and the current page
 * reachable. The window is `first, …, n-1, n, n+1, …, last` around the
 * current page, or the full range when it already fits.
 *
 * `currentPage` is clamped into `[1, totalPages]`; a non-positive
 * `totalPages` yields no items.
 */
export function pageWindow(
  currentPage: number,
  totalPages: number
): PaginationItem[] {
  const total = Math.max(0, Math.trunc(totalPages) || 0);
  if (total === 0) return [];
  if (total <= PAGINATION_MAX_ITEMS) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }

  const current = Math.min(Math.max(Math.trunc(currentPage) || 1, 1), total);

  // Near the start: 1 2 3 4 5 … last
  if (current <= 4) {
    return [1, 2, 3, 4, 5, "ellipsis", total];
  }

  // Near the end: 1 … last-4 last-3 last-2 last-1 last
  if (current >= total - 3) {
    return [1, "ellipsis", total - 4, total - 3, total - 2, total - 1, total];
  }

  // In the middle: 1 … n-1 n n+1 … last
  return [1, "ellipsis", current - 1, current, current + 1, "ellipsis", total];
}
