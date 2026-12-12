import { describe, expect, it } from "vitest";
import { contrastRatio, meetsWcagAA, relativeLuminance } from "./contrast";

/**
 * DS v4 tokens from `src/app/globals.css`, locked with exact hex by
 * `ds.spec.ts`. This spec locks the *decision* behind #113: stone-400 is a
 * decorative/disabled tone, and meaningful muted text is
 * `text-stone-500 dark:text-stone-400`.
 */
const STONE_400 = "#a08b76";
const STONE_500 = "#7a6350";
const WHITE = "#ffffff";
const SAND_50 = "#f6efe4";
const CREAM_50 = "#fbf7f1";
const EMERALD_50 = "#ecfdf5";
const NIGHT_800 = "#241811";

describe("relativeLuminance", () => {
  it("anchors black and white", () => {
    expect(relativeLuminance("#000000")).toBe(0);
    expect(relativeLuminance("#ffffff")).toBeCloseTo(1, 5);
  });

  it("ignores the hash and the hex case", () => {
    expect(relativeLuminance("a08b76")).toBe(relativeLuminance("#A08B76"));
  });

  it("rejects a malformed colour instead of returning NaN", () => {
    expect(() => relativeLuminance("#abc")).toThrow();
  });
});

describe("contrastRatio", () => {
  it("is 21:1 for black on white and 1:1 for a colour on itself", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrastRatio(STONE_500, STONE_500)).toBeCloseTo(1, 5);
  });

  it("is symmetric", () => {
    expect(contrastRatio(STONE_400, WHITE)).toBeCloseTo(
      contrastRatio(WHITE, STONE_400),
      10
    );
  });
});

describe("muted-text token choice (#113)", () => {
  it("stone-500 clears AA on every light surface it sits on", () => {
    for (const surface of [WHITE, SAND_50, CREAM_50, EMERALD_50]) {
      expect(
        contrastRatio(STONE_500, surface),
        `stone-500 on ${surface}`
      ).toBeGreaterThanOrEqual(4.5);
      expect(meetsWcagAA(STONE_500, surface)).toBe(true);
    }
  });

  it("stone-400 fails AA on white, so it cannot carry text", () => {
    expect(contrastRatio(STONE_400, WHITE)).toBeLessThan(4.5);
    expect(meetsWcagAA(STONE_400, WHITE)).toBe(false);
  });

  it("keeps the dark-mode pair readable: stone-400 on night-800", () => {
    expect(contrastRatio(STONE_400, NIGHT_800)).toBeGreaterThanOrEqual(4.5);
    expect(meetsWcagAA(STONE_400, NIGHT_800)).toBe(true);
  });

  it("stone-500 is not the dark-mode pair (it fails on night-800)", () => {
    expect(contrastRatio(STONE_500, NIGHT_800)).toBeLessThan(4.5);
    expect(meetsWcagAA(STONE_500, NIGHT_800)).toBe(false);
  });
});
