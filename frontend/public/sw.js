/**
 * Service Worker for avyd PWA — push notifications plus offline
 * last-good cache for the public menu (issue #66).
 *
 * Two caches, both menu-scoped so dashboard traffic never goes stale:
 *  - `avyd-menu-api-v1`: GET `*/menu/public/*` JSON, stale-while-
 *    revalidate (cached copy answers instantly, the network refreshes it in
 *    the background), entries older than 30 days are refetched first.
 *  - `avyd-menu-shell-v1`: `/menu/:slug` navigations, network-first so
 *    an online visit always paints fresh HTML, with the cached shell as the
 *    offline fallback.
 * Push handling below is untouched — caching never swallows a push event.
 * Scope: "/" — covers both dashboard and public menu.
 */

const DEFAULT_TITLE = "آوید";
const DEFAULT_BODY = "سفارش جدید ثبت شد.";
const DEFAULT_TAG = "avyd";

const MENU_API_CACHE = "avyd-menu-api-v1";
const MENU_SHELL_CACHE = "avyd-menu-shell-v1";
/** Upper bound for a cached menu entry: 30 days, mirroring `features/menu/cache.ts`. */
const MENU_CACHE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

const isMenuPublicApi = (url) =>
  url.pathname.includes("/menu/public/");
const isMenuShellNavigation = (request, url) =>
  request.mode === "navigate" && /^\/menu\/[^/]+\/?$/.test(url.pathname);

const entryAgeMs = (cached) => {
  const date = Date.parse(cached.headers.get("date") ?? "");
  return Number.isNaN(date) ? Number.POSITIVE_INFINITY : Date.now() - date;
};

const isJsonResponse = (res) =>
  (res.headers.get("content-type") ?? "").includes("application/json");

/**
 * Stale-while-revalidate for the public menu API: a fresh cached answer is
 * served instantly while the network refreshes it in the background; a
 * missing or over-age entry waits for the network and falls back to whatever
 * was cached (even stale — a stale menu beats an empty screen offline).
 * Only `200` JSON answers are stored.
 */
async function serveMenuApi(event) {
  const cache = await caches.open(MENU_API_CACHE);
  const cached = await cache.match(event.request);
  const fresh = !!cached && entryAgeMs(cached) <= MENU_CACHE_MAX_AGE_MS;

  const revalidate = fetch(event.request)
    .then(async (res) => {
      if (res && res.ok && isJsonResponse(res)) {
        try {
          await cache.put(event.request, res.clone());
        } catch {
          // Storage full or opaque response — the live answer still stands.
        }
      }
      return res;
    })
    .catch(() => undefined);

  if (fresh) {
    event.waitUntil(revalidate.then(() => undefined));
    return cached;
  }

  const live = await revalidate;
  if (live) return live;
  if (cached) return cached;
  return new Response(JSON.stringify({ message: "آفلاین هستید." }), {
    status: 503,
    headers: { "content-type": "application/json" },
  });
}

/**
 * Network-first for `/menu/:slug` documents: online visits always paint the
 * owner's latest theme and items; when the network is gone the last cached
 * shell renders instead (it carries the last-good menu from its own visit).
 */
async function serveMenuShell(event) {
  const cache = await caches.open(MENU_SHELL_CACHE);
  try {
    const live = await fetch(event.request);
    if (live && live.ok) {
      try {
        await cache.put(event.request, live.clone());
      } catch {
        // Storage full — the live document still stands.
      }
    }
    return live;
  } catch {
    const cached = await cache.match(event.request);
    if (cached) return cached;
    throw new Error("offline without a cached menu shell");
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }
  // Menu API behind Nginx is same-origin (`/api/menu/public/:slug`); the dev
  // backend (`NEXT_PUBLIC_API_URL=http://localhost:5000`) is cross-origin but
  // still CORS-readable, so the pathname check deliberately ignores origin.
  if (isMenuPublicApi(url)) {
    event.respondWith(serveMenuApi(event));
    return;
  }
  if (isMenuShellNavigation(request, url)) {
    event.respondWith(serveMenuShell(event));
  }
  // Anything else (dashboard, checkout, assets): pass through, as before.
});

self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = {};
  }

  const title = payload.title ?? DEFAULT_TITLE;
  const body = payload.body ?? DEFAULT_BODY;
  const tag = payload.tag ?? DEFAULT_TAG;
  const data = payload.data ?? {};

  const options = {
    body,
    tag,
    renotify: true,
    dir: "rtl",
    lang: "fa",
    icon: "/icons/icon-192.png",
    badge: "/icons/icon-192.png",
    data,
    vibrate: [200, 100, 200],
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = event.notification.data?.url ?? "/dashboard/orders";

  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          if (client.url.includes("/dashboard/orders") && "focus" in client) {
            return client.focus();
          }
        }
        return self.clients.openWindow(targetUrl);
      }),
  );
});