import { formatNumber, formatPrice } from "@/libs/price";
import { inclusiveDays, isValidRange, normalizeISODate } from "./range";

/**
 * Pure display rules for the profit-and-loss statement (#272 wire, #273 UI).
 *
 * No JSX, no store, no DOM: the decisions a section gets wrong silently (a
 * zeroed statement drawn as "no data", a deduction that looks like income, a
 * bar whose only meaning is its colour) live here and `profit-loss.spec.ts`
 * pins them.
 */

/** Longest statement the endpoint builds: one leap year, both ends counted. */
export const PROFIT_LOSS_MAX_RANGE_DAYS = 366;

/**
 * `GET /reports/profit-loss` payload. Mirrors
 * `backend/src/reports/profit-loss.ts` `ProfitLossReport`: money is Toman,
 * `range` is the EFFECTIVE window as local `YYYY-MM-DD` day keys.
 */
export interface ProfitLossReport {
  range: { from: string; to: string; days: number };
  revenue: number;
  discounts: number;
  refunds: number;
  cogs: number;
  grossProfit: number;
  expenses: number;
  netProfit: number;
  cashFlow: {
    inflow: number;
    outflow: number;
    net: number;
  };
}

/** Persian labels shared by the cards, the lines and the CSV filename. */
export const PROFIT_LOSS_LABELS = {
  revenue: "درآمد فروش",
  discounts: "تخفیف‌ها",
  refunds: "برگشت وجه",
  cogs: "بهای تمام‌شده کالای فروش‌رفته (COGS)",
  grossProfit: "سود ناخالص",
  expenses: "هزینه‌ها",
  netProfit: "سود خالص",
  cashInflow: "ورودی نقدی (فروش)",
  cashOutflow: "خروجی نقدی (برگشت و هزینه)",
  cashNet: "جریان نقدی خالص",
} as const;

/**
 * The exact query for the statement and its export; a side that does not
 * parse is dropped rather than sent blank. Both ends are required by the
 * backend DTO, so the caller must not dispatch an incomplete range (see
 * `profitLossRangeError`).
 */
export function profitLossParams(range: {
  from?: unknown;
  to?: unknown;
}): Record<string, string> {
  const params: Record<string, string> = {};
  const from = normalizeISODate(range.from);
  const to = normalizeISODate(range.to);
  if (from) params.from = from;
  if (to) params.to = to;
  return params;
}

/**
 * Why the picked window cannot be requested, or `null` when it can.
 *
 * Both ends are required (a statement without a period is not a statement),
 * the range must not be inverted, and the span is capped at one leap year like
 * the backend's `PROFIT_LOSS_MAX_RANGE_DAYS` so the client never sends a
 * request the server would reject with `reports.range_too_long`.
 */
export function profitLossRangeError(
  from: unknown,
  to: unknown
): string | null {
  const start = normalizeISODate(from);
  const end = normalizeISODate(to);
  if (!start || !end) {
    return "برای گزارش سود و زیان، تاریخ شروع و پایان را انتخاب کنید.";
  }
  if (!isValidRange(start, end)) {
    return "تاریخ شروع نمی‌تواند بعد از تاریخ پایان باشد.";
  }
  const days = inclusiveDays(start, end);
  if (days === null) return "بازه انتخاب‌شده معتبر نیست.";
  if (days > PROFIT_LOSS_MAX_RANGE_DAYS) {
    return "بازه گزارش حداکثر یک سال (۳۶۶ روز) است.";
  }
  return null;
}

/** One render decision for the statement fetch, like `classifyLoad`. */
export type ProfitLossLoadState =
  | "idle"
  | "loading"
  | "error"
  | "stale"
  | "ready";

/**
 * - a report on screen + a failed refresh → `stale` (keep the figures, warn)
 * - a report on screen → `ready` (even all-zero: an empty period is a real
 *   statement, never an error or an "empty" state)
 * - no report and a request in flight → `loading`
 * - no report and a failure → `error`
 * - nothing asked yet → `idle`
 */
export function profitLossLoadState(input: {
  report: ProfitLossReport | null;
  pending: boolean;
  error: unknown;
}): ProfitLossLoadState {
  if (input.report) return input.error ? "stale" : "ready";
  if (input.pending) return "loading";
  if (input.error) return "error";
  return "idle";
}

export interface ProfitLossCard {
  key: "revenue" | "grossProfit" | "netProfit" | "cashFlowNet";
  label: string;
  value: number;
  formatted: string;
  /** Explicit word for the net card — the tone is never the only meaning. */
  status?: "profit" | "loss" | "even";
}

function netStatus(value: number): "profit" | "loss" | "even" {
  if (value > 0) return "profit";
  if (value < 0) return "loss";
  return "even";
}

/** The four headline figures: revenue, gross profit, net profit, cash flow. */
export function profitLossCards(report: ProfitLossReport): ProfitLossCard[] {
  return [
    {
      key: "revenue",
      label: PROFIT_LOSS_LABELS.revenue,
      value: report.revenue,
      formatted: formatPrice(report.revenue),
    },
    {
      key: "grossProfit",
      label: PROFIT_LOSS_LABELS.grossProfit,
      value: report.grossProfit,
      formatted: formatPrice(report.grossProfit),
    },
    {
      key: "netProfit",
      label: PROFIT_LOSS_LABELS.netProfit,
      value: report.netProfit,
      formatted: formatPrice(report.netProfit),
      status: netStatus(report.netProfit),
    },
    {
      key: "cashFlowNet",
      label: PROFIT_LOSS_LABELS.cashNet,
      value: report.cashFlow.net,
      formatted: formatPrice(report.cashFlow.net),
    },
  ];
}

