/**
 * Scroll decisions for the dashboard shell, whose scroller is the `main`
 * element inside the persisted layout — not the window. Next.js restores the
 * window scroll position for it, so without this module a navigation keeps
 * the previous page's offset: a fresh page opens mid-list, and Back lands at
 * the top instead of where the owner left off.
 *
 * Pure on purpose (no DOM, no React): the template component owns the
 * effects and the saved-position map, this module owns the decisions.
 */

/** Storage key for one page visit: the URL, query included. */
export function dashboardScrollKey(pathname: string, search: string): string {
  if (!search) return pathname;
  return `${pathname}${search.startsWith("?") ? search : `?${search}`}`;
}

/** Storage key for one scroller on one page (`main`, a settings column, …). */
export function scrollerScrollKey(pageKey: string, scrollerName: string): string {
  return `${pageKey}::${scrollerName}`;
}

/**
 * Where a scroller must sit after a navigation settles:
 * - a hash target keeps the position (the browser anchors the element and
 *   the offset is that anchor's, not ours to override),
 * - a Back/Forward navigation returns to the saved offset for this URL,
 * - every other navigation (link click, programmatic push, first load)
 *   starts at the top.
 *
 * `null` means "do not touch the scroller".
 */
export function scrollTopForNavigation(input: {
  isPopNavigation: boolean;
  savedTop: number | null | undefined;
  hasHash: boolean;
}): number | null {
  if (input.hasHash) return null;
  if (!input.isPopNavigation) return 0;
  const saved = input.savedTop;
  if (typeof saved !== "number" || !Number.isFinite(saved) || saved < 0) {
    return 0;
  }
  return saved;
}
