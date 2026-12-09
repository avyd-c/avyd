import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

/**
 * DS v2 regression guard for issue #167 (palette refresh: Tangerine/Jet/Sage/Peach).
 *
 * NOTE (DS v3 Phase 1): the eight `@theme` tokens locked here were intentionally
 * retired — DS v3 (Ember/Ink, see docs/04-frontend/ds-v3.md) replaces them and
 * `src/libs/ds.spec.ts` now locks the twelve new tokens. The exact-hex test
 * was removed for that reason; the two whole-src scans below stay:
 *  - Banned undefined tokens never return (`bg-primary`, `text-primary`,
 *    `bg-bg-light`, `text-text-light`, `orato` typo, plus the wider
 *    `border/ring/focus/hover` and `bg-dark/text-dark` variants fixed in #90).
 *  - Every legacy orange/blue/indigo utility is migrated (DS v3 uses
 *    stone/green/amber/red/sky/ember/ink/sand/night, never orange/blue/indigo);
 *    no `orange-*` / `blue-*` / `indigo-*` may remain in `*.tsx` / `*.ts` / `*.css`
 *    (specs excluded by `walk`).
 */

const SRC_ROOT = path.resolve(process.cwd(), "src");

// DS v3 Phase 1 retired the eight DS v2 @theme tokens (see ds.spec.ts for the
// twelve replacements); no EXPECTED_TOKENS here by design.

// Acceptance grep from the issue: must stay empty.
const BANNED_PATTERNS = [
  "bg-primary",
  "text-primary",
  "border-primary",
  "ring-primary",
  "bg-bg-light",
  "bg-bg-dark",
  "text-text-light",
  "text-text-dark",
  "orato",
];

// Legacy orange/blue/indigo utilities that must no longer appear
// (DS v3 uses ember/ink/sand/night/stone — never orange/blue/indigo).
const MIGRATED_SHADES = [
  "orange-50",
  "orange-100",
  "orange-200",
  "orange-300",
  "orange-400",
  "orange-500",
  "orange-600",
  "orange-700",
  "orange-800",
  "orange-900",
  "blue-50",
  "blue-100",
  "blue-200",
  "blue-300",
  "blue-400",
  "blue-500",
  "blue-600",
  "blue-700",
  "blue-800",
  "blue-900",
  "indigo-50",
  "indigo-100",
  "indigo-200",
  "indigo-300",
  "indigo-400",
  "indigo-500",
  "indigo-600",
  "indigo-700",
  "indigo-800",
  "indigo-900",
];

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, out);
    } else if (
      entry.isFile() &&
      (full.endsWith(".tsx") || full.endsWith(".ts") || full.endsWith(".css")) &&
      !full.endsWith(".spec.ts")
    ) {
      out.push(full);
    }
  }
  return out;
}

describe("DS legacy guards (#167, DS v3-amended)", () => {
  it("has no banned undefined tokens (acceptance grep stays empty)", () => {
    const files = walk(SRC_ROOT);
    const hits: string[] = [];
    for (const file of files) {
      const text = fs.readFileSync(file, "utf8");
      for (const pat of BANNED_PATTERNS) {
        if (text.includes(pat)) {
          hits.push(`${path.relative(SRC_ROOT, file)}: ${pat}`);
        }
      }
    }
    expect(hits).toEqual([]);
  });

  it("has no legacy orange/blue/indigo utilities (DS v3 palette)", () => {
    const files = walk(SRC_ROOT);
    const hits: string[] = [];
    for (const file of files) {
      const text = fs.readFileSync(file, "utf8");
      for (const shade of MIGRATED_SHADES) {
        if (text.includes(shade)) {
          hits.push(`${path.relative(SRC_ROOT, file)}: ${shade}`);
        }
      }
    }
    expect(hits).toEqual([]);
  });
});
