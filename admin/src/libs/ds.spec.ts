import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { badgeToneClasses, dsToneFromStatus } from "./ds";

const SRC_ROOT = path.resolve(process.cwd(), "src");
const INDEX_CSS = path.join(SRC_ROOT, "index.css");

const EXPECTED_TOKENS: Record<string, string> = {
  "--color-ember-50": "#faf3e9",
  "--color-ember-100": "#f0e1ce",
  "--color-ember-200": "#e3cbb2",
  "--color-ember-500": "#6f4a32",
  "--color-ember-600": "#5c3d29",
  "--color-ember-700": "#4a3020",
  "--color-ink-500": "#2b1b13",
  "--color-ink-800": "#2b1b13",
  "--color-ink-900": "#1f140e",
  "--color-pesteh-500": "#b98045",
  "--color-sand-50": "#f6efe4",
  "--color-night-800": "#241811",
  "--color-night-900": "#1a110c",
};

// Legacy v2 token prefixes, split so the hyphenated form never appears here.
// NOTE: `cream-*` is first-class DS v4 (frontend/AGENTS.md), not legacy.
const LEGACY_PREFIXES = ["bra" + "nd", "dashbo" + "ard", "sa" + "ge"];

const OWNER_FILES = [
  path.join(SRC_ROOT, "index.css"),
  path.join(SRC_ROOT, "components", "Button.tsx"),
  path.join(SRC_ROOT, "components", "Card.tsx"),
  path.join(SRC_ROOT, "components", "Badge.tsx"),
  path.join(SRC_ROOT, "components", "Modal.tsx"),
  path.join(SRC_ROOT, "components", "ConfirmDialog.tsx"),
  path.join(SRC_ROOT, "libs", "ds.ts"),
];

describe("badgeToneClasses", () => {
  it("covers every DsTone with a light + dark pair", () => {
    for (const classes of Object.values(badgeToneClasses)) {
      expect(classes).toContain("dark:");
    }
  });

  it("matches the Badge contract tones", () => {
    expect(badgeToneClasses.neutral).toBe(
      "bg-stone-100 text-stone-700 dark:bg-white/10 dark:text-stone-200",
    );
    expect(badgeToneClasses.success).toBe(
      "bg-green-100 text-green-800 dark:bg-green-500/15 dark:text-green-300",
    );
    expect(badgeToneClasses.warning).toBe(
      "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300",
    );
    expect(badgeToneClasses.danger).toBe(
      "bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300",
    );
    expect(badgeToneClasses.info).toBe(
      "bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300",
    );
  });
});

describe("dsToneFromStatus", () => {
  it("maps success words to success", () => {
    for (const s of [
      "success",
      "paid",
      "delivered",
      "تأیید",
      "تایید",
      "پرداخت",
    ]) {
      expect(dsToneFromStatus(s)).toBe("success");
    }
  });

  it("maps pending words to neutral", () => {
    for (const s of ["pending", "preparing", "در انتظار"]) {
      expect(dsToneFromStatus(s)).toBe("neutral");
    }
  });

  it("maps caution words to warning", () => {
    for (const s of ["warning", "low"]) {
      expect(dsToneFromStatus(s)).toBe("warning");
    }
  });

  it("maps failure words to danger", () => {
    for (const s of ["failed", "cancelled", "canceled", "لغو"]) {
      expect(dsToneFromStatus(s)).toBe("danger");
    }
  });

  it("is case-insensitive and trims whitespace", () => {
    expect(dsToneFromStatus("  Paid ")).toBe("success");
    expect(dsToneFromStatus("PENDING")).toBe("neutral");
  });

  it("falls back to info for unknown or empty input", () => {
    expect(dsToneFromStatus("refunded")).toBe("info");
    expect(dsToneFromStatus("")).toBe("info");
    expect(dsToneFromStatus("   ")).toBe("info");
  });

  it("normalizes Arabic yeh/kaf keystrokes to Persian", () => {
    expect(dsToneFromStatus("تاييد".replace(/ی/g, "ي"))).toBe("success");
  });
});

describe("DS v4 @theme tokens", () => {
  it("defines the thirteen tokens with exact hex", () => {
    const css = fs.readFileSync(INDEX_CSS, "utf8");
    for (const [token, hex] of Object.entries(EXPECTED_TOKENS)) {
      expect(css).toContain(`${token}: ${hex}`);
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
