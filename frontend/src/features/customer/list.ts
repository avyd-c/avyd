import type { PaginationMeta } from "@/types/api";
import { normalizeIranPhone } from "@/libs/phone";
import {
  classifyLoad,
  loadErrorMessage,
  type LoadState,
} from "@/features/dashboard/load-state";
import {
  EMPTY_CUSTOMER_STATS,
  type CustomerStats,
  type CustomerType,
} from "./types";

/**
 * Server-side paging for `GET /customer` (#195).
 *
 * Wire (`ListCustomersDto` extends `PaginationQueryDto`): query `page` >= 1,
 * `limit` 1..100, optional `search` (max 80 chars) matching the phone OR the
 * name. The response is a paginated envelope: `data` is the page's customers
 * and `meta` carries `{ page, limit, total, totalPages }`. `total` is the count
 * of every matching customer, independent of the page, so it — never
 * `items.length` — governs the page count (closed #30: no 20-row client slice).
 */
/**
 * Where a debts row hands an unlinked customer's phone to this list. The
 * phone must not travel in the URL (logs/history/shared links), so the
 * debts page stashes the normalized number under this sessionStorage key
 * and the customers page reads + removes it once as its initial search.
 */
export const CUSTOMERS_SEARCH_STORAGE_KEY = "avyd:customers-search";

export const CUSTOMER_PAGE_SIZE = 10;
const MAX_CUSTOMER_PAGE_SIZE = 100;
/** `ListCustomersDto.search` is `@MaxLength(80)`; a longer term is a 400. */
export const CUSTOMER_SEARCH_MAX = 80;

const positiveInt = (value: number | undefined, fallback: number) =>
  typeof value === "number" && Number.isFinite(value)
    ? Math.max(1, Math.trunc(value))
    : fallback;

export interface CustomerListArgs {
  search?: string;
  page?: number;
  limit?: number;
  /** «فقط بدهکارها» — server-side open-balance filter. */
  hasDebt?: boolean;
  /** Archived (soft-deleted) customers only; absent reads the active list. */
  archived?: boolean;
}

export interface CustomerListQuery {
  page: number;
  limit: number;
  search?: string;
  hasDebt?: boolean;
  archived?: boolean;
}

/**
 * A search term that is only phone characters (digits incl. Persian ones,
 * `+`, spaces, dashes, parentheses) is folded to the canonical stored form
 * before dispatch, so «+98 912…» and «۰۹۱۲…» find the same row the name
 * search would miss. Anything with letters keeps the name search untouched.
 */
const PHONE_LIKE = /^[+\d\s\-()۰-۹٠-٩]+$/;
const HAS_DIGIT = /[\d۰-۹٠-٩]/;

export function normalizeCustomerSearch(term: string): string {
  const trimmed = term.trim();
  if (trimmed && PHONE_LIKE.test(trimmed) && HAS_DIGIT.test(trimmed)) {
    return normalizeIranPhone(trimmed);
  }
  return trimmed;
}

/** Exact query params for the list request — no undeclared fields. */
export function buildCustomerListQuery({
  search,
  page,
  limit,
  hasDebt,
  archived,
}: CustomerListArgs = {}): CustomerListQuery {
  const trimmed = normalizeCustomerSearch(search ?? "").slice(
    0,
    CUSTOMER_SEARCH_MAX,
  );
  return {
    page: positiveInt(page, 1),
    limit: Math.min(
      MAX_CUSTOMER_PAGE_SIZE,
      positiveInt(limit, CUSTOMER_PAGE_SIZE),
    ),
    ...(trimmed ? { search: trimmed } : {}),
    ...(hasDebt ? { hasDebt: true } : {}),
    ...(archived ? { archived: true } : {}),
  };
}

const nonNegativeInt = (value: unknown): number =>
  typeof value === "number" && Number.isFinite(value)
    ? Math.max(0, Math.trunc(value))
    : 0;

