import { formatNumber, normalizeDigits } from "@/libs/price";
import { matchesSearchText } from "@/libs/search-text";
import { money } from "./payment";

/**
 * Pure review-step helpers for the POS redesign: which orders the review
 * lists (scopes), the review draft's field validation, and how an order's
 * tenders / credit debt read on the receipt side. No React, no Redux, no
 * I/O — the page renders what these decide, and the server re-validates
 * everything structural (payment method, phone for credit, table for
 * dine-in) at `POST /order/create` / `POST /order/tender`.
 */

// ---------------------------------------------------------------------------
// Review list scopes
// ---------------------------------------------------------------------------

/** Statuses that still belong to the live board (everything but the end). */
export const ACTIVE_ORDER_STATUSES = [
  "pending",
  "confirmed",
  "preparing",
  "ready",
  "served",
] as const;

export type PosScope = "active" | "today" | "all";

function startOfLocalDay(now: Date): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

function endOfLocalDay(now: Date): Date {
  return new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    23,
    59,
    59,
    999
  );
}

/**
 * `OrdersListParams` for one review scope. `active` is a fresh copy on every
 * call, so a caller mutating the list can never poison the shared constant;
 * `today` is the local calendar day of `now` (23:59:59.999 at the end);
 * `all` sends nothing.
 */
export function scopeListParams(
  scope: PosScope,
  now: Date
): { statuses?: string[]; from?: string; to?: string } {
  switch (scope) {
    case "active":
      return { statuses: [...ACTIVE_ORDER_STATUSES] };
    case "today":
      return {
        from: startOfLocalDay(now).toISOString(),
        to: endOfLocalDay(now).toISOString(),
      };
    case "all":
    default:
      return {};
  }
}

// ---------------------------------------------------------------------------
// Review draft validation
// ---------------------------------------------------------------------------

export interface PosReviewDraft {
  orderType: string;
  table: string;
  paymentMethod: string;
  isEmployee: boolean;
  customerPhone: string;
  tipError?: string;
}

export interface PosFieldErrors {
  orderType?: string;
  table?: string;
  paymentMethod?: string;
  customerPhone?: string;
  tip?: string;
}

/**
 * Field errors for the review step, with the dashboard's exact wording.
 * Mirrors the manual-order builder: a table is required only for dine-in
 * (switching the type away drops the requirement — clearing the field for
 * the payload is the page's job), employees must pick a payment method,
 * and credit sales need an Iranian mobile number. A tip error computed by
 * the tip parser passes through untouched under `tip`.
 */
export function validatePosReview(draft: PosReviewDraft): PosFieldErrors {
  const errors: PosFieldErrors = {};

  if (!draft.orderType.trim()) {
    errors.orderType = "نوع سفارش را انتخاب کن.";
  }
  if (draft.orderType === "dine_in" && !draft.table.trim()) {
    errors.table = "برای سفارش حضوری شماره میز الزامی است.";
  }
  if (draft.isEmployee && !draft.paymentMethod) {
    errors.paymentMethod = "روش پرداخت را انتخاب کن.";
  }
  if (draft.paymentMethod === "credit") {
    const digits = normalizeDigits(draft.customerPhone).replace(/\D/g, "");
    if (!digits) {
      errors.customerPhone = "برای فروش اعتباری شماره تلفن الزامی است.";
    } else if (!/^09\d{9}$/.test(digits)) {
      errors.customerPhone =
        "شماره تلفن معتبر نیست؛ مثل ۰۹۱۲۳۴۵۶۷۸۹ وارد کنید.";
    }
  }
  if (draft.tipError) {
    errors.tip = draft.tipError;
  }

  return errors;
}

const POS_FIELD_ORDER: (keyof PosFieldErrors)[] = [
  "orderType",
  "table",
  "paymentMethod",
  "customerPhone",
  "tip",
];

/** The first field to focus/scroll to, in the form's visual order. */
export function firstPosFieldError(
  errors: PosFieldErrors
): keyof PosFieldErrors | undefined {
  for (const key of POS_FIELD_ORDER) {
    if (errors[key]) return key;
  }
  return undefined;
}

// ---------------------------------------------------------------------------
// Financial status of an existing order
// ---------------------------------------------------------------------------

export type FinancialStatus = "paid" | "partial" | "unpaid" | "unknown";

/**
 * Payment state from whatever subset of the detail payload is present.
 * `isPaid` and a zero `remaining` both settle the order (a stale remaining
 * never overrides `isPaid`); a positive remaining splits on whether anything
 * was paid. Anything less specific — including a remaining with no paid
 * amount at all — is `unknown`, never guessed.
 */
export function financialStatusOf(input: {
  paidAmount?: number;
  remaining?: number;
  isPaid?: boolean;
}): FinancialStatus {
  if (input.isPaid === true || input.remaining === 0) return "paid";
  if (
    input.remaining !== undefined &&
    input.remaining > 0 &&
    input.paidAmount !== undefined &&
    input.paidAmount > 0
  ) {
    return "partial";
  }
  if (
    input.remaining !== undefined &&
    input.remaining > 0 &&
    input.paidAmount === 0
  ) {
    return "unpaid";
  }
  return "unknown";
}

export const FINANCIAL_STATUS_FA: Record<FinancialStatus, string> = {
  paid: "ماندهٔ سفارش صفر",
  partial: "پرداخت جزئی",
  unpaid: "پرداخت‌نشده",
  unknown: "وضعیت پرداخت نامشخص",
};

// ---------------------------------------------------------------------------
// Tenders and credit debt
// ---------------------------------------------------------------------------

