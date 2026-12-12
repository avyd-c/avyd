import { describe, expect, it } from "vitest";
import {
  NO_ACTIVE_OPTION,
  activeIndexReducer,
  toggleSelectedValue,
} from "./multi-select";

describe("activeIndexReducer", () => {
  it("starts at the first option when opening an empty list", () => {
    expect(
      activeIndexReducer(NO_ACTIVE_OPTION, { type: "open", count: 3 }),
    ).toBe(0);
  });

  it("prefers an explicit start (the first selected option)", () => {
    expect(
      activeIndexReducer(NO_ACTIVE_OPTION, { type: "open", count: 3, start: 2 }),
    ).toBe(2);
    expect(
      activeIndexReducer(0, { type: "open", count: 3, start: 1 }),
    ).toBe(1);
  });

  it("ignores an out-of-range start and keeps a valid highlight", () => {
    expect(activeIndexReducer(1, { type: "open", count: 3, start: 9 })).toBe(1);
    expect(activeIndexReducer(9, { type: "open", count: 3, start: -1 })).toBe(0);
  });

  it("has nothing to highlight in an empty list", () => {
    expect(
      activeIndexReducer(2, { type: "open", count: 0 }),
    ).toBe(NO_ACTIVE_OPTION);
    expect(activeIndexReducer(0, { type: "next", count: 0 })).toBe(
      NO_ACTIVE_OPTION,
    );
    expect(activeIndexReducer(0, { type: "previous", count: 0 })).toBe(
      NO_ACTIVE_OPTION,
    );
  });

  it("moves down and wraps from the last option to the first", () => {
    expect(activeIndexReducer(0, { type: "next", count: 3 })).toBe(1);
    expect(activeIndexReducer(2, { type: "next", count: 3 })).toBe(0);
    expect(activeIndexReducer(NO_ACTIVE_OPTION, { type: "next", count: 3 })).toBe(
      0,
    );
  });

  it("moves up and wraps from the first option to the last", () => {
    expect(activeIndexReducer(2, { type: "previous", count: 3 })).toBe(1);
    expect(activeIndexReducer(0, { type: "previous", count: 3 })).toBe(2);
    expect(
      activeIndexReducer(NO_ACTIVE_OPTION, { type: "previous", count: 3 }),
    ).toBe(2);
  });

  it("jumps to the first and last option", () => {
    expect(activeIndexReducer(1, { type: "first", count: 3 })).toBe(0);
    expect(activeIndexReducer(1, { type: "last", count: 3 })).toBe(2);
    expect(activeIndexReducer(1, { type: "first", count: 0 })).toBe(
      NO_ACTIVE_OPTION,
    );
  });

  it("sets the highlight on hover only for a real option", () => {
    expect(
      activeIndexReducer(0, { type: "set", index: 2, count: 3 }),
    ).toBe(2);
    expect(
      activeIndexReducer(0, { type: "set", index: 5, count: 3 }),
    ).toBe(0);
    expect(
      activeIndexReducer(0, { type: "set", index: -1, count: 3 }),
    ).toBe(0);
  });

  it("clears the highlight on close", () => {
    expect(activeIndexReducer(2, { type: "close" })).toBe(NO_ACTIVE_OPTION);
  });
});

describe("toggleSelectedValue", () => {
  it("appends a value that is not selected", () => {
    expect(toggleSelectedValue(["a"], "b")).toEqual(["a", "b"]);
  });

  it("removes a value that is selected", () => {
    expect(toggleSelectedValue(["a", "b"], "a")).toEqual(["b"]);
  });

  it("does not mutate the input array", () => {
    const values = ["a"];
    const next = toggleSelectedValue(values, "b");
    expect(values).toEqual(["a"]);
    expect(next).not.toBe(values);
  });
});
