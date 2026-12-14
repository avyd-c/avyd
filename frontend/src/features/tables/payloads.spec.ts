import { describe, expect, it } from "vitest";
import {
  floorSectionCreatePayload,
  floorSectionToFormValues,
  floorSectionUpdatePayload,
  hasReservationChanges,
  reservationCreatePayload,
  reservationToFormValues,
  reservationUpdatePayload,
  tableCreatePayload,
  tableToFormValues,
  tableUpdatePayload,
  waitlistCreatePayload,
  waitlistUpdatePayload,
} from "./payloads";
import type { ReservationFormValues, TableFormValues } from "./schemas";
import type {
  FloorSectionType,
  ReservationType,
  TableType,
} from "./types";

const tableValues: TableFormValues = {
  label: "  تراس ۳  ",
  capacity: 4,
  floorSectionId: "",
  isActive: true,
};

const tableRow: TableType = {
  _id: "t1",
  id: "t1",
  label: "تراس ۳",
  capacity: 4,
  isActive: true,
  floorSectionId: null,
  occupied: false,
  activeOrderCount: 0,
  reserved: false,
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
};

const sectionRow: FloorSectionType = {
  _id: "s1",
  id: "s1",
  name: "سالن اصلی",
  sortOrder: 2,
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
};

const reservationValues: ReservationFormValues = {
  tableId: "table-1",
  customerName: "  سارا  ",
  customerPhone: "",
  startsAtDate: new Date(2026, 11, 1, 12).toISOString(),
  startsAtTime: "18:30",
  endsAtDate: new Date(2026, 11, 1, 12).toISOString(),
  endsAtTime: "20:00",
  partySize: 3,
  notes: "",
  status: "confirmed",
};

const reservationRow: ReservationType = {
  _id: "r1",
  id: "r1",
  tableId: "table-1",
  customerName: "سارا",
  customerPhone: "09120000000",
  startsAt: new Date(2026, 11, 1, 18, 30).toISOString(),
  endsAt: new Date(2026, 11, 1, 20, 0).toISOString(),
  partySize: 3,
  notes: "کنار پنجره",
  status: "pending",
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
};

describe("table payloads", () => {
  it("trims the label and omits an empty section on create", () => {
    expect(tableCreatePayload(tableValues)).toEqual({
      label: "تراس ۳",
      capacity: 4,
      isActive: true,
    });
  });

  it("sends the section on create when one is picked", () => {
    expect(
      tableCreatePayload({ ...tableValues, floorSectionId: "s1" })
    ).toMatchObject({ floorSectionId: "s1" });
  });

  it("sends null to ungroup on update", () => {
    expect(tableUpdatePayload("t1", tableValues)).toEqual({
      id: "t1",
      label: "تراس ۳",
      capacity: 4,
      isActive: true,
      floorSectionId: null,
    });
  });

  it("reads a row back into the form, mapping a missing section to empty", () => {
    expect(tableToFormValues(tableRow)).toEqual({
      label: "تراس ۳",
      capacity: 4,
      floorSectionId: "",
      isActive: true,
    });
    expect(
      tableToFormValues({ ...tableRow, floorSectionId: "s1" }).floorSectionId
    ).toBe("s1");
  });
});

describe("floor-section payloads", () => {
  it("keeps a zero sort order", () => {
    expect(floorSectionCreatePayload({ name: " تراس ", sortOrder: 0 })).toEqual({
      name: "تراس",
      sortOrder: 0,
    });
  });

  it("adds the id on update", () => {
    expect(
      floorSectionUpdatePayload("s1", { name: "تراس", sortOrder: 3 })
    ).toEqual({ id: "s1", name: "تراس", sortOrder: 3 });
  });

  it("reads a row back into the form", () => {
    expect(floorSectionToFormValues(sectionRow)).toEqual({
      name: "سالن اصلی",
      sortOrder: 2,
    });
  });
});

describe("reservation payloads", () => {
  it("combines the Jalali day and the clock into one instant", () => {
    const body = reservationCreatePayload(reservationValues);
    expect(body.startsAt).toBe(new Date(2026, 11, 1, 18, 30).toISOString());
    expect(body.endsAt).toBe(new Date(2026, 11, 1, 20, 0).toISOString());
    expect(body.customerName).toBe("سارا");
  });

  it("omits empty optional strings on create", () => {
    const create = reservationCreatePayload(reservationValues);
    expect(create).not.toHaveProperty("customerPhone");
    expect(create).not.toHaveProperty("notes");
  });

  it("reads a row into the form; an untouched form diffs to only the id", () => {
    const values = reservationToFormValues(reservationRow);
    expect(values.status).toBe("pending");
    expect(values.startsAtTime).toBe("18:30");

    const body = reservationUpdatePayload(reservationRow, values);
    expect(body).toEqual({ id: "r1" });
    expect(hasReservationChanges(body)).toBe(false);
  });

  it("sends a changed note alone, so the window is never re-checked", () => {
    const values = {
      ...reservationToFormValues(reservationRow),
      notes: "  کنار در  ",
    };
    const body = reservationUpdatePayload(reservationRow, values);

    expect(body).toEqual({ id: "r1", notes: "کنار در" });
    expect(body).not.toHaveProperty("startsAt");
    expect(body).not.toHaveProperty("endsAt");
    expect(body).not.toHaveProperty("status");
    expect(hasReservationChanges(body)).toBe(true);
  });

  it("sends minute-precision instants only when a date/time control changed", () => {
    const values = {
      ...reservationToFormValues(reservationRow),
      startsAtTime: "19:00",
    };
    const body = reservationUpdatePayload(reservationRow, values);

    expect(body.startsAt).toBe(new Date(2026, 11, 1, 19, 0).toISOString());
    expect(body).not.toHaveProperty("endsAt");
  });

  it("clears the phone and the note by sending the empty string", () => {
    const body = reservationUpdatePayload(reservationRow, {
      ...reservationToFormValues(reservationRow),
      customerPhone: "",
      notes: "",
    });

    expect(body.customerPhone).toBe("");
    expect(body.notes).toBe("");
  });

  it("sends a status only when it moved", () => {
    const same = reservationToFormValues(reservationRow);
    expect(reservationUpdatePayload(reservationRow, same)).not.toHaveProperty(
      "status"
    );

    const moved = { ...same, status: "confirmed" as const };
    expect(
      reservationUpdatePayload(reservationRow, moved).status
    ).toBe("confirmed");
  });
});

describe("waitlist payloads", () => {
  it("trims and omits empty optionals", () => {
    expect(
      waitlistCreatePayload({
        customerName: " رضا ",
        customerPhone: "",
        partySize: 2,
        notes: "",
      })
    ).toEqual({ customerName: "رضا", partySize: 2 });
  });

  it("moves an entry with just its id and the next status", () => {
    expect(waitlistUpdatePayload("w1", "seated")).toEqual({
      id: "w1",
      status: "seated",
    });
  });
});
