import { describe, expect, it } from "vitest";
import {
  floorSectionFormSchema,
  reservationFormSchema,
  tableFormSchema,
  waitlistFormSchema,
} from "./schemas";

const noon = new Date(2026, 11, 1, 12).toISOString();

/** A valid reservation input; `over` replaces one field per case. */
const reservation = (over: Record<string, unknown> = {}) => ({
  tableId: "table-1",
  customerName: "سارا",
  customerPhone: "",
  startsAtDate: noon,
  startsAtTime: "18:00",
  endsAtDate: noon,
  endsAtTime: "20:00",
  partySize: 2,
  notes: "",
  ...over,
});

describe("reservationFormSchema", () => {
  it("accepts a valid window and fills the optional defaults", () => {
    const result = reservationFormSchema.safeParse(reservation());
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.partySize).toBe(2);
      expect(result.data.customerPhone).toBe("");
      expect(result.data.notes).toBe("");
    }
  });

  it("rejects an inverted or empty window through superRefine", () => {
    for (const endsAtTime of ["17:00", "18:00"]) {
      const result = reservationFormSchema.safeParse(
        reservation({ endsAtTime })
      );
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(
          result.error.issues.map((issue) => issue.path.join("."))
        ).toContain("endsAtTime");
        expect(result.error.issues.map((issue) => issue.message)).toContain(
          "زمان پایان باید بعد از زمان شروع باشد"
        );
      }
    }
  });

  it("reports every empty required field", () => {
    const result = reservationFormSchema.safeParse(
      reservation({
        tableId: "",
        customerName: "   ",
        startsAtDate: "",
        startsAtTime: "",
        endsAtDate: "",
        endsAtTime: "",
      })
    );
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.map((issue) => issue.path.join("."))).toEqual(
        expect.arrayContaining([
          "tableId",
          "customerName",
          "startsAtDate",
          "startsAtTime",
          "endsAtDate",
          "endsAtTime",
        ])
      );
    }
  });

  it("enforces the 80 / 20 / 500 / 1_000_000 bounds", () => {
    expect(
      reservationFormSchema.safeParse(reservation({ customerName: "ا".repeat(80) }))
        .success
    ).toBe(true);
    expect(
      reservationFormSchema.safeParse(reservation({ customerName: "ا".repeat(81) }))
        .success
    ).toBe(false);

    expect(
      reservationFormSchema.safeParse(reservation({ customerPhone: "0".repeat(20) }))
        .success
    ).toBe(true);
    expect(
      reservationFormSchema.safeParse(reservation({ customerPhone: "0".repeat(21) }))
        .success
    ).toBe(false);

    expect(
      reservationFormSchema.safeParse(reservation({ notes: "ن".repeat(500) })).success
    ).toBe(true);
    expect(
      reservationFormSchema.safeParse(reservation({ notes: "ن".repeat(501) })).success
    ).toBe(false);

    expect(
      reservationFormSchema.safeParse(reservation({ partySize: 1_000_000 })).success
    ).toBe(true);
    expect(
      reservationFormSchema.safeParse(reservation({ partySize: 1_000_001 })).success
    ).toBe(false);
  });

  it("coerces the party size typed into a form control", () => {
    const result = reservationFormSchema.safeParse(
      reservation({ partySize: "4" })
    );
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.partySize).toBe(4);
  });
});

describe("tableFormSchema", () => {
  it("requires a label", () => {
    const result = tableFormSchema.safeParse({ label: "", capacity: 2 });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((issue) => issue.path[0] === "label")).toBe(
        true
      );
    }
  });

  it("enforces the 40-char label bound", () => {
    expect(tableFormSchema.safeParse({ label: "م".repeat(40), capacity: 2 }).success).toBe(
      true
    );
    expect(tableFormSchema.safeParse({ label: "م".repeat(41), capacity: 2 }).success).toBe(
      false
    );
  });

  it("coerces capacity and defaults the section and active flag", () => {
    const result = tableFormSchema.safeParse({ label: "۱۲", capacity: "6" });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual({
        label: "۱۲",
        capacity: 6,
        floorSectionId: "",
        isActive: true,
      });
    }
  });

  it("bounds capacity to 1..1_000_000 and rejects fractions", () => {
    expect(tableFormSchema.safeParse({ label: "۱", capacity: 1 }).success).toBe(true);
    expect(
      tableFormSchema.safeParse({ label: "۱", capacity: 1_000_000 }).success
    ).toBe(true);
    expect(tableFormSchema.safeParse({ label: "۱", capacity: 0 }).success).toBe(false);
    expect(
      tableFormSchema.safeParse({ label: "۱", capacity: 1_000_001 }).success
    ).toBe(false);
    expect(tableFormSchema.safeParse({ label: "۱", capacity: 1.5 }).success).toBe(
      false
    );
  });
});

describe("floorSectionFormSchema", () => {
  it("requires a name and bounds it to 80", () => {
    expect(floorSectionFormSchema.safeParse({ name: "  " }).success).toBe(false);
    expect(
      floorSectionFormSchema.safeParse({ name: "س".repeat(80) }).success
    ).toBe(true);
    expect(
      floorSectionFormSchema.safeParse({ name: "س".repeat(81) }).success
    ).toBe(false);
  });

  it("coerces the sort order from a form string and defaults it to zero", () => {
    expect(
      floorSectionFormSchema.parse({ name: "تراس", sortOrder: "2" }).sortOrder
    ).toBe(2);
    expect(floorSectionFormSchema.parse({ name: "تراس" }).sortOrder).toBe(0);
  });
});

describe("waitlistFormSchema", () => {
  it("requires a name and coerces the party size", () => {
    expect(
      waitlistFormSchema.safeParse({ customerName: "", partySize: 2 }).success
    ).toBe(false);

    const result = waitlistFormSchema.safeParse({
      customerName: "رضا",
      partySize: "3",
    });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.partySize).toBe(3);
  });

  it("bounds the phone and the notes", () => {
    expect(
      waitlistFormSchema.safeParse({
        customerName: "رضا",
        customerPhone: "0".repeat(20),
        partySize: 1,
      }).success
    ).toBe(true);
    expect(
      waitlistFormSchema.safeParse({
        customerName: "رضا",
        customerPhone: "0".repeat(21),
        partySize: 1,
      }).success
    ).toBe(false);

    expect(
      waitlistFormSchema.safeParse({
        customerName: "رضا",
        notes: "ن".repeat(500),
        partySize: 1,
      }).success
    ).toBe(true);
    expect(
      waitlistFormSchema.safeParse({
        customerName: "رضا",
        notes: "ن".repeat(501),
        partySize: 1,
      }).success
    ).toBe(false);
  });
});
