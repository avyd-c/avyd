import type { MetadataRoute } from "next";
import { publishedHelpArticles, helpHref } from "@/features/help/registry";
import { INDEXABLE_STATIC_PATHS, canonicalUrl } from "@/features/seo/policy";
import { getBlogSitemapEntries } from "@/features/blog/server-api";

/**
 * The sitemap is generated per request: blog entries come live from the
 * backend (force-dynamic, no cache). A backend outage throws
 * `BlogUnavailableError` out of the sitemap route instead of emitting a
 * partial 200 XML that would silently drop published articles.
 */
export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const staticPages: MetadataRoute.Sitemap = INDEXABLE_STATIC_PATHS.map(
    (p) => ({
      url: canonicalUrl(p),
      changeFrequency: p === "/" ? ("weekly" as const) : ("monthly" as const),
      priority:
        p === "/" ? 1 : p === "/features" || p === "/pricing" ? 0.9 : 0.7,
    }),
  );

  // Help center: home (0.8, no lastModified) + published articles (0.7),
  // whose lastModified is the article's verified review date. Drafts never
  // appear — publishedHelpArticles() only returns published articles.
  const helpPages: MetadataRoute.Sitemap = [
    {
      url: canonicalUrl("/help"),
      changeFrequency: "monthly" as const,
      priority: 0.8,
    },
    ...publishedHelpArticles().map((article) => ({
      url: canonicalUrl(helpHref(article)),
      lastModified: article.reviewedAt,
      changeFrequency: "monthly" as const,
      priority: 0.7,
    })),
  ];

  // Blog entries carry no priority/changeFrequency: freshness comes from
  // the backend's lastmod alone. The /blog index itself joins only once
  // there is indexable blog content (a disabled/empty blog lists nothing).
  const blogEntries = await getBlogSitemapEntries();
  const blogPages: MetadataRoute.Sitemap = [
    ...(blogEntries.length > 0 ? [{ url: canonicalUrl("/blog") }] : []),
    ...blogEntries.map((entry) => ({
      url: canonicalUrl(entry.path),
      lastModified: entry.lastmod ?? undefined,
    })),
  ];

  return [...staticPages, ...helpPages, ...blogPages];
}
