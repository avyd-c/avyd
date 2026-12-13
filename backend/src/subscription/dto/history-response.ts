/**
 * Response shapes for the owner's subscription ledger
 * (`GET /subscription/history`), issue #208.
 *
 * Interfaces, not classes: nothing here is instantiated or validated — they
 * describe what the service maps onto before `ResponseInterceptor` wraps it.
 *
 * The receipt fields are additive to the original ledger row: the stored price
 * breakdown plus the gateway reference. `authority` is deliberately absent —
 * it is a payment token, never a receipt field.
 */

export interface UserSubscriptionItem {
  id: string;
  /** The plan id; the frontend resolves it against the plan catalogue. */
  plan: string;
  status: string;
  durationInMonths: number;
  /** Toman actually paid. */
  pricePaid: number;
  /**
   * Toman before discount and upgrade credit. `null` on rows written before
   * the column existed, and on admin-assigned terms with no payment.
   */
  originalAmount: number | null;
  /**
   * Toman of coupon + upgrade credit deducted from `originalAmount`. `null`
   * when not recorded; `0` means recorded and nothing was deducted.
   */
  discountAmount: number | null;
  /** The coupon code applied, if any. Never a secret. */
  discountCode: string | null;
  /**
   * Gateway reference id, for the receipt. Never the `authority` token.
   * An empty stored value normalizes to `null`.
   */
  refId: string | null;
  startDate: string | null;
  endDate: string | null;
  createdAt: string | null;
}

/**
 * The `data` payload of `GET /subscription/history`.
 *
 * Page arithmetic stays inside `data` because the controller wraps the service
 * result with `ResponseFactory.message`, not `paginated` (no top-level `meta`).
 */
export interface SubscriptionHistoryResponse {
  items: UserSubscriptionItem[];
  total: number;
  page: number;
  limit: number;
}
