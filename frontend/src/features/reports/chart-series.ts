/**
 * Pure presentation rules for the reports charts.
 *
 * Nothing here imports Chart.js, React or the store: the components register
 * Chart.js at module scope and no Node-environment spec can import them, so
 * every decision that could silently lie — whether a series is empty, what the
 * range totals are, which Persian label a payment method gets, how wide a
 * rating bar is — lives in this file and is pinned by `chart-series.spec.ts`.
 */
import { formatNumber } from "@/libs/price";
import { CHART_CATEGORICAL, CHART_PALETTE } from "./chart-theme";
import type {
  ReportsDayPoint,
  ReportsHourPoint,
  ReportsItemAggregate,
  ReportsOrderType,
  ReportsOrderTypeAggregate,
  ReportsPaymentAggregate,
  ReportsPaymentMethod,
  ReportsRatingsDistribution,
} from "./types";

/** What a chart body should draw for this render. */
export type ChartState = "loading" | "ready" | "empty" | "error";

/**
 * Resolve one section's state from three facts the page already knows:
 * `hasData` (the caller's emptiness rule), `failed` (the request settled with
 * an error) and `settled` (a payload for this window exists). Data always wins
 * over a stale error; a settled request with no data is `empty`, never a flat
 * zero line.
 */
export function reportSectionState(
  hasData: boolean,
  failed: boolean,
  settled: boolean
): ChartState {
  if (hasData) return "ready";
  if (failed) return "error";
  if (settled) return "empty";
  return "loading";
}

/** Range totals for the KPI row. Average ticket is 0 when no order exists. */
export function sumDaily(daily: readonly ReportsDayPoint[]): {
  revenue: number;
  orders: number;
  averageTicket: number;
} {
  let revenue = 0;
  let orders = 0;
  for (const point of daily) {
    revenue += point.revenue;
    orders += point.orders;
  }
  return {
    revenue,
    orders,
    averageTicket: orders > 0 ? revenue / orders : 0,
  };
}

/** A day series with neither orders nor revenue has nothing to draw. */
export function hasDailyActivity(daily: readonly ReportsDayPoint[]): boolean {
  return daily.some((point) => point.orders > 0 || point.revenue > 0);
}

/** An hour series with neither orders nor revenue has nothing to draw. */
export function hasHourlyActivity(hourly: readonly ReportsHourPoint[]): boolean {
  return hourly.some((point) => point.orders > 0 || point.revenue > 0);
}

/**
 * A Latin two-digit hour for the x axis («00»..«23»). Charts keep Latin digits
 * (`CHART_LOCALE`); anything outside the contract's 0..23 reads as «--».
 */
export function hourLabel(hour: number): string {
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) return "--";
  return String(hour).padStart(2, "0");
}

/** One labeled/colored slice of a categorical chart. */
export interface ReportSlice {
  label: string;
  value: number;
  color: string;
}

/** The labels/values/colors triple a Chart.js dataset needs. */
export interface SliceSeries {
  labels: string[];
  values: number[];
  colors: string[];
}

/** Flatten slices into the three parallel arrays Chart.js takes. */
export function sliceSeries(slices: readonly ReportSlice[]): SliceSeries {
  return {
    labels: slices.map((slice) => slice.label),
    values: slices.map((slice) => slice.value),
    colors: slices.map((slice) => slice.color),
  };
}

export const PAYMENT_LABELS: Record<ReportsPaymentMethod, string> = {
  cash: "نقدی",
  card: "کارتی",
  credit: "اعتباری",
  unknown: "نامشخص",
};

const PAYMENT_COLORS: Record<ReportsPaymentMethod, string> = {
  cash: CHART_PALETTE.espresso,
  card: CHART_PALETTE.caramel,
  credit: CHART_PALETTE.terracotta,
  unknown: CHART_PALETTE.latte,
};

/**
 * Payment mix by ORDER COUNT. Zero buckets are dropped so the doughnut and its
 * legend only show methods that actually happened.
 */
export function paymentSlices(
  payments: readonly ReportsPaymentAggregate[]
): ReportSlice[] {
  return payments
    .filter((payment) => payment.count > 0)
    .map((payment) => ({
      label: PAYMENT_LABELS[payment.method],
      value: payment.count,
      color: PAYMENT_COLORS[payment.method],
    }));
}

export const ORDER_TYPE_LABELS: Record<ReportsOrderType, string> = {
  dine_in: "حضوری",
  takeaway: "بیرون‌بر",
  delivery: "ارسال",
};

const ORDER_TYPE_COLORS: Record<ReportsOrderType, string> = {
  dine_in: CHART_PALETTE.espresso,
  takeaway: CHART_PALETTE.caramel,
  delivery: CHART_PALETTE.terracotta,
};

/** Order-type mix by order count; zero buckets are dropped. */
export function orderTypeSlices(
  orderTypes: readonly ReportsOrderTypeAggregate[]
): ReportSlice[] {
  return orderTypes
    .filter((bucket) => bucket.count > 0)
    .map((bucket) => ({
      label: ORDER_TYPE_LABELS[bucket.type],
      value: bucket.count,
      color: ORDER_TYPE_COLORS[bucket.type],
    }));
}

/** One rating distribution row, with its share of the total as a 0-100 width. */
export interface RatingBar {
  stars: 1 | 2 | 3 | 4 | 5;
  count: number;
  width: number;
}

/**
 * The five star rows, highest first, each bar relative to the total number of
 * reviews. With no reviews every width is 0 — an empty track, never a
 * fabricated full bar.
 */
export function ratingBars(
  distribution: readonly ReportsRatingsDistribution[]
): RatingBar[] {
  const total = distribution.reduce((sum, bucket) => sum + bucket.count, 0);
  return [...distribution]
    .sort((left, right) => right.stars - left.stars)
    .map((bucket) => ({
      stars: bucket.stars,
      count: bucket.count,
      width: total > 0 ? Math.round((bucket.count / total) * 100) : 0,
    }));
}

/** The top-item list, clamped to `max` rows and free of zero-quantity noise. */
export function topItemSeries(
  items: readonly ReportsItemAggregate[],
  max = 5
): ReportsItemAggregate[] {
  return items
    .filter((item) => item.qty > 0)
    .slice(0, Math.max(0, max));
}

/** The categorical color for a bucket index, cycling the shared palette. */
export function categoryColor(index: number): string {
  return CHART_CATEGORICAL[index % CHART_CATEGORICAL.length];
}

/** A compact Persian total for a chart center, e.g. «۱۲ سفارش». */
export function centerTotal(value: number, label: string): string {
  return `${formatNumber(value)} ${label}`;
}
