/**
 * Pure helpers for the owner's subscription ledger
 * (`GET /subscription/history`, issue #208).
 *
 * The wire row lives in `store/subscription/subscriptionSlice`; this module only
 * maps it to display decisions (status vocabulary, receipt amounts, page
 * arithmetic), so `history.spec.ts` pins them without a DOM.
 *
 * `authority` is deliberately absent from the row type: it is a payment token,
 * not a receipt field, and the server never sends it on this route.
 */
import type { DsTone } from "@/libs/ds";
import type {
  PlanResponse,
  SubscriptionHistoryItem,
} from "@/store/subscription/subscriptionSlice";

/** Printed where the server sent nothing — never an invented value. */
export const HISTORY_MISSING_VALUE = "—";

/** Rows per page on the billing ledger (the server accepts 1-100). */
export const HISTORY_PAGE_SIZE = 10;

/** The backend DTO's `limit` ceiling. */
export const HISTORY_MAX_LIMIT = 100;

// ---------- status ----------

export type HistoryStatusKind =
  | "pending"
  | "completed"
  | "failed"
  | "expired"
  | "cancelled"
  | "unknown";

const STATUS_LABELS: Record<HistoryStatusKind, string> = {
  pending: "در انتظار پرداخت",
  completed: "پرداخت موفق",
  failed: "ناموفق",
  expired: "منقضی",
  cancelled: "لغو شده",
  unknown: "نامشخص",
};

const STATUS_TONES: Record<HistoryStatusKind, DsTone> = {
  pending: "warning",
  completed: "success",
  failed: "danger",
  expired: "neutral",
  cancelled: "neutral",
  unknown: "neutral",
};

/** The documented wire status, or `unknown` for a value this client predates. */
export function historyStatusKind(status: string): HistoryStatusKind {
  switch (status.trim().toLowerCase()) {
    case "pending":
      return "pending";
    case "completed":
      return "completed";
    case "failed":
      return "failed";
    case "expired":
      return "expired";
    case "cancelled":
      return "cancelled";
    default:
      return "unknown";
  }
}

export function historyStatusLabel(status: string): string {
  return STATUS_LABELS[historyStatusKind(status)];
}

/**
 * Explicit domain tone map. Unknown statuses stay `neutral` on purpose: the
 * generic `dsToneFromStatus` maps them to `info`, which would paint a status
 * this client cannot explain as if it were a known one.
 */
export function historyStatusTone(status: string): DsTone {
  return STATUS_TONES[historyStatusKind(status)];
}

// ---------- plan name ----------

export const UNKNOWN_PLAN_LABEL = "پلن نامشخص";

/** Resolve the wire plan id against the already-loaded catalogue. */
export function historyPlanName(
  plans: Pick<PlanResponse, "id" | "name">[],
  planId: string
): string {
  return plans.find((plan) => plan.id === planId)?.name ?? UNKNOWN_PLAN_LABEL;
}

// ---------- dates ----------

/** A Jalali date for a wire ISO string; `—` for null or unreadable input. */
export function formatHistoryDate(iso: string | null | undefined): string {
  if (!iso) return HISTORY_MISSING_VALUE;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return HISTORY_MISSING_VALUE;
  return date.toLocaleDateString("fa-IR");
}

/** The paid period as «start تا end», keeping a half-known range readable. */
export function historyValidityLabel(
  item: Pick<SubscriptionHistoryItem, "startDate" | "endDate">
): string {
  const start = formatHistoryDate(item.startDate);
  const end = formatHistoryDate(item.endDate);
  if (start === HISTORY_MISSING_VALUE && end === HISTORY_MISSING_VALUE) {
    return HISTORY_MISSING_VALUE;
  }
  return `${start} تا ${end}`;
}

// ---------- receipt ----------

export interface ReceiptAmountLine {
  key: "original" | "discount" | "paid";
  label: string;
  amount: number;
}

