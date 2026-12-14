/**
 * Pure arithmetic behind `GET /reports/overview`'s `range` and `breakdowns`
 * blocks.
 *
 * Nothing here touches Nest or Prisma: the repository supplies plain rows and
 * the service composes the result. Every bucket boundary is a LOCAL midnight
 * derived from the process timezone (`TZ`, pinned to Asia/Tehran in
 * `.env.sample`), the same calendar `OrderService.getTrend` buckets by — a UTC
 * boundary would file every after-midnight order under the previous day.
 */

const MS_PER_DAY = 86_400_000;
/** The contract's clamp: a requested range never yields more daily buckets. */
export const REPORT_MAX_TREND_DAYS = 30;
/** Default window when neither `from` nor `to` is supplied. */
export const REPORT_DEFAULT_TREND_DAYS = 7;
/** Payment buckets, in wire order. A missing method reads as `unknown`. */
export const REPORT_PAYMENT_METHODS = [
  'cash',
  'card',
  'credit',
  'unknown',
] as const;
export type ReportPaymentMethod = (typeof REPORT_PAYMENT_METHODS)[number];
/** Order-type buckets, in wire order. */
export const REPORT_ORDER_TYPES = ['dine_in', 'takeaway', 'delivery'] as const;
export type ReportOrderType = (typeof REPORT_ORDER_TYPES)[number];

/** One order row read for the breakdowns window — cancelled rows included. */
export interface BreakdownOrder {
  createdAt: Date;
  total: number;
  discount: number;
  paymentMethod: string | null;
  type: string;
  status: string;
}

/** One line of a non-cancelled order in the same window. */
export interface BreakdownLine {
  nameSnapshot: string;
  qty: number;
  lineTotal: number;
  menuItemId: string | null;
  /** Live `Category.name`; `null` when the item has been detached. */
  categoryName: string | null;
}

/** `range` block as the wire carries it — the query echo, never rewritten. */
export interface ReportsRangeBlock {
  from: string | null;
  to: string | null;
  trendDays: number;
  truncated: boolean;
}

export interface ReportsDailyPoint {
  /** Local `YYYY-MM-DD`, never a UTC slice. */
  date: string;
  orders: number;
  revenue: number;
}

export interface ReportsHourlyPoint {
  /** Local hour, 0..23. */
  hour: number;
  orders: number;
  revenue: number;
}

export interface ReportsCategoryBreakdown {
  name: string;
  qty: number;
  revenue: number;
}

export interface ReportsItemBreakdown {
  name: string;
  qty: number;
  revenue: number;
}

export interface ReportsPaymentBreakdown {
  method: ReportPaymentMethod;
  count: number;
  revenue: number;
}

export interface ReportsOrderTypeBreakdown {
  type: ReportOrderType;
  count: number;
}

export interface ReportsTotals {
  discount: number;
  cancelledOrders: number;
  cancelledRevenue: number;
}

export interface ReportsBreakdownsSection {
  hourly: ReportsHourlyPoint[];
  daily: ReportsDailyPoint[];
  categories: ReportsCategoryBreakdown[];
  topItems: ReportsItemBreakdown[];
  bottomItems: ReportsItemBreakdown[];
  payments: ReportsPaymentBreakdown[];
  orderTypes: ReportsOrderTypeBreakdown[];
  totals: ReportsTotals;
}

/** The resolved range plus the half-open read window it implies. */
export interface ResolvedReportWindow {
  range: ReportsRangeBlock;
  /** Local midnight of the first daily bucket (inclusive). */
  windowStart: Date;
  /** Local midnight of the last daily bucket (inclusive). */
  windowEnd: Date;
  /** Local midnight after the last bucket (exclusive) — the query's `lt`. */
  endExclusive: Date;
}

/** Local midnight of the day `date` falls on. */
export function startOfLocalDay(date: Date): Date {
  const start = new Date(date.getTime());
  start.setHours(0, 0, 0, 0);
  return start;
}

