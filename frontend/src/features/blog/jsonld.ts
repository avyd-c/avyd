import { SITE_NAME, SITE_URL, canonicalUrl } from "@/features/seo/policy";
import type { BlogArticleDetail } from "./types";

/**
 * JSON-LD builders for the blog article page.
 *
 * `mainEntityOfPage` and the breadcrumb items go through `canonicalUrl`
 * so they always agree with the rendered canonical link; the cover image
 * is made absolute with `SITE_URL` for the same reason crawlers need it.
 */

export function buildArticleJsonLd(
  article: BlogArticleDetail,
  canonicalPath: string
): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: article.title,
    description: article.seoDescription ?? article.excerpt,
    ...(article.cover
      ? { image: [`${SITE_URL}${article.cover.url}`] }
      : {}),
    mainEntityOfPage: canonicalUrl(canonicalPath),
    datePublished: article.firstPublishedAt,
    ...(article.lastPublicContentChangeAt
      ? { dateModified: article.lastPublicContentChangeAt }
      : {}),
    inLanguage: "fa",
    author: {
      "@type": "Person",
      name: article.author.displayName,
    },
    publisher: {
      "@type": "Organization",
      name: SITE_NAME,
      logo: {
        "@type": "ImageObject",
        url: `${SITE_URL}/logo-128.png`,
      },
    },
  };
}

export function buildBreadcrumbJsonLd(
  items: { name: string; path: string }[]
): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: canonicalUrl(item.path),
    })),
  };
}

/**
 * Serialize for an inline `<script type="application/ld+json">`: escaping
 * `<` as a unicode escape keeps text that contains `</script>` from
 * breaking out of the script element. This is the one place blog content
 * is emitted as a string — everywhere else it renders as React text.
 */
export function serializeJsonLd(obj: unknown): string {
  return JSON.stringify(obj).replace(/</g, "\\u003c");
}
