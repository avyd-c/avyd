/**
 * Reservation/waitlist view logic: Persian labels + tones for every status,
 * the legal transitions (mirroring the backend state machine so the edit select
 * cannot offer a move the server will reject), and the client-side overlap
 * preview the form shows before submitting.
 */
import type { DsTone } from "@/libs/ds";
import type {
  ReservationStatus,
  ReservationType,
  WaitlistStatus,
} from "./types";

export const RESERVATION_STATUS_LABEL: Record<ReservationStatus, string> = {
  pending: "در انتظار تأیید",
  confirmed: "تأییدشده",
  seated: "روی میز",
  cancelled: "لغوشده",
  no_show: "عدم حضور",
};

const RESERVATION_STATUS_TONE: Record<ReservationStatus, DsTone> = {
  pending: "warning",
  confirmed: "info",
  seated: "success",
  cancelled: "neutral",
  no_show: "danger",
};

/** Persian label of a status; an unknown wire word is echoed, not hidden. */
export function reservationStatusLabel(status: string): string {
  const labels = RESERVATION_STATUS_LABEL as Record<string, string | undefined>;
  return labels[status] ?? status;
}

export function reservationStatusTone(status: string): DsTone {
  const tones = RESERVATION_STATUS_TONE as Record<string, DsTone | undefined>;
  return tones[status] ?? "info";
}

export const WAITLIST_STATUS_LABEL: Record<WaitlistStatus, string> = {
  waiting: "در انتظار",
  seated: "نشانده شد",
  cancelled: "لغوشده",
};

const WAITLIST_STATUS_TONE: Record<WaitlistStatus, DsTone> = {
  waiting: "warning",
  seated: "success",
  cancelled: "neutral",
};

export function waitlistStatusLabel(status: string): string {
  const labels = WAITLIST_STATUS_LABEL as Record<string, string | undefined>;
  return labels[status] ?? status;
}

export function waitlistStatusTone(status: string): DsTone {
  const tones = WAITLIST_STATUS_TONE as Record<string, DsTone | undefined>;
  return tones[status] ?? "info";
}

/** Same edges as `backend/src/table/reservation-status.ts`. */
const RESERVATION_TRANSITIONS: Record<ReservationStatus, ReservationStatus[]> = {
  pending: ["confirmed", "cancelled", "no_show"],
  confirmed: ["seated", "cancelled", "no_show"],
  seated: ["cancelled"],
  cancelled: [],
  no_show: [],
};

const WAITLIST_TRANSITIONS: Record<WaitlistStatus, WaitlistStatus[]> = {
  waiting: ["seated", "cancelled"],
  seated: [],
  cancelled: [],
};

/** Legal next statuses of a reservation (never includes the current one). */
export function nextReservationStatuses(
  status: ReservationStatus
): ReservationStatus[] {
  return RESERVATION_TRANSITIONS[status];
}

/** Legal next statuses of a waitlist entry. */
export function nextWaitlistStatuses(status: WaitlistStatus): WaitlistStatus[] {
  return WAITLIST_TRANSITIONS[status];
}

export interface ReservationWindow {
  startsAt: string;
  endsAt: string;
}

/** The window is non-empty: `startsAt` strictly before `endsAt`. */
export function isValidWindow(startsAt: string, endsAt: string): boolean {
  const start = Date.parse(startsAt);
  const end = Date.parse(endsAt);
  return Number.isFinite(start) && Number.isFinite(end) && start < end;
}

/**
 * Half-open overlap `[start, end)`: a window that ends exactly when the next
 * begins does NOT overlap, matching the backend's query.
 */
export function windowsOverlap(
  a: ReservationWindow,
  b: ReservationWindow
): boolean {
  const aStart = Date.parse(a.startsAt);
  const aEnd = Date.parse(a.endsAt);
  const bStart = Date.parse(b.startsAt);
  const bEnd = Date.parse(b.endsAt);
  if (![aStart, aEnd, bStart, bEnd].every(Number.isFinite)) return false;
  return aStart < bEnd && bStart < aEnd;
}

/**
 * The already-loaded reservations that would block this window on the same
 * table. Cancelled rows release their window (every other status blocks, the
 * same rule the backend reads), the row being edited is excluded, and an
 * empty table id means there is nothing to preview yet.
 */
export function overlappingReservations(
  target: ReservationWindow & { tableId?: string | null },
  reservations: ReservationType[],
  excludeId?: string
): ReservationType[] {
  const tableId = target.tableId;
  if (!tableId) return [];
  return reservations.filter((reservation) => {
    if (reservation._id === excludeId) return false;
    if (reservation.status === "cancelled") return false;
    if (reservation.tableId !== tableId) return false;
    return windowsOverlap(target, reservation);
  });
}
