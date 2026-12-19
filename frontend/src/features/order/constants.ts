import {
  publicStrings,
  formatString,
  type PublicStrings,
} from "@/features/i18n/public-strings";
import { publicLocaleFor } from "@/libs/price";

export const ORDER_STATUSES = [
  "pending",
  "confirmed",
  "preparing",
  "ready",
  "served",
  "completed",
  "cancelled",
] as const;

export type OrderStatusCode = (typeof ORDER_STATUSES)[number];

export const ORDER_STATUS_FA: Record<OrderStatusCode, string> = {
  pending: "در انتظار تایید",
  confirmed: "تایید شده",
  preparing: "در حال آماده‌سازی",
  ready: "آماده",
  served: "سرو شد",
  completed: "تکمیل شد",
  cancelled: "لغو شد",
};

export function orderStatusLabel(status: string): string {
  return (
    (ORDER_STATUS_FA as Record<string, string>)[status] ?? status
  );
}

/**
 * `orderStatusLabel` in the menu's language, for the customer-facing pages.
 *
 * The wording itself lives in `features/i18n/public-strings.ts` (one dictionary
 * for all four locales); this only looks it up. `ORDER_STATUS_FA` above is left
 * untouched — it is the dashboard's Persian source and the dashboard is Persian.
 * An unknown code still falls through to the raw code rather than to blank text,
 * so a status the frontend has never heard of is visible, not invisible.
 */
export function orderStatusLabelFor(
  lang: string | null | undefined,
  status: string
): string {
  return statusLabels(publicStrings(lang))[status] ?? status;
}

function statusLabels(s: PublicStrings): Record<string, string> {
  return {
    pending: s.order_status_pending,
    confirmed: s.order_status_confirmed,
    preparing: s.order_status_preparing,
    ready: s.order_status_ready,
    served: s.order_status_served,
    completed: s.order_status_completed,
    cancelled: s.order_status_cancelled,
  };
}

export const ORDER_TYPES = ["dine_in", "takeaway", "delivery"] as const;

export type OrderTypeCode = (typeof ORDER_TYPES)[number];

export const ORDER_TYPE_FA: Record<OrderTypeCode, string> = {
  dine_in: "حضوری",
  takeaway: "بیرون‌بر",
  delivery: "ارسال",
};

export function orderTypeLabel(type: string): string {
  return (ORDER_TYPE_FA as Record<string, string>)[type] ?? type;
}

/** `orderTypeLabel` in the menu's language; see `orderStatusLabelFor`. */
export function orderTypeLabelFor(
  lang: string | null | undefined,
  type: string
): string {
  const s = publicStrings(lang);
  const labels: Record<string, string> = {
    dine_in: s.order_type_dine_in,
    takeaway: s.order_type_takeaway,
    delivery: s.order_type_delivery,
  };
  return labels[type] ?? type;
}

export const ORDER_TYPE_OPTIONS = ORDER_TYPES.map((value) => ({
  value,
  label: ORDER_TYPE_FA[value],
}));

/**
 * Client-side mirror of the backend machine (owner perspective) — only for
 * deciding which action buttons to show. The server re-validates everything.
 */
const OWNER_NEXT: Record<string, OrderStatusCode[]> = {
  pending: ["confirmed", "cancelled"],
  confirmed: ["preparing", "cancelled"],
  preparing: ["ready", "cancelled"],
  ready: ["served", "cancelled"],
  served: ["completed", "cancelled"],
  completed: [],
  cancelled: [],
};

export function ownerAllowedNext(status: string): OrderStatusCode[] {
  return OWNER_NEXT[status] ?? [];
}

export const STATUS_ACTION_LABEL: Record<OrderStatusCode, string> = {
  pending: "در انتظار تایید",
  confirmed: "تایید سفارش",
  preparing: "شروع آماده‌سازی",
  ready: "اعلام آمادگی",
  served: "ثبت سرو",
  completed: "تکمیل سفارش",
  cancelled: "لغو سفارش",
};

/**
 * How `formatFaDateTime` prints the date part.
 *
 * `monthName` keeps the «۲۴ مهر ۱۴۰۵» style the message, complaint and review
 * lists use; the default numeric style is the compact «۱۴۰۵/۰۷/۲۴».
 * `dateOnly` drops the clock for membership and expiry cells. Every style is
 * `Intl` over `fa-IR`, so a caller never needs its own `toLocaleString`.
 */
export interface FaDateTimeOptions {
  /** Print the month by name instead of the numeric date. */
  monthName?: boolean;
  /** Print only the date, without the clock. */
  dateOnly?: boolean;
}

