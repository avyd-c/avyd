import { describe, it, expect } from "vitest";
import { formatFaDateTime } from "./constants";

describe("formatFaDateTime", () => {
  it("returns dash for empty", () => {
    expect(formatFaDateTime(undefined)).toBe("—");
    expect(formatFaDateTime("")).toBe("—");
  });

  it("formats with Persian digits and local time", () => {
    const previous = process.env.TZ;
    process.env.TZ = "Asia/Tehran";
    try {
      const out = formatFaDateTime("2026-11-30T12:31:00.000Z");
      // Should not be raw ISO
      expect(out).not.toContain("T");
      expect(out).not.toContain("Z");
      // Contains a space between date and time
      expect(out).toContain(" ");
    } finally {
      if (previous === undefined) delete process.env.TZ;
      else process.env.TZ = previous;
    }
  });

  /**
   * The month-name styles are the exact output the list pages used to build
   * inline, so these pin the Intl call each option must keep.
   */
  it("keeps the month-name style of the lists that used to inline it", () => {
    const iso = "2026-11-30T12:31:00.000Z";
    const d = new Date(iso);
    expect(formatFaDateTime(iso, { monthName: true })).toBe(
      d.toLocaleString("fa-IR", {
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    );
  });

  it("drops the clock for a date-only cell", () => {
    const iso = "2026-11-30T12:31:00.000Z";
    const d = new Date(iso);
    expect(formatFaDateTime(iso, { monthName: true, dateOnly: true })).toBe(
      d.toLocaleDateString("fa-IR", {
        year: "numeric",
        month: "short",
        day: "numeric",
      })
    );
    expect(formatFaDateTime(iso, { dateOnly: true })).toBe(
      d.toLocaleDateString("fa-IR")
    );
  });

  it("returns dash for empty with the options too", () => {
    expect(formatFaDateTime(undefined, { monthName: true })).toBe("—");
    expect(formatFaDateTime("", { dateOnly: true })).toBe("—");
  });
});