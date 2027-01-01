import {
  formatNumber,
  formatPrice,
  normalizeDigits,
  parseNumericInput,
} from "@/libs/price";
import type {
  CustomerDebtItemType,
  SettleAmountMode,
  SettleDebtMethod,
} from "./schemas";

/**
 * Pure display helpers for the debts surface: paid progress, debt age, the
 * settle modal's amount/method validation and the open/settled filter value.
 * No JSX, no I/O — safe for vitest.
 */

export const DEBT_STATUS_FILTERS = ["all", "open", "settled"] as const;
export type DebtStatusFilter = (typeof DEBT_STATUS_FILTERS)[number];

/** The `?status=` value → a known filter; anything else reads as «all». */
export function toDebtStatusFilter(
  value: string | null | undefined,
): DebtStatusFilter {
  return (DEBT_STATUS_FILTERS as readonly string[]).includes(value ?? "")
    ? (value as DebtStatusFilter)
    : "all";
}

export const DEBT_STATUS_FILTER_LABELS: Record<DebtStatusFilter, string> = {
  all: "همه",
  open: "بدهی باز",
  settled: "تسویه‌شده",
};

/** Paid share of the frozen total, 0..100 (a zero total reads as settled). */
export function debtProgressPercent(total: number, paid: number): number {
  if (!(total > 0)) return paid > 0 ? 100 : 0;
  const percent = Math.round((paid / total) * 100);
  return Math.min(100, Math.max(0, percent));
}

/** Whole days between the debt's creation and `now` (never negative). */
export function debtAgeDays(createdAt: string, now: Date = new Date()): number {
  const created = new Date(createdAt).getTime();
  if (!Number.isFinite(created)) return 0;
  return Math.max(0, Math.floor((now.getTime() - created) / 86_400_000));
}

/** A debt untouched for 30+ days is worth a warning colour, not a shrug. */
export const DEBT_OVERDUE_DAYS = 30;

export function isDebtOverdue(createdAt: string, now?: Date): boolean {
  return debtAgeDays(createdAt, now) >= DEBT_OVERDUE_DAYS;
}

/** «امروز» / «۳ روز پیش» / «۲ ماه پیش» — the row's age caption. */
export function debtAgeLabel(createdAt: string, now: Date = new Date()): string {
  const days = debtAgeDays(createdAt, now);
  if (days === 0) return "امروز";
  if (days === 1) return "دیروز";
  if (days < 30) return `${formatNumber(days)} روز پیش`;
  const months = Math.floor(days / 30);
  return months === 1 ? "۱ ماه پیش" : `${formatNumber(months)} ماه پیش`;
}

export type SettleAmountErrorKey =
  | "no_mode"
  | "empty"
  | "non_numeric"
  | "not_integer"
  | "zero"
  | "over_balance"
  | "no_balance";

export interface SettleAmountError {
  key: SettleAmountErrorKey;
  message: string;
}

export interface ValidateSettleAmountInput {
  /** Nothing picked yet, the whole balance, or a typed amount. */
  mode: SettleAmountMode | null | undefined;
  /** The raw custom text as typed (grouping/digits are read leniently). */
  custom: string;
  balance: number;
}

/**
 * The settle amount's one validation decision. «کل مانده» needs no typed
 * text; «مبلغ دلخواه» must be a whole, positive amount no greater than the
 * balance shown — the modal never silently clamps or pre-fills, so every
 * bad state gets its own Persian message here.
 */
export function validateSettleAmount({
  mode,
  custom,
  balance,
}: ValidateSettleAmountInput): SettleAmountError | null {
  if (mode !== "full" && mode !== "custom") {
    return { key: "no_mode", message: "مبلغ وصول را انتخاب کنید" };
  }
  if (mode === "full") {
    return balance > 0
      ? null
      : { key: "no_balance", message: "مانده‌ای برای وصول وجود ندارد" };
  }
  if (!custom.trim()) {
    return { key: "empty", message: "مبلغ را وارد کنید" };
  }
  if (normalizeDigits(custom) === "") {
    return { key: "non_numeric", message: "مبلغ باید فقط عدد باشد" };
  }
  const amount = parseNumericInput(custom);
  if (!Number.isInteger(amount)) {
    return { key: "not_integer", message: "مبلغ باید عدد صحیح باشد" };
  }
  if (amount <= 0) {
    return { key: "zero", message: "مبلغ باید بیشتر از صفر باشد" };
  }
  if (amount > balance) {
    return {
      key: "over_balance",
      message: `مبلغ بیش از مانده است؛ حداکثر ${formatPrice(balance)}`,
    };
  }
  return null;
}

