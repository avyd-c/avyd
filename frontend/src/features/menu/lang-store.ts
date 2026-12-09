/** Per-menu language memory so cart/checkout pages follow the visitor's pick. */
const key = (slug: string) => `avyd:menu-lang:${slug}`;

export function readMenuLang(slug: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(key(slug));
  } catch {
    return null;
  }
}

export function storeMenuLang(slug: string, lang: string) {
  try {
    window.localStorage.setItem(key(slug), lang);
  } catch {
    // Storage unavailable — language still applies to the current page.
  }
}
