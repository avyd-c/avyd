import { cache } from "react";
import { resolveServerApiBase } from "@/libs/public-menu";
import type {
  BlogArticleDetail,
  BlogCard,
  BlogCategoryDetail,
  BlogCategoryListItem,
  BlogCategoryPageData,
  BlogPaginationMeta,
  BlogSitemapEntry,
} from "./types";

/**
 * Server-side client for the public blog API.
 *
 * These run only on the server (pages, metadata, sitemap): they talk to the
 * backend directly via `resolveServerApiBase()` (compose: `backend:5000`),
 * never send cookies/auth, and always fetch `no-store` — blog content is
 * edited in the dashboard and must never serve stale HTML. Every export is
 * wrapped in React `cache()` so `generateMetadata` and the page share one
 * request per render.
 *
 * Failure contract: 404 is the only "content does not exist" signal
 * (`{ status: "missing" }`); a redirect payload stays a redirect; every
 * other failure — network error, 5xx, malformed JSON, unexpected shape —
 * throws `BlogUnavailableError` so the segment `error.tsx` renders a real
 * error screen instead of soft/empty content.
 */

export class BlogUnavailableError extends Error {
  constructor(message = "وبلاگ موقتاً در دسترس نیست") {
    super(message);
    this.name = "BlogUnavailableError";
  }
}

export type BlogResult<T> =
  | { status: "ok"; data: T }
  | { status: "missing" }
  | {
      status: "redirect";
      target: { type: "article" | "category"; slug: string };
    };

export interface BlogListPageData {
  items: BlogCard[];
  total: number;
  page: number;
  pageSize: 12;
  totalPages: number;
}

const PAGE_SIZE = 12;
const SITEMAP_PAGE_SIZE = 500;
const SITEMAP_MAX_PAGES = 100;

type Envelope = { data: unknown; meta: Record<string, unknown> | undefined };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function unavailable(): never {
  throw new BlogUnavailableError();
}

async function requestBlog(path: string): Promise<Envelope | null> {
  const base = resolveServerApiBase();
  let res: Response;
  try {
    res = await fetch(`${base}${path}`, {
      cache: "no-store",
      headers: { "Accept-Language": "fa" },
    });
  } catch {
    return unavailable();
  }

  if (res.status === 404) return null;
  if (!res.ok) return unavailable();

  let body: unknown;
  try {
    body = await res.json();
  } catch {
    return unavailable();
  }

  if (!isRecord(body) || !("data" in body)) return unavailable();
  if (body.meta !== undefined && !isRecord(body.meta)) return unavailable();
  return {
    data: body.data,
    meta: body.meta as Record<string, unknown> | undefined,
  };
}

function isBlogCard(value: unknown): value is BlogCard {
  if (!isRecord(value)) return false;
  if (
    typeof value.id !== "string" ||
    typeof value.slug !== "string" ||
    typeof value.title !== "string" ||
    typeof value.excerpt !== "string" ||
    typeof value.authorDisplayName !== "string" ||
    typeof value.firstPublishedAt !== "string" ||
    !(
      value.lastPublicContentChangeAt === null ||
      typeof value.lastPublicContentChangeAt === "string"
    )
  ) {
    return false;
  }
  if (value.cover !== null) {
    if (!isRecord(value.cover)) return false;
    if (
      typeof value.cover.assetId !== "string" ||
      typeof value.cover.url !== "string" ||
      !isFiniteNumber(value.cover.width) ||
      !isFiniteNumber(value.cover.height) ||
      typeof value.cover.alt !== "string"
    ) {
      return false;
    }
  }
  if (value.category !== null) {
    if (!isRecord(value.category)) return false;
    if (
      typeof value.category.slug !== "string" ||
      typeof value.category.name !== "string"
    ) {
      return false;
    }
  }
  return true;
}

function blogCards(value: unknown): BlogCard[] {
  if (!Array.isArray(value) || !value.every(isBlogCard)) unavailable();
  return value as BlogCard[];
}

function metaNumber(
  meta: Record<string, unknown> | undefined,
  key: string
): number {
  const value = meta?.[key];
  if (!isFiniteNumber(value)) unavailable();
  return value as number;
}

const fetchBlogListPage = async (
  page: number
): Promise<BlogResult<BlogListPageData>> => {
  const envelope = await requestBlog(
    `/blog/public/articles?page=${page}`
  );
  if (!envelope) return { status: "missing" };

  const items = blogCards(envelope.data);
  const total = metaNumber(envelope.meta, "total");
  const metaPage = envelope.meta?.page;
  return {
    status: "ok",
    data: {
      items,
      total,
      page: isFiniteNumber(metaPage) ? metaPage : page,
      pageSize: PAGE_SIZE,
      totalPages: Math.ceil(total / PAGE_SIZE),
    },
  };
};

export const getBlogListPage = cache(fetchBlogListPage);

