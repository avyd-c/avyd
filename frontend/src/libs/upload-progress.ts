"use client";

import { useEffect, useState } from "react";

/**
 * Byte-level progress of an in-flight multipart upload, as reported by
 * axios' `onUploadProgress`. `total` is 0 when the browser does not know the
 * body length, in which case `percent` is 0 rather than a fabricated number.
 */
export interface UploadProgress {
  loaded: number;
  total: number;
  percent: number;
}

const THROTTLE_MS = 100;

let current: UploadProgress = { loaded: 0, total: 0, percent: 0 };
const listeners = new Set<(p: UploadProgress) => void>();

let pending: UploadProgress | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let lastEmit = 0;

function emit(p: UploadProgress) {
  current = p;
  listeners.forEach((listener) => listener(p));
}

/**
 * Throttled report: never push a state update on every progress chunk.
 * The final (100%) value is flushed immediately so it is never dropped by
 * the throttle.
 */
export function reportUploadProgress(p: UploadProgress) {
  if (p.percent === 100) {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    pending = null;
    lastEmit = Date.now();
    emit(p);
    return;
  }

  const now = Date.now();
  if (now - lastEmit >= THROTTLE_MS) {
    lastEmit = now;
    emit(p);
  } else {
    pending = p;
    if (!timer) {
      timer = setTimeout(() => {
        timer = null;
        if (pending) {
          const next = pending;
          pending = null;
          lastEmit = Date.now();
          emit(next);
        }
      }, THROTTLE_MS - (now - lastEmit));
    }
  }
}

/** Reset the store to idle. Call on completion, failure and unmount. */
export function resetUploadProgress() {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  pending = null;
  lastEmit = 0;
  emit({ loaded: 0, total: 0, percent: 0 });
}

/** Subscribe to progress updates. Returns an unsubscribe function. */
export function subscribeUploadProgress(
  listener: (p: UploadProgress) => void
): () => void {
  listeners.add(listener);
  listener(current);
  return () => {
    listeners.delete(listener);
  };
}

/** React hook returning the current upload progress. */
export function useUploadProgress(): UploadProgress {
  const [state, setState] = useState<UploadProgress>(current);
  useEffect(() => {
    return subscribeUploadProgress(setState);
  }, []);
  return state;
}
