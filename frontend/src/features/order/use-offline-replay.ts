"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useAppDispatch } from "@/store/hooks";
import { createManualOrder } from "@/store/order/action";
import { getApiMessage } from "@/libs/api-errors";
import { formatNumber } from "@/libs/price";
import { notifySuccess } from "@/libs/toast";
import {
  ORDER_QUEUE_KEY,
  classifyReplayError,
  markQueueEntryFailed,
  markQueueEntrySynced,
  newIdempotencyKey,
  readOrderQueue,
  removeQueueEntry,
  writeOrderQueue,
  type OrderQueueEntry,
} from "./offline-queue";
import {
  planReplay,
  replayEntryViews,
  replayErrorInput,
  replayFollowUp,
  requeueEntry,
  type ReplayEntryView,
} from "./offline-replay";
import {
  ORDER_REPLAY_LOCK_KEY,
  REPLAY_LOCK_TTL_MS,
  acquireReplayLock,
  releaseReplayLock,
} from "./replay-lock";

export interface UseOfflineReplayOptions {
  /** Bumped by a caller that wrote the queue itself (e.g. a POS enqueue). */
  refreshToken?: number;
  /** An entry replayed successfully: the board may reload. */
  onReplayed?: () => void;
}

/**
 * The replay's UI state for one mounted page: what the banner renders plus
 * the actions it offers.
 */
export interface OfflineReplayState {
  /** `navigator.onLine`, read once mounted. */
  online: boolean;
  /** Pending entries plus the ones that synced in this session. */
  views: ReplayEntryView[];
  /** Entries still waiting for the server (queued + failed). */
  pendingCount: number;
  /** A flush is running in this tab. */
  replaying: boolean;
  /** The entry currently on the wire, if any. */
  sendingKey: string | null;
  /** The session is dead: nothing is sent until the cashier signs in again. */
  needsAuth: boolean;
  /** Clear the failure and send this entry again. */
  retry: (key: string) => void;
  /** Drop this entry from the queue. */
  discard: (key: string) => void;
  /** Ask for an immediate flush (ignores the backoff). */
  flush: () => void;
}

/**
 * Owns the offline replay for one mounted dashboard page (#291, slice C of
 * #212).
 *
 * The durable queue lives in `localStorage` (`offline-queue.ts`), the decisions
 * are the pure functions of `offline-replay.ts`, and the cross-tab lease is
 * `replay-lock.ts`; this hook is only the wiring: online/offline and storage
 * listeners, one sequential flush at a time, and the per-entry UI state.
 *
 * Every send goes through the existing `createManualOrder` thunk - the same
 * axios client, cookies and single-flight refresh as a live submit - with the
 * entry's idempotency key in the body, so a replay after a lost response is
 * answered by the server with the original order instead of a duplicate.
 */