/**
 * The last millisecond of the local day `date` falls on.
 *
 * Raw readers that take an inclusive upper bound (`consumedValue`, the shift
 * report) must use this instead of the query instant: a noon `to` would
 * otherwise drop that afternoon from a window the rest of the response calls a
 * whole day.
 */
export function endOfLocalDay(date: Date): Date {
  const next = startOfLocalDay(date);
  next.setDate(next.getDate() + 1);
  return new Date(next.getTime() - 1);
}

/** `YYYY-MM-DD` from the LOCAL getters (`toISOString` would slice in UTC). */
export function localDayKey(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate(),
  )}`;
}

/** Calendar-day arithmetic that survives a DST shift (local `setDate`). */
export function addLocalDays(date: Date, days: number): Date {
  const next = new Date(date.getTime());
  next.setDate(next.getDate() + days);
  return next;
}

/** Whole local calendar days between two midnights, both ends counted. */
export function inclusiveLocalDays(fromDay: Date, toDay: Date): number {
  const from = Date.UTC(
    fromDay.getFullYear(),
    fromDay.getMonth(),
    fromDay.getDate(),
  );
  const to = Date.UTC(toDay.getFullYear(), toDay.getMonth(), toDay.getDate());
  return Math.floor((to - from) / MS_PER_DAY) + 1;
}

/**
 * The contract's range arithmetic, in one place.
 *
 * `to` absent means today, `from` absent means the seven days before `to`.
 * Both ends are inclusive, and a request longer than 30 days is truncated to
 * the LAST 30 — the recent side is the interesting one, and `sales.trend` has
 * always ended today.
 */
export function resolveReportWindow(
  from?: string,
  to?: string,
  now: Date = new Date(),
): ResolvedReportWindow {
  const requestedToDay = to
    ? startOfLocalDay(new Date(to))
    : startOfLocalDay(now);
  const requestedFromDay = from
    ? startOfLocalDay(new Date(from))
    : addLocalDays(requestedToDay, -(REPORT_DEFAULT_TREND_DAYS - 1));

  const requestedDays = Math.max(
    1,
    inclusiveLocalDays(requestedFromDay, requestedToDay),
  );
  const trendDays = Math.min(REPORT_MAX_TREND_DAYS, requestedDays);
  const truncated = requestedDays > REPORT_MAX_TREND_DAYS;

  const windowStart = addLocalDays(requestedToDay, -(trendDays - 1));
  const endExclusive = addLocalDays(requestedToDay, 1);

  return {
    range: {
      from: from ?? null,
      to: to ?? null,
      trendDays,
      truncated,
    },
    windowStart,
    windowEnd: requestedToDay,
    endExclusive,
  };
}

/**
 * Daily series: exactly `days` ascending buckets starting at `windowStart`,
 * zero-filled, with cancelled rows excluded. A row outside the window is
 * dropped rather than widening the series.
 */
export function buildDaily(
  orders: readonly BreakdownOrder[],
  days: number,
  windowStart: Date,
): ReportsDailyPoint[] {
  const points: ReportsDailyPoint[] = [];
  const buckets = new Map<string, ReportsDailyPoint>();
  for (let offset = 0; offset < days; offset++) {
    const day = addLocalDays(startOfLocalDay(windowStart), offset);
    const point = { date: localDayKey(day), orders: 0, revenue: 0 };
    points.push(point);
    buckets.set(point.date, point);
  }

  for (const order of orders) {
    if (order.status === 'cancelled') continue;
    const bucket = buckets.get(localDayKey(order.createdAt));
    if (!bucket) continue;
    bucket.orders += 1;
    bucket.revenue += order.total;
  }

  return points;
}

/** Hour-of-day histogram across every day in the window, 24 buckets. */
export function buildHourly(
  orders: readonly BreakdownOrder[],
): ReportsHourlyPoint[] {
  const points: ReportsHourlyPoint[] = Array.from(
    { length: 24 },
    (_, hour) => ({ hour, orders: 0, revenue: 0 }),
  );

  for (const order of orders) {
    if (order.status === 'cancelled') continue;
    const bucket = points[order.createdAt.getHours()];
    bucket.orders += 1;
    bucket.revenue += order.total;
  }

  return points;
}

/**
 * Payments, order types and the totals row.
 *
 * The split is the contract: cancelled rows contribute ONLY to
 * `totals.cancelled*`. They are not revenue, not a payment and not an order
 * type, even though they were created inside the window.
 */
export function summarizeOrders(orders: readonly BreakdownOrder[]): {
  payments: ReportsPaymentBreakdown[];
  orderTypes: ReportsOrderTypeBreakdown[];
  totals: ReportsTotals;
} {
  const payments: ReportsPaymentBreakdown[] = REPORT_PAYMENT_METHODS.map(
    (method) => ({ method, count: 0, revenue: 0 }),
  );
  const orderTypes: ReportsOrderTypeBreakdown[] = REPORT_ORDER_TYPES.map(
    (type) => ({ type, count: 0 }),
  );
  const totals: ReportsTotals = {
    discount: 0,
    cancelledOrders: 0,
    cancelledRevenue: 0,
  };

  for (const order of orders) {
    if (order.status === 'cancelled') {
      totals.cancelledOrders += 1;
      totals.cancelledRevenue += order.total;
      continue;
    }

    // A row with no recorded method is still an order that happened; it reads
    // as `unknown` rather than inventing a fifth bucket.
    const method =
      REPORT_PAYMENT_METHODS.find((known) => known === order.paymentMethod) ??
      'unknown';
    const payment = payments.find((bucket) => bucket.method === method);
    if (payment) {
      payment.count += 1;
      payment.revenue += order.total;
    }

    const type = REPORT_ORDER_TYPES.find((known) => known === order.type);
    const typeBucket = orderTypes.find((bucket) => bucket.type === type);
    if (typeBucket) typeBucket.count += 1;

    totals.discount += order.discount;
  }

  return { payments, orderTypes, totals };
}

function byName(left: { name: string }, right: { name: string }): number {
  if (left.name < right.name) return -1;
  if (left.name > right.name) return 1;
  return 0;
}

/**
 * Category and item aggregates over sold order lines.
 *
 * `menuItemId === null` means the item was deleted after the sale: its
 * snapshot still counts as a sold item, but it no longer has a live category,
 * so it contributes to no category row. Categories cap at 8 by revenue; the
 * item lists cap at 5, top by qty and bottom by qty ascending — both restricted
 * to groups that actually sold something.
 */
export function buildItemBreakdowns(lines: readonly BreakdownLine[]): {
  categories: ReportsCategoryBreakdown[];
  topItems: ReportsItemBreakdown[];
  bottomItems: ReportsItemBreakdown[];
} {
  const categories = new Map<string, ReportsCategoryBreakdown>();
  const items = new Map<string, ReportsItemBreakdown>();

  for (const line of lines) {
    if (line.categoryName) {
      const category = categories.get(line.categoryName) ?? {
        name: line.categoryName,
        qty: 0,
        revenue: 0,
      };
      category.qty += line.qty;
      category.revenue += line.lineTotal;
      categories.set(category.name, category);
    }

    const item = items.get(line.nameSnapshot) ?? {
      name: line.nameSnapshot,
      qty: 0,
      revenue: 0,
    };
    item.qty += line.qty;
    item.revenue += line.lineTotal;
    items.set(item.name, item);
  }

  const sold = [...items.values()].filter((item) => item.qty > 0);

  return {
    categories: [...categories.values()]
      .sort(
        (left, right) => right.revenue - left.revenue || byName(left, right),
      )
      .slice(0, 8),
    topItems: [...sold]
      .sort(
        (left, right) =>
          right.qty - left.qty ||
          right.revenue - left.revenue ||
          byName(left, right),
      )
      .slice(0, 5),
    bottomItems: [...sold]
      .sort(
        (left, right) =>
          left.qty - right.qty ||
          left.revenue - right.revenue ||
          byName(left, right),
      )
      .slice(0, 5),
  };
}
