import { formatNumber } from "@/libs/price";

/**
 * Pure display helpers for the debts surface: paid progress, debt age, the
 * settle modal's quick amounts and the open/settled filter value. No JSX,
 * no I/O — safe for vitest.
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

export type SettleQuickAmount = "full" | "half";

/**
 * The settle modal's one-tap amounts: the whole balance, or half of it
 * (rounded up so a half-payment always moves the needle). A non-positive
 * balance has no quick amount.
 */
export function settleQuickAmount(
  balance: number,
  kind: SettleQuickAmount,
): number {
  if (!(balance > 0)) return 0;
  return kind === "full" ? balance : Math.ceil(balance / 2);
}
