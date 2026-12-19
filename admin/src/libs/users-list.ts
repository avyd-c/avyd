/**
 * Pure helpers for the admin users list (`pages/UsersPage.tsx`).
 *
 * `clampUserPage` decides which page to show after the list shrinks under the
 * current page (a delete); `createLatestRequest` is the newest-wins guard
 * shared by every list load (effect, delete, reactivate, deactivate) so a slow
 * response for an older page or search can neither paint nor clear `pending`.
 */

import { paginate } from "./page-state";

/**
 * The page to request after the list changed: never past the last page that
 * still has rows, never below 1. An empty list (`total = 0`) keeps the single
 * valid page 1, so the page renders its empty state instead of a phantom page
 * with no pager.
 */
export function clampUserPage(
  page: number,
  total: number,
  pageSize: number,
): number {
  return paginate(total, page, pageSize).safePage;
}

export interface LatestRequest {
  /** Marks a new request as the latest one and returns its token. */
  start(): number;
  /** True only while `token` belongs to the newest request. */
  isLatest(token: number): boolean;
  /** Drops the current request (effect cleanup): nothing may paint anymore. */
  invalidate(): void;
}

/**
 * Monotonic token source for overlapping async loads. A load keeps the token
 * `start()` returned and, once its response arrives, asks `isLatest(token)`
 * before touching shared state: an older response that resolves late is
 * ignored instead of overwriting the newer list.
 */
export function createLatestRequest(): LatestRequest {
  let seq = 0;
  let latest = 0;
  return {
    start() {
      latest = ++seq;
      return latest;
    },
    isLatest(token) {
      return token === latest;
    },
    invalidate() {
      latest = ++seq;
    },
  };
}
