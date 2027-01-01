import type { Metadata } from "next";
import {
  OG_IMAGES,
  SITE_NAME,
  SITE_URL,
  indexableMetadata,
} from "@/features/seo/policy";
import type { BlogArticleDetail, BlogCategoryDetail } from "./types";

/**
 * Metadata builders for the public blog.
 *
 * `indexableMetadata` hardcodes `openGraph.type: "website"`, so article
 * metadata is built here by hand — same fields, `type: "article"`, the
 * publish/modify times, and the cover as an absolute OG/Twitter image.
 */

export const BLOG_LIST_TITLE = "وبلاگ؛ منوی دیجیتال، صندوق و مدیریت کافه و رستوران";
export const BLOG_LIST_DESCRIPTION =
  "نوشته‌های آوید درباره منوی دیجیتال، صندوق، انبار و مشتریان رستوران و کافه";

export function blogListMetadata(categoriesCount?: number): Metadata {
  void categoriesCount;
  return indexableMetadata({
    title: BLOG_LIST_TITLE,
    description: BLOG_LIST_DESCRIPTION,
    path: "/blog",
  });
}

export function blogArticleMetadata(article: BlogArticleDetail): Metadata {
  const title = article.seoTitle ?? article.title;
  const description = article.seoDescription ?? article.excerpt;
  const path = `/blog/articles/${article.slug}`;
  const images = article.cover
    ? [
        {
          url: `${SITE_URL}${article.cover.url}`,
          width: article.cover.width,
          height: article.cover.height,
          alt: article.cover.alt,
        },
      ]
    : OG_IMAGES;

  return {
    title,
    description,
    alternates: { canonical: path },
    robots: { index: article.indexingPolicy === "index", follow: true },
    openGraph: {
      type: "article",
      locale: "fa_IR",
      siteName: SITE_NAME,
      title,
      description,
      url: path,
      publishedTime: article.firstPublishedAt,
      ...(article.lastPublicContentChangeAt
        ? { modifiedTime: article.lastPublicContentChangeAt }
        : {}),
      images,
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: images.map((image) => image.url),
    },
  };
}

export function blogCategoryMetadata(
  category: BlogCategoryDetail,
  page: number
): Metadata {
  const path =
    page > 1
      ? `/blog/category/${category.slug}?page=${page}`
      : `/blog/category/${category.slug}`;
  const base = indexableMetadata({
    title: category.name,
    description:
      category.description.trim() ||
      "نوشته‌های آوید دربارهٔ این موضوع در وبلاگ آوید",
    path,
  });
  // A non-indexable category keeps its self-canonical above (so crawlers
  // can read the noindex) but must not enter the index itself.
  return {
    ...base,
    robots: { index: category.indexable, follow: true },
  };
}
