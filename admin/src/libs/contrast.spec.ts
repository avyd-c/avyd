import { describe, expect, it } from "vitest";
import { contrastRatio, meetsWcagAA, relativeLuminance } from "./contrast";

/**
 * Ember/night hexes mirror `src/index.css` `@theme`; `ds.spec.ts` locks the
 * exact values. This spec locks the *decision* behind #365: a meaningful icon
 * accent on a dark surface uses `dark:text-ember-100`, never the light-mode
 * `text-ember-500/600` (which stay unchanged on light surfaces).
 */
const EMBER_100 = "#f0e1ce";
const EMBER_200 = "#e3cbb2";
const EMBER_500 = "#6f4a32";
const EMBER_600 = "#5c3d29";
const NIGHT_800 = "#241811";
const NIGHT_900 = "#1a110c";
const WHITE = "#ffffff";
const NIGHT_SURFACES = [NIGHT_800, NIGHT_900];

describe("relativeLuminance", () => {
  it("anchors black and white", () => {
    expect(relativeLuminance("#000000")).toBe(0);
    expect(relativeLuminance("#ffffff")).toBeCloseTo(1, 5);
  });

  it("ignores the hash and the hex case", () => {
    expect(relativeLuminance("f0e1ce")).toBe(relativeLuminance("#F0E1CE"));
  });

  it("rejects a malformed colour instead of returning NaN", () => {
    expect(() => relativeLuminance("#abc")).toThrow();
  });
});

describe("contrastRatio", () => {
  it("is 21:1 for black on white and 1:1 for a colour on itself", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrastRatio(EMBER_500, EMBER_500)).toBeCloseTo(1, 5);
  });

  it("is symmetric", () => {
    expect(contrastRatio(EMBER_100, NIGHT_800)).toBeCloseTo(
      contrastRatio(NIGHT_800, EMBER_100),
      10,
    );
  });
});

describe("dark-mode Ember icon accents (#365)", () => {
  it("ember-500 fails the 3:1 icon floor on every night surface", () => {
    for (const surface of NIGHT_SURFACES) {
      expect(
        contrastRatio(EMBER_500, surface),
        `ember-500 on ${surface}`,
      ).toBeLessThan(3);
    }
  });

  it("ember-600 fails too, so it cannot be the dark accent either", () => {
    for (const surface of NIGHT_SURFACES) {
      expect(
        contrastRatio(EMBER_600, surface),
        `ember-600 on ${surface}`,
      ).toBeLessThan(3);
    }
  });

  it("ember-100 clears 3:1 (and AA text) on every night surface", () => {
    for (const surface of NIGHT_SURFACES) {
      expect(
        contrastRatio(EMBER_100, surface),
        `ember-100 on ${surface}`,
      ).toBeGreaterThanOrEqual(3);
      expect(meetsWcagAA(EMBER_100, surface)).toBe(true);
    }
  });

  it("keeps ember-200 a valid alternative accent", () => {
    for (const surface of NIGHT_SURFACES) {
      expect(
        contrastRatio(EMBER_200, surface),
        `ember-200 on ${surface}`,
      ).toBeGreaterThanOrEqual(3);
    }
  });

  it("leaves the light-mode accents readable on white", () => {
    expect(contrastRatio(EMBER_500, WHITE)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(EMBER_600, WHITE)).toBeGreaterThanOrEqual(4.5);
  });
});
