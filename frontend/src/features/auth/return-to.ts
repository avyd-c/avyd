import { DASHBOARD_HREF } from "./cta";

/**
 * Return-target building for the login page.
 *
 * `next` is attacker-controlled query input, so only a same-origin absolute
 * path is ever accepted: `//evil.com`, `https://evil.com`, `javascript:` and
 * the backslash variants browsers fold into `//` all fall back to the
 * dashboard. Pure so the decision is testable without a DOM.
 */
export const LOGIN_PATH = "/login";

/** A normalized same-origin path (`/pricing?duration=6`), or null. */
export function safeReturnTo(value: string | null | undefined): string | null {
  if (!value || !value.startsWith("/")) return null;
  try {
    const url = new URL(value, "https://avyd.invalid");
    if (url.origin !== "https://avyd.invalid") return null;
    // `/..//evil.example` normalizes to `//evil.example` while the origin
    // stays ours; a protocol-relative path would still leave the site.
    if (!url.pathname.startsWith("/") || url.pathname.startsWith("//")) {
      return null;
    }
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return null;
  }
}

/** `/login` carrying the return target as `next`, or the plain login page. */
export function loginHref(returnTo?: string | null): string {
  const target = safeReturnTo(returnTo);
  return target
    ? `${LOGIN_PATH}?next=${encodeURIComponent(target)}`
    : LOGIN_PATH;
}

/** Where to go after a successful login; never back to the login page. */
export function postLoginHref(next: string | null | undefined): string {
  const target = safeReturnTo(next);
  if (!target) return DASHBOARD_HREF;
  // Normalize before comparing: `/login/`, `/login//` and `/login?...` are
  // all the login page and would otherwise loop an authenticated user.
  const path = target.split(/[?#]/)[0].replace(/\/+$/, "") || "/";
  if (path === LOGIN_PATH) return DASHBOARD_HREF;
  return target;
}
