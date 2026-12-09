import { describe, it, expect } from "vitest";
import { toDateInput } from "./report-date";

describe("toDateInput", () => {
  it("returns empty string for null", () => {
    expect(toDateInput(null)).toBe("");
  });

  it("returns empty string for an unparseable value", () => {
    expect(toDateInput("not-a-date")).toBe("");
  });

  it("reads the local calendar day in Asia/Tehran", () => {
    const previous = process.env.TZ;
    process.env.TZ = "Asia/Tehran";
    try {
      expect(toDateInput("2026-09-29T20:30:00.000Z")).toBe("2026-09-30");
    } finally {
      if (previous === undefined) delete process.env.TZ;
      else process.env.TZ = previous;
    }
  });
});