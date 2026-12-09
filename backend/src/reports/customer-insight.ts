/**
 * Pure customer aggregation behind `ReportsService.getCustomerInsight`.
 *
 * No Nest and no Prisma here: the repository supplies plain order rows from two
 * adjacent windows and this module reduces them. The identity rule is the one
 * the assistant used before analytics moved into the reports module — a phone
 * first, a name second — so moving the read cannot change who counts as a
 * returning customer.
 */

/** The order fields the customer read needs. */
export interface CustomerInsightOrder {
  createdAt: Date;
  total: number;
  status: string;
  customerPhone?: string | null;
  customerName?: string | null;
}

/** One `{ label, value }` row of the top-customers list. */
export interface CustomerInsightTopRow {
  label: string;
  value: number;
}

/** The counts and sums a customer card renders. */
export interface CustomerInsightAggregate {
  activeCustomers: number;
  returningCustomers: number;
  revenue: number;
  previousActiveCustomers: number;
  previousRevenue: number;
  topCustomers: CustomerInsightTopRow[];
}

/** How many customers a report card lists. */
export const CUSTOMER_INSIGHT_TOP_LIMIT = 5;

/**
 * Who an order belongs to: the phone first, the name second, and `''` when the
 * order carries neither. Whitespace alone is not an identity.
 */
export function customerKey(order: CustomerInsightOrder): string {
  return order.customerPhone?.trim() || order.customerName?.trim() || '';
}

/** Add one non-cancelled order's money to a customer bucket. */
function addCustomer(
  buckets: Map<string, CustomerInsightTopRow>,
  order: CustomerInsightOrder,
): void {
  const key = customerKey(order);
  if (!key) return;
  const current = buckets.get(key) ?? {
    label: order.customerName?.trim() || key,
    value: 0,
  };
  current.value += order.total;
  buckets.set(key, current);
}

/**
 * Reduce the recent and previous windows into one card's numbers.
 *
 * Cancelled rows are skipped everywhere; a row with no identity is still money
 * (it is a real sale) but never a customer. A returning customer is a recent
 * key that was already present in the previous window. Both windows are read
 * from the same owner, so the keys compare like-for-like.
 */
export function aggregateCustomerInsight(
  recent: readonly CustomerInsightOrder[],
  previous: readonly CustomerInsightOrder[],
): CustomerInsightAggregate {
  const previousKeys = new Set<string>();
  let previousRevenue = 0;
  for (const order of previous) {
    if (order.status === 'cancelled') continue;
    previousRevenue += order.total;
    const key = customerKey(order);
    if (key) previousKeys.add(key);
  }

  const recentBuckets = new Map<string, CustomerInsightTopRow>();
  const recentKeys = new Set<string>();
  let revenue = 0;
  let returningCustomers = 0;
  for (const order of recent) {
    if (order.status === 'cancelled') continue;
    revenue += order.total;
    const key = customerKey(order);
    if (!key) continue;
    if (!recentKeys.has(key)) {
      recentKeys.add(key);
      if (previousKeys.has(key)) returningCustomers += 1;
    }
    addCustomer(recentBuckets, order);
  }

  const topCustomers = [...recentBuckets.values()]
    .sort(
      (left, right) =>
        right.value - left.value ||
        (left.label < right.label ? -1 : left.label > right.label ? 1 : 0),
    )
    .slice(0, CUSTOMER_INSIGHT_TOP_LIMIT);

  return {
    activeCustomers: recentKeys.size,
    returningCustomers,
    revenue,
    previousActiveCustomers: previousKeys.size,
    previousRevenue,
    topCustomers,
  };
}
