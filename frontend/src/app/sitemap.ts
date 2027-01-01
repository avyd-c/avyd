import type { MetadataRoute } from "next";
import { publishedHelpArticles, helpHref } from "@/features/help/registry";
import { INDEXABLE_STATIC_PATHS, canonicalUrl } from "@/features/seo/policy";

export default function sitemap(): MetadataRoute.Sitemap {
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

  return [...staticPages, ...helpPages];
}
