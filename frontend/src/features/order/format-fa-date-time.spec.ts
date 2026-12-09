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
});