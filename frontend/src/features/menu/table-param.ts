/**
 * QR table helpers for the public menu (issue #35). Both are pure: the browser
 * search string is read by the caller in an effect, so the first render is
 * identical on the server and the client.
 */

/** Extracts a trimmed `?table=` value, or `""` when it is missing/blank. */
export function tableFromSearch(search: string): string {
  return new URLSearchParams(search).get("table")?.trim() ?? "";
}

/** Suffix for an href that already carries a `?lang=` query. */
export function tableQuerySuffix(table: string): string {
  const value = table.trim();
  return value ? `&table=${encodeURIComponent(value)}` : "";
}
