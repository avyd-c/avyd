import { describe, expect, it } from "vitest";
import { trapTabIndex } from "./focus-trap";

describe("trapTabIndex", () => {
  it("does nothing when the container has no focusable element", () => {
    expect(
      trapTabIndex({ count: 0, activeIndex: -1, shiftKey: false }),
    ).toBeNull();
    expect(trapTabIndex({ count: 0, activeIndex: 0, shiftKey: true })).toBeNull();
  });

  it("pulls focus outside the container back to the matching edge", () => {
    expect(trapTabIndex({ count: 3, activeIndex: -1, shiftKey: false })).toBe(0);
    expect(trapTabIndex({ count: 3, activeIndex: -1, shiftKey: true })).toBe(2);
  });

  it("wraps forward from the last element to the first", () => {
    expect(trapTabIndex({ count: 3, activeIndex: 2, shiftKey: false })).toBe(0);
  });

  it("wraps backward from the first element to the last", () => {
    expect(trapTabIndex({ count: 3, activeIndex: 0, shiftKey: true })).toBe(2);
  });

  it("lets the browser move in the middle of the container", () => {
    expect(
      trapTabIndex({ count: 3, activeIndex: 1, shiftKey: false }),
    ).toBeNull();
    expect(trapTabIndex({ count: 3, activeIndex: 1, shiftKey: true })).toBeNull();
  });

  it("keeps a single-element container on that element", () => {
    expect(trapTabIndex({ count: 1, activeIndex: 0, shiftKey: false })).toBe(0);
    expect(trapTabIndex({ count: 1, activeIndex: 0, shiftKey: true })).toBe(0);
  });

  it("pulls focus from outside into a single-element container", () => {
    expect(trapTabIndex({ count: 1, activeIndex: -1, shiftKey: false })).toBe(0);
    expect(trapTabIndex({ count: 1, activeIndex: -1, shiftKey: true })).toBe(0);
  });

  it("treats any negative index as focus outside", () => {
    expect(trapTabIndex({ count: 3, activeIndex: -2, shiftKey: false })).toBe(0);
    expect(trapTabIndex({ count: 3, activeIndex: -2, shiftKey: true })).toBe(2);
  });

  it("treats an out-of-range index like focus outside", () => {
    expect(trapTabIndex({ count: 2, activeIndex: 5, shiftKey: false })).toBe(0);
    expect(trapTabIndex({ count: 2, activeIndex: 5, shiftKey: true })).toBe(1);
  });

  it("lets the browser move when focus is in the middle in either direction", () => {
    expect(trapTabIndex({ count: 4, activeIndex: 2, shiftKey: false })).toBeNull();
    expect(trapTabIndex({ count: 4, activeIndex: 2, shiftKey: true })).toBeNull();
  });
});
