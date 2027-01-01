import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowLeft,
  CheckCircle,
  ChevronLeft,
  ListChecks,
  MessageSquareWarning,
} from "lucide-react";
import {
  HELP_SECTIONS,
  helpArticleById,
  helpArticleBySlug,
  helpHref,
  publishedHelpArticles,
  type HelpArticle,
} from "@/features/help/registry";
import { formatFaDateTime } from "@/features/order/constants";
import { formatNumber } from "@/libs/price";
import { canonicalUrl, indexableMetadata } from "@/features/seo/policy";

/** Only published articles exist; every other slug is a real 404. */
export const dynamicParams = false;

export function generateStaticParams(): { slug: string[] }[] {
  return publishedHelpArticles().map((article) => ({
    slug: article.slug.split("/"),
  }));
}

const AUDIENCE_LABELS: Record<HelpArticle["audience"], string> = {
  owner: "مالک کسب‌وکار",
  employee: "کارمند",
  customer: "مشتری",
  all: "همه",
};

const PLATFORM_LABELS: Record<HelpArticle["platform"], string> = {
  web: "وب",
  android: "اندروید",
  all: "وب و اندروید",
};

const cardClassName =
  "rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-6";

const chipClassName =
  "inline-flex items-center rounded-full bg-ember-100 dark:bg-ember-500/15 text-ember-700 dark:text-ember-100 px-3 py-1 text-xs font-medium";

function publishedArticle(slug: string): HelpArticle | null {
  const article = helpArticleBySlug(slug);
  return article && article.status === "published" ? article : null;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string[] }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const article = publishedArticle(slug.join("/"));
  if (!article) return {};
  const href = helpHref(article);
  return indexableMetadata({
    title: article.title,
    description: article.summary,
    path: href,
  });
}

