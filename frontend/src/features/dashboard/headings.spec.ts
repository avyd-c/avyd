import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { h1Count, headingTags, planPromptsWithoutHeading } from "./headings";

/**
 * Issue #96: exactly one visible H1 per dashboard route.
 *
 * The rule cannot be proven with a DOM test in this harness, so it is pinned
 * on the source: every dashboard `page.tsx` has exactly one `<h1>` literal
 * (pages with mutually exclusive states share one literal), and the
 * desktop-only shell bar has none. Redirect stubs render no page and are
 * exempt.
 */

const SRC_ROOT = path.resolve(process.cwd(), "src");
const DASHBOARD_APP = path.join(SRC_ROOT, "app", "dashboard");

/** Routes that only redirect; they never render a heading. */
const REDIRECT_STUBS = [
  "analytics/page.tsx",
  "campaigns/page.tsx",
  "settings/language/page.tsx",
  "settings/page.tsx",
];

function pageFiles(dir: string): string[] {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((entry) => {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) return pageFiles(full);
      return entry.name === "page.tsx" ? [full] : [];
    })
    .sort();
}

describe("headingTags", () => {
  it("returns nothing for a source without headings", () => {
    expect(headingTags("<div><p>سلام</p></div>")).toEqual([]);
  });

  it("keeps document order and levels", () => {
    expect(
      headingTags("<h1>a</h1><h2>b</h2><h3>c</h3>").map((tag) => tag.level)
    ).toEqual([1, 2, 3]);
  });

  it("reports the offset of each opening tag", () => {
    expect(headingTags("x<h2>y</h2>")).toEqual([{ level: 2, index: 1 }]);
  });

  it("matches opening tags only", () => {
    expect(headingTags("</h1><h2>x</h2>")).toEqual([{ level: 2, index: 5 }]);
  });

  it("does not treat a longer tag name as a heading", () => {
    expect(headingTags("<h10><header>")).toEqual([]);
  });
});

describe("h1Count", () => {
  it("counts only H1 tags", () => {
    expect(h1Count("<h1>a</h1><h2>b</h2><h1>c</h1>")).toBe(2);
  });
});

describe("planPromptsWithoutHeading", () => {
  it("flags a plan-gated return that only renders the prompt", () => {
    const source = `if (!allowed) {
  return (
    <div>
      <PlanUpgradePrompt title="x" />
    </div>
  );
}`;
    expect(planPromptsWithoutHeading(source)).toHaveLength(1);
  });

  it("accepts an H1 before the prompt in the same return", () => {
    const source = `if (!allowed) {
  return (
    <div>
      <h1>عنوان</h1>
      <PlanUpgradePrompt title="x" />
    </div>
  );
}`;
    expect(planPromptsWithoutHeading(source)).toEqual([]);
  });

  it("accepts a shared pageTitle variable that holds the H1", () => {
    const source = `const pageTitle = <h1>عنوان</h1>;
if (!allowed) {
  return (
    <div>
      {pageTitle}
      <PlanUpgradePrompt title="x" />
    </div>
  );
}`;
    expect(planPromptsWithoutHeading(source)).toEqual([]);
  });

  it("does not borrow an H1 from an earlier return", () => {
    const source = `if (gated) {
  return (
    <div>
      <PlanUpgradePrompt title="x" />
    </div>
  );
}
return (
  <div>
    <h1>عنوان</h1>
  </div>
);`;
    expect(planPromptsWithoutHeading(source)).toHaveLength(1);
  });

  it("ignores a nested callback return after the page H1", () => {
    const source = `export default function Page() {
  return (
    <div>
      <h1>عنوان</h1>
      {items.map((item) => {
        return (
          <span key={item.id}>{item.name}</span>
        );
      })}
      <PlanUpgradePrompt title="x" />
    </div>
  );
}`;
    expect(planPromptsWithoutHeading(source)).toEqual([]);
  });
});

describe("dashboard routes", () => {
  const pages = pageFiles(DASHBOARD_APP);

  it("finds the dashboard pages", () => {
    expect(pages.length).toBeGreaterThan(20);
  });

  it.each(
    pages
      .map((file) => path.relative(DASHBOARD_APP, file))
      .filter((file) => !REDIRECT_STUBS.includes(file))
  )("%s has exactly one H1", (file) => {
    const source = fs.readFileSync(path.join(DASHBOARD_APP, file), "utf8");
    expect(h1Count(source)).toBe(1);
  });

  it.each(
    pages
      .map((file) => path.relative(DASHBOARD_APP, file))
      .filter((file) => !REDIRECT_STUBS.includes(file))
  )("%s renders an H1 before every plan prompt", (file) => {
    const source = fs.readFileSync(path.join(DASHBOARD_APP, file), "utf8");
    expect(planPromptsWithoutHeading(source)).toEqual([]);
  });

  it("keeps the desktop-only shell bar free of headings", () => {
    const header = fs.readFileSync(
      path.join(SRC_ROOT, "components", "dashboard", "DashboardHeader.tsx"),
      "utf8"
    );
    expect(headingTags(header)).toEqual([]);
  });
});
