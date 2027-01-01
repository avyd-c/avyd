import { describe, expect, it } from "vitest";
import {
  CRAWLABLE_NOINDEX_PATHS,
  INDEXABLE_STATIC_PATHS,
  OG_IMAGES,
  ROBOTS_DISALLOW,
  SITE_NAME,
  canonicalUrl,
  indexableMetadata,
  noindexMetadata,
} from "./policy";

describe("canonicalUrl", () => {
  it("keeps the trailing slash for the home page", () => {
    expect(canonicalUrl("/")).toBe("https://avyd.ir/");
  });

  it("joins the site url and the path without a trailing slash", () => {
    expect(canonicalUrl("/pricing")).toBe("https://avyd.ir/pricing");
  });
});

describe("INDEXABLE_STATIC_PATHS", () => {
  it("contains the public indexable pages including /terms", () => {
    expect(INDEXABLE_STATIC_PATHS).toContain("/terms");
    expect(INDEXABLE_STATIC_PATHS).toContain("/");
    expect(INDEXABLE_STATIC_PATHS).toContain("/features");
    expect(INDEXABLE_STATIC_PATHS).toContain("/pricing");
    expect(INDEXABLE_STATIC_PATHS).toContain("/about");
    expect(INDEXABLE_STATIC_PATHS).toContain("/contact");
  });

  it("excludes login, demo, dashboard and public menus", () => {
    expect(INDEXABLE_STATIC_PATHS).not.toContain("/login");
    expect(INDEXABLE_STATIC_PATHS).not.toContain("/demo");
    expect(INDEXABLE_STATIC_PATHS).not.toContain("/dashboard");
    expect(
      INDEXABLE_STATIC_PATHS.some((path) => path.startsWith("/menu/")),
    ).toBe(false);
    expect(
      INDEXABLE_STATIC_PATHS.some((path) => path.startsWith("/menu")),
    ).toBe(false);
  });
});

describe("ROBOTS_DISALLOW", () => {
  it("contains exactly the sensitive token/personal/API paths", () => {
    expect(ROBOTS_DISALLOW).toEqual([
      "/api/",
      "/orders/",
      "/order/",
      "/complaint/",
      "/subscription/callback",
    ]);
  });

  it("never prefix-matches an indexable path", () => {
    const isPrefixMatched = (path: string, disallow: string): boolean =>
      path === disallow || path.startsWith(disallow);

    for (const path of INDEXABLE_STATIC_PATHS) {
      for (const disallow of ROBOTS_DISALLOW) {
        expect(
          isPrefixMatched(path, disallow),
          `${path} must not be disallowed by ${disallow}`,
        ).toBe(false);
      }
    }
  });

  it("never prefix-matches a crawlable noindex path", () => {
    const isPrefixMatched = (path: string, disallow: string): boolean =>
      path === disallow || path.startsWith(disallow);

    for (const path of CRAWLABLE_NOINDEX_PATHS) {
      for (const disallow of ROBOTS_DISALLOW) {
        expect(
          isPrefixMatched(path, disallow),
          `${path} must not be disallowed by ${disallow}`,
        ).toBe(false);
      }
    }
  });
});

describe("CRAWLABLE_NOINDEX_PATHS", () => {
  it("lists the pages that must stay crawlable but out of the index", () => {
    expect(CRAWLABLE_NOINDEX_PATHS).toContain("/login");
    expect(CRAWLABLE_NOINDEX_PATHS).toContain("/employee/login");
    expect(CRAWLABLE_NOINDEX_PATHS).toContain("/demo");
    expect(CRAWLABLE_NOINDEX_PATHS).toContain("/dashboard");
    // /admin/ is not a frontend route (admin SPA container owns its
    // X-Robots-Tag) — it must not reappear in this frontend-only list.
    expect(CRAWLABLE_NOINDEX_PATHS).not.toContain("/admin");
    expect(CRAWLABLE_NOINDEX_PATHS).toContain("/menu/");
  });
});

describe("noindexMetadata", () => {
  it("defaults to noindex/nofollow with the canonical cleared", () => {
    const metadata = noindexMetadata();
    expect(metadata.robots).toEqual({ index: false, follow: false });
    expect(metadata.alternates?.canonical).toBeNull();
  });

  it("honours follow: true for crawlable noindex pages", () => {
    const metadata = noindexMetadata({ follow: true });
    expect(metadata.robots).toEqual({ index: false, follow: true });
    expect(metadata.alternates?.canonical).toBeNull();
  });
});

describe("indexableMetadata", () => {
  it("sets own canonical and explicit index/follow", () => {
    const metadata = indexableMetadata({
      title: "قیمت",
      description: "توضیح",
      path: "/pricing",
    });
    expect(metadata.alternates?.canonical).toBe("/pricing");
    expect(metadata.robots).toEqual({ index: true, follow: true });
  });

  it("carries the full OG base (Next replaces, not merges, openGraph)", () => {
    const metadata = indexableMetadata({
      title: "قیمت",
      description: "توضیح",
      path: "/pricing",
    });
    expect(metadata.openGraph).toMatchObject({
      type: "website",
      locale: "fa_IR",
      siteName: SITE_NAME,
      images: OG_IMAGES,
      title: "قیمت",
      description: "توضیح",
      url: "/pricing",
    });
  });

  it("mirrors twitter so subpages never inherit the home twitter card", () => {
    const metadata = indexableMetadata({
      title: "قیمت",
      description: "توضیح متا",
      path: "/pricing",
      ogDescription: "توضیح کوتاه اشتراک",
    });
    expect(metadata.openGraph).toMatchObject({
      description: "توضیح کوتاه اشتراک",
    });
    expect(metadata.twitter).toMatchObject({
      card: "summary_large_image",
      title: "قیمت",
      description: "توضیح کوتاه اشتراک",
      images: OG_IMAGES.map((image) => image.url),
    });
    expect(metadata.description).toBe("توضیح متا");
  });
});
