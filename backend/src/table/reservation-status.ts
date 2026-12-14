/**
 * Reservation and waitlist state machines (pure, no Nest dependencies so they
 * are trivially unit-testable).
 *
 * A reservation claims a table for the half-open window [startsAt, endsAt).
 * `cancelled` is the only status that releases that window; `no_show` stays a
 * claim until staff cancel it (the wire contract blocks on every non-cancelled
 * reservation). `seated` can only be cancelled afterwards — there is no
 * `completed` status in this slice.
 */
export const RESERVATION_STATUSES = [
  'pending',
  'confirmed',
  'seated',
  'cancelled',
  'no_show',
] as const;

export type ReservationStatus = (typeof RESERVATION_STATUSES)[number];

export const WAITLIST_STATUSES = ['waiting', 'seated', 'cancelled'] as const;

export type WaitlistStatus = (typeof WAITLIST_STATUSES)[number];

type ReservationTransitions = Record<ReservationStatus, ReservationStatus[]>;

const RESERVATION_TRANSITIONS: ReservationTransitions = {
  pending: ['confirmed', 'cancelled', 'no_show'],
  confirmed: ['seated', 'cancelled', 'no_show'],
  seated: ['cancelled'],
  cancelled: [],
  no_show: [],
};

const WAITLIST_TRANSITIONS: Record<WaitlistStatus, WaitlistStatus[]> = {
  waiting: ['seated', 'cancelled'],
  seated: [],
  cancelled: [],
};

export function isReservationStatus(
  value: unknown,
): value is ReservationStatus {
  return (
    typeof value === 'string' &&
    (RESERVATION_STATUSES as readonly string[]).includes(value)
  );
}

/** Raw machine check: only the listed edges move a reservation. */
export function isValidReservationTransition(
  from: ReservationStatus,
  to: ReservationStatus,
): boolean {
  return RESERVATION_TRANSITIONS[from].includes(to);
}

/**
 * A non-cancelled reservation blocks its table window. Both the overlap query
 * and the table's `reserved` flag read this list instead of restating
 * `status !== 'cancelled'`, so a status added later can never silently stop
 * blocking.
 */
export function blockingReservationStatuses(): ReservationStatus[] {
  return RESERVATION_STATUSES.filter((status) => status !== 'cancelled');
}

export function isValidWaitlistTransition(
  from: WaitlistStatus,
  to: WaitlistStatus,
): boolean {
  return WAITLIST_TRANSITIONS[from].includes(to);
}