/** The wire `stats` block → UI stats; a missing block reads as zeros. */
export function normalizeCustomerStats(raw: unknown): CustomerStats {
  if (!raw || typeof raw !== "object") return { ...EMPTY_CUSTOMER_STATS };
  const stats = raw as Partial<CustomerStats>;
  return {
    ordersCount: nonNegativeInt(stats.ordersCount),
    totalSpent: nonNegativeInt(stats.totalSpent),
    debtBalance: nonNegativeInt(stats.debtBalance),
    openDebtsCount: nonNegativeInt(stats.openDebtsCount),
    lastOrderAt:
      typeof stats.lastOrderAt === "string" && stats.lastOrderAt
        ? stats.lastOrderAt
        : null,
  };
}

export interface CustomerPageData {
  items: CustomerType[];
  total: number;
  page: number;
  limit: number;
}

/**
 * One wire row → the UI type, tolerating a missing legacy `_id` (the server
 * always sends both, but a malformed row must not crash the list) and dropping
 * rows with no id at all.
 */
export function normalizeCustomer(raw: unknown): CustomerType | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Partial<CustomerType>;
  const id =
    typeof row._id === "string" && row._id
      ? row._id
      : typeof row.id === "string"
        ? row.id
        : "";
  if (!id) return null;
  return {
    _id: id,
    id: typeof row.id === "string" && row.id ? row.id : id,
    name: typeof row.name === "string" ? row.name : "",
    phone: typeof row.phone === "string" ? row.phone : "",
    notes: typeof row.notes === "string" ? row.notes : "",
    preferences:
      row.preferences && typeof row.preferences === "object"
        ? (row.preferences as Record<string, unknown>)
        : null,
    createdAt: typeof row.createdAt === "string" ? row.createdAt : "",
    updatedAt: typeof row.updatedAt === "string" ? row.updatedAt : "",
    marketingOptOut: row.marketingOptOut === true,
    stats: normalizeCustomerStats(row.stats),
  };
}

/** Map the envelope into list state, tolerating missing/malformed data. */
export function readCustomerPage(payload: unknown): CustomerPageData {
  const data = (payload as { data?: unknown } | undefined)?.data;
  const meta = (payload as { meta?: Partial<PaginationMeta> } | undefined)?.meta;
  const items = Array.isArray(data)
    ? data
        .map(normalizeCustomer)
        .filter((customer): customer is CustomerType => customer !== null)
    : [];
  const total =
    typeof meta?.total === "number" && Number.isFinite(meta.total)
      ? Math.max(0, Math.trunc(meta.total))
      : 0;
  return {
    items,
    total,
    page: positiveInt(meta?.page, 1),
    limit: positiveInt(meta?.limit, CUSTOMER_PAGE_SIZE),
  };
}

/** Page arithmetic from the server total; `safePage` keeps the UI in range. */
export function customerPageInfo(
  total: number,
  page: number,
  limit: number = CUSTOMER_PAGE_SIZE,
) {
  const size = Math.min(MAX_CUSTOMER_PAGE_SIZE, positiveInt(limit, CUSTOMER_PAGE_SIZE));
  const safeTotal = Number.isFinite(total) ? Math.max(0, Math.trunc(total)) : 0;
  const totalPages = Math.max(1, Math.ceil(safeTotal / size));
  return {
    totalPages,
    safePage: Math.min(positiveInt(page, 1), totalPages),
  };
}

/** A settled list fetch: state plus the Persian message only when there is one. */
export interface CustomerListView {
  state: LoadState;
  message: string | null;
}

export const CUSTOMERS_ERROR_FALLBACK = "دریافت مشتریان انجام نشد";

/**
 * One render decision for the list (closed #100/#124): a failure is never
 * painted as «مشتری‌ای پیدا نشد», and a failed refresh over existing rows stays
 * `stale` instead of wiping them.
 */
export function customerListView({
  pending,
  error,
  count,
}: {
  pending: boolean;
  error: unknown;
  count: number;
}): CustomerListView {
  const state = classifyLoad({ pending, error, count });
  return {
    state,
    message:
      state === "error" || state === "stale"
        ? loadErrorMessage(error, CUSTOMERS_ERROR_FALLBACK)
        : null,
  };
}
