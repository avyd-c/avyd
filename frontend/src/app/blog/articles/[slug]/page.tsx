import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { ArrowLeft, ChevronLeft } from "lucide-react";
import ArticleCard from "@/features/blog/ArticleCard";
import ArticleBody from "@/features/blog/ArticleBody";
import { InlineContent } from "@/features/blog/ArticleBody";
import {
  buildArticleJsonLd,
  buildBreadcrumbJsonLd,
  serializeJsonLd,
} from "@/features/blog/jsonld";
import {
  extractHeadings,
  parseInline,
  parseMarkdown,
  type Inline,
} from "@/features/blog/markdown";
import { blogArticleMetadata } from "@/features/blog/metadata";
import { getBlogArticle } from "@/features/blog/server-api";
import { formatFaDateTime } from "@/features/order/constants";
import { noindexMetadata } from "@/features/seo/policy";

/** Blog content is edited in the dashboard — never serve a stale article. */
export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const result = await getBlogArticle(slug);
  // A missing article must stay crawlable so its noindex can be read.
  if (result.status === "missing") {
    return noindexMetadata({ title: "یافت نشد" });
  }
  if (result.status === "redirect") return {};
  return blogArticleMetadata(result.data);
}

const BREADCRUMB_LINK_CLASS =
  "text-stone-600 dark:text-stone-300 hover:text-ember-600 dark:hover:text-ember-200 transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500 rounded-full px-1";

const META_CHIP_CLASS =
  "inline-flex max-w-full items-center gap-1.5 rounded-full bg-ember-100 dark:bg-ember-500/15 text-ember-700 dark:text-ember-100 px-3 py-1 text-xs font-medium";

function formatDay(iso: string): string {
  return formatFaDateTime(iso, { monthName: true, dateOnly: true });
}

/**
 * TOC entries are links themselves, so heading inline content must never
 * contain another link/image — links degrade to their text.
 */
function tocInline(nodes: Inline[]): Inline[] {
  return nodes.map((node) => {
    if (node.type === "link") return { type: "text", value: node.text };
    if (node.type === "image") return { type: "text", value: node.alt };
    if (node.type === "bold" || node.type === "italic") {
      return { ...node, children: tocInline(node.children) };
    }
    return node;
  });
}

