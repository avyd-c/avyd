import { describe, expect, it } from "vitest";
import {
  combineDateTime,
  dayOf,
  filterByDayRange,
  splitDateTime,
  timeOf,
} from "./datetime";

/** A local instant, so the spec is timezone-independent. */
const at = (y: number, m: number, d: number, h = 12, min = 0) =>
  new Date(y, m - 1, d, h, min).toISOString();

describe("dayOf / timeOf", () => {
  it("reads the local calendar day and clock of an instant", () => {
    const value = at(2026, 7, 24, 14, 30);
    expect(timeOf(value)).toBe("14:30");

    const day = new Date(dayOf(value));
    expect([
      day.getFullYear(),
      day.getMonth() + 1,
      day.getDate(),
      day.getHours(),
    ]).toEqual([2026, 7, 24, 12]);
  });

  it("returns empty strings for unreadable values", () => {
    expect(dayOf("")).toBe("");
    expect(dayOf("not-a-date")).toBe("");
    expect(timeOf("")).toBe("");
  });
});

describe("splitDateTime / combineDateTime", () => {
  it("round-trips an instant through the two controls", () => {
    const value = at(2026, 7, 24, 14, 30);
    const parts = splitDateTime(value);
    expect(parts.time).toBe("14:30");
    expect(combineDateTime(parts.date, parts.time)).toBe(value);
  });

  it("keeps the picked day when only its noon ISO is known", () => {
    const day = at(2026, 12, 1);
    const date = new Date(combineDateTime(day, "08:05"));
    expect([
      date.getFullYear(),
      date.getMonth() + 1,
      date.getDate(),
      date.getHours(),
      date.getMinutes(),
    ]).toEqual([2026, 12, 1, 8, 5]);
  });

  it("rejects an invalid time or date instead of storing an epoch", () => {
    const day = at(2026, 7, 24);
    expect(combineDateTime(day, "")).toBe("");
    expect(combineDateTime(day, "25:00")).toBe("");
    expect(combineDateTime(day, "9:30")).toBe("");
    expect(combineDateTime("bad", "09:30")).toBe("");
  });
});

describe("filterByDayRange", () => {
  const rows = [
    { id: "before", when: at(2026, 7, 23, 23, 59) },
    { id: "first", when: at(2026, 7, 24, 0, 1) },
    { id: "last", when: at(2026, 7, 25, 23, 59) },
    { id: "after", when: at(2026, 7, 26, 0, 1) },
  ];
  const get = (row: { when: string }) => row.when;

  it("keeps both bounds inclusive and drops the surrounding days", () => {
    expect(
      filterByDayRange(rows, at(2026, 7, 24), at(2026, 7, 25), get).map(
        (row) => row.id
      )
    ).toEqual(["first", "last"]);
  });

  it("is open-ended when one bound is empty", () => {
    expect(
      filterByDayRange(rows, at(2026, 7, 25), "", get).map((row) => row.id)
    ).toEqual(["last", "after"]);
    expect(
      filterByDayRange(rows, "", at(2026, 7, 23), get).map((row) => row.id)
    ).toEqual(["before"]);
  });

  it("returns the list untouched when no bound is set", () => {
    expect(filterByDayRange(rows, "", "", get)).toBe(rows);
  });

  it("drops rows with an unreadable date", () => {
    expect(
      filterByDayRange([{ when: "nope" }], at(2026, 7, 24), "", get)
    ).toEqual([]);
  });
});
