"use client";

import { useEffect } from "react";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { getVapidKey, subscribePush } from "@/store/push/action";
import { toSubscribeBody } from "@/features/push/subscribe-body";
import { readPushIntent } from "@/features/push/intent";
import { readPushPermission, shouldSyncPush } from "@/features/push/status";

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
  const subscriptionId = useAppSelector((s) => s.push.subscriptionId);
  const subscribed = useAppSelector((s) => s.push.subscribed);
  // The re-sync below posts an authenticated request. On a public page a
  // logged-out browser that once enabled push must not fire it: the 401 would
  // run handleError's logout and wipe every slice except ui.
  const isAuthenticated = useAppSelector((s) => s.auth.isAuthenticated);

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
    if (!isAuthenticated) return;
    // An explicit "disabled" is the owner's persisted decision: never
    // re-subscribe behind it. The helper also skips a deployment without a
    // key, a browser that has not granted permission, and an id we already
    // hold (the POST is an upsert and must not race a confirmed disable).
    if (
      !shouldSyncPush({
        vapidKey,
        intent: readPushIntent(),
        permission: readPushPermission(),
        hasSubscriptionId: subscribed && Boolean(subscriptionId),
      })
    ) {
      return;
    }
    if (!("serviceWorker" in navigator)) return;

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
  }, [dispatch, isAuthenticated, subscribed, subscriptionId, vapidKey]);

  return null;
}