export function formatFaDateTime(
  value?: string,
  options: FaDateTimeOptions = {}
): string {
  if (!value) return "—";
  const { monthName = false, dateOnly = false } = options;
  try {
    const d = new Date(value);
    if (monthName) {
      if (dateOnly) {
        return d.toLocaleDateString("fa-IR", {
          year: "numeric",
          month: "short",
          day: "numeric",
        });
      }
      return d.toLocaleString("fa-IR", {
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
    }
    const date = d.toLocaleDateString("fa-IR");
    return dateOnly
      ? date
      : `${date} ${d.toLocaleTimeString("fa-IR", {
          hour: "2-digit",
          minute: "2-digit",
        })}`;
  } catch {
    return "—";
  }
}

/**
 * `formatFaDateTime` in the menu's language — «۱۴۰۵/۰۷/۲۴ ۱۴:۳۰» /
 * `24/07/2026 14:30` / `٢٤‏/٠٧‏/٢٠٢٦ ١٤:٣٠ م` / `24.07.2026 14:30`.
 *
 * `publicLocaleFor` is the same lookup table `formatPriceFor` uses, so a date and
 * the price beside it always agree on digits and separators. `formatFaDateTime`
 * stays exactly as it is for the dashboard.
 */
export function formatDateTimeFor(
  lang: string | null | undefined,
  value?: string
): string {
  if (!value) return "—";
  const locale = publicLocaleFor(lang);
  try {
    const d = new Date(value);
    return `${d.toLocaleDateString(locale)} ${d.toLocaleTimeString(locale, {
      hour: "2-digit",
      minute: "2-digit",
    })}`;
  } catch {
    return "—";
  }
}

/**
 * «۵ دقیقه پیش» / «۲ ساعت پیش» / «دیروز» — the same moment in Persian words,
 * for the places where an absolute date is more precision than a customer
 * needs. Anything under a minute reads «همین الان».
 *
 * `Intl.RelativeTimeFormat` is used with an explicit `fa-IR` locale rather than
 * the browser default so the wording does not follow the visitor's OS into
 * English; the unit is capped at days, which is as far as a QR order history
 * goes before «تاریخ» is appended by the caller.
 */
const RELATIVE_UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 365 * 24 * 60 * 60 * 1000],
  ["month", 30 * 24 * 60 * 60 * 1000],
  ["day", 24 * 60 * 60 * 1000],
  ["hour", 60 * 60 * 1000],
  ["minute", 60 * 1000],
];

export function formatFaRelative(value?: string): string {
  if (!value) return "—";
  const then = Date.parse(value);
  if (!Number.isFinite(then)) return "—";

  const diff = then - Date.now();
  const absolute = Math.abs(diff);
  const formatter = new Intl.RelativeTimeFormat("fa-IR", { numeric: "auto" });

  for (const [unit, ms] of RELATIVE_UNITS) {
    if (absolute >= ms) {
      return formatter.format(Math.round(diff / ms), unit);
    }
  }
  return formatter.format(0, "second");
}

/**
 * `formatFaRelative` in the menu's language — «۵ دقیقه پیش» / `5 minutes ago` /
 * «منذ ٥ دقائق» / `5 dakika önce`.
 *
 * Same `Intl.RelativeTimeFormat` mechanism and the same `RELATIVE_UNITS` ladder
 * as the Persian version above, so the two never drift apart; only the locale
 * changes. The locale is explicit (never the browser default) so the wording
 * cannot follow the visitor's OS into a language the menu is not in.
 */
export function formatRelativeFor(
  lang: string | null | undefined,
  value?: string
): string {
  if (!value) return "—";
  const then = Date.parse(value);
  if (!Number.isFinite(then)) return "—";

  const diff = then - Date.now();
  const absolute = Math.abs(diff);
  const formatter = new Intl.RelativeTimeFormat(publicLocaleFor(lang), {
    numeric: "auto",
  });

  for (const [unit, ms] of RELATIVE_UNITS) {
    if (absolute >= ms) {
      return formatter.format(Math.round(diff / ms), unit);
    }
  }
  return formatter.format(0, "second");
}

/**
 * `orders_recorded_at` in the menu's language — the "placed 5 minutes ago — the
 * exact moment" line both the order card and the tracking header print. Both
 * values arrive already formatted by the two functions above.
 */
export function formatRecordedAtFor(
  lang: string | null | undefined,
  iso: string | undefined
): string {
  return formatString(publicStrings(lang).orders_recorded_at, {
    relative: formatRelativeFor(lang, iso),
    absolute: formatDateTimeFor(lang, iso),
  });
}
