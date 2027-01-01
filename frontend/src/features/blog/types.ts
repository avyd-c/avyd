/**
 * Wire types of the public blog API (`/blog/public/*`).
 *
 * This is the locked backend contract the SSR pages render against: every
 * card is already public-safe (drafts/archived content never reaches here),
 * `category` is null unless the category is ready, and cover paths are
 * site-relative (`/blog-media/<uuid>`) — made absolute only for OG/JSON-LD
 * through `SITE_URL` in `features/seo/policy.ts`.
 */

export interface BlogCover {
  assetId: string;
  /** Site-relative path, e.g. `/blog-media/<uuid>`. */
  url: string;
  width: number;
  height: number;
  alt: string;
}

export interface BlogCategoryRef {
  slug: string;
  name: string;
}

export interface BlogCard {
  id: string;
  slug: string;
  title: string;
  excerpt: string;
  cover: BlogCover | null;
  /** Null unless the category is ready to be public. */
  category: BlogCategoryRef | null;
  authorDisplayName: string;
  /** ISO timestamp of the first publication. */
  firstPublishedAt: string;
  /** ISO timestamp of the last public content change, when it differs. */
  lastPublicContentChangeAt: string | null;
}

export type BlogIndexingPolicy = "index" | "noindex";

export interface BlogArticleAuthor {
  displayName: string;
  bio: string | null;
}

export interface BlogArticleDetail extends BlogCard {
  bodyMarkdown: string;
  seoTitle: string | null;
  seoDescription: string | null;
  indexingPolicy: BlogIndexingPolicy;
  author: BlogArticleAuthor;
  related: BlogCard[];
}

/** `GET /blog/public/articles/:slug` payload. */
export type BlogArticlePayload =
  | { kind: "article"; article: BlogArticleDetail }
  | {
      kind: "redirect";
      target: { type: "article"; slug: string };
    };

export interface BlogCategoryListItem {
  id: string;
  slug: string;
  name: string;
  description: string;
  articleCount: number;
}

export interface BlogCategoryDetail {
  slug: string;
  name: string;
  description: string;
  indexable: boolean;
  articleCount: number;
}

export interface BlogPaginationMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

/** `GET /blog/public/categories/:slug` payload. */
export type BlogCategoryPayload =
  | {
      kind: "ok";
      category: BlogCategoryDetail;
      articles: BlogCard[];
      pagination: BlogPaginationMeta;
    }
  | {
      kind: "redirect";
      target: { type: "category"; slug: string };
    };

/** Category page data once the payload's redirect case is unwrapped. */
export interface BlogCategoryPageData {
  category: BlogCategoryDetail;
  articles: BlogCard[];
  pagination: BlogPaginationMeta;
}

export interface BlogSitemapEntry {
  path: string;
  lastmod: string | null;
}
