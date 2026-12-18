/**
 * Accessible summaries for the reports charts.
 *
 * Chart.js paints into a `<canvas>`, so the ready chart carries `role="img"`
 * with one Persian name and an sr-only table of its key values stands beside
 * it. A loading/empty/error state renders outside the image role as a polite
 * status message, because `role="img"` makes every descendant presentational.
 * The state decision, rows, shares and totals are decided here — pure, no
 * React and no Chart.js, so a Node-environment spec can pin them
 * (`chart-summary.spec.ts`); the components only lay them out.
 */
import { formatNumber } from "@/libs/price";
import { hourLabel, type ChartState } from "@/features/reports/chart-series";
import type {
  ReportsHourPoint,
  ReportsItemAggregate,
} from "@/features/reports/types";

/** Formats one numeric cell; defaults to the Persian dashboard formatter. */
export type ValueFormatter = (value: number) => string;

/** The accessible name every chart wrapper carries. */
export function chartAriaLabel(title: string): string {
  return `نمودار ${title}`;
}

/** What a chart body renders for one load state. */
export type ChartView =
  | { role: "img"; label: string }
  | { role: "status"; message: string };

/**
 * Decides whether a chart shows its canvas or a state message.
 *
 * The ready chart stays an image with its own accessible name; every other
 * state swaps the image for a polite status region, because `role="img"`
 * hides its descendants from assistive tech and the text would never be
 * announced inside it.
 */
export function chartView(
  state: ChartState,
  title: string,
  messages: Record<Exclude<ChartState, "ready">, string>
): ChartView {
  if (state === "ready") {
    return { role: "img", label: chartAriaLabel(title) };
  }
  return { role: "status", message: messages[state] };
}

/** Table caption shared by every chart summary. */
function summaryCaption(title: string): string {
  return `داده‌های نمودار ${title}`;
}

/** One row of the sr-only table standing in for a chart canvas. */
export interface ChartSummaryRow {
  /** Row header: a day, an hour, a slice or an item name. */
  label: string;
  /** Already-formatted cells, one per column after the row header. */
  values: string[];
}

/** The sr-only table a chart renders next to its canvas. */
export interface ChartSummary {
  caption: string;
  headers: string[];
  rows: ChartSummaryRow[];
  /** Optional totals row; its label is always «مجموع». */
  total?: ChartSummaryRow;
}

/**
 * Daily revenue and order count, one row per label. A series shorter than the
 * label list reads as zero rather than shifting the rows.
 */
export function trendSummary(
  title: string,
  labels: readonly string[],
  revenue: readonly number[],
  orders: readonly number[],
  formatRevenue: ValueFormatter = formatNumber
): ChartSummary {
  let revenueTotal = 0;
  let ordersTotal = 0;

  const rows = labels.map((label, index) => {
    const dayRevenue = revenue[index] ?? 0;
    const dayOrders = orders[index] ?? 0;
    revenueTotal += dayRevenue;
    ordersTotal += dayOrders;
    return {
      label,
      values: [formatRevenue(dayRevenue), formatNumber(dayOrders)],
    };
  });

  return {
    caption: summaryCaption(title),
    headers: ["روز", "فروش", "تعداد سفارش"],
    rows,
    total: {
      label: "مجموع",
      values: [formatRevenue(revenueTotal), formatNumber(ordersTotal)],
    },
  };
}

/**
 * Orders and revenue per local hour, keeping only hours that actually
 * happened: the wire series is 24 zero-filled buckets and 24 rows of «۰» would
 * bury the real peak. The totals still cover every bucket.
 */
export function hourlySummary(
  title: string,
  data: readonly ReportsHourPoint[],
  formatRevenue: ValueFormatter = formatNumber
): ChartSummary {
  const rows: ChartSummaryRow[] = [];
  let ordersTotal = 0;
  let revenueTotal = 0;

  for (const point of data) {
    ordersTotal += point.orders;
    revenueTotal += point.revenue;
    if (point.orders === 0 && point.revenue === 0) continue;
    rows.push({
      label: `ساعت ${hourLabel(point.hour)}`,
      values: [formatNumber(point.orders), formatRevenue(point.revenue)],
    });
  }

  return {
    caption: summaryCaption(title),
    headers: ["ساعت", "تعداد سفارش", "درآمد"],
    rows,
    total: {
      label: "مجموع",
      values: [formatNumber(ordersTotal), formatRevenue(revenueTotal)],
    },
  };
}

/** A bucket's rounded share of the total; a zero total has no shares. */
function sharePercent(value: number, total: number): number {
  return total > 0 ? Math.round((value / total) * 100) : 0;
}

/**
 * One row per slice with its value and rounded share. A missing value reads
 * as zero; the total is the full `values` sum, independent of labels.
 */
export function sliceSummary(
  title: string,
  labels: readonly string[],
  values: readonly number[],
  formatValue: ValueFormatter = formatNumber
): ChartSummary {
  const total = values.reduce((sum, value) => sum + value, 0);

  const rows = labels.map((label, index) => {
    const value = values[index] ?? 0;
    return {
      label,
      values: [
        formatValue(value),
        `${formatNumber(sharePercent(value, total))}٪`,
      ],
    };
  });

  return {
    caption: summaryCaption(title),
    headers: ["بخش", "مقدار", "سهم"],
    rows,
    total: {
      label: "مجموع",
      values: [
        formatValue(total),
        `${formatNumber(total > 0 ? 100 : 0)}٪`,
      ],
    },
  };
}

/** The item list with quantity and revenue per row, plus both totals. */
export function topItemsSummary(
  title: string,
  items: readonly ReportsItemAggregate[],
  formatRevenue: ValueFormatter = formatNumber
): ChartSummary {
  let qtyTotal = 0;
  let revenueTotal = 0;

  const rows = items.map((item) => {
    qtyTotal += item.qty;
    revenueTotal += item.revenue;
    return {
      label: item.name,
      values: [formatNumber(item.qty), formatRevenue(item.revenue)],
    };
  });

  return {
    caption: summaryCaption(title),
    headers: ["آیتم", "تعداد فروش", "درآمد"],
    rows,
    total: {
      label: "مجموع",
      values: [formatNumber(qtyTotal), formatRevenue(revenueTotal)],
    },
  };
}
