import { describe, expect, it } from "vitest";
import {
  buildFloorSectionListQuery,
  buildReservationListQuery,
  buildTableListQuery,
  buildWaitlistListQuery,
} from "./query";

describe("buildTableListQuery", () => {
  it("is empty when nothing is filtered", () => {
    expect(buildTableListQuery()).toEqual({});
    expect(buildTableListQuery({})).toEqual({});
  });

  it("keeps paging and a false boolean, drops empty strings", () => {
    expect(
      buildTableListQuery({
        page: 2,
        limit: 100,
        isActive: false,
        floorSectionId: "",
        search: "   ",
      })
    ).toEqual({ page: 2, limit: 100, isActive: false });
  });

  it("trims the search and keeps a picked section", () => {
    expect(
      buildTableListQuery({
        floorSectionId: "s1",
        search: "  تراس ",
        isActive: true,
      })
    ).toEqual({ floorSectionId: "s1", search: "تراس", isActive: true });
  });
});

describe("the other list queries", () => {
  it("builds the floor-section query", () => {
    expect(buildFloorSectionListQuery({ page: 1, search: "سالن" })).toEqual({
      page: 1,
      search: "سالن",
    });
  });

  it("builds the reservation query with its two filters", () => {
    expect(
      buildReservationListQuery({
        page: 1,
        limit: 100,
        status: "confirmed",
        tableId: "t1",
      })
    ).toEqual({ page: 1, limit: 100, status: "confirmed", tableId: "t1" });
    expect(buildReservationListQuery({ status: "", tableId: "" })).toEqual({});
  });

  it("builds the waitlist query", () => {
    expect(buildWaitlistListQuery({ page: 3, status: "waiting" })).toEqual({
      page: 3,
      status: "waiting",
    });
  });
});
