import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { badgeToneClasses, dsToneFromStatus } from "./ds";

/**
 * DS v4 foundation guard — Espresso / Cream / Caramel cafe identity.
 * Locks:
 *  - the palette and semantic `@theme` tokens in `src/app/globals.css` with
 *    exact hex (Espresso / Cream / Caramel; the legacy
 *    Ember/Ink/Sand/Night/Stone/Porcelain/Beige/Palm/Carbon/Onyx names are
 *    kept as aliases over the new values),
 *  - the contrast of the palette pairs the UI depends on. The espresso
 *    `bg-ember-500` CTA now carries white normal-size text at 7.77:1 (was
 *    3.08:1 under Orange), and its `hover:bg-ember-600` state reaches 9.75:1.
 *    Espresso-700 accent text on the cream page is 10.60:1 and stone-500 body
 *    text is 4.93:1, so both safely clear AA.
 *  - `badgeToneClasses` values (the single source `Badge` renders),
 *  - `dsToneFromStatus` mappings for every listed Persian/English word,
 *  - no legacy v2 token utilities left in the foundation files.
 *
 * NOTE: this guard reads `src/app/globals.css` on purpose — the `@theme` values
 * are the contract it locks. It is the one file-reading frontend spec; every
 * other spec stays a pure helper test.
 *
 * NOTE: legacy prefixes below are assembled with `+ "-"` so this spec file
 * itself never contains the hyphenated form and stays clean for the
 * acceptance grep over the owner files.
 */

const SRC_ROOT = path.resolve(process.cwd(), "src");
const GLOBALS_CSS = path.join(SRC_ROOT, "app", "globals.css");

// The supplied cafe palette, verbatim (DS v4 — Espresso / Cream / Caramel).
const PALETTE = {
  cream50: "#fbf7f1",
  cream100: "#f4ebdd",
  page: "#f6efe4",
  porcelain: "#f6efe4",
  beige: "#f4ebdd",
  palm: "#6f4a32",
  carbon: "#2b1b13",
  onyx: "#1a110c",
  espresso500: "#6f4a32",
  espresso600: "#5c3d29",
  espresso700: "#4a3020",
  stone500: "#7a6350",
  night800: "#241811",
  night900: "#1a110c",
} as const;

const EXPECTED_TOKENS: Record<string, string> = {
  // The legacy semantic names, now aliases over espresso/cream/caramel.
  "--color-porcelain": PALETTE.porcelain,
  "--color-beige": PALETTE.beige,
  "--color-palm": PALETTE.palm,
  "--color-carbon": PALETTE.carbon,
  "--color-onyx": PALETTE.onyx,

  // Cream/beige light surfaces and the warm latte accents.
  "--color-cream-50": PALETTE.cream50,
  "--color-cream-100": PALETTE.cream100,
  "--color-cream-200": "#eadcc8",
  "--color-sand-50": PALETTE.page,
  "--color-latte-300": "#d8c4ac",
  "--color-latte-400": "#c4ab8e",

  // Espresso brand scale (was Orange).
  "--color-espresso-50": "#f2e8db",
  "--color-espresso-100": "#e6d5c0",
  "--color-espresso-200": "#d3b99c",
  "--color-espresso-300": "#b08d6b",
  "--color-espresso-400": "#8a6247",
  "--color-espresso-500": PALETTE.espresso500,
  "--color-espresso-600": PALETTE.espresso600,
  "--color-espresso-700": PALETTE.espresso700,
  "--color-espresso-800": PALETTE.carbon,
  "--color-espresso-900": "#1f140e",

  // Caramel / terracotta accents.
  "--color-caramel-300": "#e2bc8c",
  "--color-caramel-400": "#d2a169",
  "--color-caramel-500": "#b98045",
  "--color-caramel-600": "#9a6634",
  "--color-terracotta-500": "#a85a3c",

  // Dark surfaces — dark espresso, not slate.
  "--color-night-800": PALETTE.night800,
  "--color-night-900": PALETTE.night900,

  // Legacy brand/trust slices — espresso values behind the old names.
  "--color-ember-50": "#faf3e9",
  "--color-ember-100": "#f0e1ce",
  "--color-ember-200": "#e3cbb2",
  "--color-ember-500": PALETTE.espresso500,
  "--color-ember-600": PALETTE.espresso600,
  "--color-ember-700": PALETTE.espresso700,
  "--color-ink-500": PALETTE.carbon,
  "--color-ink-800": PALETTE.carbon,
  "--color-ink-900": "#1f140e",
  "--color-pesteh-500": "#b98045",

  // Warm neutrals (was cool Slate).
  "--color-stone-50": "#fbf7f1",
  "--color-stone-100": "#f5eee4",
  "--color-stone-200": "#e9ddcd",
  "--color-stone-300": "#d8c6b1",
  "--color-stone-400": "#a08b76",
  "--color-stone-500": PALETTE.stone500,
  "--color-stone-600": "#6e5947",
  "--color-stone-700": "#513f31",
  "--color-stone-800": "#36281e",
  "--color-stone-900": "#241a13",
};

