/**
 * Form ↔ wire mapping. Every payload is built here, never inline in a form, so
 * the exact DTO field set (whitelist + forbidNonWhitelisted) is in one place
 * and unit-testable without a DOM.
 *
 * Omitted vs empty is deliberate: on create an empty optional string/id is
 * omitted; on update it is sent as `""` / `null` because that is the only way
 * a field is cleared.
 */
import { combineDateTime, splitDateTime } from "./datetime";
import type {
  FloorSectionFormValues,
  ReservationFormValues,
  TableFormValues,
  WaitlistFormValues,
} from "./schemas";
import type {
  FloorSectionType,
  ReservationStatus,
  ReservationType,
  TableType,
  WaitlistStatus,
} from "./types";

// ------------------------------------------------------------------- tables

export interface TableCreatePayload {
  label: string;
  capacity: number;
  isActive: boolean;
  floorSectionId?: string;
}

export interface TableUpdatePayload {
  id: string;
  label: string;
  capacity: number;
  isActive: boolean;
  /** `null` ungroups the table (the backend accepts null on update only). */
  floorSectionId: string | null;
}

export function tableCreatePayload(values: TableFormValues): TableCreatePayload {
  const body: TableCreatePayload = {
    label: values.label.trim(),
    capacity: values.capacity,
    isActive: values.isActive,
  };
  if (values.floorSectionId) body.floorSectionId = values.floorSectionId;
  return body;
}

export function tableUpdatePayload(
  id: string,
  values: TableFormValues
): TableUpdatePayload {
  return {
    id,
    label: values.label.trim(),
    capacity: values.capacity,
    isActive: values.isActive,
    floorSectionId: values.floorSectionId || null,
  };
}

export function tableToFormValues(table: TableType): TableFormValues {
  return {
    label: table.label,
    capacity: table.capacity,
    floorSectionId: table.floorSectionId ?? "",
    isActive: table.isActive,
  };
}

// ----------------------------------------------------------- floor sections

export interface FloorSectionCreatePayload {
  name: string;
  sortOrder: number;
}

export interface FloorSectionUpdatePayload extends FloorSectionCreatePayload {
  id: string;
}

export function floorSectionCreatePayload(
  values: FloorSectionFormValues
): FloorSectionCreatePayload {
  return { name: values.name.trim(), sortOrder: values.sortOrder };
}

export function floorSectionUpdatePayload(
  id: string,
  values: FloorSectionFormValues
): FloorSectionUpdatePayload {
  return { id, ...floorSectionCreatePayload(values) };
}

export function floorSectionToFormValues(
  section: FloorSectionType
): FloorSectionFormValues {
  return { name: section.name, sortOrder: section.sortOrder };
}

// ------------------------------------------------------------- reservations

export interface ReservationCreatePayload {
  tableId: string;
  customerName: string;
  customerPhone?: string;
  startsAt: string;
  endsAt: string;
  partySize: number;
  notes?: string;
}

export interface ReservationUpdatePayload {
  id: string;
  tableId?: string;
  customerName?: string;
  customerPhone?: string;
  startsAt?: string;
  endsAt?: string;
  partySize?: number;
  notes?: string;
  status?: ReservationStatus;
}

export function reservationCreatePayload(
  values: ReservationFormValues
): ReservationCreatePayload {
  const body: ReservationCreatePayload = {
    tableId: values.tableId,
    customerName: values.customerName.trim(),
    startsAt: combineDateTime(values.startsAtDate, values.startsAtTime),
    endsAt: combineDateTime(values.endsAtDate, values.endsAtTime),
    partySize: values.partySize,
  };
  const phone = values.customerPhone.trim();
  if (phone) body.customerPhone = phone;
  const notes = values.notes.trim();
  if (notes) body.notes = notes;
  return body;
}

/**
 * The update body is a DIFF against the loaded reservation (id always kept).
 *
 * Sending every field would re-run the backend's overlap and capacity checks
 * on a note-only edit, so an unchanged window that already overlaps (or a
 * party that no longer fits a shrunk table) would 409/400 a harmless save.
 * Comparing the date/time CONTROLS (not the combined instants) also means an
 * untouched window is never re-sent at minute precision, so stored seconds are
 * not truncated.
 */
export function reservationUpdatePayload(
  reservation: ReservationType,
  values: ReservationFormValues
): ReservationUpdatePayload {
  const body: ReservationUpdatePayload = { id: reservation._id };

  if (values.tableId !== (reservation.tableId ?? "")) {
    body.tableId = values.tableId;
  }

  const customerName = values.customerName.trim();
  if (customerName !== reservation.customerName) {
    body.customerName = customerName;
  }

  const customerPhone = values.customerPhone.trim();
  if (customerPhone !== reservation.customerPhone) {
    body.customerPhone = customerPhone;
  }

  const currentStart = splitDateTime(reservation.startsAt);
  if (
    values.startsAtDate !== currentStart.date ||
    values.startsAtTime !== currentStart.time
  ) {
    body.startsAt = combineDateTime(values.startsAtDate, values.startsAtTime);
  }

  const currentEnd = splitDateTime(reservation.endsAt);
  if (
    values.endsAtDate !== currentEnd.date ||
    values.endsAtTime !== currentEnd.time
  ) {
    body.endsAt = combineDateTime(values.endsAtDate, values.endsAtTime);
  }

  if (values.partySize !== reservation.partySize) {
    body.partySize = values.partySize;
  }

  const notes = values.notes.trim();
  if (notes !== reservation.notes) {
    body.notes = notes;
  }

  if (values.status && values.status !== reservation.status) {
    body.status = values.status;
  }

  return body;
}

/** Whether the diff carries a real change beside the id (the backend 400s an empty update). */
export function hasReservationChanges(
  payload: ReservationUpdatePayload
): boolean {
  return Object.keys(payload).some((key) => key !== "id");
}

export function reservationToFormValues(
  reservation: ReservationType
): ReservationFormValues {
  const start = splitDateTime(reservation.startsAt);
  const end = splitDateTime(reservation.endsAt);
  return {
    tableId: reservation.tableId ?? "",
    customerName: reservation.customerName,
    customerPhone: reservation.customerPhone,
    startsAtDate: start.date,
    startsAtTime: start.time,
    endsAtDate: end.date,
    endsAtTime: end.time,
    partySize: reservation.partySize,
    notes: reservation.notes,
    status: reservation.status,
  };
}

// ----------------------------------------------------------------- waitlist

export interface WaitlistCreatePayload {
  customerName: string;
  customerPhone?: string;
  partySize: number;
  notes?: string;
}

export interface WaitlistUpdatePayload {
  id: string;
  status: WaitlistStatus;
}

export function waitlistCreatePayload(
  values: WaitlistFormValues
): WaitlistCreatePayload {
  const body: WaitlistCreatePayload = {
    customerName: values.customerName.trim(),
    partySize: values.partySize,
  };
  const phone = values.customerPhone.trim();
  if (phone) body.customerPhone = phone;
  const notes = values.notes.trim();
  if (notes) body.notes = notes;
  return body;
}

export function waitlistUpdatePayload(
  id: string,
  status: WaitlistStatus
): WaitlistUpdatePayload {
  return { id, status };
}