export type ProfitLossLineKind = "income" | "deduction" | "subtotal" | "total";

export interface ProfitLossLine {
  key: string;
  label: string;
  value: number;
  formatted: string;
  kind: ProfitLossLineKind;
}

/**
 * The statement read top to bottom. A deduction's label carries «(کسر)» so
 * the meaning survives without colour, and a subtotal/total is its own kind
 * for the divider styling.
 */
export function profitLossLines(report: ProfitLossReport): ProfitLossLine[] {
  return [
    {
      key: "revenue",
      label: PROFIT_LOSS_LABELS.revenue,
      value: report.revenue,
      formatted: formatPrice(report.revenue),
      kind: "income",
    },
    {
      key: "refunds",
      label: `${PROFIT_LOSS_LABELS.refunds} (کسر)`,
      value: report.refunds,
      formatted: formatPrice(report.refunds),
      kind: "deduction",
    },
    {
      key: "cogs",
      label: `${PROFIT_LOSS_LABELS.cogs} (کسر)`,
      value: report.cogs,
      formatted: formatPrice(report.cogs),
      kind: "deduction",
    },
    {
      key: "grossProfit",
      label: PROFIT_LOSS_LABELS.grossProfit,
      value: report.grossProfit,
      formatted: formatPrice(report.grossProfit),
      kind: "subtotal",
    },
    {
      key: "expenses",
      label: `${PROFIT_LOSS_LABELS.expenses} (کسر)`,
      value: report.expenses,
      formatted: formatPrice(report.expenses),
      kind: "deduction",
    },
    {
      key: "netProfit",
      label: PROFIT_LOSS_LABELS.netProfit,
      value: report.netProfit,
      formatted: formatPrice(report.netProfit),
      kind: "total",
    },
  ];
}

export interface ProfitLossCashFlowRow {
  key: "inflow" | "outflow" | "net";
  label: string;
  value: number;
  formatted: string;
}

/** The cash-flow block: what came in, what went out, what stayed. */
export function profitLossCashFlowRows(
  report: ProfitLossReport
): ProfitLossCashFlowRow[] {
  return [
    {
      key: "inflow",
      label: PROFIT_LOSS_LABELS.cashInflow,
      value: report.cashFlow.inflow,
      formatted: formatPrice(report.cashFlow.inflow),
    },
    {
      key: "outflow",
      label: PROFIT_LOSS_LABELS.cashOutflow,
      value: report.cashFlow.outflow,
      formatted: formatPrice(report.cashFlow.outflow),
    },
    {
      key: "net",
      label: PROFIT_LOSS_LABELS.cashNet,
      value: report.cashFlow.net,
      formatted: formatPrice(report.cashFlow.net),
    },
  ];
}

export interface ProfitLossBarRow {
  key: string;
  label: string;
  value: number;
  formatted: string;
  /** Bar width 0-100, relative to the largest absolute value of the set. */
  width: number;
  /** What the bar means, for screen readers. */
  ariaLabel: string;
}

/**
 * Text + bar rows for the accessible summary. Every row carries its label and
 * its formatted value, so the width is decoration, never the only meaning.
 * Widths are relative to the largest absolute value, and an all-zero
 * statement draws zero-width bars rather than dividing by zero.
 */
export function profitLossBarRows(report: ProfitLossReport): ProfitLossBarRow[] {
  const rows = [
    { key: "revenue", label: PROFIT_LOSS_LABELS.revenue, value: report.revenue },
    { key: "cogs", label: PROFIT_LOSS_LABELS.cogs, value: report.cogs },
    { key: "expenses", label: PROFIT_LOSS_LABELS.expenses, value: report.expenses },
    {
      key: "grossProfit",
      label: PROFIT_LOSS_LABELS.grossProfit,
      value: report.grossProfit,
    },
    {
      key: "netProfit",
      label: PROFIT_LOSS_LABELS.netProfit,
      value: report.netProfit,
    },
  ];
  const max = rows.reduce(
    (largest, row) => Math.max(largest, Math.abs(row.value)),
    0
  );

  return rows.map((row) => {
    const formatted = formatPrice(row.value);
    return {
      ...row,
      formatted,
      width:
        max > 0 ? Math.round((Math.abs(row.value) / max) * 100) : 0,
      ariaLabel: `${row.label}: ${formatted}`,
    };
  });
}

/**
 * Net margin as a percentage of revenue, rounded to one decimal, or `null`
 * when there is no revenue to measure against (never `Infinity` or `NaN`).
 */
export function profitLossMargin(
  report: ProfitLossReport
): number | null {
  if (!Number.isFinite(report.revenue) || report.revenue <= 0) return null;
  if (!Number.isFinite(report.netProfit)) return null;
  return Math.round((report.netProfit / report.revenue) * 1000) / 10;
}

/** A margin for display: «۱۲٫۵٪», or «—» when it cannot be computed. */
export function formatProfitLossMargin(margin: number | null): string {
  if (margin === null || !Number.isFinite(margin)) return "—";
  return `${formatNumber(margin)}٪`;
}

/**
 * One sentence summary of the statement for assistive tech (and the CSV-less
 * view): the figures in words, not a chart.
 */
export function profitLossSummaryText(report: ProfitLossReport): string {
  return `در این بازه درآمد ${formatPrice(
    report.revenue
  )}، سود ناخالص ${formatPrice(report.grossProfit)} و سود خالص ${formatPrice(
    report.netProfit
  )} بود.`;
}

/** Filename for the CSV download, keyed by the effective day range. */
export function profitLossCsvFilename(report: ProfitLossReport | null): string {
  if (!report) return "profit-loss.csv";
  return `profit-loss-${report.range.from}_${report.range.to}.csv`;
}
