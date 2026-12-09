/**
 * DS v3-shell pure helpers (admin). The single place that decides sidebar
 * active state, header title resolution and section grouping — Sidebar and
 * AdminHeader import from here so the behavior stays identical.
 */

/** Exact match or parent-prefix match: "/users" matches "/users/12". */
export function isActiveLink(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * Title resolution: an exact href match wins, otherwise the longest matching
 * parent href wins, otherwise null (the caller falls back to the panel
 * default title).
 */
export function resolveTitle<T extends { href: string }>(
  links: readonly T[],
  pathname: string,
): T | null {
  const exact = links.find((link) => link.href === pathname);
  if (exact) return exact;
  let best: T | null = null;
  for (const link of links) {
    if (
      isActiveLink(pathname, link.href) &&
      (!best || link.href.length > best.href.length)
    ) {
      best = link;
    }
  }
  return best;
}

/** Section labels in order of first appearance. */
export function groupSections<T extends { section: string }>(
  links: readonly T[],
): string[] {
  const sections: string[] = [];
  for (const link of links) {
    if (!sections.includes(link.section)) sections.push(link.section);
  }
  return sections;
}
