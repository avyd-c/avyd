import { describe, expect, it } from "vitest";
import { pageHref, paginationWindow } from "./pagination";

describe("paginationWindow", () => {
  it("returns every page when there are at most seven", () => {
    expect(paginationWindow(1, 3)).toEqual([1, 2, 3]);
    expect(paginationWindow(4, 7)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it("returns an empty window when there are no pages", () => {
    expect(paginationWindow(1, 0)).toEqual([]);
  });

  it("clamps a seven-wide window at the start", () => {
    expect(paginationWindow(1, 20)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(paginationWindow(3, 20)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it("centers the window on a middle page", () => {
    expect(paginationWindow(10, 20)).toEqual([7, 8, 9, 10, 11, 12, 13]);
  });

  it("clamps a seven-wide window at the end", () => {
    expect(paginationWindow(20, 20)).toEqual([14, 15, 16, 17, 18, 19, 20]);
  });
});

describe("pageHref", () => {
  it("keeps page 1 (and anything below) on the clean path", () => {
    expect(pageHref("/blog", 1)).toBe("/blog");
    expect(pageHref("/blog", 0)).toBe("/blog");
    expect(pageHref("/blog/category/menu", 1)).toBe("/blog/category/menu");
  });

  it("appends ?page= for later pages", () => {
    expect(pageHref("/blog", 2)).toBe("/blog?page=2");
    expect(pageHref("/blog/category/menu", 10)).toBe(
      "/blog/category/menu?page=10"
    );
  });
});
