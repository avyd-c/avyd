import { describe, expect, it } from "vitest";
import { parseBlogPageParam } from "./page-param";

describe("parseBlogPageParam", () => {
  it("defaults a missing param to page 1", () => {
    expect(parseBlogPageParam(undefined)).toEqual({ kind: "ok", page: 1 });
  });

  it("routes an explicit page=1 to the clean path", () => {
    expect(parseBlogPageParam("1")).toEqual({ kind: "page-one" });
  });

  it("accepts ordinary pages", () => {
    expect(parseBlogPageParam("2")).toEqual({ kind: "ok", page: 2 });
    expect(parseBlogPageParam("10")).toEqual({ kind: "ok", page: 10 });
    expect(parseBlogPageParam("100000")).toEqual({
      kind: "ok",
      page: 100000,
    });
  });

  it("rejects leading zeros, zero and out-of-range pages", () => {
    expect(parseBlogPageParam("01")).toEqual({ kind: "invalid" });
    expect(parseBlogPageParam("0")).toEqual({ kind: "invalid" });
    expect(parseBlogPageParam("100001")).toEqual({ kind: "invalid" });
  });

  it("rejects anything that is not plain ASCII digits", () => {
    for (const raw of ["-1", "1.5", "abc", " 2", "2 ", ""]) {
      expect(parseBlogPageParam(raw)).toEqual({ kind: "invalid" });
    }
  });

  it("rejects a repeated page param", () => {
    expect(parseBlogPageParam(["2", "3"])).toEqual({ kind: "invalid" });
  });
});
