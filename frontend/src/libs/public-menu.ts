import { cache } from "react";
import type { menuType } from "@/store/menu/menuSlice";

export type PublicMenuResult =
  | { ok: true; menu: menuType }
  | { ok: false; reason: "not-found" | "error" };

/**
 * Base URL for server-side fetches of the public menu API.
 *
 * Browsers keep using `NEXT_PUBLIC_API_URL` (relative `/api` behind Nginx) via
 * the axios client. The Next server cannot fetch a relative URL, so it talks
 * to the backend directly over the compose network: `http://backend:5000` in
 * containers, `http://localhost:5000` for local `next dev`. `INTERNAL_API_URL`
 * wins when set (compose files provide it).
 */
export function resolveServerApiBase(): string {
  const override =
    process.env.INTERNAL_API_URL ?? process.env.BACKEND_INTERNAL_URL;
  if (override) return override.replace(/\/$/, "");
  const pub = process.env.NEXT_PUBLIC_API_URL ?? "";
  if (pub.startsWith("http")) return pub.replace(/\/$/, "");
  if (process.env.NODE_ENV === "production") return "http://backend:5000";
  return "http://localhost:5000";
}

/**
 * Fetch a public menu on the server so the first paint already carries the
 * owner's theme — no client-side loader, no light-skeleton flash before a
 * dark (`midnight`) menu. `cache: "no-store"`: menus are edited from the
 * dashboard and must never serve stale HTML.
 */
export async function fetchPublicMenu(
  slug: string,
  lang?: string
): Promise<PublicMenuResult> {
  const base = resolveServerApiBase();
  const url =
    `${base}/menu/public/${encodeURIComponent(slug)}` +
    (lang ? `?lang=${encodeURIComponent(lang)}` : "");
  let res: Response;
  try {
    res = await fetch(url, {
      cache: "no-store",
      headers: { "Accept-Language": "fa" },
    });
  } catch {
    return { ok: false, reason: "error" };
  }
  if (res.status === 404) return { ok: false, reason: "not-found" };
  if (!res.ok) return { ok: false, reason: "error" };
  try {
    const body = (await res.json()) as { data?: menuType };
    const data = body?.data ?? null;
    if (!data || !Array.isArray(data.categories)) {
      return { ok: false, reason: "not-found" };
    }
    return { ok: true, menu: data };
  } catch {
    return { ok: false, reason: "error" };
  }
}

/**
 * Request-memoized wrapper so `generateMetadata` and the page itself share one
 * backend call instead of fetching the same menu twice per visit.
 *
 * Named `…Cached` on purpose: the redux thunk in `store/menu/action.ts` is
 * already called `getPublicMenu`, and the two must not be confused.
 */
export const getPublicMenuCached = cache(fetchPublicMenu);