export default async function HelpArticlePage({
  params,
}: {
  params: Promise<{ slug: string[] }>;
}) {
  const { slug } = await params;
  const article = publishedArticle(slug.join("/"));
  if (!article) notFound();

  const section = HELP_SECTIONS.find((s) =>
    s.articleIds.includes(article.id),
  );
  const nextArticle = article.nextId
    ? helpArticleById(article.nextId)
    : null;
  const siblings = (section?.articleIds ?? [])
    .map((id) => helpArticleById(id))
    .filter(
      (a): a is HelpArticle =>
        a !== null && a.id !== article.id && a.status === "published",
    );

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "خانه", item: canonicalUrl("/") },
      {
        "@type": "ListItem",
        position: 2,
        name: "راهنما",
        item: canonicalUrl("/help"),
      },
      ...(section
        ? [
            {
              "@type": "ListItem",
              position: 3,
              name: section.title,
              item: canonicalUrl(`/help#${section.id}`),
            },
          ]
        : []),
      {
        "@type": "ListItem",
        position: section ? 4 : 3,
        name: article.title,
        item: canonicalUrl(helpHref(article)),
      },
    ],
  };

  const breadcrumbLinkClassName =
    "text-stone-600 dark:text-stone-300 hover:text-ember-600 dark:hover:text-ember-200 transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500 rounded-full px-1";
  const separator = (
    <ChevronLeft
      className="w-4 h-4 shrink-0 text-stone-400 dark:text-stone-500"
      aria-hidden="true"
    />
  );

  return (
    <main className="bg-sand-50 dark:bg-night-900 text-start pt-32 pb-20">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <div className="mx-auto w-full max-w-4xl px-4 md:px-10">
        <nav
          aria-label="مسیر راهنما"
          className="flex flex-wrap items-center gap-1.5 text-sm mb-8"
        >
          <ol className="flex flex-wrap items-center gap-1.5">
            <li className="flex items-center gap-1.5">
              <Link href="/" className={breadcrumbLinkClassName}>
                خانه
              </Link>
            </li>
            <li className="flex items-center gap-1.5" aria-hidden="true">
              {separator}
            </li>
            <li className="flex items-center gap-1.5">
              <Link href="/help" className={breadcrumbLinkClassName}>
                راهنما
              </Link>
            </li>
            {section && (
              <>
                <li className="flex items-center gap-1.5" aria-hidden="true">
                  {separator}
                </li>
                <li className="flex items-center gap-1.5">
                  <span className="text-stone-600 dark:text-stone-300 px-1">
                    {section.title}
                  </span>
                </li>
              </>
            )}
            <li className="flex items-center gap-1.5" aria-hidden="true">
              {separator}
            </li>
            <li className="flex items-center gap-1.5">
              <span
                aria-current="page"
                className="font-medium text-ember-700 dark:text-ember-100 px-1"
              >
                {article.title}
              </span>
            </li>
          </ol>
        </nav>

        <h1 className="text-3xl md:text-4xl font-extrabold text-stone-900 dark:text-white leading-[1.4] mb-4">
          {article.title}
        </h1>
        <p className="text-stone-600 dark:text-stone-300 text-lg leading-relaxed mb-6">
          {article.summary}
        </p>

        <div className="flex flex-wrap items-center gap-2 mb-10">
          <span className={chipClassName}>
            {AUDIENCE_LABELS[article.audience]}
          </span>
          <span className={chipClassName}>
            {PLATFORM_LABELS[article.platform]}
          </span>
          <span className="text-xs text-stone-500 dark:text-stone-400">
            {`آخرین بازبینی: ${formatFaDateTime(article.reviewedAt, {
              monthName: true,
              dateOnly: true,
            })}`}
          </span>
        </div>

        <section className={`${cardClassName} mb-10`} aria-label="پیش‌نیازها">
          <h2 className="flex items-center gap-2 text-lg font-bold text-stone-900 dark:text-white mb-4">
            <ListChecks className="w-5 h-5 text-ember-600 dark:text-ember-200 shrink-0" />
            پیش‌نیازها
          </h2>
          <ul className="list-disc ps-5 space-y-2 text-sm text-stone-600 dark:text-stone-300 leading-relaxed">
            {article.prerequisites.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>

        <ol className="space-y-10 mb-10">
          {article.steps.map((step, index) => (
            <li
              key={step.title}
              id={`step-${index + 1}`}
              className="flex items-start gap-4 scroll-mt-32"
            >
              <span className="w-11 h-11 rounded-xl bg-ember-100 dark:bg-ember-500/15 text-ember-700 dark:text-ember-100 grid place-items-center font-bold shrink-0">
                {formatNumber(index + 1)}
              </span>
              <div className="flex-1 min-w-0">
                <h2 className="text-xl font-bold text-stone-900 dark:text-white leading-relaxed">
                  {step.title}
                </h2>
                <div className="space-y-3 mt-2">
                  {step.body.map((paragraph) => (
                    <p
                      key={paragraph}
                      className="text-stone-600 dark:text-stone-300 leading-relaxed"
                    >
                      {paragraph}
                    </p>
                  ))}
                </div>
              </div>
            </li>
          ))}
        </ol>

        <section
          className={`${cardClassName} mb-6`}
          aria-label="نتیجه را اینجا ببینید"
        >
          <h2 className="flex items-center gap-2 text-lg font-bold text-stone-900 dark:text-white mb-4">
            <CheckCircle className="w-5 h-5 text-green-500 dark:text-green-400 shrink-0" />
            نتیجه را اینجا ببینید
          </h2>
          <ul className="space-y-2.5">
            {article.verify.map((item) => (
              <li
                key={item}
                className="flex items-start gap-2 text-sm text-stone-600 dark:text-stone-300 leading-relaxed"
              >
                <CheckCircle className="w-4 h-4 mt-0.5 text-green-500 dark:text-green-400 shrink-0" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className={cardClassName} aria-label="خطاهای رایج">
          <h2 className="flex items-center gap-2 text-lg font-bold text-stone-900 dark:text-white mb-4">
            <MessageSquareWarning className="w-5 h-5 text-ember-600 dark:text-ember-200 shrink-0" />
            خطاهای رایج
          </h2>
          <ul className="space-y-5">
            {article.commonErrors.map((error) => (
              <li key={error.problem}>
                <p className="font-semibold text-stone-900 dark:text-white mb-1">
                  {error.problem}
                </p>
                <p className="text-sm text-stone-600 dark:text-stone-300 leading-relaxed">
                  {error.fix}
                </p>
              </li>
            ))}
          </ul>
        </section>

        <div className="mt-12 space-y-10">
          {article.dashboardHref && (
            <div>
              <Link
                href={article.dashboardHref}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-gradient-to-l from-ember-500 to-ember-600 text-white font-semibold shadow-md hover:bg-ember-600 transition motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500 focus-visible:ring-offset-2 focus-visible:ring-offset-sand-50 dark:focus-visible:ring-offset-night-900"
              >
                رفتن به بخش مربوطه در داشبورد
                <ArrowLeft className="w-4 h-4" />
              </Link>
            </div>
          )}

          {nextArticle && nextArticle.status === "published" ? (
            <Link
              href={helpHref(nextArticle)}
              className="group flex items-center gap-4 rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-6 hover:shadow-md hover:border-ember-500/30 transition-all motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500"
            >
              <span className="flex-1 min-w-0">
                <span className="block text-lg font-bold text-stone-900 dark:text-white mb-2">
                  {`گام بعدی: ${nextArticle.title}`}
                </span>
                <span className="block text-sm text-stone-600 dark:text-stone-300 leading-relaxed">
                  {nextArticle.summary}
                </span>
              </span>
              <ArrowLeft className="w-6 h-6 shrink-0 text-ember-600 dark:text-ember-200 group-hover:-translate-x-1 motion-reduce:group-hover:translate-x-0 transition-transform motion-reduce:transition-none" />
            </Link>
          ) : (
            <section
              className={cardClassName}
              aria-label="تماس با آوید"
            >
              <h2 className="text-lg font-bold text-stone-900 dark:text-white mb-2">
                سؤالی دارید؟
              </h2>
              <p className="text-sm text-stone-600 dark:text-stone-300 leading-relaxed mb-4">
                اگر در این مرحله به مشکلی خوردید، تیم پشتیبانی آوید پاسخ‌گوست.
              </p>
              <Link
                href="/contact"
                className="inline-flex items-center gap-2 text-ember-700 dark:text-ember-100 font-medium hover:underline underline-offset-4 transition motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500 rounded-full px-1 py-0.5"
              >
                با آوید در تماس باشید
                <ArrowLeft className="w-4 h-4" />
              </Link>
            </section>
          )}

          {siblings.length > 0 && (
            <nav aria-label="مقالات همین بخش">
              <h2 className="text-base font-bold text-stone-900 dark:text-white mb-3">
                مقالات همین بخش
              </h2>
              <div className="flex flex-wrap gap-2">
                {siblings.map((sibling) => (
                  <Link
                    key={sibling.id}
                    href={helpHref(sibling)}
                    className="inline-flex items-center rounded-full border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-stone-700 dark:text-stone-200 px-4 py-1.5 text-sm font-medium shadow-sm hover:border-ember-500/30 hover:text-ember-700 dark:hover:text-ember-100 transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500"
                  >
                    {sibling.title}
                  </Link>
                ))}
              </div>
            </nav>
          )}
        </div>
      </div>
    </main>
  );
}