export function useOfflineReplay(
  options: UseOfflineReplayOptions = {}
): OfflineReplayState {
  const { refreshToken = 0 } = options;
  const dispatch = useAppDispatch();

  const [online, setOnline] = useState(true);
  const [entries, setEntries] = useState<OrderQueueEntry[]>([]);
  const [sendingKey, setSendingKey] = useState<string | null>(null);
  const [settledKeys, setSettledKeys] = useState<string[]>([]);
  const [needsAuth, setNeedsAuth] = useState(false);
  const [replaying, setReplaying] = useState(false);

  // One identity per mounted tab; the cross-tab lease is written under it.
  const ownerRef = useRef("");
  if (!ownerRef.current) ownerRef.current = newIdempotencyKey();

  const mountedRef = useRef(true);
  const runningRef = useRef(false);
  const rerunRef = useRef(false);
  const needsAuthRef = useRef(false);
  const retryAtRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flushRef = useRef<() => void>(() => {});
  const onReplayedRef = useRef(options.onReplayed);

  useEffect(() => {
    onReplayedRef.current = options.onReplayed;
  }, [options.onReplayed]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      // A running flush releases the lease itself when it ends; releasing it
      // here while a request is still in flight would let another tab start a
      // second flush against the same entry.
    };
  }, []);

  const refresh = useCallback(() => {
    if (!mountedRef.current) return;
    setEntries(readOrderQueue());
  }, []);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const schedule = useCallback(
    (delay: number) => {
      // A running flush can outlive its component: scheduling after unmount
      // would keep dispatching orders (and re-triggering logout) in the
      // background with nobody to show the result to.
      if (!mountedRef.current) return;
      clearTimer();
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        flushRef.current();
      }, Math.max(0, delay));
    },
    [clearTimer]
  );

  const runFlush = useCallback(async () => {
    if (runningRef.current) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;

    const wait = retryAtRef.current - Date.now();
    if (wait > 0) {
      schedule(wait);
      return;
    }
    if (!acquireReplayLock(undefined, ownerRef.current)) {
      // Another tab is flushing. Check back once its lease could have
      // expired, so a crashed tab does not strand the queue.
      schedule(REPLAY_LOCK_TTL_MS + 5_000);
      return;
    }

    runningRef.current = true;
    let replayed = 0;
    // One attempt per entry per round: a failed local write (queue full,
    // blocked storage) must not turn into an endless resend loop. The replay
    // is idempotent, so the next round may safely try again.
    const attempted = new Set<string>();

    try {
      // Sequential, oldest first: one order on the wire at a time.
      for (;;) {
        // The page can unmount mid-flush: stop before dispatching another.
        if (!mountedRef.current) break;
        if (typeof navigator !== "undefined" && navigator.onLine === false) {
          break;
        }
        // Renew the lease before every send; losing it stops this tab.
        if (!acquireReplayLock(undefined, ownerRef.current)) break;

        const decision = planReplay(readOrderQueue(), {
          online: true,
          now: Date.now(),
          needsAuth: needsAuthRef.current,
          retryAt: retryAtRef.current,
        });
        if (decision.type !== "send") {
          if (decision.type === "wait" && decision.delayMs > 0) {
            schedule(decision.delayMs);
          }
          break;
        }

        const entry = decision.entry;
        // The planner only sends manual entries; this narrows the body type.
        if (entry.kind !== "manual") break;
        if (attempted.has(entry.idempotencyKey)) break;
        attempted.add(entry.idempotencyKey);
        // Only now is there something to send: an empty queue must not flash
        // «در حال ارسال...».
        if (mountedRef.current) {
          setReplaying(true);
          setSendingKey(entry.idempotencyKey);
        }
        try {
          await dispatch(
            createManualOrder({
              ...entry.body,
              idempotencyKey: entry.idempotencyKey,
            })
          ).unwrap();
          markQueueEntrySynced(entry.idempotencyKey);
          if (mountedRef.current) {
            setSettledKeys((keys) => [
              ...keys.slice(-9),
              entry.idempotencyKey,
            ]);
          }
          replayed += 1;
        } catch (err) {
          const kind = classifyReplayError(replayErrorInput(err));
          markQueueEntryFailed(entry.idempotencyKey, {
            lastError: getApiMessage(err, "ارسال سفارش انجام نشد"),
            conflict: kind,
          });
          // `entry.attempts` is the number of failures before this one, so
          // the first retry waits exactly the documented base delay.
          const follow = replayFollowUp(
            { type: "failed", kind },
            entry.attempts
          );
          if (follow.needsAuth) {
            needsAuthRef.current = true;
            if (mountedRef.current) setNeedsAuth(true);
          }
          if (follow.retryDelayMs !== null) {
            retryAtRef.current = Date.now() + follow.retryDelayMs;
            schedule(follow.retryDelayMs);
          }
          if (follow.stop) break;
        } finally {
          if (mountedRef.current) setSendingKey(null);
          refresh();
        }
      }
    } finally {
      releaseReplayLock(undefined, ownerRef.current);
      runningRef.current = false;
      if (mountedRef.current) setReplaying(false);
      refresh();
      if (replayed > 0 && mountedRef.current) {
        notifySuccess(`${formatNumber(replayed)} سفارش از صف ارسال شد`);
        onReplayedRef.current?.();
      }
      // Something was written while the loop was busy: run once more, unless
      // the page is gone (then nothing may be scheduled).
      if (rerunRef.current) {
        rerunRef.current = false;
        if (mountedRef.current) schedule(0);
      }
    }
  }, [dispatch, refresh, schedule]);

  const requestFlush = useCallback(() => {
    if (runningRef.current) {
      rerunRef.current = true;
      return;
    }
    // The flush is background work: a failure in a listener callback must not
    // surface as an unhandled rejection.
    void runFlush().catch(() => undefined);
  }, [runFlush]);

  flushRef.current = requestFlush;

  // Re-read the queue and try to flush on mount and whenever the caller says
  // it wrote the queue itself (a POS enqueue).
  useEffect(() => {
    refresh();
    requestFlush();
  }, [refresh, requestFlush, refreshToken]);

  // Connection and cross-tab listeners: reconnect is the moment worth
  // flushing in, and another tab's write is what this tab must see.
  useEffect(() => {
    const readOnline = () =>
      setOnline(typeof navigator === "undefined" || navigator.onLine !== false);

    readOnline();

    const onOnline = () => {
      setOnline(true);
      retryAtRef.current = 0;
      requestFlush();
    };
    const onOffline = () => setOnline(false);
    const onStorage = (event: StorageEvent) => {
      if (
        event.key !== ORDER_QUEUE_KEY &&
        event.key !== ORDER_REPLAY_LOCK_KEY
      ) {
        return;
      }
      refresh();
      if (event.key === ORDER_QUEUE_KEY) requestFlush();
    };

    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("storage", onStorage);
    };
  }, [refresh, requestFlush]);

  /**
   * Make one failed entry eligible again. It is rewritten in place - same
   * idempotency key, same body - so the server still answers a replay of the
   * first attempt with the original order; only the local failure is cleared.
   */
  const retry = useCallback(
    (key: string) => {
      writeOrderQueue(
        readOrderQueue().map((entry) =>
          entry.idempotencyKey === key ? requeueEntry(entry) : entry
        )
      );
      needsAuthRef.current = false;
      setNeedsAuth(false);
      retryAtRef.current = 0;
      refresh();
      requestFlush();
    },
    [refresh, requestFlush]
  );

  const discard = useCallback(
    (key: string) => {
      removeQueueEntry(key);
      refresh();
    },
    [refresh]
  );

  const flush = useCallback(() => {
    // A manual flush is the cashier saying "try now": let it attempt a send
    // even after an auth failure (the interceptor still owns the real refresh).
    needsAuthRef.current = false;
    setNeedsAuth(false);
    retryAtRef.current = 0;
    requestFlush();
  }, [requestFlush]);

  return {
    online,
    views: replayEntryViews(entries, { sendingKey, settledKeys }),
    pendingCount: entries.filter((entry) => entry.status !== "synced").length,
    replaying,
    sendingKey,
    needsAuth,
    retry,
    discard,
    flush,
  };
}
