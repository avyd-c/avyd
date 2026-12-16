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
 * The orders / debts / complaints tabs are links, not embedded lists: there is
 * no order-by-customer or complaint-by-customer endpoint, and the three target
 * pages keep their filters in local state (they read no query params from the
 * URL), so a `?search=` link would silently not filter anything. The
 * description says exactly that and points at each page's own search box.
 *
 * `notes` and `points` render inline (their forms and ledger read the customer
 * id directly), so they are not part of this map.
 */
export function customerTabLink(
  tab: Exclude<CustomerTab, "notes" | "points">,
): CustomerTabLink {
  switch (tab) {
    case "orders":
      return {
        href: "/dashboard/orders",
        title: "سفارش‌های این مشتری",
        description:
          "صفحه سفارش‌ات فیلتر را از آدرس نمی‌خواند؛ پس از باز شدن، شماره مشتری را در کادر جستجو وارد کنید (جستجو شماره تلفن را پشتیبانی می‌کند).",
      };
    case "debts":
      return {
        href: "/dashboard/debts",
        title: "بدهی‌های این مشتری",
        description:
          "صفحه بدهی‌ها فیلتر را از آدرس نمی‌خواند؛ پس از باز شدن، شماره مشتری را در کادر جستجو وارد کنید (جستجو نام و شماره تلفن را پشتیبانی می‌کند).",
      };
    case "complaints":
      return {
        href: "/dashboard/complaints",
        title: "شکایت‌های این مشتری",
        description:
          "صفحه شکایت‌ها فیلتر را از آدرس نمی‌خواند؛ پس از باز شدن، شماره یا نام مشتری را جستجو کنید (جستجو متن، راه ارتباطی و آدرس منو را می‌گردد).",
      };
  }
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