export default async function BlogArticlePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const result = await getBlogArticle(slug);
  if (result.status === "missing") notFound();
  if (result.status === "redirect") {
    permanentRedirect(`/blog/articles/${result.target.slug}`);
  }

  const article = result.data;
  const canonicalPath = `/blog/articles/${article.slug}`;
  const blocks = parseMarkdown(article.bodyMarkdown);
  const headings = extractHeadings(blocks);
  const showToc = headings.length >= 3;

  const updatedDay = article.lastPublicContentChangeAt
    ? formatDay(article.lastPublicContentChangeAt)
    : null;
  const showUpdated =
    updatedDay !== null && updatedDay !== formatDay(article.firstPublishedAt);

  const breadcrumbItems = [
    { name: "خانه", path: "/" },
    { name: "وبلاگ", path: "/blog" },
    ...(article.category
      ? [
          {
            name: article.category.name,
            path: `/blog/category/${article.category.slug}`,
          },
        ]
      : []),
    { name: article.title, path: canonicalPath },
  ];

  const separator = (
    <ChevronLeft
      className="w-4 h-4 shrink-0 text-stone-400 dark:text-stone-500"
      aria-hidden="true"
    />
  );

  const toc = showToc && (
    <aside
      aria-label="فهرست مطالب نوشته"
      className="order-first lg:order-last w-full lg:w-72 shrink-0 lg:sticky lg:top-32"
    >
      <nav
        aria-label="فهرست مطالب نوشته"
        className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-5 min-w-0"
      >
        <h2 className="text-sm font-bold text-stone-900 dark:text-white mb-3">
          در این نوشته
        </h2>
        <ol className="list-decimal ps-5 space-y-2 text-sm min-w-0">
          {headings.map((heading) => (
            <li
              key={heading.id}
              className={`min-w-0 break-words ${heading.level >= 3 ? "ps-3" : ""}`}
            >
              <a
                href={`#${heading.id}`}
                className="text-stone-600 dark:text-stone-300 hover:text-ember-700 dark:hover:text-ember-100 transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500 rounded-sm"
              >
                <InlineContent inline={tocInline(parseInline(heading.text))} />
              </a>
            </li>
          ))}
        </ol>
      </nav>
    </aside>
  );

  return (
    <main className="bg-sand-50 dark:bg-night-900 text-start pt-32 pb-20">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd(buildArticleJsonLd(article, canonicalPath)),
        }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd(buildBreadcrumbJsonLd(breadcrumbItems)),
        }}
      />
      <div className="mx-auto w-full max-w-6xl px-4 md:px-10">
        <nav aria-label="breadcrumb" className="mb-8 min-w-0">
          <ol className="flex flex-wrap items-center gap-1.5 text-sm">
            <li className="flex items-center gap-1.5 min-w-0">
              <Link href="/" className={BREADCRUMB_LINK_CLASS}>
                خانه
              </Link>
            </li>
            <li className="flex items-center gap-1.5" aria-hidden="true">
              {separator}
            </li>
            <li className="flex items-center gap-1.5 min-w-0">
              <Link href="/blog" className={BREADCRUMB_LINK_CLASS}>
                وبلاگ
              </Link>
            </li>
            {article.category && (
              <>
                <li className="flex items-center gap-1.5" aria-hidden="true">
                  {separator}
                </li>
                <li className="flex items-center gap-1.5 min-w-0">
                  <Link
                    href={`/blog/category/${article.category.slug}`}
                    className={BREADCRUMB_LINK_CLASS}
                  >
                    <span className="truncate">{article.category.name}</span>
                  </Link>
                </li>
              </>
            )}
            <li className="flex items-center gap-1.5" aria-hidden="true">
              {separator}
            </li>
            <li className="flex items-center gap-1.5 min-w-0">
              <span
                aria-current="page"
                className="font-medium text-ember-700 dark:text-ember-100 px-1 truncate max-w-full"
              >
                {article.title}
              </span>
            </li>
          </ol>
        </nav>

        <header className="max-w-3xl">
          <h1 className="text-3xl md:text-4xl font-extrabold text-stone-900 dark:text-white leading-[1.4] mb-4 break-words">
            {article.title}
          </h1>
          {article.excerpt && (
            <p className="text-stone-600 dark:text-stone-300 text-lg leading-relaxed mb-6 break-words">
              {article.excerpt}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2 mb-8 min-w-0">
            <span className={META_CHIP_CLASS}>
              <span className="truncate">{article.author.displayName}</span>
            </span>
            {article.category && (
              <Link
                href={`/blog/category/${article.category.slug}`}
                className={`${META_CHIP_CLASS} transition-colors motion-reduce:transition-none hover:bg-ember-200 dark:hover:bg-ember-500/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500`}
              >
                <span className="truncate">{article.category.name}</span>
              </Link>
            )}
            <span className="inline-flex max-w-full items-center gap-1.5 text-xs text-stone-500 dark:text-stone-400 px-1">
              انتشار:
              <time dateTime={article.firstPublishedAt}>
                {formatFaDateTime(article.firstPublishedAt, {
                  monthName: true,
                  dateOnly: true,
                })}
              </time>
            </span>
            {showUpdated && article.lastPublicContentChangeAt && (
              <span className="inline-flex max-w-full items-center gap-1.5 text-xs text-stone-500 dark:text-stone-400 px-1">
                به‌روزرسانی:
                <time dateTime={article.lastPublicContentChangeAt}>
                  {formatFaDateTime(article.lastPublicContentChangeAt, {
                    monthName: true,
                    dateOnly: true,
                  })}
                </time>
              </span>
            )}
          </div>
        </header>

        {article.cover && (
          <Image
            src={article.cover.url}
            alt={article.cover.alt}
            width={article.cover.width}
            height={article.cover.height}
            priority
            fetchPriority="high"
            sizes="(max-width: 768px) 100vw, 768px"
            className="w-full max-w-3xl h-auto rounded-2xl mb-10 bg-stone-100 dark:bg-white/5"
          />
        )}

        <div className="flex flex-col lg:flex-row gap-8 items-start min-w-0">
          {toc}
          <article className="order-last lg:order-first flex-1 min-w-0 w-full">
            <ArticleBody blocks={blocks} />
          </article>
        </div>

        {article.related.length > 0 && (
          <section aria-label="نوشته‌های مرتبط" className="mt-16">
            <h2 className="text-2xl font-bold text-stone-900 dark:text-white mb-6">
              نوشته‌های مرتبط
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {article.related.map((related) => (
                <ArticleCard key={related.id} article={related} titleAs="h3" />
              ))}
            </div>
          </section>
        )}

        <section
          aria-label="قدم بعدی در آوید"
          className="mt-16 rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-6 md:p-8"
        >
          <h2 className="text-xl font-bold text-stone-900 dark:text-white mb-2">
            از آوید بیشتر بدانید
          </h2>
          <p className="text-sm text-stone-600 dark:text-stone-300 leading-relaxed mb-6 max-w-2xl">
            راهنمای قدم‌به‌قدم آوید از ساخت اولین منو تا صندوق و شیفت را
            پوشش می‌دهد؛ امکانات کامل محصول را هم می‌توانید یک‌جا ببینید.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/help"
              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-gradient-to-l from-ember-500 to-ember-600 text-white font-semibold shadow-md hover:bg-ember-600 transition motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500 focus-visible:ring-offset-2 focus-visible:ring-offset-sand-50 dark:focus-visible:ring-offset-night-900"
            >
              راهنمای استفاده از آوید
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            </Link>
            <Link
              href="/features"
              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-full border border-ember-500 text-ember-700 dark:text-ember-200 font-semibold hover:bg-ember-500 hover:text-white dark:hover:text-white transition motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500"
            >
              مشاهده امکانات
            </Link>
          </div>
        </section>
      </div>
    </main>
  );
}
