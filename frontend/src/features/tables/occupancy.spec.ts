import { describe, expect, it } from "vitest";
import {
  groupTablesByFloorSection,
  occupancyDetail,
  occupancyOf,
  OCCUPANCY_LABEL,
  OCCUPANCY_TONE,
  UNGROUPED_SECTION_ID,
} from "./occupancy";
import type { FloorSectionType, TableType } from "./types";

function table(over: Partial<TableType> & { _id: string }): TableType {
  return {
    id: over._id,
    label: over._id,
    capacity: 4,
    isActive: true,
    floorSectionId: null,
    occupied: false,
    activeOrderCount: 0,
    reserved: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...over,
  };
}

function section(id: string, name: string, sortOrder = 0): FloorSectionType {
  return {
    _id: id,
    id,
    name,
    sortOrder,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

describe("occupancyOf", () => {
  it("classifies free, reserved and occupied", () => {
    expect(occupancyOf(table({ _id: "a" }))).toBe("free");
    expect(occupancyOf(table({ _id: "b", reserved: true }))).toBe("reserved");
    expect(occupancyOf(table({ _id: "c", occupied: true }))).toBe("occupied");
  });

  it("lets an open order win over a booking", () => {
    expect(
      occupancyOf(
        table({ _id: "d", occupied: true, reserved: true, activeOrderCount: 2 })
      )
    ).toBe("occupied");
  });

  it("labels every state as text, with a distinct tone", () => {
    expect(Object.values(OCCUPANCY_LABEL).every((label) => label.length > 0)).toBe(
      true
    );
    expect(new Set(Object.values(OCCUPANCY_LABEL)).size).toBe(3);
    expect(new Set(Object.values(OCCUPANCY_TONE)).size).toBe(3);
  });

  it("describes the state without relying on colour", () => {
    expect(occupancyDetail(table({ _id: "e", occupied: true, activeOrderCount: 3 }))).toContain(
      "سفارش فعال"
    );
    expect(occupancyDetail(table({ _id: "f", reserved: true }))).toContain("رزرو");
    expect(occupancyDetail(table({ _id: "g" }))).toContain("بدون سفارش");
    expect(occupancyDetail(table({ _id: "h", isActive: false }))).toContain(
      "غیرفعال"
    );
  });
});

describe("groupTablesByFloorSection", () => {
  it("keeps every section (even empty) in sortOrder order", () => {
    const groups = groupTablesByFloorSection(
      [table({ _id: "t1", floorSectionId: "s2" })],
      [section("s2", "تراس", 2), section("s1", "سالن اصلی", 1)]
    );

    expect(groups.map((group) => group.id)).toEqual(["s1", "s2"]);
    expect(groups[0].tables).toEqual([]);
    expect(groups[1].tables.map((row) => row._id)).toEqual(["t1"]);
  });

  it("puts ungrouped and stale tables in a trailing bucket", () => {
    const groups = groupTablesByFloorSection(
      [
        table({ _id: "loose" }),
        table({ _id: "stale", floorSectionId: "gone" }),
        table({ _id: "grouped", floorSectionId: "s1" }),
      ],
      [section("s1", "سالن اصلی")]
    );

    expect(groups.map((group) => group.id)).toEqual([
      "s1",
      UNGROUPED_SECTION_ID,
    ]);
    expect(groups[1].tables.map((row) => row._id)).toEqual(["loose", "stale"]);
  });

  it("sorts table labels numerically inside a section", () => {
    const groups = groupTablesByFloorSection(
      [
        table({ _id: "a", label: "میز ۱۰" }),
        table({ _id: "b", label: "میز ۲" }),
      ],
      []
    );

    expect(groups[0].tables.map((row) => row.label)).toEqual([
      "میز ۲",
      "میز ۱۰",
    ]);
  });
});
