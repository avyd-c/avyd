import { describe, expect, it } from "vitest";
import {
  isInternalHref,
  leaveDialogCopy,
  resolveLeaveChoice,
} from "./unsaved-guard";

describe("isInternalHref", () => {
  it("accepts an in-app path", () => {
    expect(isInternalHref("/dashboard/menus")).toBe(true);
    expect(isInternalHref("/dashboard/menus?page=2")).toBe(true);
  });

  it("rejects external, protocol-relative and non-path links", () => {
    expect(isInternalHref("https://example.com")).toBe(false);
    expect(isInternalHref("//example.com/path")).toBe(false);
    expect(isInternalHref("mailto:owner@example.com")).toBe(false);
    expect(isInternalHref("#categories")).toBe(false);
    expect(isInternalHref("")).toBe(false);
    expect(isInternalHref(null)).toBe(false);
    expect(isInternalHref(undefined)).toBe(false);
  });

  it("ignores a link to the page already open", () => {
    expect(isInternalHref("/dashboard/menus/1", "/dashboard/menus/1")).toBe(
      false
    );
    expect(isInternalHref("/dashboard/menus", "/dashboard/menus/1")).toBe(true);
  });
});

describe("resolveLeaveChoice", () => {
  it("stays on stay, whatever was pending", () => {
    expect(resolveLeaveChoice(null, "stay")).toEqual({ kind: "stay" });
    expect(
      resolveLeaveChoice({ kind: "navigate", href: "/dashboard/menus" }, "stay")
    ).toEqual({ kind: "stay" });
    expect(resolveLeaveChoice({ kind: "discard" }, "stay")).toEqual({
      kind: "stay",
    });
  });

  it("navigates to the pending destination on discard", () => {
    expect(
      resolveLeaveChoice(
        { kind: "navigate", href: "/dashboard/menus" },
        "discard"
      )
    ).toEqual({ kind: "navigate", href: "/dashboard/menus" });
  });

  it("discards in place for the cancel intent", () => {
    expect(resolveLeaveChoice({ kind: "discard" }, "discard")).toEqual({
      kind: "discard",
    });
  });

  it("never leaves without a pending intent", () => {
    expect(resolveLeaveChoice(null, "discard")).toEqual({ kind: "stay" });
  });
});

describe("leaveDialogCopy", () => {
  it("offers leaving without saving for a navigation", () => {
    const copy = leaveDialogCopy({ kind: "navigate", href: "/dashboard/menus" });
    expect(copy.confirmText).toBe("خروج بدون ذخیره");
    expect(copy.cancelText).toBe("ماندن");
    expect(copy.description).toContain("خارج");
  });

  it("names the discard when that is what is pending", () => {
    const copy = leaveDialogCopy({ kind: "discard" });
    expect(copy.confirmText).toBe("دور انداختن تغییرات");
    expect(copy.cancelText).toBe("ماندن");
  });

  it("reads as a navigation when nothing is pending", () => {
    expect(leaveDialogCopy(null)).toEqual(
      leaveDialogCopy({ kind: "navigate", href: "/dashboard/menus" })
    );
  });
});