const fetchBlogArticle = async (
  slug: string
): Promise<BlogResult<BlogArticleDetail>> => {
  const envelope = await requestBlog(
    `/blog/public/articles/${encodeURIComponent(slug)}`
  );
  if (!envelope) return { status: "missing" };

  const data = envelope.data;
  if (!isRecord(data) || typeof data.kind !== "string") unavailable();

  if (data.kind === "redirect") {
    if (
      !isRecord(data.target) ||
      data.target.type !== "article" ||
      typeof data.target.slug !== "string"
    ) {
      unavailable();
    }
    return {
      status: "redirect",
      target: {
        type: "article",
        slug: (data.target as { slug: string }).slug,
      },
    };
  }

  if (data.kind !== "article" || !isBlogCard(data.article)) unavailable();
  const raw = data.article as unknown as Record<string, unknown>;
  if (
    typeof raw.bodyMarkdown !== "string" ||
    !(raw.seoTitle === null || typeof raw.seoTitle === "string") ||
    !(raw.seoDescription === null || typeof raw.seoDescription === "string") ||
    !(raw.indexingPolicy === "index" || raw.indexingPolicy === "noindex") ||
    !isRecord(raw.author) ||
    typeof raw.author.displayName !== "string" ||
    !(raw.author.bio === null || typeof raw.author.bio === "string") ||
    !Array.isArray(raw.related) ||
    !raw.related.every(isBlogCard)
  ) {
    unavailable();
  }
  return {
    status: "ok",
    data: raw as unknown as BlogArticleDetail,
  };
};

export const getBlogArticle = cache(fetchBlogArticle);

const fetchBlogCategories = async (): Promise<
  BlogResult<BlogCategoryListItem[]>
> => {
  const envelope = await requestBlog("/blog/public/categories");
  if (!envelope) return { status: "missing" };

  const data = envelope.data;
  if (!Array.isArray(data)) unavailable();
  for (const item of data) {
    if (
      !isRecord(item) ||
      typeof item.id !== "string" ||
      typeof item.slug !== "string" ||
      typeof item.name !== "string" ||
      typeof item.description !== "string" ||
      !isFiniteNumber(item.articleCount)
    ) {
      unavailable();
    }
  }
  return { status: "ok", data: data as BlogCategoryListItem[] };
};

export const getBlogCategories = cache(fetchBlogCategories);

const fetchBlogCategory = async (
  slug: string,
  page: number
): Promise<BlogResult<BlogCategoryPageData>> => {
  const envelope = await requestBlog(
    `/blog/public/categories/${encodeURIComponent(slug)}?page=${page}`
  );
  if (!envelope) return { status: "missing" };

  const data = envelope.data;
  if (!isRecord(data) || typeof data.kind !== "string") unavailable();

  if (data.kind === "redirect") {
    if (
      !isRecord(data.target) ||
      data.target.type !== "category" ||
      typeof data.target.slug !== "string"
    ) {
      unavailable();
    }
    return {
      status: "redirect",
      target: {
        type: "category",
        slug: (data.target as { slug: string }).slug,
      },
    };
  }

  if (data.kind !== "ok") unavailable();
  const category = data.category;
  const pagination = data.pagination;
  if (
    !isRecord(category) ||
    typeof category.slug !== "string" ||
    typeof category.name !== "string" ||
    typeof category.description !== "string" ||
    typeof category.indexable !== "boolean" ||
    !isFiniteNumber(category.articleCount) ||
    !isRecord(pagination) ||
    !isFiniteNumber(pagination.page) ||
    !isFiniteNumber(pagination.pageSize) ||
    !isFiniteNumber(pagination.total) ||
    !isFiniteNumber(pagination.totalPages)
  ) {
    unavailable();
  }
  return {
    status: "ok",
    data: {
      category: category as unknown as BlogCategoryDetail,
      articles: blogCards(data.articles),
      pagination: pagination as unknown as BlogPaginationMeta,
    },
  };
};

export const getBlogCategory = cache(fetchBlogCategory);

const fetchBlogSitemapEntries = async (): Promise<BlogSitemapEntry[]> => {
  const entries: BlogSitemapEntry[] = [];

  for (let page = 1; page <= SITEMAP_MAX_PAGES; page += 1) {
    const envelope = await requestBlog(
      `/blog/public/sitemap?page=${page}&pageSize=${SITEMAP_PAGE_SIZE}`
    );
    // A missing sitemap on page 1 means the public blog is switched off
    // (BLOG_PUBLIC_ENABLED=false): no blog entries, and the sitemap route
    // itself stays healthy with the static/help URLs. A missing later page
    // is an outage: a partial 200 XML would silently drop articles.
    if (!envelope) {
      if (page === 1) return [];
      unavailable();
    }

    const data = envelope.data;
    if (!Array.isArray(data)) unavailable();
    for (const item of data) {
      if (
        !isRecord(item) ||
        typeof item.path !== "string" ||
        !(item.lastmod === null || typeof item.lastmod === "string")
      ) {
        unavailable();
      }
    }
    const total = metaNumber(envelope.meta, "total");
    entries.push(...(data as BlogSitemapEntry[]));

    if (data.length === 0 || entries.length >= total) break;
  }

  return entries;
};

export const getBlogSitemapEntries = cache(fetchBlogSitemapEntries);
