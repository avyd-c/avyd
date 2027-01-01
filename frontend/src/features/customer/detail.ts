import { loadErrorMessage } from "@/features/dashboard/load-state";
import { parsePreferencesText } from "./preferences";
import type { CustomerNotesBody } from "./types";

/**
 * The customer detail page's decisions, kept pure so vitest can pin them
 * without a DOM: which tab is active, which page state to render, and the exact
 * `POST /customer/update` body the notes form sends.
 */

export const CUSTOMER_TABS = ["orders", "debts", "points", "notes", "complaints"] as const;
export type CustomerTab = (typeof CUSTOMER_TABS)[number];

/**
 * The `?tab=` value → a known tab. An absent or hand-edited value falls back to
 * the first tab instead of rendering nothing.
 */
export function toCustomerTab(value: string | null | undefined): CustomerTab {
  return CUSTOMER_TABS.includes(value as CustomerTab)
    ? (value as CustomerTab)
    : "orders";
}

const CUSTOMER_TAB_LABELS: Record<CustomerTab, string> = {
  orders: "سفارش‌ها",
  debts: "بدهی‌ها",
  points: "امتیازها",
  notes: "یادداشت",
  complaints: "شکایت‌ها",
};

export function customerTabLabel(tab: CustomerTab): string {
  return CUSTOMER_TAB_LABELS[tab];
}

export type CustomerDetailState = "loading" | "ready" | "not-found" | "error";

/** The server's HTTP status from a rejection envelope, when there is one. */
export function apiStatusCode(error: unknown): number | undefined {
  if (!error || typeof error !== "object") return undefined;
  const status = (error as { statusCode?: unknown }).statusCode;
  return typeof status === "number" ? status : undefined;
}

/**
 * A *settled* detail request → the page state.
 *
 * The page owns a local `CustomerDetailState` that starts at `loading`, so the
 * first render can never claim «پیدا نشد» before a request exists, and a stale
 * error left in the shared slice by the list page can never paint a failure.
 * Only a real 404 is `not-found`; every other failure (including a network
 * error with no envelope) is `error`.
 */
export function classifyCustomerDetailResult(
  outcome: { ok: true } | { ok: false; error: unknown },
): Exclude<CustomerDetailState, "loading"> {
  if (outcome.ok) return "ready";
  return apiStatusCode(outcome.error) === 404 ? "not-found" : "error";
}

export const CUSTOMER_DETAIL_ERROR_FALLBACK = "دریافت مشتری انجام نشد";

/** The server's Persian message for a non-404 failure, never a Latin default. */
export function customerDetailErrorMessage(error: unknown): string {
  return loadErrorMessage(error, CUSTOMER_DETAIL_ERROR_FALLBACK);
}

export interface CustomerTabLink {
  href: string;
  title: string;
  description: string;
}

/**
 * Where the profile hands the customer's phone to the complaints page.
 * The phone must not travel in the URL (it would leak into logs, history
 * and shared links), so the profile writes the normalized number under
 * this sessionStorage key and the complaints page reads + removes it once
 * as its initial search.
 */
export const COMPLAINTS_SEARCH_STORAGE_KEY = "avyd:complaints-search";

/**
 * The complaints tab is the one remaining link: orders and debts render
 * inline now (the server filters both by `customerId`, phone fallback
 * included), but complaints have no by-customer endpoint, so the tab hands
 * the complaints page the customer's phone through session storage (see
 * `COMPLAINTS_SEARCH_STORAGE_KEY`) — one click lands on exactly this
 * customer's complaints without the number in the URL.
 *
 * `notes` and `points` render inline, as do `orders` and `debts`, so they
 * are not part of this map.
 */
export function customerTabLink(
  tab: "complaints",
  phone: string,
): CustomerTabLink {
  void tab;
  void phone;
  return {
    href: "/dashboard/complaints",
    title: "شکایت‌های این مشتری",
    description:
      "شکایت‌های مرتبط با این مشتری در صفحه شکایت‌ها با شماره او جستجو می‌شود؛ با یک کلیک همان فهرست فیلترشده باز می‌شود.",
  };
}

export type CustomerNotesPayload =
  | { ok: true; body: CustomerNotesBody }
  | { ok: false; message: string };

/**
 * The exact update body for the notes tab: the id, the trimmed note, and the
 * parsed preferences (`null` clears the column). An unparseable preferences
 * text never reaches the API.
 */
export function buildCustomerNotesPayload(
  id: string,
  notes: string,
  preferencesText: string,
): CustomerNotesPayload {
  const parsed = parsePreferencesText(preferencesText);
  if (!parsed.ok) return { ok: false, message: parsed.message };
  return {
    ok: true,
    body: { id, notes: notes.trim(), preferences: parsed.value },
  };
}
