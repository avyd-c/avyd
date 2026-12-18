"use client";

import { useEffect, useRef } from "react";
import {
  FEED_PAGE_SIZE,
  FEED_POLL_MS,
  POLL_MAX_MS,
  POLL_RECHECK_MS,
  advanceWalk,
  backoffDelay,
  canPoll,
  feedWalkQuery,
  freshItems,
  isThrottled,
  shouldRefetch,
  type FeedWalk,
} from "@/features/order/live-feed";
import { getOrdersFeed } from "@/store/order/action";
import type { OrderFeedItemType, OrdersFeedType } from "@/store/order/orderSlice";
import { useAppDispatch, useAppStore } from "@/store/hooks";

export interface UseOrdersLiveOptions {
  /** Full list reload — dispatched only when the feed reports a change. */
  onRefetch: () => void;
  /** Orders the board had never seen: the toast candidates. */
  onNewOrders?: (orders: OrderFeedItemType[]) => void;
  intervalMs?: number;
  enabled?: boolean;
}

/** The envelope a fulfilled `getOrdersFeed` carries, unwrapped one level. */
const feedOf = (res: unknown): OrdersFeedType | null =>
  (res as { data?: OrdersFeedType | null })?.data ?? null;

/**
 * A hidden tab and a disconnected browser are both reasons not to ask, read
 * once here so the poller and its listeners agree.
 */
function isPollable(): boolean {
  const visible =
    typeof document === "undefined" || document.visibilityState !== "hidden";
  const online = typeof navigator === "undefined" || navigator.onLine !== false;
  return canPoll(visible, online);
}

/**
 * The owner board's live update.
 *
 * It polls the cheap `/orders/feed` endpoint instead of the whole list: a poll
 * that finds nothing costs one small response, and the full `getOrders()` only
 * runs when the server says something actually changed. Three things it refuses
 * to do: ask while nobody is looking (hidden tab), ask while there is no
 * network, and hammer on after a failure (the wait stretches, and a throttled
 * poll waits the full backoff).
 *
 * The walk is kept across polls: `since` is the floor of the whole walk, the
 * cursor pair continues it, and `walkSince` is the first page's `serverTime` —
 * see `advanceWalk`. Nothing but a finished walk moves the floor.
 *
 * `onNewOrders` only ever hears about orders this session has not shown before,
 * on any page — that set is the whole difference between "a new order arrived"
 * and "an order further down the board moved on".
 */
export function useOrdersLive({
  onRefetch,
  onNewOrders,
  intervalMs = FEED_POLL_MS,
  enabled = true,
}: UseOrdersLiveOptions) {
  const dispatch = useAppDispatch();
  const store = useAppStore();

  // Callbacks live in refs: `load()` on the page changes identity on every
  // filter change, and that must not restart the poll.
  const onRefetchRef = useRef(onRefetch);
  const onNewOrdersRef = useRef(onNewOrders);
  useEffect(() => {
    onRefetchRef.current = onRefetch;
  }, [onRefetch]);
  useEffect(() => {
    onNewOrdersRef.current = onNewOrders;
  }, [onNewOrders]);

  useEffect(() => {
    if (!enabled) return;

    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let failures = 0;
    // The first poll is a warm-up: the board's own load may not have landed
    // yet, so everything in it would look new and every order would toast.
    let warmed = false;
    // Every id this session has already shown, whichever page it was on. The
    // feed is not filtered, so a status change to an order that is *not* on the
    // page being looked at comes back through it too — without this, every such
    // change would be announced as a new order.
    const seen = new Set<string>();
    // Resume the floor the store already holds, so coming back to the board
    // asks for what changed while away rather than for the newest rows again.
    // The cursor only ever comes from a server response, never from storage.
    let walk: FeedWalk = {
      since: store.getState().order.feed.serverTime ?? undefined,
    };

    // The walk belongs to the session. A logout or a tenant switch resets the
    // order slice (see `sessionReducer`), and a watermark or cursor from the
    // previous session must never be sent to the next one.
    let sessionWatermark = store.getState().order.feed.serverTime;
    const unsubscribeSession = store.subscribe(() => {
      const next = store.getState().order.feed.serverTime;
      if (sessionWatermark !== null && next === null) walk = {};
      sessionWatermark = next;
    });

    const cancelTimer = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    };

    // Chained timeouts rather than `setInterval`: one request is in flight at a
    // time, and the next wait can depend on how the last one went.
    const schedule = (delay: number) => {
      cancelTimer();
      if (stopped) return;
      timer = setTimeout(() => void tick(), delay);
    };

    const tick = async () => {
      if (stopped) return;

      if (!isPollable()) {
        // Paused: keep a slow heartbeat so a lost `online`/`visibilitychange`
        // event cannot leave the board dead for the rest of the session.
        schedule(POLL_RECHECK_MS);
        return;
      }

      // Read the board *before* dispatching — the fulfilled reducer is what
      // inserts the new rows, and a new row must not look new to itself.
      const board = store.getState().order;
      for (const order of board.orders) seen.add(order.id);
      const knownIds = warmed ? Array.from(seen) : [];

      try {
        const query = feedWalkQuery(walk);
        // A new order always sorts into the first page (`updatedAt DESC`), so a
        // continuation page can only carry older rows. On a walk that started
        // without a floor those are the whole order history and must never
        // toast as new.
        const firstPage = !query.cursorUpdatedAt;
        const res = await dispatch(
          getOrdersFeed({ ...query, limit: FEED_PAGE_SIZE })
        ).unwrap();
        const feed = feedOf(res);

        failures = 0;
        walk = advanceWalk(walk, feed);

        if (warmed && firstPage && feed?.updated?.length) {
          const fresh = freshItems(knownIds, feed.updated);
          if (fresh.length) {
            try {
              onNewOrdersRef.current?.(fresh);
            } catch {
              // Announcing an order is best-effort UI (toast/notification):
              // a browser that refuses it must never turn a good poll into a
              // failed one and skip the refetch below.
            }
          }
        }
        warmed = true;

        // Everything the feed mentioned is now known, changed or not.
        for (const item of feed?.updated ?? []) seen.add(item.id);

        if (shouldRefetch(feed)) onRefetchRef.current();
      } catch (err) {
        // A failed poll never clears the board — it only stretches the wait.
        failures += 1;
        schedule(
          isThrottled(err) ? POLL_MAX_MS : backoffDelay(intervalMs, failures)
        );
        return;
      }

      schedule(intervalMs);
    };

    // Coming back to a tab that was parked — or to a network that was down —
    // is the moment worth asking in, so the wait is dropped to nothing.
    const wake = () => {
      if (stopped) return;
      if (!isPollable()) {
        cancelTimer();
        return;
      }
      schedule(0);
    };

    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", wake);
    window.addEventListener("offline", wake);

    schedule(intervalMs);

    return () => {
      stopped = true;
      cancelTimer();
      unsubscribeSession();
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", wake);
      window.removeEventListener("offline", wake);
    };
  }, [dispatch, store, enabled, intervalMs]);
}
