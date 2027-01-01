import { describe, expect, it } from "vitest";
import {
  HELP_ARTICLES,
  HELP_SECTIONS,
  helpArticleForDashboardPath,
  helpSitemapPaths,
  publishedHelpArticles,
} from "./registry";

/**
 * Invariants of the frozen help registry: unique ids/slugs, every published
 * article fully written and pointing only at published targets, every
 * published article grouped exactly once on the help home, and the dashboard
 * path -> article mapping the header link relies on.
 */
describe("help registry", () => {
  it("has unique ids and slugs", () => {
    const ids = HELP_ARTICLES.map((a) => a.id);
    const slugs = HELP_ARTICLES.map((a) => a.slug);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(slugs).size).toBe(slugs.length);
  });

  it("uses only lowercase slug segments", () => {
    for (const article of HELP_ARTICLES) {
      expect(article.slug).toMatch(/^[a-z0-9-]+(\/[a-z0-9-]+)*$/);
    }
  });

  it("publishes fully written articles only", () => {
    expect(publishedHelpArticles().length).toBeGreaterThan(0);
    for (const article of publishedHelpArticles()) {
      expect(article.title.trim()).not.toBe("");
      expect(article.summary.trim()).not.toBe("");
      expect(article.owner.trim()).not.toBe("");
      expect(article.prerequisites.length).toBeGreaterThan(0);
      expect(article.steps.length).toBeGreaterThan(0);
      expect(article.verify.length).toBeGreaterThan(0);
      expect(article.commonErrors.length).toBeGreaterThan(0);
      for (const step of article.steps) {
        expect(step.title.trim()).not.toBe("");
        expect(step.body.length).toBeGreaterThan(0);
        for (const paragraph of step.body) {
          expect(paragraph.trim()).not.toBe("");
        }
      }
      for (const item of article.prerequisites) {
        expect(item.trim()).not.toBe("");
      }
      for (const item of article.verify) {
        expect(item.trim()).not.toBe("");
      }
      for (const error of article.commonErrors) {
        expect(error.problem.trim()).not.toBe("");
        expect(error.fix.trim()).not.toBe("");
      }
    }
  });

  it("stamps an ISO reviewedAt on every published article", () => {
    for (const article of publishedHelpArticles()) {
      expect(article.reviewedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(Number.isNaN(Date.parse(article.reviewedAt))).toBe(false);
    }
  });

  it("points nextId only at a published article (or nowhere)", () => {
    for (const article of publishedHelpArticles()) {
      if (article.nextId === null) continue;
      const next = HELP_ARTICLES.find((a) => a.id === article.nextId);
      expect(next?.status).toBe("published");
    }
  });

  it("keeps dashboardHref a plain /dashboard path (or null)", () => {
    for (const article of publishedHelpArticles()) {
      if (article.dashboardHref === null) continue;
      // Lowercase segments only: no [id] placeholder, no uuid, no query/hash.
      expect(article.dashboardHref).toMatch(/^\/dashboard(\/[a-z0-9-]+)*$/);
    }
  });

  it("covers every published article exactly once in HELP_SECTIONS", () => {
    const grouped = HELP_SECTIONS.flatMap((s) => s.articleIds);
    // Sections reference only existing ids.
    for (const id of grouped) {
      expect(HELP_ARTICLES.some((a) => a.id === id)).toBe(true);
    }
    expect(new Set(grouped).size).toBe(grouped.length);
    expect([...grouped].sort()).toEqual(
      publishedHelpArticles()
        .map((a) => a.id)
        .sort(),
    );
  });

  it("builds a duplicate-free sitemap from /help plus published hrefs", () => {
    const paths = helpSitemapPaths();
    // Derived straight from the raw registry, bypassing the helper under
    // test, so a helper that silently drops or invents a path fails here.
    const expected = [
      "/help",
      ...HELP_ARTICLES.filter((a) => a.status === "published").map(
        (a) => `/help/${a.slug}`,
      ),
    ];
    expect(paths[0]).toBe("/help");
    expect([...paths].sort()).toEqual([...expected].sort());
    expect(new Set(paths).size).toBe(paths.length);
  });
});

describe("helpArticleForDashboardPath", () => {
  const cases: [string | null, string | null][] = [
    ["/dashboard", "getting-started"],
    ["/dashboard/", "getting-started"],
    ["/dashboard/menu/create", "getting-started.first-menu"],
    ["/dashboard/menus", "menus"],
    ["/dashboard/menus/abc", "menus"],
    ["/dashboard/menus/abc/qr", "menus.share-qr"],
    ["/dashboard/orders", "orders.statuses"],
    ["/dashboard/pos", "pos.first-sale"],
    ["/dashboard/my-shift", "staff.my-shift"],
    ["/dashboard/employees", "staff"],
    ["/dashboard/cash-registers", "pos"],
    ["/dashboard/kitchen", null],
    ["/dashboard/inventory", null],
    ["/help", null],
    [null, null],
    ["/dashboard/orders?x=1", "orders.statuses"],
  ];

  it.each(cases)("maps %s -> %s", (pathname, expectedId) => {
    expect(helpArticleForDashboardPath(pathname)?.id ?? null).toBe(expectedId);
  });
});
