import { describe, expect, it } from "vitest";
import {
  isValidWindow,
  nextReservationStatuses,
  nextWaitlistStatuses,
  overlappingReservations,
  reservationStatusLabel,
  reservationStatusTone,
  waitlistStatusLabel,
  waitlistStatusTone,
  windowsOverlap,
} from "./reservation";
import type { ReservationType } from "./types";

function reservation(
  over: Partial<ReservationType> & { _id: string }
): ReservationType {
  return {
    id: over._id,
    tableId: "table-1",
    customerName: "مهمان",
    customerPhone: "",
    startsAt: "2026-12-01T17:00:00.000Z",
    endsAt: "2026-12-01T19:00:00.000Z",
    partySize: 2,
    notes: "",
    status: "confirmed",
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    ...over,
  };
}

describe("windowsOverlap", () => {
  const window = (startsAt: string, endsAt: string) => ({ startsAt, endsAt });
  const a = window("2026-12-01T10:00:00.000Z", "2026-12-01T12:00:00.000Z");

  it("treats the window as half-open: touching edges do not overlap", () => {
    expect(
      windowsOverlap(a, window("2026-12-01T12:00:00.000Z", "2026-12-01T13:00:00.000Z"))
    ).toBe(false);
    expect(
      windowsOverlap(a, window("2026-12-01T09:00:00.000Z", "2026-12-01T10:00:00.000Z"))
    ).toBe(false);
  });

  it("detects partial, contained and identical windows", () => {
    expect(
      windowsOverlap(a, window("2026-12-01T11:00:00.000Z", "2026-12-01T13:00:00.000Z"))
    ).toBe(true);
    expect(
      windowsOverlap(a, window("2026-12-01T10:30:00.000Z", "2026-12-01T11:30:00.000Z"))
    ).toBe(true);
    expect(windowsOverlap(a, a)).toBe(true);
  });

  it("never reports an overlap for an unreadable window", () => {
    expect(windowsOverlap(a, window("bad", "2026-12-01T11:00:00.000Z"))).toBe(
      false
    );
  });
});

describe("isValidWindow", () => {
  it("requires a readable, non-empty window", () => {
    expect(
      isValidWindow("2026-12-01T10:00:00.000Z", "2026-12-01T11:00:00.000Z")
    ).toBe(true);
    expect(
      isValidWindow("2026-12-01T10:00:00.000Z", "2026-12-01T10:00:00.000Z")
    ).toBe(false);
    expect(isValidWindow("bad", "2026-12-01T11:00:00.000Z")).toBe(false);
  });
});

describe("overlappingReservations", () => {
  const target = {
    tableId: "table-1",
    startsAt: "2026-12-01T18:00:00.000Z",
    endsAt: "2026-12-01T20:00:00.000Z",
  };

  it("previews only blocking rows of the same table", () => {
    const rows = [
      reservation({ _id: "overlap" }),
      reservation({
        _id: "cancelled",
        status: "cancelled",
      }),
      reservation({ _id: "other-table", tableId: "table-2" }),
      reservation({
        _id: "later",
        startsAt: "2026-12-01T21:00:00.000Z",
        endsAt: "2026-12-01T22:00:00.000Z",
      }),
    ];

    expect(overlappingReservations(target, rows).map((row) => row._id)).toEqual([
      "overlap",
    ]);
  });

  it("excludes the reservation being edited", () => {
    const rows = [reservation({ _id: "self" })];
    expect(overlappingReservations(target, rows, "self")).toEqual([]);
  });

  it("has nothing to preview without a table", () => {
    expect(
      overlappingReservations({ ...target, tableId: "" }, [
        reservation({ _id: "overlap" }),
      ])
    ).toEqual([]);
  });
});

describe("status helpers", () => {
  it("mirrors the backend reservation transitions", () => {
    expect(nextReservationStatuses("pending")).toEqual([
      "confirmed",
      "cancelled",
      "no_show",
    ]);
    expect(nextReservationStatuses("seated")).toEqual(["cancelled"]);
    expect(nextReservationStatuses("cancelled")).toEqual([]);
  });

  it("mirrors the backend waitlist transitions", () => {
    expect(nextWaitlistStatuses("waiting")).toEqual(["seated", "cancelled"]);
    expect(nextWaitlistStatuses("seated")).toEqual([]);
  });

  it("echoes an unknown status instead of hiding it", () => {
    expect(reservationStatusLabel("confirmed")).toBe("تأییدشده");
    expect(reservationStatusLabel("legacy")).toBe("legacy");
  });

  it("maps a status to its tone, unknown words to info", () => {
    expect(reservationStatusTone("seated")).toBe("success");
    expect(reservationStatusTone("cancelled")).toBe("neutral");
    expect(reservationStatusTone("legacy")).toBe("info");
  });

  it("labels and tones every waitlist status", () => {
    expect(waitlistStatusLabel("waiting")).toBe("در انتظار");
    expect(waitlistStatusLabel("legacy")).toBe("legacy");
    expect(waitlistStatusTone("seated")).toBe("success");
    expect(waitlistStatusTone("legacy")).toBe("info");
  });
});
