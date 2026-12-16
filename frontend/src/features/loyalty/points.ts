/**
 * Loyalty points on the client (#324): the wire shape of
 * `GET /customer/:id/points`, the query it accepts, and the two decisions the
 * UI has to take without a DOM.
 *
 * PURE BY DESIGN: no React, no Redux, no axios. The customer slice stores what
 * `readCustomerPoints` returns, the points panel renders it, and the spec pins
 * every branch.
 */

/** Mirrors the backend `PointsReason` enum (`backend/src/customer/dto/list-customer-points.dto.ts`). */
export const POINTS_REASONS = ["earn", "redeem", "expire", "adjust"] as const;
export type PointsReason = (typeof POINTS_REASONS)[number];

export function isPointsReason(value: unknown): value is PointsReason {
  return (
    typeof value === "string" &&
    (POINTS_REASONS as readonly string[]).includes(value)
  );
}

/** Persian label for each ledger reason. */
export const POINTS_REASON_LABELS: Record<PointsReason, string> = {
  earn: "کسب",
  redeem: "خرج‌شده",
  expire: "منقضی",
  adjust: "اصلاح",
};

/** An unknown reason keeps a readable label instead of a raw enum string. */
export function pointsReasonLabel(reason: PointsReason | null): string {
  return reason ? POINTS_REASON_LABELS[reason] : "نامشخص";
}

/** Badge tone per ledger reason: a credit is positive, a debit explains itself. */
export function pointsReasonTone(
  reason: PointsReason | null,
): "success" | "info" | "danger" | "warning" | "neutral" {
  switch (reason) {
    case "earn":
      return "success";
    case "redeem":
      return "info";
    case "expire":
      return "danger";
    case "adjust":
      return "warning";
    default:
      return "neutral";
  }
}

/** The page size the points panel asks for; the DTO allows 1..100. */
export const POINTS_PAGE_SIZE = 10;
export const POINTS_LIMIT_MAX = 100;

/** One ledger row as `GET /customer/:id/points` renders it. */
export interface PointsEntry {
  id: string;
  delta: number;
  /** `null` for a reason this build does not know (a newer server enum). */
  reason: PointsReason | null;
  orderId: string | null;
  /** ISO 8601, or null when the entry never expires. */
  expiresAt: string | null;
  /** ISO 8601, server clock. */
  createdAt: string;
}

/** One server page of the ledger. */
export interface CustomerPointsPage {
  items: PointsEntry[];
  total: number;
  page: number;
  limit: number;
}

/** The owner-scoped balance read (`GET /customer/:id/points`). */
export interface CustomerPoints {
  customerId: string;
  /** SUM(delta) over the customer's ledger. */
  balance: number;
  /** min(balance, still-valid earn points expiring within 30 days). */
  expiringSoon: number;
  entries: CustomerPointsPage;
}

/** What the points panel passes to the thunk. */
export interface CustomerPointsArgs {
  customerId: string;
  page?: number;
  limit?: number;
  reason?: PointsReason;
}

/** Exact query params for the read — no undeclared fields. */
export interface CustomerPointsQuery {
  page: number;
  limit: number;
  reason?: PointsReason;
}

const positiveInt = (value: number | undefined, fallback: number): number =>
  typeof value === "number" && Number.isFinite(value)
    ? Math.max(1, Math.trunc(value))
    : fallback;

/** Wire query for one points page; the backend DTO bounds limit to 1..100. */
export function buildCustomerPointsQuery({
  page,
  limit,
  reason,
}: Omit<CustomerPointsArgs, "customerId"> = {}): CustomerPointsQuery {
  return {
    page: positiveInt(page, 1),
    limit: Math.min(
      POINTS_LIMIT_MAX,
      positiveInt(limit, POINTS_PAGE_SIZE),
    ),
    ...(isPointsReason(reason) ? { reason } : {}),
  };
}

const integer = (value: unknown, fallback = 0): number =>
  typeof value === "number" && Number.isFinite(value)
    ? Math.trunc(value)
    : fallback;

const isoOrNull = (value: unknown): string | null =>
  typeof value === "string" && value ? value : null;

/** One wire row → the UI type, or null when the row cannot be identified. */
export function normalizePointsEntry(raw: unknown): PointsEntry | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  if (typeof row.id !== "string" || !row.id) return null;
  return {
    id: row.id,
    delta: integer(row.delta),
    reason: isPointsReason(row.reason) ? row.reason : null,
    orderId: isoOrNull(row.orderId),
    expiresAt: isoOrNull(row.expiresAt),
    createdAt: isoOrNull(row.createdAt) ?? "",
  };
}

/**
 * The envelope (or a bare data object) → the points state, tolerating a
 * malformed payload. `null` means "no usable answer": the slice then keeps the
 * previous page instead of painting zeros as if the server had said them.
 */
