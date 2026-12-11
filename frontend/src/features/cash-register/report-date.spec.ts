import { describe, it, expect } from "vitest";
import { toDateInput, toPickerValue } from "./report-date";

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

describe("toPickerValue", () => {
  it("returns empty string for an empty day", () => {
    expect(toPickerValue("")).toBe("");
  });

  it("returns empty string for an unparseable day", () => {
    expect(toPickerValue("not-a-date")).toBe("");
  });

  it("maps the day to local noon so the picker keeps it in Asia/Tehran", () => {
    const previous = process.env.TZ;
    process.env.TZ = "Asia/Tehran";
    try {
      const iso = toPickerValue("2026-09-30");
      expect(toDateInput(iso)).toBe("2026-09-30");
      expect(new Date(iso).getHours()).toBe(12);
    } finally {
      if (previous === undefined) delete process.env.TZ;
      else process.env.TZ = previous;
    }
  });

  it("keeps the day west of UTC, where UTC midnight is the previous day", () => {
    const previous = process.env.TZ;
    process.env.TZ = "America/New_York";
    try {
      // A bare "2026-09-30T00:00:00Z" would read back as 2026-09-29 here.
      expect(toDateInput(toPickerValue("2026-09-30"))).toBe("2026-09-30");
    } finally {
      if (previous === undefined) delete process.env.TZ;
      else process.env.TZ = previous;
    }
  });
});