import { describe, expect, it } from "vitest";
import type { Metadata } from "next";
import { SITE_URL } from "@/features/seo/policy";
import {
  BLOG_LIST_TITLE,
  blogArticleMetadata,
  blogCategoryMetadata,
  blogListMetadata,
} from "./metadata";
import type { BlogArticleDetail, BlogCategoryDetail } from "./types";

const UUID = "123e4567-e89b-42d3-a456-426614174000";

function article(overrides: Partial<BlogArticleDetail> = {}): BlogArticleDetail {
  return {
    id: "a1",
    slug: "menu-tips",
    title: "عنوان نوشته",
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
    lastPublicContentChangeAt: "2026-02-01T00:00:00.000Z",
    bodyMarkdown: "# متن",
    seoTitle: null,
    seoDescription: null,
    indexingPolicy: "index",
    author: { displayName: "تیم آوید", bio: null },
    related: [],
    ...overrides,
  };
}

function og(meta: Metadata) {
  return meta.openGraph as Record<string, unknown>;
}

describe("blogListMetadata", () => {
  it("is indexable with the /blog canonical", () => {
    const meta = blogListMetadata();
    expect(meta.title).toBe(BLOG_LIST_TITLE);
    expect(meta.alternates?.canonical).toBe("/blog");
    expect(meta.robots).toEqual({ index: true, follow: true });
    expect(og(meta).type).toBe("website");
  });
});

describe("blogArticleMetadata", () => {
  it("uses the article canonical and OG article type with an absolute cover", () => {
    const meta = blogArticleMetadata(article());
    expect(meta.alternates?.canonical).toBe("/blog/articles/menu-tips");
    expect(meta.robots).toMatchObject({ index: true });
    const graph = og(meta);
    expect(graph.type).toBe("article");
    expect(graph.locale).toBe("fa_IR");
    expect(graph.siteName).toBe("آوید");
    expect(graph.url).toBe("/blog/articles/menu-tips");
    expect(graph.publishedTime).toBe("2026-01-01T00:00:00.000Z");
    expect(graph.modifiedTime).toBe("2026-02-01T00:00:00.000Z");
    expect(graph.images).toEqual([
      {
        url: `${SITE_URL}/blog-media/${UUID}`,
        width: 1200,
        height: 630,
        alt: "تصویر کاور",
      },
    ]);
    const twitter = meta.twitter as Record<string, unknown>;
    expect(twitter.card).toBe("summary_large_image");
    expect(twitter.images).toEqual([`${SITE_URL}/blog-media/${UUID}`]);
  });

  it("prefers seoTitle/seoDescription when present", () => {
    const meta = blogArticleMetadata(
      article({ seoTitle: "عنوان سئو", seoDescription: "توضیح سئو" })
    );
    expect(meta.title).toBe("عنوان سئو");
    expect(meta.description).toBe("توضیح سئو");
    expect(og(meta).title).toBe("عنوان سئو");
  });

  it("marks a noindex article as non-indexed", () => {
    const meta = blogArticleMetadata(article({ indexingPolicy: "noindex" }));
    expect(meta.robots).toMatchObject({ index: false });
    expect(meta.alternates?.canonical).toBe("/blog/articles/menu-tips");
  });

  it("falls back to the shared OG image without a cover", () => {
    const meta = blogArticleMetadata(article({ cover: null }));
    const images = og(meta).images as { url: string }[];
    expect(images[0]?.url).toBe("/logo.png");
  });
});

describe("blogCategoryMetadata", () => {
  const category: BlogCategoryDetail = {
    slug: "menu",
    name: "منو",
    description: "نوشته‌های منو",
    indexable: true,
    articleCount: 3,
  };

  it("self-canonicals page 2 with ?page=", () => {
    const meta = blogCategoryMetadata(category, 2);
    expect(meta.alternates?.canonical).toBe("/blog/category/menu?page=2");
    expect(og(meta).url).toBe("/blog/category/menu?page=2");
    expect(meta.robots).toMatchObject({ index: true });
  });

  it("keeps the clean path on page 1", () => {
    const meta = blogCategoryMetadata(category, 1);
    expect(meta.alternates?.canonical).toBe("/blog/category/menu");
  });

  it("is noindex for a non-indexable category but keeps its canonical", () => {
    const meta = blogCategoryMetadata({ ...category, indexable: false }, 1);
    expect(meta.robots).toMatchObject({ index: false });
    expect(meta.alternates?.canonical).toBe("/blog/category/menu");
  });
});
