import type {
  OrdersSummaryType,
  OrderTrendType,
} from "@/store/order/orderSlice";

/**
 * The shared `from`/`to` window every section of `GET /reports/overview`
 * reads. Both bounds are optional ISO 8601 strings; absent means unbounded on
 * that side. `from > to` is rejected by the server with
 * `reports.invalid_range` — the client only guarantees shape, never order.
 */
export interface ReportsRange {
  from?: string;
  to?: string;
}

/**
 * Sections `GET /reports/overview` can build, in the exact wire spelling the
 * backend DTO accepts. `ratingsSummary` is camelCase on purpose.
 */
export type ReportSection =
  | "sales"
  | "inventory"
  | "shifts"
  | "ratings"
  | "breakdowns"
  | "ratingsSummary";

/**
 * The range block the server always echoes, whatever sections were selected.
 * `trendDays` is the clamped bucket count (1..30); `truncated` means the
 * requested window was longer than the clamp and only the last 30 days were
 * aggregated.
 */
export interface ReportsRangeBlock {
  from: string | null;
  to: string | null;
  trendDays: number;
  truncated: boolean;
}

/** One local calendar day of the `breakdowns.daily` series. */
export interface ReportsDayPoint {
  /** Local `YYYY-MM-DD`, never a UTC slice. */
  date: string;
  orders: number;
  revenue: number;
}

/** One local hour of the `breakdowns.hourly` series (0..23). */
export interface ReportsHourPoint {
  hour: number;
  orders: number;
  revenue: number;
}

/** A category or item aggregate over the sold lines of the window. */
export interface ReportsItemAggregate {
  name: string;
  qty: number;
  revenue: number;
}

export type ReportsPaymentMethod = "cash" | "card" | "credit" | "unknown";

/** One payment bucket; all four are always present, zero-filled. */
export interface ReportsPaymentAggregate {
  method: ReportsPaymentMethod;
  count: number;
  revenue: number;
}

export type ReportsOrderType = "dine_in" | "takeaway" | "delivery";

/** One order-type bucket; all three are always present, zero-filled. */
export interface ReportsOrderTypeAggregate {
  type: ReportsOrderType;
  count: number;
}

/** Cancelled orders contribute ONLY to these counters, never to a bucket. */
export interface ReportsTotals {
  discount: number;
  cancelledOrders: number;
  cancelledRevenue: number;
}

/**
 * `breakdowns` — the range-scoped analysis. `hourly` is always 24 buckets and
 * `daily` is always `range.trendDays` buckets, both zero-filled; the three
 * item/category lists are capped by the backend (8 categories, 5 items each).
 */
export interface ReportsBreakdowns {
  hourly: ReportsHourPoint[];
  daily: ReportsDayPoint[];
  categories: ReportsItemAggregate[];
  topItems: ReportsItemAggregate[];
  bottomItems: ReportsItemAggregate[];
  payments: ReportsPaymentAggregate[];
  orderTypes: ReportsOrderTypeAggregate[];
  totals: ReportsTotals;
}

/** One preview row of the current low-stock list (id is the item UUID). */
export interface ReportsLowStockItem {
  id: string;
  name: string;
  currentStock: number;
  minStock: number;
  baseUnit: string;
}

/**
 * One preview row of a batch expiring within 30 days. `id` is the batch UUID
 * (unique even when one item has several batches); `expiryDate` is `null` for
 * a batch with no recorded date.
 */
export interface ReportsExpiringItem {
  id: string;
  name: string;
  expiryDate: string | null;
  remainingQty: number;
}

/**
 * `inventory` section — current-state valuation plus windowed consumption and
 * the two alert previews. The counts always cover the full lists; the arrays
 * are capped at five rows.
 */
export interface ReportsInventorySection {
  totalValue: number;
  /** Sum of OUT ledger `totalCost` inside the window (0 when none). */
  consumedValue: number;
  lowStockCount: number;
  expiringCount: number;
  lowStock: ReportsLowStockItem[];
  expiring: ReportsExpiringItem[];
}

/** Totals of the closed-shift report for the window. */
export interface ReportsShiftTotals {
  sessions: number;
  openingCash: number;
  closingCash: number;
  expectedCash: number;
  cashSalesTotal: number;
  orderCount: number;
  discrepancy: number;
}

/** `shifts` section — the closed-shift report, range passed through as-is. */
export interface ReportsShiftsSection {
  items: Array<Record<string, unknown>>;
  totals: ReportsShiftTotals;
  /** All matching closed shifts, not just the 200-row `items` page. */
  total: number;
  /** True when `total > 200` and rows were left out of `items`. */
  truncated: boolean;
}

/** One visible comment inside a rating aggregate. */
export interface ReportsRatingComment {
  stars: number;
  comment: string;
  createdAt: unknown;
}

/**
 * Per-item visible ratings in the exact `GET /ratings` aggregate shape. The
 * array may be `[]` — graceful absence, never a 404 — so the page renders this
 * section conditionally and never blocks on it.
 */
export interface ReportsRatingAggregate {
  itemId: string;
  average: number;
  count: number;
  items: ReportsRatingComment[];
}

/** One star bucket of `ratingsSummary.distribution` (ascending, zero-filled). */
export interface ReportsRatingsDistribution {
  stars: 1 | 2 | 3 | 4 | 5;
  count: number;
}

/** One of the five newest visible reviews. */
export interface ReportsRatingsRecent {
  itemName: string;
  stars: number;
  /** `''` when the customer left no text — never null. */
  comment: string;
  /** ISO 8601. */
  createdAt: string;
}

/**
 * `ratingsSummary` — owner-wide average/count, the five star buckets and the
 * five newest reviews. `average` is `null` until at least one review exists.
 */
export interface ReportsRatingsSummary {
  average: number | null;
  count: number;
  distribution: ReportsRatingsDistribution[];
  recent: ReportsRatingsRecent[];
}

/**
 * `GET /reports/overview`. `range` is the only unconditional key; a section
 * that was not requested is ABSENT, never `null` and never `{}`.
 */
export interface ReportsOverview {
  range: ReportsRangeBlock;
  sales?: {
    summary: OrdersSummaryType;
    trend: OrderTrendType;
  };
  inventory?: ReportsInventorySection;
  shifts?: ReportsShiftsSection;
  ratings?: ReportsRatingAggregate[];
  breakdowns?: ReportsBreakdowns;
  ratingsSummary?: ReportsRatingsSummary;
}
