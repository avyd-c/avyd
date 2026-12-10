import { describe, expect, it } from "vitest";
import { reportOverviewSections } from "./sections";

describe("reportOverviewSections", () => {
  it("always requests shifts, even with no plan features enabled", () => {
    // An employee token gets the SAME include list: the backend narrows the
    // section to the caller. Dropping `shifts` here would hide their own
    // shifts rather than protect colleague payroll data.
    expect(
      reportOverviewSections({
        ordersAllowed: false,
        inventoryAllowed: false,
      })
    ).toEqual(["shifts", "ratingsSummary"]);
  });

  it("adds the paid sections only when their features are allowed", () => {
    expect(
      reportOverviewSections({
        ordersAllowed: true,
        inventoryAllowed: true,
      })
    ).toEqual(["shifts", "ratingsSummary", "breakdowns", "inventory"]);
    expect(
      reportOverviewSections({
        ordersAllowed: false,
        inventoryAllowed: true,
      })
    ).toEqual(["shifts", "ratingsSummary", "inventory"]);
  });

  it("keeps shifts first for every role/plan combination", () => {
    for (const ordersAllowed of [false, true]) {
      for (const inventoryAllowed of [false, true]) {
        const sections = reportOverviewSections({
          ordersAllowed,
          inventoryAllowed,
        });
        expect(sections[0]).toBe("shifts");
        expect(sections).toContain("ratingsSummary");
        expect(new Set(sections).size).toBe(sections.length);
      }
    }
  });
});
