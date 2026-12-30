/**
 * Remember the last public menu a visitor opened.
 *
 * The page title/URL of `/orders` is generic, so a customer coming back to
 * their order history has no slug in the route. Storing the last visited menu
 * slug lets the empty state and the page-level back link return to that menu
 * instead of the home page.
 */
export const LAST_MENU_SLUG_KEY = "avyd:last-menu-slug";

/** Trim a candidate slug and reject blanks; file:// or empty routes give "". */
export function normalizeMenuSlug(
  value: string | null | undefined
): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

/** Read the last menu slug through an injected storage. */
export function readLastMenuSlugFrom(
  storage: Pick<Storage, "getItem">
): string | null {
  try {
    return normalizeMenuSlug(storage.getItem(LAST_MENU_SLUG_KEY));
  } catch {
    return null;
  }
}

/** Persist the last menu slug through an injected storage. */
export function storeLastMenuSlugIn(
  storage: Pick<Storage, "setItem">,
  slug: string
): void {
  const normalized = normalizeMenuSlug(slug);
  if (!normalized) return;
  try {
    storage.setItem(LAST_MENU_SLUG_KEY, normalized);
  } catch {
    // Storage unavailable — navigation still works for the current page.
  }
}

/** SSR-safe browser read. */
export function readLastMenuSlug(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return readLastMenuSlugFrom(window.localStorage);
  } catch {
    return null;
  }
}

/** SSR-safe browser write. */
export function storeLastMenuSlug(slug: string): void {
  if (typeof window === "undefined") return;
  try {
    storeLastMenuSlugIn(window.localStorage, slug);
  } catch {
    // Storage unavailable — navigation still works for the current page.
  }
}

/**
 * Pick the menu slug for the `/orders` back link.
 *
 * The last visited menu is the freshest signal, so it wins when present. When
 * the visitor has no stored visit (legacy browser, cleared storage), fall back
 * to the newest order's menu — orders are stored newest-first. `null` means no
 * menu is known at all.
 */
export function resolveBackMenuSlug(
  orders: readonly { slug?: string | null }[],
  lastVisitedSlug: string | null | undefined
): string | null {
  const visited = normalizeMenuSlug(lastVisitedSlug);
  if (visited) return visited;
  for (const order of orders) {
    const slug = normalizeMenuSlug(order.slug);
    if (slug) return slug;
  }
  return null;
}
