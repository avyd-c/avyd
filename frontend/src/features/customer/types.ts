/**
 * One customer as `GET /customer` returns it (#194/#195).
 *
 * The API keeps the legacy `_id` key beside the PostgreSQL `id` (see
 * `backend/src/common/utils/wire.ts`): both always describe the same row, so
 * links and store keys use `_id` and nothing else has to know about the pair.
 */
/** Aggregated one-glance numbers the CRM list/profile render per customer. */
export interface CustomerStats {
  ordersCount: number;
  totalSpent: number;
  /** Open balance across live debts (`paid < total` rows drive the badge). */
  debtBalance: number;
  openDebtsCount: number;
  lastOrderAt: string | null;
}

export const EMPTY_CUSTOMER_STATS: CustomerStats = {
  ordersCount: 0,
  totalSpent: 0,
  debtBalance: 0,
  openDebtsCount: 0,
  lastOrderAt: null,
};

export interface CustomerType {
  _id: string;
  id: string;
  name: string;
  phone: string;
  notes: string;
  /** Free-form CRM JSON; `null` means no preferences stored. */
  preferences: Record<string, unknown> | null;
  /** When true, the customer is excluded from campaign sends. */
  marketingOptOut: boolean;
  createdAt: string;
  updatedAt: string;
  /**
   * Server-aggregated stats (list/detail reads). Absent on write echoes —
   * read as zeros via `EMPTY_CUSTOMER_STATS` fallbacks in `normalizeCustomer`.
   */
  stats: CustomerStats;
}

/**
 * The writable customer fields the dashboard sends. The tenant id and the
 * timestamps are server-owned and never part of a body.
 */
export interface CustomerNotesBody {
  id: string;
  notes: string;
  preferences: Record<string, unknown> | null;
}