/**
 * Split an order's tenders into money actually received (cash + card) and
 * credit recorded. Unknown methods count in neither; amounts go through
 * `money()`, so negatives and non-finite values read as zero.
 */
export function tenderSplit(
  tenders: readonly { method: string; amount: number }[] | undefined | null
): { receivedCashCard: number; creditRecorded: number } {
  let receivedCashCard = 0;
  let creditRecorded = 0;
  for (const tender of tenders ?? []) {
    if (!tender) continue;
    const amount = money(tender.amount);
    if (tender.method === "cash" || tender.method === "card") {
      receivedCashCard += amount;
    } else if (tender.method === "credit") {
      creditRecorded += amount;
    }
  }
  return { receivedCashCard, creditRecorded };
}

/**
 * The credit view of an order: whether it carries credit at all, how much
 * is still outstanding, and how much credit the tenders recorded. The
 * server debt row wins when present; a locked credit method without one
 * derives the outstanding as total minus cash/card received. A plain
 * cash/card order with no credit tenders has no credit view at all.
 */
export function creditDebtView(input: {
  paymentMethod?: string;
  total?: number;
  tenders?: readonly { method: string; amount: number }[] | null;
  debt?: { total: number; paid: number; remaining: number } | null;
}): { hasCredit: boolean; outstanding?: number; creditRecorded: number } {
  const { receivedCashCard, creditRecorded } = tenderSplit(input.tenders);
  const hasCredit =
    input.paymentMethod === "credit" ||
    !!input.debt ||
    creditRecorded > 0;

  let outstanding: number | undefined;
  if (input.debt) {
    outstanding = Math.max(0, input.debt.remaining);
  } else if (
    input.paymentMethod === "credit" &&
    typeof input.total === "number"
  ) {
    outstanding = Math.max(0, input.total - receivedCashCard);
  }

  return {
    hasCredit,
    ...(outstanding !== undefined ? { outstanding } : {}),
    creditRecorded,
  };
}

/** May a credit tender still be recorded on this order? */
export function canTenderCredit(
  order: { paymentMethod?: string; debt?: unknown } | null | undefined
): boolean {
  return !!order && (order.paymentMethod === "credit" || !!order.debt);
}

// ---------------------------------------------------------------------------
// Catalog search
// ---------------------------------------------------------------------------

/** Category names of the catalog, unique, in first-seen order. */
export function catalogCategories<T extends { categoryName: string }>(
  items: readonly T[]
): string[] {
  const seen = new Set<string>();
  const categories: string[] = [];
  for (const item of items) {
    if (!seen.has(item.categoryName)) {
      seen.add(item.categoryName);
      categories.push(item.categoryName);
    }
  }
  return categories;
}

/**
 * Catalog items matching the category (`""` = all, else exact) and the
 * name query. Matching goes through `matchesSearchText`, so Arabic
 * ي/ك, the ZWNJ and Persian/Arabic digit scripts all normalize before
 * comparing — a query typed on any keyboard finds the item.
 */
export function filterCatalogItems<T extends { name: string; categoryName: string }>(
  items: readonly T[],
  query: string,
  category: string
): T[] {
  return items.filter(
    (item) =>
      (category === "" || item.categoryName === category) &&
      matchesSearchText(item.name, query)
  );
}

// ---------------------------------------------------------------------------
// Cart count label
// ---------------------------------------------------------------------------

/**
 * The cart count caption: lines only when every line is a single item,
 * otherwise both numbers («۵ عدد · ۳ قلم»). Counts are display numbers,
 * so both go through `formatNumber` (Persian digits).
 */
export function posCartCountLabel(summary: {
  itemCount: number;
  lineCount: number;
}): string {
  return summary.itemCount !== summary.lineCount
    ? `${formatNumber(summary.itemCount)} عدد · ${formatNumber(summary.lineCount)} قلم`
    : `${formatNumber(summary.itemCount)} قلم`;
}

// ---------------------------------------------------------------------------
// Register attribution
// ---------------------------------------------------------------------------

export type PosRegisterKind =
  | "employee-open"
  | "employee-blocked"
  | "owner-picked"
  | "owner-server-assigned"
  | "owner-unlinked";

/**
 * How the order will be attributed to a cash register. Employees never
 * pick: the server resolves their open shift (and refuses the order
 * without one). Owners pick explicitly, or the server assigns — the open
 * shift's register first, else an active register of the business — so an
 * owner order is `owner-server-assigned` whenever any register exists and
 * only truly unlinked when the business has none.
 */
export function posRegisterView(input: {
  isEmployee: boolean;
  hasOpenShift: boolean;
  openShiftRegisterName?: string | null;
  pickedRegisterName?: string | null;
  registersCount: number;
}): { kind: PosRegisterKind; hint?: string } {
  if (input.isEmployee) {
    return input.hasOpenShift
      ? { kind: "employee-open" }
      : { kind: "employee-blocked" };
  }
  if (input.pickedRegisterName) {
    return { kind: "owner-picked" };
  }
  if (input.openShiftRegisterName) {
    return {
      kind: "owner-server-assigned",
      hint: "اگر صندوقی انتخاب نکنید، سفارش به صندوق شیفت جاری نسبت داده می‌شود.",
    };
  }
  if (input.registersCount > 0) {
    return {
      kind: "owner-server-assigned",
      hint: "اگر صندوقی انتخاب نکنید، سفارش به صندوق فعال کسب‌وکار نسبت داده می‌شود.",
    };
  }
  return {
    kind: "owner-unlinked",
    hint: "صندوقی ثبت نشده است؛ سفارش بدون تخصیص به صندوق ثبت می‌شود.",
  };
}
