/**
 * The customer profile's orders history: one wire row → the summary the tab
 * renders, and the paginated envelope → `{ items, total }`. Pure and
 * defensive like `list.ts`: a malformed row is dropped, never painted.
 */

export interface CustomerOrderSummary {
  id: string;
  orderNumber: string;
  status: string;
  type: string;
  total: number;
  /** Frozen at creation; absent on very old rows. */
  paymentMethod: string | null;
  /** Number of lines on the order. */
  itemsCount: number;
  createdAt: string;
}

const finiteNumber = (value: unknown): number =>
  typeof value === "number" && Number.isFinite(value) ? value : 0;

export function normalizeCustomerOrder(raw: unknown): CustomerOrderSummary | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const id =
    typeof row._id === "string" && row._id
      ? row._id
      : typeof row.id === "string"
        ? row.id
        : "";
  if (!id) return null;
  return {
    id,
    orderNumber: typeof row.orderNumber === "string" ? row.orderNumber : "",
    status: typeof row.status === "string" ? row.status : "",
    type: typeof row.type === "string" ? row.type : "",
    total: finiteNumber(row.total),
    paymentMethod:
      typeof row.paymentMethod === "string" && row.paymentMethod
        ? row.paymentMethod
        : null,
    itemsCount: Array.isArray(row.items) ? row.items.length : 0,
    createdAt: typeof row.createdAt === "string" ? row.createdAt : "",
  };
}

export interface CustomerOrdersPage {
  items: CustomerOrderSummary[];
  total: number;
}

/** `GET /orders` envelope (`data` page + `meta.total`) → the tab's page. */
export function readCustomerOrdersPage(payload: unknown): CustomerOrdersPage {
  const data = (payload as { data?: unknown } | undefined)?.data;
  const meta = (payload as { meta?: { total?: unknown } } | undefined)?.meta;
  const items = Array.isArray(data)
    ? data
        .map(normalizeCustomerOrder)
        .filter((order): order is CustomerOrderSummary => order !== null)
    : [];
  const total =
    typeof meta?.total === "number" && Number.isFinite(meta.total)
      ? Math.max(0, Math.trunc(meta.total))
      : 0;
  return { items, total };
}

/** The payment-method caption for an order row; credit orders name the debt. */
export function orderPaymentLabel(paymentMethod: string | null): string {
  switch (paymentMethod) {
    case "credit":
      return "اعتباری (بدهی)";
    case "cash":
      return "نقدی";
    case "card":
      return "کارت بانکی";
    default:
      return "—";
  }
}
