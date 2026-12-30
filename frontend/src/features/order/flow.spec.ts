import { describe, it, expect } from "vitest";
import {
  completionSteps,
  ownerAdvanceLabel,
  ownerCanCancel,
  ownerFlowSteps,
} from "./flow";

/**
 * Simplified owner flow pins. Every step list must stay a server-valid chain
 * (each step is a legal single transition from the previous one) because the
 * modal dispatches one request per entry; labels are the primary button copy
 * and cancel must stay available on every non-terminal status.
 */

describe("ownerFlowSteps", () => {
  it.each([
    ["pending", ["confirmed", "preparing"]],
    ["confirmed", ["preparing"]],
    ["preparing", ["ready"]],
    ["ready", ["served", "completed"]],
    ["served", ["completed"]],
    ["completed", []],
    ["cancelled", []],
  ] as const)("returns the chain for %s", (status, steps) => {
    expect(ownerFlowSteps(status)).toEqual(steps);
  });

  it("returns an empty list for unknown statuses", () => {
    expect(ownerFlowSteps("shipped")).toEqual([]);
    expect(ownerFlowSteps("")).toEqual([]);
    expect(ownerFlowSteps("toString")).toEqual([]);
    expect(ownerFlowSteps("constructor")).toEqual([]);
  });

  it("returns a fresh copy so callers cannot corrupt the table", () => {
    const steps = ownerFlowSteps("pending");
    steps.push("completed");
    expect(ownerFlowSteps("pending")).toEqual(["confirmed", "preparing"]);
  });
});

describe("completionSteps", () => {
  it.each([
    ["pending", ["confirmed", "preparing", "ready", "served", "completed"]],
    ["confirmed", ["preparing", "ready", "served", "completed"]],
    ["preparing", ["ready", "served", "completed"]],
    ["ready", ["served", "completed"]],
    ["served", ["completed"]],
    ["completed", []],
    ["cancelled", []],
  ] as const)("returns the full chain for %s", (status, steps) => {
    expect(completionSteps(status)).toEqual(steps);
  });

  it("returns an empty list for unknown statuses", () => {
    expect(completionSteps("shipped")).toEqual([]);
    expect(completionSteps("")).toEqual([]);
    expect(completionSteps("toString")).toEqual([]);
    expect(completionSteps("constructor")).toEqual([]);
  });

  it("returns a fresh copy so callers cannot corrupt the table", () => {
    const steps = completionSteps("pending");
    steps.push("completed");
    steps.splice(0, 1);
    expect(completionSteps("pending")).toEqual([
      "confirmed",
      "preparing",
      "ready",
      "served",
      "completed",
    ]);
  });
});

describe("ownerAdvanceLabel", () => {
  it.each([
    ["pending", "تایید و شروع آماده‌سازی"],
    ["confirmed", "شروع آماده‌سازی"],
    ["preparing", "اعلام آمادگی"],
    ["ready", "تحویل و تکمیل"],
    ["served", "تکمیل سفارش"],
    ["completed", null],
    ["cancelled", null],
  ] as const)("labels %s as %s", (status, label) => {
    expect(ownerAdvanceLabel(status)).toBe(label);
  });

  it("returns null for unknown statuses", () => {
    expect(ownerAdvanceLabel("shipped")).toBeNull();
    expect(ownerAdvanceLabel("")).toBeNull();
    expect(ownerAdvanceLabel("toString")).toBeNull();
  });
});

describe("ownerCanCancel", () => {
  it.each([
    ["pending", true],
    ["confirmed", true],
    ["preparing", true],
    ["ready", true],
    ["served", true],
    ["completed", false],
    ["cancelled", false],
  ] as const)("cancel for %s is %s", (status, canCancel) => {
    expect(ownerCanCancel(status)).toBe(canCancel);
  });

  it("is true for an unknown status (server re-validates)", () => {
    expect(ownerCanCancel("shipped")).toBe(true);
  });
});
