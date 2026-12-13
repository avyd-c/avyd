/**
 * CSV projection for the customer-data export (#229). Pure functions, no Nest
 * dependencies: the controller owns the reply and only sends what this file
 * builds.
 *
 * The leading BOM (`\uFEFF`) is deliberate: Excel on Windows misdetects a
 * BOM-less UTF-8 file and renders Persian names as mojibake. Plain-text
 * readers ignore the BOM.
 */
export const CUSTOMER_CSV_BOM = '\uFEFF';

export const CUSTOMER_CSV_HEADER =
  'customer_id,customer_name,customer_phone,customer_notes,order_number,order_status,order_created_at,order_total,debt_total,debt_paid';

/** A live customer: the export never projects a soft-deleted row. */
export interface CustomerCsvCustomer {
  id: string;
  name: string;
  phone: string;
  notes: string;
  createdAt: Date | string;
}

/** One tenant order, already scoped to a live customer by the caller. */
export interface CustomerCsvOrder {
  id: string;
  customerId: string | null;
  orderNumber: string;
  status: string;
  createdAt: Date | string;
  total: number;
}

/** The ledger row of one order, when the order has one. */
export interface CustomerCsvDebt {
  orderId: string;
  total: number;
  paid: number;
}

export interface CustomerCsvInput {
  customers: CustomerCsvCustomer[];
  orders: CustomerCsvOrder[];
  debts: CustomerCsvDebt[];
}

/**
 * One CSV cell. Fields containing a comma, quote or line break are wrapped in
 * quotes with embedded quotes doubled (RFC 4180) — a Persian name with a comma
 * must survive a spreadsheet round-trip.
 */
export function toCsvField(value: unknown): string {
  const text = asText(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function asText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (
    typeof value === 'number' ||
    typeof value === 'boolean' ||
    typeof value === 'bigint'
  ) {
    return String(value);
  }
  return JSON.stringify(value) ?? '';
}

function iso(value: Date | string): string {
  return value instanceof Date
    ? value.toISOString()
    : new Date(value).toISOString();
}

/** Oldest first, id as the tie-breaker: the deterministic export order. */
function byCreatedAtThenId(
  a: { createdAt: Date | string; id: string },
  b: { createdAt: Date | string; id: string },
): number {
  const at = new Date(a.createdAt).getTime();
  const bt = new Date(b.createdAt).getTime();
  if (at !== bt) return at - bt;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * The whole export as one CSV document.
 *
 * One row per order of a live customer; a customer with no orders keeps one
 * row so the export never silently drops a customer. The debt columns stay
 * empty when the order has no ledger row (a settled debt is `0,0`, which is a
 * different fact). Grouped by customer then order, both `createdAt`
 * ascending, matching the JSON export.
 */
export function buildCustomerCsv(input: CustomerCsvInput): string {
  const customers = [...input.customers].sort(byCreatedAtThenId);
  const orders = [...input.orders].sort(byCreatedAtThenId);
  const debtByOrder = new Map(input.debts.map((debt) => [debt.orderId, debt]));
  const ordersByCustomer = new Map<string, CustomerCsvOrder[]>();
  for (const order of orders) {
    // An order without a live customer is outside the projection: JSON still
    // carries it, CSV is grouped by customer and has no group for it.
    if (!order.customerId) continue;
    const bucket = ordersByCustomer.get(order.customerId) ?? [];
    bucket.push(order);
    ordersByCustomer.set(order.customerId, bucket);
  }

  const rows: string[] = [];
  for (const customer of customers) {
    const customerCells = [
      toCsvField(customer.id),
      toCsvField(customer.name),
      toCsvField(customer.phone),
      toCsvField(customer.notes),
    ];
    const ownOrders = ordersByCustomer.get(customer.id) ?? [];
    if (ownOrders.length === 0) {
      // Order and debt columns stay empty: there is nothing to project.
      rows.push([...customerCells, '', '', '', '', '', ''].join(','));
      continue;
    }
    for (const order of ownOrders) {
      const debt = debtByOrder.get(order.id);
      rows.push(
        [
          ...customerCells,
          toCsvField(order.orderNumber),
          toCsvField(order.status),
          toCsvField(iso(order.createdAt)),
          toCsvField(order.total),
          toCsvField(debt?.total),
          toCsvField(debt?.paid),
        ].join(','),
      );
    }
  }

  const lines = rows.map((row) => `${row}\n`).join('');
  return `${CUSTOMER_CSV_BOM}${CUSTOMER_CSV_HEADER}\n${lines}`;
}
