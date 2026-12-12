import { describe, expect, it } from "vitest";
import {
  PENDING_CONFIRM_TEXT,
  confirmLabel,
  confirmToneClasses,
} from "./confirm-dialog";

describe("confirmLabel", () => {
  it("keeps the caller's label when idle", () => {
    expect(confirmLabel("بله، حذف کن", false)).toBe("بله، حذف کن");
  });

  it("switches to the Persian pending label while the action runs", () => {
    expect(confirmLabel("بله، حذف کن", true)).toBe(PENDING_CONFIRM_TEXT);
    expect(PENDING_CONFIRM_TEXT).toBe("در حال انجام...");
  });
});

describe("confirmToneClasses", () => {
  it("paints destructive confirmations red", () => {
    expect(confirmToneClasses("destructive")).toContain("bg-red-600");
  });

  it("keeps non-destructive confirmations on the brand tone", () => {
    const classes = confirmToneClasses("default");

    expect(classes).toContain("bg-ember-500");
    expect(classes).not.toContain("bg-red-600");
  });
});