export function readCustomerPoints(payload: unknown): CustomerPoints | null {
  if (!payload || typeof payload !== "object") return null;
  const root = payload as Record<string, unknown>;
  const data =
    root.data && typeof root.data === "object"
      ? (root.data as Record<string, unknown>)
      : root;
  if (typeof data.customerId !== "string" || !data.customerId) return null;

  const entries =
    data.entries && typeof data.entries === "object"
      ? (data.entries as Record<string, unknown>)
      : {};
  const items = Array.isArray(entries.items)
    ? entries.items
        .map(normalizePointsEntry)
        .filter((entry): entry is PointsEntry => entry !== null)
    : [];

  return {
    customerId: data.customerId,
    balance: integer(data.balance),
    expiringSoon: Math.max(0, integer(data.expiringSoon)),
    entries: {
      items,
      total: Math.max(0, integer(entries.total, items.length)),
      page: Math.max(1, integer(entries.page, 1)),
      limit: Math.min(
        POINTS_LIMIT_MAX,
        Math.max(1, integer(entries.limit, POINTS_PAGE_SIZE)),
      ),
    },
  };
}

/** Page arithmetic from the server total; `safePage` keeps the UI in range. */
export function pointsPageInfo(
  total: number,
  page: number,
  limit: number = POINTS_PAGE_SIZE,
): { totalPages: number; safePage: number } {
  const size = Math.max(1, Math.trunc(limit) || POINTS_PAGE_SIZE);
  const count = Math.max(0, Math.trunc(total) || 0);
  const totalPages = Math.max(1, Math.ceil(count / size));
  const safePage = Math.min(Math.max(1, Math.trunc(page) || 1), totalPages);
  return { totalPages, safePage };
}

/**
 * Outstanding-points liability in Toman: what the balance would cost the
 * business if every point were redeemed at today's value. Invalid input reads
 * as zero, never `NaN` on the screen.
 */
export function pointsValueToman(
  points: number,
  redemptionValue: number | null | undefined,
): number {
  const balance = Math.max(0, integer(points));
  const value = Math.max(0, integer(redemptionValue));
  return balance * value;
}

/** Whether a redemption can be priced right now, and the most it can spend. */
export interface RedemptionState {
  canRedeem: boolean;
  /** The largest redeemable amount, or null when it cannot be priced. */
  maxPoints: number | null;
  /** Persian explanation when `canRedeem` is false. */
  reason: string | null;
}

/**
 * The one eligibility rule the UI and the (future) checkout field share.
 *
 * It mirrors the server's cheap preconditions only: the programme must be on,
 * one point must be worth something, and a known balance must be positive.
 * When an order net is given, points are capped by what that order can
 * discount (`floor(net / value)`) as well as by the balance; the server still
 * re-checks all of it inside the order transaction, so this is a disabled
 * state, never a promise.
 */
export function redemptionState({
  enabled,
  redemptionValue,
  balance,
  orderNet,
}: {
  enabled?: boolean;
  redemptionValue?: number | null;
  balance?: number;
  orderNet?: number;
}): RedemptionState {
  if (enabled === false) {
    return {
      canRedeem: false,
      maxPoints: null,
      reason: "باشگاه مشتریان خاموش است؛ امتیازی خرج نمی‌شود.",
    };
  }
  // An unknown value (the settings have not loaded) is not a refusal: the
  // server prices the redemption anyway and this helper must never paint a
  // "zero" it was not told. Only an explicit 0 blocks.
  const valueKnown =
    typeof redemptionValue === "number" && Number.isFinite(redemptionValue);
  const value = valueKnown ? Math.max(0, Math.trunc(redemptionValue)) : 0;
  if (valueKnown && value <= 0) {
    return {
      canRedeem: false,
      maxPoints: null,
      reason:
        "ارزش هر امتیاز صفر است؛ تا آن را تعیین نکنید امتیازها خرج نمی‌شوند.",
    };
  }
  if (valueKnown && balance !== undefined) {
    const held = Math.max(0, integer(balance));
    if (held <= 0) {
      return {
        canRedeem: false,
        maxPoints: 0,
        reason: "این مشتری امتیازی برای خرج کردن ندارد.",
      };
    }
    if (orderNet !== undefined) {
      const affordable = Math.floor(Math.max(0, integer(orderNet)) / value);
      const maxPoints = Math.min(held, affordable);
      if (maxPoints < 1) {
        return {
          canRedeem: false,
          maxPoints: 0,
          reason: "مبلغ سفارش برای خرج امتیاز کافی نیست.",
        };
      }
      return { canRedeem: true, maxPoints, reason: null };
    }
    return { canRedeem: true, maxPoints: held, reason: null };
  }
  return { canRedeem: true, maxPoints: null, reason: null };
}
