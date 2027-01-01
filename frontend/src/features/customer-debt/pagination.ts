import type {
  CustomerDebtItemType,
  CustomerDebtTotalsType,
} from "./schemas";

/**
 * Server-side paging for `GET /order/debt`. Kept out of `schemas.ts` on the
 * same rule as `sort.ts`: the store imports this at runtime, so a type-only
 * import here must never pull zod into the root layout chunk.
 *
 * Wire (unchanged, #30): query `page` >= 1, `limit` 1..100 (`PaginationQueryDto`);
 * response is a message envelope whose `data` is `{ items, total, totals }`.
 * `total` is the count of all matching live debts, independent of the page, so
 * it — not `items.length` — governs the page count. There is no envelope
 * `meta` on this route (the controller uses `results.message`).
 */
export const DEBT_PAGE_SIZE = 10;
const MAX_DEBT_PAGE_SIZE = 100;

const positiveInt = (value: number | undefined, fallback: number) =>
  typeof value === "number" && Number.isFinite(value)
    ? Math.max(1, Math.trunc(value))
    : fallback;

export interface DebtQueryArgs {
  page?: number;
  limit?: number;
  search?: string;
  /** One CRM customer's debts (the profile's debts tab / prefiltered page). */
  customerId?: string;
  /** `open` = still collectable, `settled` = fully paid, `all` = both. */
  status?: "open" | "settled" | "all";
}

/** Exact query params for the list request — no undeclared fields. */
export function buildDebtQuery({ page, limit, search, customerId, status }: DebtQueryArgs) {
  const trimmed = search?.trim();
  return {
    page: positiveInt(page, 1),
    limit: Math.min(MAX_DEBT_PAGE_SIZE, positiveInt(limit, DEBT_PAGE_SIZE)),
    ...(trimmed ? { search: trimmed } : {}),
    ...(customerId ? { customerId } : {}),
    ...(status && status !== "all" ? { status } : {}),
  };
}

export interface DebtPageData {
  items: CustomerDebtItemType[];
  total: number;
  totals: CustomerDebtTotalsType | null;
}

/** Map the envelope `data` into state, tolerating missing/malformed data. */
export function readDebtPage(payload: unknown): DebtPageData {
  const data = (payload as { data?: Record<string, unknown> } | undefined)
    ?.data;
  const rawTotal = data?.total;
  const rawTotals = data?.totals;
  return {
    items: Array.isArray(data?.items)
      ? (data.items as CustomerDebtItemType[])
      : [],
    total:
      typeof rawTotal === "number" && Number.isFinite(rawTotal)
        ? Math.max(0, Math.trunc(rawTotal))
        : 0,
    totals:
      rawTotals && typeof rawTotals === "object"
        ? {
            ...(rawTotals as CustomerDebtTotalsType),
            openCount:
              typeof (rawTotals as CustomerDebtTotalsType).openCount === "number"
                ? (rawTotals as CustomerDebtTotalsType).openCount
                : 0,
            debtorsCount:
              typeof (rawTotals as CustomerDebtTotalsType).debtorsCount === "number"
                ? (rawTotals as CustomerDebtTotalsType).debtorsCount
                : 0,
            unlinkedOpenCount:
              typeof (rawTotals as CustomerDebtTotalsType).unlinkedOpenCount ===
              "number"
                ? (rawTotals as CustomerDebtTotalsType).unlinkedOpenCount
                : 0,
            unlinkedDebtorsCount:
              typeof (rawTotals as CustomerDebtTotalsType).unlinkedDebtorsCount ===
              "number"
                ? (rawTotals as CustomerDebtTotalsType).unlinkedDebtorsCount
                : 0,
          }
        : null,
  };
}

/** Page arithmetic from the server total; `safePage` keeps the UI in range. */
export function debtPageInfo(total: number, pageSize: number, requestedPage: number) {
  const size = Math.min(
    MAX_DEBT_PAGE_SIZE,
    positiveInt(pageSize, DEBT_PAGE_SIZE),
  );
  const totalPages = Math.max(1, Math.ceil(Math.max(0, total) / size));
  return {
    totalPages,
    safePage: Math.min(positiveInt(requestedPage, 1), totalPages),
  };
}
