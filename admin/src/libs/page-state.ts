/**
 * Pure list-page helpers (DS v3 admin wave 1).
 *
 * `paginate` clamps server-side paging math; `filterByQuery` is the shared
 * client-side search used by list pages that filter locally. Both are pure —
 * no store, no HTTP — so they are covered by `page-state.spec.ts`.
 */

import type { DsTone } from "./ds";

/** Upper bound for a page size — guards against absurd `limit` values. */
export const PAGE_STATE_MAX_LIMIT = 100;

/**
 * Clamp a page number to the valid range `[1, totalPages]`, treating an empty
 * collection (`totalPages <= 0`) as a single valid page. Never returns below 1.
 */
export function clampPage(page: number, totalPages: number): number {
  return Math.max(1, Math.min(page, Math.max(1, totalPages)));
}

/** Fallback page size when `limit` is missing or not a number. */
export const PAGE_STATE_DEFAULT_LIMIT = 10;

export interface PaginateResult {
  totalPages: number;
  safePage: number;
  offset: number;
}

function toFiniteInt(value: number, fallback: number): number {
  return Number.isFinite(value) ? Math.trunc(value) : fallback;
}

/**
 * Clamp paging math: `limit` into `[1, PAGE_STATE_MAX_LIMIT]`, `page` into
 * `[1, totalPages]`. Empty collections report `totalPages: 0` with
 * `safePage: 1` and `offset: 0` so the list page shows its empty state.
 *
 * NOTE: `frontend/src/features/order/board.ts#paginate` is the frontend twin
 * with one deliberate difference — empty collections report `totalPages: 1`
 * there (its pager early-outs on `totalPages <= 1`). Both clamp page/limit
 * identically; do not "unify" them without updating both pagers.
 */
export function paginate(
  total: number,
  page: number,
  limit: number,
): PaginateResult {
  const safeTotal = Number.isFinite(total) ? Math.max(0, Math.trunc(total)) : 0;
  const safeLimit = Math.min(
    Math.max(toFiniteInt(limit, PAGE_STATE_DEFAULT_LIMIT), 1),
    PAGE_STATE_MAX_LIMIT,
  );
  const totalPages = safeTotal === 0 ? 0 : Math.ceil(safeTotal / safeLimit);
  const safePage =
    totalPages === 0
      ? 1
      : Math.min(Math.max(toFiniteInt(page, 1), 1), totalPages);
  const offset = (safePage - 1) * safeLimit;
  return { totalPages, safePage, offset };
}

function readPath(row: unknown, path: string): unknown {
  let current: unknown = row;
  for (const segment of path.split(".")) {
    if (current === null || current === undefined) return undefined;
    if (typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

/**
 * Keep the rows where any of `keys` (dot paths, e.g. `"user.name"`)
 * contains `query`. The query is trimmed and matched case-insensitively;
 * an empty query returns every row. Numbers/booleans match via `String()`.
 *
 * NOTE: list pages fetch server-side, so this is a testable mirror for
 * local filtering (same role as `board.ts` on the frontend) — not dead
 * code. The server remains the source of truth.
 */
export function filterByQuery<T>(rows: T[], keys: string[], query: string): T[] {
  const needle = query.trim().toLowerCase();
  if (needle === "") return rows;
  return rows.filter((row) =>
    keys.some((key) => {
      const value = readPath(row, key);
      if (value === null || value === undefined) return false;
      return String(value).toLowerCase().includes(needle);
    }),
  );
}

/**
 * Badge tones for admin list domains. Kept here (not in `libs/ds`) because
 * these labels are the admin's own domain — `dsToneFromStatus` only knows
 * generic words and maps `فعال`/`غیرفعال`/role names to `info`, which makes
 * active vs inactive indistinguishable.
 */
export function roleTone(role: string): DsTone {
  return role === "admin" ? "info" : "neutral";
}

export function activeTone(isActive: boolean): DsTone {
  return isActive ? "success" : "neutral";
}

export const SUBSCRIPTION_STATUS_LABELS: Record<string, string> = {
  pending: "در انتظار",
  completed: "تکمیل شده",
  failed: "ناموفق",
  expired: "منقضی شده",
  cancelled: "لغو شده",
};

export function subscriptionStatusLabel(status: string | null): string {
  if (!status) return "—";
  return SUBSCRIPTION_STATUS_LABELS[status] ?? "نامشخص";
}

export type EditableSubscriptionStatus = "pending" | "completed" | "failed";

export function isEditableSubscriptionStatus(
  status: string | null,
): status is EditableSubscriptionStatus {
  return status === "pending" || status === "completed" || status === "failed";
}

export function subscriptionStatusTone(status: string): DsTone {
  switch (status) {
    case "pending":
      return "neutral";
    case "completed":
      return "success";
    case "failed":
      return "danger";
    case "expired":
      return "warning";
    case "cancelled":
      return "neutral";
    default:
      return "neutral";
  }
}
