/**
 * One customer as `GET /customer` returns it (#194/#195).
 *
 * The API keeps the legacy `_id` key beside the PostgreSQL `id` (see
 * `backend/src/common/utils/wire.ts`): both always describe the same row, so
 * links and store keys use `_id` and nothing else has to know about the pair.
 */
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
