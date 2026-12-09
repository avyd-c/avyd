import { ORDER_STATUSES, type OrderStatusCode } from "./constants";
import type { DsTone } from "@/libs/ds";

/**
 * Pure board helpers for the orders Live Board (DS v3 wave 1).
 * No JSX, no I/O — safe for vitest.
 *
 * The board itself filters server-side (`GET /orders` with `status`/`type`/
 * `search`); these helpers mirror that logic for anything that must stay
 * testable without a DOM: client-side filtering, the seven status counters
 * and page clamping.
 */

/** Backend page-size guard: a limit above this is clamped, never sent raw. */
export const BOARD_PAGE_LIMIT_MAX = 100;

export interface BoardOrderLike {
  id: string;
  orderNumber?: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
  status: string;
  type: string;
}

export interface BoardFilter {
  status?: string;
  type?: string;
  query?: string;
}

const KNOWN_STATUSES: ReadonlySet<string> = new Set<string>(ORDER_STATUSES);

function normalizeQuery(query: string): string {
  return query.trim().toLowerCase();
}

/**
 * Client-side mirror of the board's server filters.
 * - `status`/`type` match exactly; an empty filter means "all".
 * - `query` is trimmed and case-insensitive and matches the order id,
 *   order number, customer name or customer phone (substring).
 */
export function filterOrders<T extends BoardOrderLike>(
  orders: readonly T[],
  filter: BoardFilter,
): T[] {
  const status = (filter.status ?? "").trim();
  const type = (filter.type ?? "").trim();
  const query = normalizeQuery(filter.query ?? "");
  return orders.filter((order) => {
    if (status && order.status !== status) return false;
    if (type && order.type !== type) return false;
    if (query) {
      const haystack = [
        order.id,
        order.orderNumber ?? "",
        order.customerName ?? "",
        order.customerPhone ?? "",
      ];
      const hit = haystack.some((field) =>
        field.toLowerCase().includes(query),
      );
      if (!hit) return false;
    }
    return true;
  });
}

/**
 * Counters for the summary strip. All seven keys are always present
 * (zero-filled); rows with an unknown status are ignored, not counted.
 */
export function groupCountsByStatus<T extends Pick<BoardOrderLike, "status">>(
  orders: readonly T[],
): Record<OrderStatusCode, number> {
  const counts: Record<OrderStatusCode, number> = {
    pending: 0,
    confirmed: 0,
    preparing: 0,
    ready: 0,
    served: 0,
    completed: 0,
    cancelled: 0,
  };
  for (const order of orders) {
    if (KNOWN_STATUSES.has(order.status)) {
      counts[order.status as OrderStatusCode] += 1;
    }
  }
  return counts;
}

export interface BoardPage {
  totalPages: number;
  safePage: number;
  offset: number;
}

/**
 * Badge tone for an order status code. Kept next to the board (not in
 * `libs/ds`) because these seven codes are the board's own domain —
 * `dsToneFromStatus` only knows generic words and maps four of them to
 * `info`. Tones follow the Live Board hierarchy: new/waiting neutral,
 * accepted informational, cooking needs attention, ready/done success,
 * cancelled danger.
 */
export function orderStatusToTone(status: string): DsTone {
  switch (status) {
    case "pending":
      return "neutral";
    case "confirmed":
      return "info";
    case "preparing":
      return "warning";
    case "ready":
    case "served":
    case "completed":
      return "success";
    case "cancelled":
      return "danger";
    default:
      return "info";
  }
}

/**
 * Page math for the board pager. `totalPages` is at least 1 (so the pager
 * can render its `totalPages <= 1` early-out), `safePage` is clamped into
 * `[1, totalPages]` and `offset` is the clamped row offset. The limit is
 * clamped into `[1, BOARD_PAGE_LIMIT_MAX]`; nonsense totals/pages fall back
 * to the first page of an empty list.
 *
 * NOTE: `admin/src/libs/page-state.ts#paginate` is the admin twin with one
 * deliberate difference — empty collections report `totalPages: 0` there
 * (its list pages render the empty row on `totalPages === 0`). Both clamp
 * page/limit identically; do not "unify" them without updating both pagers.
 */
export function paginate(
  total: number,
  page: number,
  limit: number,
): BoardPage {
  const safeTotal = Number.isFinite(total)
    ? Math.max(0, Math.floor(total))
    : 0;
  const safeLimit = Number.isFinite(limit)
    ? Math.min(Math.max(1, Math.floor(limit)), BOARD_PAGE_LIMIT_MAX)
    : 10;
  const totalPages = Math.max(1, Math.ceil(safeTotal / safeLimit));
  const safePage = Number.isFinite(page)
    ? Math.min(Math.max(1, Math.floor(page)), totalPages)
    : 1;
  return { totalPages, safePage, offset: (safePage - 1) * safeLimit };
}
