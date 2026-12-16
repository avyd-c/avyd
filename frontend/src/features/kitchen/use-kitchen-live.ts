"use client";

import { useEffect, useRef, useState } from "react";
import { canPoll } from "@/features/order/live-feed";
import { KITCHEN_POLL_MS, nextKitchenPollDelay } from "./board";

/**
 * Client hooks behind the kitchen display (#203). The decisions themselves
 * live in the pure `board.ts` / `order/live-feed.ts` helpers; these only own
 * the timers and the monotonic anchor.
 */

/** How long a paused poller sleeps before looking at the clock again. */
const POLL_RECHECK_MS = 60_000;

/** A hidden tab and a disconnected browser are both reasons not to ask. */
function isPollable(): boolean {
  const visible =
    typeof document === "undefined" || document.visibilityState !== "hidden";
  const online = typeof navigator === "undefined" || navigator.onLine !== false;
  return canPoll(visible, online);
}

/** Monotonic milliseconds; never the wall clock. */
function monotonicNow(): number {
  return typeof performance !== "undefined" ? performance.now() : 0;
}

export interface UseKitchenLiveOptions {
  /** One queue read. Must reject when the request failed (it drives backoff). */
  onPoll: () => Promise<unknown>;
  intervalMs?: number;
  enabled?: boolean;
}

/**
 * Polls the kitchen queue on a chained timeout (never `setInterval`: one
 * request at a time, and the next wait depends on how the last one went).
 *
 * It pauses on a hidden tab or a dead connection with a slow heartbeat, wakes
 * immediately on `visibilitychange`/`online`, and backs off on failures via
 * `nextKitchenPollDelay` (a 429 jumps straight to the ceiling). The same
 * policy as the owner order board, reusing its pure helpers.
 */
export function useKitchenLive({
  onPoll,
  intervalMs = KITCHEN_POLL_MS,
  enabled = true,
}: UseKitchenLiveOptions) {
  const onPollRef = useRef(onPoll);
  useEffect(() => {
    onPollRef.current = onPoll;
  }, [onPoll]);

  useEffect(() => {
    if (!enabled) return;

    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let failures = 0;

    const cancelTimer = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    };

    const schedule = (delay: number) => {
      cancelTimer();
      if (stopped) return;
      timer = setTimeout(() => void tick(), delay);
    };

    const tick = async () => {
      if (stopped) return;
      if (!isPollable()) {
        schedule(POLL_RECHECK_MS);
        return;
      }
      try {
        await onPollRef.current();
        failures = 0;
      } catch (err) {
        failures += 1;
        schedule(nextKitchenPollDelay(failures, err, intervalMs));
        return;
      }
      schedule(intervalMs);
    };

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
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", wake);
      window.removeEventListener("offline", wake);
    };
  }, [enabled, intervalMs]);
}

/**
 * Seconds elapsed since the last server answer, measured on the monotonic
 * clock. `version` is bumped by the slice on every accepted queue response,
 * so each poll re-anchors the tickers at zero; the board adds this to the
 * server's `elapsedSeconds` and never reads the device wall clock.
 */
export function useSecondsSinceServer(version: number): number {
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    setSeconds(0);
    const start = monotonicNow();
    const timer = setInterval(() => {
      setSeconds(Math.floor((monotonicNow() - start) / 1000));
    }, 1000);
    return () => clearInterval(timer);
  }, [version]);

  return seconds;
}

/** True while the browser reports a connection. Starts optimistic for SSR. */
export function useOnlineStatus(): boolean {
  const [online, setOnline] = useState(true);

  useEffect(() => {
    const update = () => setOnline(navigator.onLine !== false);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);

  return online;
}
