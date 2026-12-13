import { describe, expect, it } from "vitest";
import {
  PREFERENCES_INVALID_JSON,
  PREFERENCES_NOT_OBJECT,
  parsePreferencesText,
  preferenceEntries,
  preferencesToText,
} from "./preferences";

describe("parsePreferencesText", () => {
  it("treats an empty box as 'no preferences' (null clears the column)", () => {
    expect(parsePreferencesText("   ")).toEqual({ ok: true, value: null });
    expect(parsePreferencesText("null")).toEqual({ ok: true, value: null });
  });

  it("reads a JSON object", () => {
    expect(parsePreferencesText('{"tags": ["وفادار"], "allergy": "بادام"}')).toEqual(
      { ok: true, value: { tags: ["وفادار"], allergy: "بادام" } },
    );
  });

  it("rejects invalid JSON with a Persian message", () => {
    expect(parsePreferencesText("{tags:")).toEqual({
      ok: false,
      message: PREFERENCES_INVALID_JSON,
    });
  });

  it("rejects valid JSON that is not an object", () => {
    for (const text of ["[1, 2]", '"tag"', "42", "true"]) {
      expect(parsePreferencesText(text)).toEqual({
        ok: false,
        message: PREFERENCES_NOT_OBJECT,
      });
    }
  });
});

describe("preferencesToText", () => {
  it("pretty-prints the stored object", () => {
    expect(JSON.parse(preferencesToText({ tags: ["vip"] }))).toEqual({
      tags: ["vip"],
    });
  });

  it("reads null, empty and legacy non-objects as an empty box", () => {
    expect(preferencesToText(null)).toBe("");
    expect(preferencesToText(undefined)).toBe("");
    expect(preferencesToText({})).toBe("");
    expect(preferencesToText(["vip"])).toBe("");
  });

  it("round-trips through parsePreferencesText", () => {
    const stored = { tags: ["وفادار"], favourite: "لاته" };
    expect(parsePreferencesText(preferencesToText(stored))).toEqual({
      ok: true,
      value: stored,
    });
  });
});

describe("preferenceEntries", () => {
  it("renders one chip per key, stringifying nested values", () => {
    expect(
      preferenceEntries({ tags: ["vip"], allergy: "بادام", count: 2 }),
    ).toEqual([
      { key: "tags", value: '["vip"]' },
      { key: "allergy", value: "بادام" },
      { key: "count", value: "2" },
    ]);
  });

  it("ignores a value that is not an object", () => {
    expect(preferenceEntries(null)).toEqual([]);
    expect(preferenceEntries("vip")).toEqual([]);
    expect(preferenceEntries([1])).toEqual([]);
  });
});