function srgbChannel(value: number): number {
  const channel = value / 255;
  return channel <= 0.03928
    ? channel / 12.92
    : ((channel + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string): number {
  const value = hex.replace("#", "");
  const red = parseInt(value.slice(0, 2), 16);
  const green = parseInt(value.slice(2, 4), 16);
  const blue = parseInt(value.slice(4, 6), 16);
  return (
    0.2126 * srgbChannel(red) +
    0.7152 * srgbChannel(green) +
    0.0722 * srgbChannel(blue)
  );
}

function contrast(foreground: string, background: string): number {
  const values = [luminance(foreground), luminance(background)].sort(
    (a, b) => b - a
  );
  return (values[0] + 0.05) / (values[1] + 0.05);
}

// The palette pairs the interface depends on.
const CONTRAST_PAIRS: [string, string, string, number][] = [
  ["espresso text on cream page", PALETTE.carbon, PALETTE.page, 7],
  ["espresso-700 accent on cream page", PALETTE.espresso700, PALETTE.page, 4.5],
  ["espresso-700 accent on cream-50 card", PALETTE.espresso700, PALETTE.cream50, 4.5],
  ["espresso-700 text on cream-100 chip", PALETTE.espresso700, PALETTE.cream100, 4.5],
  ["stone-500 body text on cream page", PALETTE.stone500, PALETTE.page, 4.5],
  ["stone-500 body text on cream-50 card", PALETTE.stone500, PALETTE.cream50, 4.5],
  ["stone-600 text on cream-50 card", "#6e5947", PALETTE.cream50, 4.5],
  ["white on ember-500 CTA", "#FFFFFF", PALETTE.espresso500, 4.5],
  ["white on ember-600 CTA hover", "#FFFFFF", PALETTE.espresso600, 4.5],
  ["cream on night-900 page", PALETTE.cream50, PALETTE.night900, 7],
  ["cream on night-800 card", PALETTE.cream50, PALETTE.night800, 7],
  ["stone-400 muted on night-800 card", "#a08b76", PALETTE.night800, 4.5],
  ["caramel-600 accent on cream-50 card", "#9a6634", PALETTE.cream50, 4.5],
];

// Retired DS v2 token prefixes, split so the hyphenated form never appears
// here. `cream` left this list in DS v4: the cafe palette promotes it back to
// a first-class canvas token (`bg-cream-50` is the Card surface), so only the
// genuinely retired families remain guarded.
const LEGACY_PREFIXES = ["bra" + "nd", "dashbo" + "ard", "sa" + "ge"];

const OWNER_FILES = [
  path.join(SRC_ROOT, "app", "globals.css"),
  path.join(SRC_ROOT, "components", "Button.tsx"),
  path.join(SRC_ROOT, "components", "Card.tsx"),
  path.join(SRC_ROOT, "components", "Badge.tsx"),
  path.join(SRC_ROOT, "components", "Modal.tsx"),
  path.join(SRC_ROOT, "components", "ConfirmDialog.tsx"),
  path.join(SRC_ROOT, "libs", "ds.ts"),
];

describe("dsToneFromStatus", () => {
  it.each([
    ["success", "success"],
    ["paid", "success"],
    ["delivered", "success"],
    ["تأیید", "success"],
    ["تایید", "success"],
    ["پرداخت", "success"],
  ])("maps %s -> success", (word, tone) => {
    expect(dsToneFromStatus(word)).toBe(tone);
  });

  it.each([["pending"], ["preparing"], ["در انتظار"]])(
    "maps %s -> neutral",
    (word) => {
      expect(dsToneFromStatus(word)).toBe("neutral");
    }
  );

  it.each([["warning"], ["low"]])("maps %s -> warning", (word) => {
    expect(dsToneFromStatus(word)).toBe("warning");
  });

  it.each([["failed"], ["cancelled"], ["canceled"], ["لغو"]])(
    "maps %s -> danger",
    (word) => {
      expect(dsToneFromStatus(word)).toBe("danger");
    }
  );

  it.each([["shipped"], ["غیره"], [""]])(
    "falls back to info for %s",
    (word) => {
      expect(dsToneFromStatus(word)).toBe("info");
    }
  );

  it("ignores case and surrounding whitespace", () => {
    expect(dsToneFromStatus(" Paid ")).toBe("success");
    expect(dsToneFromStatus("SUCCESS")).toBe("success");
    expect(dsToneFromStatus("  لغو  ")).toBe("danger");
  });

  it("normalizes Arabic yeh keystrokes to Persian yeh", () => {
    expect(dsToneFromStatus("تاييد".replace(/ی/g, "ي"))).toBe("success");
  });
});

describe("badgeToneClasses", () => {
  it("matches the Badge contract tones exactly", () => {
    expect(badgeToneClasses).toEqual({
      neutral: "bg-stone-100 text-stone-700 dark:bg-white/10 dark:text-stone-200",
      success:
        "bg-green-100 text-green-800 dark:bg-green-500/15 dark:text-green-300",
      warning:
        "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300",
      danger: "bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300",
      info: "bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300",
    });
  });
});

describe("DS v4 @theme tokens", () => {
  it("defines the espresso/cream/caramel palette and its legacy aliases with exact hex", () => {
    const css = fs.readFileSync(GLOBALS_CSS, "utf8");
    for (const [token, hex] of Object.entries(EXPECTED_TOKENS)) {
      expect(css).toContain(`${token}: ${hex}`);
    }
  });

  it("keeps the palette pairs readable", () => {
    for (const [label, foreground, background, minimum] of CONTRAST_PAIRS) {
      expect(
        contrast(foreground, background),
        `${label}: ${foreground} on ${background}`
      ).toBeGreaterThanOrEqual(minimum);
    }
  });

  it("leaves no legacy v2 token utilities in the foundation files", () => {
    const hits: string[] = [];
    for (const file of OWNER_FILES) {
      const text = fs.readFileSync(file, "utf8");
      for (const prefix of LEGACY_PREFIXES) {
        if (text.includes(prefix + "-")) {
          hits.push(`${path.relative(SRC_ROOT, file)}: ${prefix}-`);
        }
      }
    }
    expect(hits).toEqual([]);
  });
});
