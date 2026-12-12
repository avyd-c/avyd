import { normalizeMenuTheme } from "@/features/menu/themes";
import type { MenuThemeId } from "@/features/menu/themes";

/** One key for every menu — "my orders" lists across all restaurants. */
const ORDERS_KEY = "avyd:orders";

/** Newest-first history is capped so localStorage can never fill up. */
export const MAX_STORED_ORDERS = 20;

export interface StoredOrder {
  id: string;
  orderNumber: string;
  /**
   * No credential is persisted here by design (#130): the public
   * `cancelToken` lives only in memory (checkout `result` + track URL) and is
   * never written to `localStorage`, so XSS or a shared machine cannot reuse
   * it after a restart. History is metadata only (link back + display).
   */
  /** Menu slug, so "my orders" can link back to the menu. */
  slug: string;
  lang: string;
  total: number;
  /** ISO 8601 */
  createdAt: string;
  theme: MenuThemeId;
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function asFiniteNumber(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function createdAtTime(order: StoredOrder): number {
  const t = Date.parse(order.createdAt);
  return Number.isFinite(t) ? t : 0;
}

function byNewestFirst(a: StoredOrder, b: StoredOrder): number {
  return createdAtTime(b) - createdAtTime(a);
}

/**
 * Coerce a raw `localStorage` entry into a `StoredOrder`. Anything that is not
 * an object with a non-empty string `id` is rejected, and every other field is
 * coerced, so a hand-edited or half-written entry can never break a caller.
 * A legacy `cancelToken` present from before #130 is dropped on read — it is
 * never returned and never written back.
 */
function toStoredOrder(value: unknown): StoredOrder | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }

  const raw = value as Record<string, unknown>;
  const id = asString(raw.id);
  if (!id) return null;

  return {
    id,
    orderNumber: asString(raw.orderNumber),
    slug: asString(raw.slug),
    lang: asString(raw.lang),
    total: asFiniteNumber(raw.total),
    createdAt: asString(raw.createdAt),
    theme: normalizeMenuTheme(raw.theme),
  };
}

/**
 * Coerce a raw `localStorage` payload into the newest-first history. Pure: no
 * storage access, so it is tested directly. A missing key, malformed JSON or a
 * non-array payload all read as "no history" — a corrupt payload has nothing
 * recoverable to show, and a retry would read the same bytes. A storage
 * *failure* is different and is reported by {@link readOrdersFrom}.
 */
export function parseStoredOrders(raw: string | null): StoredOrder[] {
  if (!raw) return [];

  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];

    return parsed
      .map(toStoredOrder)
      .filter((o): o is StoredOrder => o !== null)
      .sort(byNewestFirst);
  } catch {
    return [];
  }
}

/** Why the stored history could not be read. */
export type OrderStoreError = "storage-unavailable";

export interface StoredOrdersResult {
  orders: StoredOrder[];
  /** `null` when storage answered, even with an empty history. */
  error: OrderStoreError | null;
}

/**
 * Read the history through an injected storage. A thrown `getItem` (private
 * mode, blocked storage, quota) is reported as an {@link OrderStoreError}
 * instead of being swallowed into an empty list, so a caller can tell "no
 * orders" apart from "could not read".
 */
export function readOrdersFrom(
  storage: Pick<Storage, "getItem">
): StoredOrdersResult {
  try {
    return {
      orders: parseStoredOrders(storage.getItem(ORDERS_KEY)),
      error: null,
    };
  } catch {
    return { orders: [], error: "storage-unavailable" };
  }
}

/**
 * Read the stored history, newest first. There is no storage during SSR, so
 * that reads as an empty history; in the browser a storage failure is returned
 * to the caller instead of being hidden.
 */
export function readOrders(): StoredOrdersResult {
  if (typeof window === "undefined") return { orders: [], error: null };
  return readOrdersFrom(window.localStorage);
}

/**
 * The history as a plain array for callers that only need the entries and
 * cannot render an error (`saveOrder`, `removeOrder`, `getOrderTheme`). A
 * storage failure reads as `[]` here; `/orders` uses {@link readOrders}.
 */
export function listOrders(): StoredOrder[] {
  return readOrders().orders;
}

/**
 * Persist one order's display metadata so "my orders" survives a browser
 * restart. The `cancelToken` is deliberately never stored (#130): it lives
 * only in memory (checkout result + track URL). Re-saving the same `id`
 * updates the entry in place instead of duplicating it, the history is
 * re-sorted newest-first and truncated to {@link MAX_STORED_ORDERS}.
 */
export function saveOrder(order: StoredOrder): void {
  if (typeof window === "undefined") return;

  const incoming = toStoredOrder(order);
  if (!incoming) return;

  try {
    const next = [incoming, ...listOrders().filter((o) => o.id !== incoming.id)]
      .sort(byNewestFirst)
      .slice(0, MAX_STORED_ORDERS);

    window.localStorage.setItem(ORDERS_KEY, JSON.stringify(next));
  } catch {
    // Storage full/blocked — the order still lives on the server.
  }
}

/** Forget one order, e.g. after the customer cancels it. */
export function removeOrder(id: string): void {
  if (typeof window === "undefined") return;
  if (!id) return;

  try {
    const next = listOrders().filter((o) => o.id !== id);
    window.localStorage.setItem(ORDERS_KEY, JSON.stringify(next));
  } catch {
    // Nothing to do — the entry simply stays until the next successful write.
  }
}

/**
 * The theme an order was placed under, or `null` when the order is unknown
 * (never placed from this browser, or evicted by the history cap). The caller
 * decides the fallback — `orderThemeTokens` already normalises its input.
 */
export function getOrderTheme(id: string): MenuThemeId | null {
  if (!id) return null;
  return listOrders().find((o) => o.id === id)?.theme ?? null;
}
