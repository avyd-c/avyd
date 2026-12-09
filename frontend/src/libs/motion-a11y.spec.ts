import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

/**
 * Motion / focus / a11y audit guard for issue #174.
 *
 * Locks (frontend-only, class/markup + JS motion guards):
 *  - Dashboard navigation motion stays short and small: JS `duration <= 0.25`
 *    and offsets `|x|,|y| <= 8` (template.tsx is the reference; the wizard and
 *    cards must not exceed it, and page + cards must not animate together).
 *  - Every file that imports `framer-motion` also imports `useReducedMotion`
 *    (or `MotionConfig`) and actually branches on it.
 *  - CSS motion carries a `motion-reduce:` counterpart where it matters
 *    (drawer, preview, progress, scale feedback, infinite spin/pulse).
 *  - `hover:` never appears in a plain `className="..."` without `transition`.
 *  - One ring system per element: no `outline-*` + `ring-*` on the same token
 *    (focus `outline-none` + `ring` is the single ring system, not a double).
 *  - Glass secondary text keeps contrast: the audited shells use
 *    `gray-600/gray-300`, not `gray-500/gray-400`.
 */

const SRC_ROOT = path.resolve(process.cwd(), "src");

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(entry.name, dir);
    void full;
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(p, out);
    } else if (
      entry.isFile() &&
      (p.endsWith(".tsx") || p.endsWith(".ts")) &&
      !p.endsWith(".spec.ts")
    ) {
      out.push(p);
    }
  }
  return out;
}

// Dashboard navigation motion surface: the only JS-animated route chrome.
const NAV_MOTION_FILES = [
  "app/dashboard/template.tsx",
  "app/dashboard/menu/create/page.tsx",
  "components/ThemeToggle.tsx",
  "components/assistant/AssistantMessageItem.tsx",
  "components/forms/fields/FileUploadField.tsx",
];

describe("motion / focus / a11y audit (#174)", () => {
  it("dashboard navigation JS durations stay <= 0.25s", () => {
    const hits: string[] = [];
    for (const rel of NAV_MOTION_FILES) {
      const text = fs.readFileSync(path.join(SRC_ROOT, rel), "utf8");
      for (const m of text.matchAll(/duration\s*:\s*([0-9.]+)/g)) {
        const v = Number(m[1]);
        // `reduceMotion ? 0 : 0.25` yields both 0 and 0.25 — both are fine.
        if (Number.isFinite(v) && v > 0.25) {
          hits.push(`${rel}: duration ${v}`);
        }
      }
    }
    expect(hits).toEqual([]);
  });

  it("dashboard navigation JS offsets stay <= 8px", () => {
    const hits: string[] = [];
    for (const rel of NAV_MOTION_FILES) {
      const text = fs.readFileSync(path.join(SRC_ROOT, rel), "utf8");
      for (const m of text.matchAll(/[xy]\s*:\s*(-?[0-9.]+)/g)) {
        const v = Math.abs(Number(m[1]));
        // Opacity/scale (0..1) share the same `x:`/`y:` regex namespace in
        // variants — only pixel offsets matter here.
        if (Number.isFinite(v) && v > 1 && v > 8) {
          hits.push(`${rel}: offset ${m[0]}`);
        }
      }
    }
    expect(hits).toEqual([]);
  });

  it("no simultaneous page + card entrance: menu cards are static", () => {
    for (const rel of [
      "components/menus/Item.tsx",
      "components/menus/CategoryItem.tsx",
    ]) {
      const text = fs.readFileSync(path.join(SRC_ROOT, rel), "utf8");
      expect(text).not.toContain("framer-motion");
      expect(text).not.toContain("motion.div");
    }
    const template = fs.readFileSync(
      path.join(SRC_ROOT, "app/dashboard/template.tsx"),
      "utf8"
    );
    expect(template).toContain("useReducedMotion");
  });

  it("every framer-motion file branches on reduced motion", () => {
    const files = walk(SRC_ROOT).filter((f) => {
      const text = fs.readFileSync(f, "utf8");
      return text.includes("framer-motion");
    });
    const hits: string[] = [];
    for (const file of files) {
      const text = fs.readFileSync(file, "utf8");
      const hasGuard =
        text.includes("useReducedMotion") || text.includes("MotionConfig");
      const branches =
        text.includes("reduceMotion") || text.includes("reducedMotion");
      if (!hasGuard || !branches) {
        hits.push(path.relative(SRC_ROOT, file));
      }
    }
    expect(hits).toEqual([]);
  });

  it("no plain hover: without transition", () => {
    const files = walk(SRC_ROOT);
    const hits: string[] = [];
    for (const file of files) {
      const text = fs.readFileSync(file, "utf8");
      for (const m of text.matchAll(/className="([^"]*)"/g)) {
        const cls = m[1];
        if (cls.includes("hover:") && !cls.includes("transition")) {
          hits.push(`${path.relative(SRC_ROOT, file)}: ${cls.slice(0, 120)}`);
        }
      }
    }
    expect(hits).toEqual([]);
  });

  it("one ring system per element (no outline-* + ring-* double)", () => {
    const files = walk(SRC_ROOT);
    const hits: string[] = [];
    for (const file of files) {
      const text = fs.readFileSync(file, "utf8");
      for (const m of text.matchAll(/className(?:=\{[^;]*?"([^"]*)"|="([^"]*)")/g)) {
        const cls = m[1] ?? m[2] ?? "";
        if (!cls) continue;
        const hasOutline = /\boutline-(?!none)\S*/.test(cls);
        const hasRing =
          cls.includes("focus:ring") ||
          cls.includes(" ring-") ||
          cls.startsWith("ring-");
        if (
          hasOutline &&
          hasRing &&
          !cls.includes("focus:outline-none") &&
          !cls.includes("outline-none")
        ) {
          hits.push(`${path.relative(SRC_ROOT, file)}: ${cls.slice(0, 120)}`);
        }
      }
    }
    expect(hits).toEqual([]);
  });

  it("progress and drawer motion honor motion-reduce", () => {
    const checks: Array<[string, string]> = [
      ["components/forms/UploadProgressBar.tsx", "motion-reduce:transition-none"],
      ["components/dashboard/Sidebar.tsx", "motion-reduce:transition-none"],
      [
        "app/dashboard/settings/billing/page.tsx",
        "motion-reduce:transition-none",
      ],
      ["components/ThemeToggle.tsx", "motion-reduce:active:scale-100"],
      ["components/dashboard/QuickLink.tsx", "motion-reduce:transform-none"],
    ];
    for (const [rel, token] of checks) {
      const text = fs.readFileSync(path.join(SRC_ROOT, rel), "utf8");
      expect(`${rel} carries ${token}`).toContain(token);
      expect(text).toContain(token);
    }
  });

  it("secondary text keeps contrast (stone-600/300, not 500/400)", () => {
    const quick = fs.readFileSync(
      path.join(SRC_ROOT, "components/dashboard/QuickLink.tsx"),
      "utf8"
    );
    expect(quick).toContain("dark:text-stone-300");
    expect(quick).not.toContain("dark:text-stone-400 mt-1");

    const stat = fs.readFileSync(
      path.join(SRC_ROOT, "components/dashboard/StatCard.tsx"),
      "utf8"
    );
    expect(stat).toContain("text-stone-600 dark:text-stone-300");
  });
});
