import { describe, expect, it } from "vitest";
import {
  DEFAULT_CENTER,
  draftFromCoordinate,
  mergeCoordinate,
  parseCoordinate,
  syncAxisText,
  syncDraft,
} from "./location";

describe("parseCoordinate", () => {
  it("parses Latin decimals, negatives and zeros", () => {
    expect(parseCoordinate("35.6892", "lat")).toEqual({
      status: "valid",
      value: 35.6892,
    });
    expect(parseCoordinate("-35.5", "lat")).toEqual({
      status: "valid",
      value: -35.5,
    });
    expect(parseCoordinate("0", "lng")).toEqual({ status: "valid", value: 0 });
  });

  it("accepts both range boundaries", () => {
    expect(parseCoordinate("90", "lat")).toEqual({ status: "valid", value: 90 });
    expect(parseCoordinate("-90", "lat")).toEqual({
      status: "valid",
      value: -90,
    });
    expect(parseCoordinate("180", "lng")).toEqual({
      status: "valid",
      value: 180,
    });
    expect(parseCoordinate("-180", "lng")).toEqual({
      status: "valid",
      value: -180,
    });
  });

  it("rejects a number outside the axis range", () => {
    expect(parseCoordinate("90.1", "lat")).toEqual({
      status: "invalid",
      message: "عرض جغرافیایی باید بین -۹۰ تا ۹۰ باشد",
    });
    expect(parseCoordinate("-91", "lat")).toEqual({
      status: "invalid",
      message: "عرض جغرافیایی باید بین -۹۰ تا ۹۰ باشد",
    });
    expect(parseCoordinate("180.1", "lng")).toEqual({
      status: "invalid",
      message: "طول جغرافیایی باید بین -۱۸۰ تا ۱۸۰ باشد",
    });
  });

  it("rejects non-numeric text", () => {
    expect(parseCoordinate("abc", "lat")).toEqual({
      status: "invalid",
      message: "عرض جغرافیایی باید عدد باشد",
    });
    expect(parseCoordinate("مختصات", "lng")).toEqual({
      status: "invalid",
      message: "طول جغرافیایی باید عدد باشد",
    });
  });

  it("treats empty and whitespace-only input as empty, not an error", () => {
    expect(parseCoordinate("", "lat")).toEqual({ status: "empty" });
    expect(parseCoordinate("   ", "lng")).toEqual({ status: "empty" });
  });

  it("reads Persian digits and the Arabic decimal separator", () => {
    expect(parseCoordinate("۳۵٫۷", "lat")).toEqual({
      status: "valid",
      value: 35.7,
    });
    expect(parseCoordinate("-۱۲۳", "lng")).toEqual({
      status: "valid",
      value: -123,
    });
  });
});

describe("mergeCoordinate", () => {
  it("keeps the other axis when one axis is edited", () => {
    expect(mergeCoordinate([10, 20], "lat", "30")).toEqual({
      status: "valid",
      value: [30, 20],
    });
    expect(mergeCoordinate([10, 20], "lng", "30")).toEqual({
      status: "valid",
      value: [10, 30],
    });
  });

  it("falls back to the map's default center when there is no point yet", () => {
    expect(mergeCoordinate(undefined, "lat", "30")).toEqual({
      status: "valid",
      value: [30, DEFAULT_CENTER[1]],
    });
    expect(mergeCoordinate(undefined, "lng", "30")).toEqual({
      status: "valid",
      value: [DEFAULT_CENTER[0], 30],
    });
  });

  it("never commits an empty box", () => {
    expect(mergeCoordinate([10, 20], "lat", "")).toEqual({ status: "empty" });
  });

  it("never commits an out-of-range or non-numeric edit", () => {
    expect(mergeCoordinate([10, 20], "lat", "91")).toEqual({
      status: "invalid",
      message: "عرض جغرافیایی باید بین -۹۰ تا ۹۰ باشد",
    });
    expect(mergeCoordinate([10, 20], "lng", "x")).toEqual({
      status: "invalid",
      message: "طول جغرافیایی باید عدد باشد",
    });
  });

  it("does not mutate the current point", () => {
    const current: [number, number] = [10, 20];
    mergeCoordinate(current, "lat", "30");
    expect(current).toEqual([10, 20]);
  });
});

describe("draftFromCoordinate", () => {
  it("maps a point to its two text boxes", () => {
    expect(draftFromCoordinate([35.6892, 51.389])).toEqual({
      lat: "35.6892",
      lng: "51.389",
    });
  });

  it("is empty when the field has no point", () => {
    expect(draftFromCoordinate(undefined)).toEqual({ lat: "", lng: "" });
  });
});

describe("syncAxisText", () => {
  it("follows a point set from outside, like a map click", () => {
    expect(syncAxisText("10", "lat", [35, 51])).toBe("35");
    expect(syncAxisText("20", "lng", [35, 51])).toBe("51");
  });

  it("fills an empty box from the point", () => {
    expect(syncAxisText("", "lat", [35, 51])).toBe("35");
  });

  it("keeps an in-progress invalid edit", () => {
    expect(syncAxisText("95", "lat", [35, 51])).toBe("95");
  });

  it("keeps text that already parses to the same number", () => {
    // A trailing dot must survive the commit, otherwise "35.5" is untypable.
    expect(syncAxisText("35.", "lat", [35, 51])).toBe("35.");
    expect(syncAxisText("۰۳۵", "lat", [35, 51])).toBe("۰۳۵");
  });

  it("clears both boxes when the field is cleared", () => {
    expect(syncAxisText("35", "lat", undefined)).toBe("");
    expect(syncAxisText("51", "lng", undefined)).toBe("");
  });
});

describe("syncDraft", () => {
  it("updates both axes from a new point", () => {
    expect(syncDraft({ lat: "10", lng: "20" }, [35, 51])).toEqual({
      lat: "35",
      lng: "51",
    });
  });

  it("keeps the invalid box while the other follows", () => {
    expect(syncDraft({ lat: "95", lng: "20" }, [35, 51])).toEqual({
      lat: "95",
      lng: "51",
    });
  });

  it("clears everything on reset", () => {
    expect(syncDraft({ lat: "35", lng: "51" }, undefined)).toEqual({
      lat: "",
      lng: "",
    });
  });

  it("returns the same object when nothing changed (React can bail out)", () => {
    const draft = { lat: "35", lng: "51" };
    expect(syncDraft(draft, [35, 51])).toBe(draft);
  });
});
