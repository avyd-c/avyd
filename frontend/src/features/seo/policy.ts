import type { Metadata } from "next";

export const SITE_URL = "https://avyd.ir";
export const SITE_NAME = "آوید";

/**
 * Shared OG base. Next.js replaces (not merges) `openGraph` when a child
 * segment defines it, so every page-level OG must carry these fields itself
 * or type/siteName/locale/images silently disappear from the served HTML.
 * The root layout imports the same constants — one source, no drift.
 */
export const OG_IMAGES: Array<{ url: string; width: number; height: number; alt: string }> = [
  { url: "/logo.png", width: 1536, height: 1536, alt: "آوید" },
];

/** Public indexable pages (help paths are added by sitemap.ts from the registry). */
export const INDEXABLE_STATIC_PATHS = ["/", "/features", "/pricing", "/about", "/contact", "/terms"] as const;

/**
 * Crawl-reduction only (robots.txt is NOT secrecy and NOT de-indexing).
 * Only token/personal/API paths belong here. Pages that must stay crawlable
 * so Google can read their noindex (login, employee login, demo, dashboard
 * shell, public menus) must NEVER appear here. The /admin/ shell is not a
 * frontend route at all: its noindex comes from X-Robots-Tag in
 * admin/nginx-admin.conf, so it deliberately does not appear in this list.
 */
export const ROBOTS_DISALLOW = ["/api/", "/orders/", "/order/", "/complaint/", "/subscription/callback"] as const;

/** Frontend pages that are crawlable but must stay out of the index. */
export const CRAWLABLE_NOINDEX_PATHS = ["/login", "/employee/login", "/demo", "/dashboard", "/menu/"] as const;

export function canonicalUrl(path: string): string {
  return path === "/" ? `${SITE_URL}/` : `${SITE_URL}${path}`;
}

/** Indexable page metadata: own canonical, explicit index/follow, OG url/title/description. */
export function indexableMetadata(input: {
  title: string;
  description: string;
  path: string;
  /** Short share text when the meta description is too long for OG cards. */
  ogDescription?: string;
}): Metadata {
  return {
    title: input.title,
    description: input.description,
    alternates: { canonical: input.path },
    robots: { index: true, follow: true },
    openGraph: {
      type: "website",
      locale: "fa_IR",
      siteName: SITE_NAME,
      images: OG_IMAGES,
      title: input.title,
      description: input.ogDescription ?? input.description,
      url: input.path,
    },
    // Twitter falls back to og:* only when twitter:* is absent; without this
    // block every subpage would inherit the root layout's home twitter card.
    twitter: {
      card: "summary_large_image",
      title: input.title,
      description: input.ogDescription ?? input.description,
      images: OG_IMAGES.map((image) => image.url),
    },
  };
}

/** Non-indexed page metadata: canonical explicitly cleared (never inherit "/"), single robots directive. */
export function noindexMetadata(input?: { title?: string; description?: string; follow?: boolean }): Metadata {
  return {
    ...(input?.title ? { title: input.title } : {}),
    ...(input?.description ? { description: input.description } : {}),
    alternates: { canonical: null },
    robots: { index: false, follow: input?.follow ?? false },
  };
}
