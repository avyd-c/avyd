import { describe, expect, it } from "vitest";
import { SITE_URL } from "@/features/seo/policy";
import { buildArticleJsonLd, buildBreadcrumbJsonLd, serializeJsonLd } from "./jsonld";
import type { BlogArticleDetail } from "./types";

const UUID = "123e4567-e89b-42d3-a456-426614174000";

function article(overrides: Partial<BlogArticleDetail> = {}): BlogArticleDetail {
  return {
    id: "a1",
    slug: "menu-tips",
    title: "نکته‌های منو",
    excerpt: "خلاصهٔ نوشته",
    cover: {
      assetId: UUID,
      url: `/blog-media/${UUID}`,
      width: 1200,
      height: 630,
      alt: "تصویر کاور",
    },
    category: { slug: "menu", name: "منو" },
    authorDisplayName: "تیم آوید",
    firstPublishedAt: "2026-01-01T00:00:00.000Z",
    lastPublicContentChangeAt: null,
    bodyMarkdown: "# متن",
    seoTitle: null,
    seoDescription: null,
    indexingPolicy: "index",
    author: { displayName: "تیم آوید", bio: null },
    related: [],
    ...overrides,
  };
}

describe("buildArticleJsonLd", () => {
  it("builds a BlogPosting with an absolute cover image", () => {
    const ld = buildArticleJsonLd(article(), "/blog/articles/menu-tips");
    expect(ld["@type"]).toBe("BlogPosting");
    expect(ld.headline).toBe("نکته‌های منو");
    expect(ld.description).toBe("خلاصهٔ نوشته");
    expect(ld.image).toEqual([`${SITE_URL}/blog-media/${UUID}`]);
    expect(ld.mainEntityOfPage).toBe(`${SITE_URL}/blog/articles/menu-tips`);
    expect(ld.datePublished).toBe("2026-01-01T00:00:00.000Z");
    expect(ld.dateModified).toBeUndefined();
    expect(ld.inLanguage).toBe("fa");
    expect(ld.author).toEqual({ "@type": "Person", name: "تیم آوید" });
    expect(ld.publisher).toMatchObject({
      "@type": "Organization",
      name: "آوید",
      logo: { "@type": "ImageObject", url: `${SITE_URL}/logo-128.png` },
    });
  });

  it("prefers the SEO description and reports the public change date", () => {
    const ld = buildArticleJsonLd(
      article({
        seoDescription: "توضیح سئو",
        lastPublicContentChangeAt: "2026-02-01T00:00:00.000Z",
      }),
      "/blog/articles/menu-tips"
    );
    expect(ld.description).toBe("توضیح سئو");
    expect(ld.dateModified).toBe("2026-02-01T00:00:00.000Z");
  });

  it("omits the image when the article has no cover", () => {
    const ld = buildArticleJsonLd(
      article({ cover: null }),
      "/blog/articles/menu-tips"
    );
    expect(ld.image).toBeUndefined();
  });
});

describe("buildBreadcrumbJsonLd", () => {
  it("numbers the items and absolutizes their paths", () => {
    const ld = buildBreadcrumbJsonLd([
      { name: "خانه", path: "/" },
      { name: "وبلاگ", path: "/blog" },
      { name: "نکته‌های منو", path: "/blog/articles/menu-tips" },
    ]);
    expect(ld["@type"]).toBe("BreadcrumbList");
    expect(ld.itemListElement).toEqual([
      { "@type": "ListItem", position: 1, name: "خانه", item: `${SITE_URL}/` },
      {
        "@type": "ListItem",
        position: 2,
        name: "وبلاگ",
        item: `${SITE_URL}/blog`,
      },
      {
        "@type": "ListItem",
        position: 3,
        name: "نکته‌های منو",
        item: `${SITE_URL}/blog/articles/menu-tips`,
      },
    ]);
  });
});

describe("serializeJsonLd", () => {
  it("escapes `<` so embedded markup cannot break out of the script tag", () => {
    const out = serializeJsonLd({ title: "</script><script>alert(1)" });
    expect(out).not.toContain("</script>");
    expect(out).toContain("\\u003c");
    expect(JSON.parse(out)).toEqual({
      title: "</script><script>alert(1)",
    });
  });
});
