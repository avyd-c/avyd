"use client";

import { useEffect } from "react";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { getVapidKey, subscribePush } from "@/store/push/action";
import { toSubscribeBody } from "@/features/push/subscribe-body";

/**
 * Registers the service worker and keeps the server in sync with this device.
 *
 * Mounted inside `<StoreProvider>` (see `app/layout.tsx`) — it reads the push
 * slice, so as a sibling of the provider it would render with no Redux context
 * and every prerendered page would crash on `useSelector`.
 *
 * Two separate effects on purpose. The key is fetched once and lands in the
 * store; the re-sync effect depends on it rather than on the thunk's result, so
 * it never reads a stale closure value captured before the fetch resolved.
 */
export default function ServiceWorkerRegistrar() {
  const dispatch = useAppDispatch();
  const vapidKey = useAppSelector((s) => s.push.vapidKey);

  // The worker itself. Pure registration — nothing here needs the store.
  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
      // A failed registration costs push, nothing else; never break the page.
    });
  }, []);

  // The public key is public (RFC 8292) and the endpoint is unauthenticated, so
  // this is safe before — and independently of — a session.
  useEffect(() => {
    dispatch(getVapidKey());
  }, [dispatch]);

  // Re-learn the server's subscription id after a reload. The server upserts on
  // (userId, endpoint) and returns the id the DELETE route needs, so a lost id
  // heals itself without asking the owner to re-activate anything.
  useEffect(() => {
    // An empty key means push is not configured server-side. Never subscribe:
    // the browser would hold an endpoint the backend will not deliver to.
    if (!vapidKey) return;
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
    if (typeof Notification === "undefined") return;
    if (Notification.permission !== "granted") return;

    let cancelled = false;

    (async () => {
      const registration = await navigator.serviceWorker.ready;
      const existing = await registration.pushManager.getSubscription();
      if (cancelled || !existing) return;

      const body = toSubscribeBody(existing, navigator.userAgent);
      if (body) dispatch(subscribePush(body));
    })().catch(() => {
      // Best-effort: the orders page can always re-activate explicitly.
    });

    return () => {
      cancelled = true;
    };
  }, [dispatch, vapidKey]);

  return null;
}