/**
 * The paid line's label. `pricePaid` is only a settled amount: a pending row
 * stores the payable amount and a failed one was never charged, so both get
 * the neutral «مبلغ». Completed, cancelled and expired rows are terminal and
 * carry the term the owner paid for (the backend keeps a cancelled row's paid
 * window), so they keep «مبلغ پرداخت‌شده».
 */
function paidAmountLabel(status: string): string {
  switch (historyStatusKind(status)) {
    case "completed":
    case "cancelled":
    case "expired":
      return "مبلغ پرداخت‌شده";
    default:
      return "مبلغ";
  }
}

/**
 * The receipt's amount lines, in reading order.
 *
 * `originalAmount` and `discountAmount` are nullable on the wire: a row written
 * before the columns existed (or an admin-assigned term with no payment) has
 * `null`, and printing it as ۰ تومان would invent a value the server never
 * recorded. A recorded discount of `0` means "nothing deducted", so it is
 * hidden too; the paid line is always last and always present, labelled by
 * `paidAmountLabel` so an unpaid row never reads as charged.
 */
export function receiptAmountLines(
  item: Pick<
    SubscriptionHistoryItem,
    "status" | "originalAmount" | "discountAmount" | "pricePaid"
  >
): ReceiptAmountLine[] {
  const lines: ReceiptAmountLine[] = [];
  if (item.originalAmount !== null) {
    lines.push({
      key: "original",
      label: "مبلغ اولیه",
      amount: item.originalAmount,
    });
  }
  if (item.discountAmount !== null && item.discountAmount > 0) {
    lines.push({
      key: "discount",
      label: "تخفیف و اعتبار",
      amount: item.discountAmount,
    });
  }
  lines.push({
    key: "paid",
    label: paidAmountLabel(item.status),
    amount: item.pricePaid,
  });
  return lines;
}

/** Trimmed reference fields; `null` when absent or blank. */
export function receiptReferences(
  item: Pick<SubscriptionHistoryItem, "discountCode" | "refId">
): { discountCode: string | null; refId: string | null } {
  const clean = (value: string | null): string | null => {
    const trimmed = value?.trim();
    return trimmed ? trimmed : null;
  };
  return {
    discountCode: clean(item.discountCode),
    refId: clean(item.refId),
  };
}

// ---------- page math ----------

/**
 * A page's rows, newest first. The server already orders by `createdAt desc`;
 * this keeps the guarantee local (and stable) so a future server order change
 * cannot silently reverse the ledger. Rows with an unreadable date keep their
 * relative position at the end.
 */
export function historyNewestFirst(
  items: SubscriptionHistoryItem[]
): SubscriptionHistoryItem[] {
  const time = (item: SubscriptionHistoryItem): number => {
    if (!item.createdAt) return -Infinity;
    const ms = new Date(item.createdAt).getTime();
    return Number.isNaN(ms) ? -Infinity : ms;
  };
  return [...items].sort((a, b) => {
    const diff = time(b) - time(a);
    // Two unreadable dates subtract to NaN; the stable sort keeps their order.
    return Number.isNaN(diff) ? 0 : diff;
  });
}

/**
 * Clamp a requested page/limit to the bounds the backend's
 * `PaginationQueryDto` accepts (`page >= 1`, `1 <= limit <= 100`), so a bad
 * local state can never turn into a 400.
 */
export function historyPageParams(
  page: number,
  limit: number = HISTORY_PAGE_SIZE
): { page: number; limit: number } {
  const safePage = Number.isFinite(page) ? Math.max(1, Math.trunc(page)) : 1;
  const safeLimit = Number.isFinite(limit)
    ? Math.min(HISTORY_MAX_LIMIT, Math.max(1, Math.trunc(limit)))
    : HISTORY_PAGE_SIZE;
  return { page: safePage, limit: safeLimit };
}

/** Total pages for the pagination control; an empty ledger is one page. */
export function historyTotalPages(total: number, limit: number): number {
  if (!Number.isFinite(total) || total <= 0) return 1;
  if (!Number.isFinite(limit) || limit <= 0) return 1;
  return Math.max(1, Math.ceil(total / limit));
}
