import { describe, expect, it } from "vitest";
import { isTopModal, pushModal, removeModal } from "./modal-stack";

/**
 * Stacked-modal ordering (issue #109).
 * Locks:
 *  - the last registered modal is the only topmost one,
 *  - Escape/backdrop pops exactly one dialog: a second Escape closes the one
 *    underneath,
 *  - registration is idempotent (StrictMode double-mounts effects),
 *  - the helpers never mutate the array they are given.
 */

describe("pushModal", () => {
  it("appends so the newest modal is on top", () => {
    const stack = pushModal(pushModal([], "details"), "confirm");

    expect(stack).toEqual(["details", "confirm"]);
    expect(isTopModal(stack, "confirm")).toBe(true);
  });

  it("is idempotent for an id already registered", () => {
    const once = pushModal([], "details");
    const twice = pushModal(once, "details");

    expect(twice).toEqual(["details"]);
    expect(twice).not.toBe(once);
  });

  it("does not mutate the input stack", () => {
    const base = ["details"];
    pushModal(base, "confirm");

    expect(base).toEqual(["details"]);
  });
});

describe("removeModal", () => {
  it("reveals the entry underneath", () => {
    const stack = removeModal(["details", "confirm"], "confirm");

    expect(stack).toEqual(["details"]);
    expect(isTopModal(stack, "details")).toBe(true);
  });

  it("keeps the order of the remaining entries", () => {
    expect(removeModal(["a", "b", "c"], "b")).toEqual(["a", "c"]);
  });

  it("ignores an unknown id", () => {
    expect(removeModal(["a"], "missing")).toEqual(["a"]);
    expect(removeModal([], "missing")).toEqual([]);
  });

  it("does not mutate the input stack", () => {
    const base = ["details", "confirm"];
    removeModal(base, "confirm");

    expect(base).toEqual(["details", "confirm"]);
  });
});

describe("isTopModal", () => {
  it("is true only for the last entry", () => {
    const stack = ["details", "confirm"];

    expect(isTopModal(stack, "confirm")).toBe(true);
    expect(isTopModal(stack, "details")).toBe(false);
  });

  it("is false on an empty stack", () => {
    expect(isTopModal([], "details")).toBe(false);
  });

  it("pops one dialog per close: a second Escape closes the next one", () => {
    let stack = pushModal(pushModal([], "details"), "confirm");

    stack = removeModal(stack, "confirm");
    expect(isTopModal(stack, "details")).toBe(true);

    stack = removeModal(stack, "details");
    expect(isTopModal(stack, "details")).toBe(false);
    expect(stack).toEqual([]);
  });
});
