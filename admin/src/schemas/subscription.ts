// Wire type for GET /admin/subscriptions + DELETE /admin/subscription/:id.
// Mirrors the backend `UserSubscription` row as the admin reads it.

export type SubscriptionStatus =
  | "pending"
  | "completed"
  | "failed"
  | "expired"
  | "cancelled";

export interface AdminSubscription {
  id: string;
  user: {
    id: string | null;
    name: string | null;
    phonenumber: string | null;
    role: string | null;
  } | null;
  plan: {
    id: string | null;
    key: string | null;
    name: string | null;
    price: number | null;
  } | null;
  planKey: string | null;
  durationInMonths: number | null;
  pricePaid: number | null;
  originalAmount: number | null;
  discountAmount: number | null;
  discountCode: string | null;
  status: SubscriptionStatus | null;
  startDate: string | null;
  endDate: string | null;
  authority: string | null;
  refId: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}