/** The amount a valid selection settles, or null while it is not valid. */
export function settleAmountFor(
  input: ValidateSettleAmountInput,
): number | null {
  if (validateSettleAmount(input)) return null;
  return input.mode === "full"
    ? input.balance
    : parseNumericInput(input.custom);
}

/** What remains after a collection, never below zero. */
export function balanceAfter(amount: number, balance: number): number {
  return Math.max(0, balance - amount);
}

const SETTLE_METHOD_LABELS: Record<SettleDebtMethod, string> = {
  cash: "نقدی",
  card: "کارت",
};

/** نقدی / کارت for a recorded method; «—» for anything unrecorded/unknown. */
export function methodLabel(method: string | null | undefined): string {
  return method === "cash" || method === "card"
    ? SETTLE_METHOD_LABELS[method]
    : "—";
}

export function isSettleMethod(
  method: string | null | undefined,
): method is SettleDebtMethod {
  return method === "cash" || method === "card";
}

/** Submittable only with a valid amount *and* a chosen reception method. */
export function canSubmit(
  input: ValidateSettleAmountInput & {
    method: string | null | undefined;
  },
): boolean {
  return validateSettleAmount(input) === null && isSettleMethod(input.method);
}

/**
 * Whether a failed settle may have been recorded anyway (network drop, 5xx,
 * or an un-enveloped rejection carry no definite answer). A definite 4xx
 * refusal is known-not-recorded. Key rotation follows the outcome: after an
 * unknown outcome an identical retry reuses the same idempotency key (so
 * the server replays instead of double-collecting), while a changed
 * amount/method — or any definite rejection — mints a fresh key.
 */
export function isUnknownSettleOutcome(error: unknown): boolean {
  if (!error || typeof error !== "object") return true;
  const statusCode = (error as { statusCode?: unknown }).statusCode;
  if (typeof statusCode !== "number") return true;
  return statusCode >= 500;
}

/** One dispatched settle attempt and the replay key it carried. */
export interface SettleAttempt {
  key: string;
  amount: number;
  method: string;
}

/**
 * Whether the next submit must mint a fresh idempotency key instead of
 * reusing the previous attempt's: always when there is no previous attempt,
 * and whenever the amount or method changed (the same key with a different
 * payload is a server-side conflict, never a replay). An identical retry
 * after an unknown outcome keeps the key.
 */
export function shouldRotateKey(
  prev: SettleAttempt | null,
  next: { amount: number; method: string },
): boolean {
  return (
    prev === null ||
    prev.amount !== next.amount ||
    prev.method !== next.method
  );
}

/** «پرداخت‌نشده» / «پرداخت جزئی» / «تسویه‌شده» from the ledger numbers. */
export function debtFinancialStatusLabel(debt: {
  total: number;
  paid: number;
  balance: number;
}): string {
  if (debt.balance <= 0 || (debt.total > 0 && debt.paid >= debt.total)) {
    return "تسویه‌شده";
  }
  return debt.paid > 0 ? "پرداخت جزئی" : "پرداخت‌نشده";
}

export interface DebtCustomerGroup {
  /** The CRM id, or «unlinked» for rows the ledger could not resolve. */
  customerId: string | null;
  /** Display name; the unlinked group carries its review label instead. */
  customerName: string;
  customerPhone: string;
  /** Sum of the group's row balances. */
  balance: number;
  /** Rows in the group that still carry a balance. */
  openCount: number;
  debts: CustomerDebtItemType[];
}

export const UNLINKED_DEBT_GROUP_LABEL = "نیازمند بررسی (بدون اتصال مشتری)";

/**
 * Group one fetched page by customer (first-seen order kept). Rows without
 * a CRM link collect under the review label — they must stay visible, never
 * silently dropped or merged into a named customer.
 */
export function groupDebtsByCustomer(
  items: CustomerDebtItemType[],
): DebtCustomerGroup[] {
  const groups: DebtCustomerGroup[] = [];
  const byKey = new Map<string, DebtCustomerGroup>();
  for (const debt of items) {
    const key = debt.customerId ?? "unlinked";
    let group = byKey.get(key);
    if (!group) {
      group = {
        customerId: debt.customerId,
        customerName: debt.customerId
          ? debt.customerName || debt.customerPhone || "—"
          : UNLINKED_DEBT_GROUP_LABEL,
        customerPhone: debt.customerPhone,
        balance: 0,
        openCount: 0,
        debts: [],
      };
      byKey.set(key, group);
      groups.push(group);
    }
    group.debts.push(debt);
    group.balance += debt.balance;
    if (debt.balance > 0) group.openCount += 1;
  }
  return groups;
}
