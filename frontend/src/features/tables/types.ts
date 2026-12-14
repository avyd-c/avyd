/**
 * Dining-room wire types (#277 tables / floor sections, #278 reservations and
 * waitlist).
 *
 * Root rows come back through the backend's `withWireId`, so `_id` sits beside
 * `id` exactly like every other domain in this app: pages key on `_id`.
 * `occupied` / `activeOrderCount` / `reserved` are derived by the backend on
 * every read, never stored.
 */

/** The reservation state machine, as the wire spells it. */
export const RESERVATION_STATUSES = [
  "pending",
  "confirmed",
  "seated",
  "cancelled",
  "no_show",
] as const;

export type ReservationStatus = (typeof RESERVATION_STATUSES)[number];

/** The walk-in queue's three states. */
export const WAITLIST_STATUSES = ["waiting", "seated", "cancelled"] as const;

export type WaitlistStatus = (typeof WAITLIST_STATUSES)[number];

export interface TableType {
  _id: string;
  id: string;
  label: string;
  capacity: number;
  isActive: boolean;
  floorSectionId: string | null;
  /** A non-final order names this table. */
  occupied: boolean;
  activeOrderCount: number;
  /** A non-cancelled reservation window contains now. */
  reserved: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface FloorSectionType {
  _id: string;
  id: string;
  name: string;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface ReservationType {
  _id: string;
  id: string;
  tableId: string | null;
  customerName: string;
  customerPhone: string;
  startsAt: string;
  endsAt: string;
  partySize: number;
  notes: string;
  status: ReservationStatus;
  createdAt: string;
  updatedAt: string;
}

export interface WaitlistEntryType {
  _id: string;
  id: string;
  customerName: string;
  customerPhone: string;
  partySize: number;
  notes: string;
  status: WaitlistStatus;
  createdAt: string;
}
