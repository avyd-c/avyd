import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { BookOpen, ChevronLeft } from "lucide-react";
import ArticleCard from "@/features/blog/ArticleCard";
import BlogPagination from "@/features/blog/BlogPagination";
import { blogCategoryMetadata } from "@/features/blog/metadata";
import { parseBlogPageParam } from "@/features/blog/page-param";
import { getBlogCategory } from "@/features/blog/server-api";
import { formatNumber } from "@/libs/price";
import { noindexMetadata } from "@/features/seo/policy";

/** Blog content is edited in the dashboard — never serve a stale category. */
export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ page?: string | string[] }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const { page: rawPage } = await searchParams;
  const parsed = parseBlogPageParam(rawPage);
  // The page itself permanent-redirects page-one and 404s invalid pages;
  // metadata for those URLs is never rendered.
  if (parsed.kind !== "ok") return {};

  const result = await getBlogCategory(slug, parsed.page);
  if (result.status === "missing") {
    return noindexMetadata({ title: "یافت نشد" });
  }
  if (result.status === "redirect") return {};
  return blogCategoryMetadata(result.data.category, parsed.page);
}

const BREADCRUMB_LINK_CLASS =
  "text-stone-600 dark:text-stone-300 hover:text-ember-600 dark:hover:text-ember-200 transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500 rounded-full px-1";

export default async function BlogCategoryPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ page?: string | string[] }>;
}) {
  const { slug } = await params;
  const { page: rawPage } = await searchParams;
  const parsed = parseBlogPageParam(rawPage);
  if (parsed.kind === "page-one") {
    // Raw param, not yet backend-validated: encode before interpolating.
    permanentRedirect(`/blog/category/${encodeURIComponent(slug)}`);
  }
  if (parsed.kind === "invalid") notFound();

  const page = parsed.page;
  const result = await getBlogCategory(slug, page);
  if (result.status === "missing") notFound();
  if (result.status === "redirect") {
    permanentRedirect(`/blog/category/${result.target.slug}`);
  }

  const { category, articles, pagination } = result.data;
  const basePath = `/blog/category/${category.slug}`;
  const separator = (
    <ChevronLeft
      className="w-4 h-4 shrink-0 text-stone-400 dark:text-stone-500"
      aria-hidden="true"
    />
  );

  return (
    <main className="bg-sand-50 dark:bg-night-900 text-start pt-32 pb-20">
      <div className="max-w-7xl mx-auto px-4 md:px-10">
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
            <li className="flex items-center gap-1.5" aria-hidden="true">
              {separator}
            </li>
            <li className="flex items-center gap-1.5 min-w-0">
              <span
                aria-current="page"
                className="font-medium text-ember-700 dark:text-ember-100 px-1 truncate max-w-full"
              >
                {category.name}
              </span>
            </li>
          </ol>
        </nav>

        <section className="text-center mb-12">
          <span className="inline-flex items-center gap-2 rounded-full bg-ember-100 dark:bg-ember-500/15 text-ember-700 dark:text-ember-100 px-4 py-1.5 text-sm font-medium mb-4">
            <BookOpen className="w-4 h-4" aria-hidden="true" />
            دسته‌بندی وبلاگ
          </span>
          <h1 className="text-4xl md:text-5xl font-extrabold text-stone-900 dark:text-white leading-[1.3] break-words">
            {category.name}
          </h1>
          {category.description.trim() && (
            <p className="text-stone-600 dark:text-stone-300 text-lg mt-4 max-w-2xl mx-auto leading-relaxed break-words">
              {category.description}
            </p>
          )}
          <p className="text-sm text-stone-500 dark:text-stone-400 mt-4">
            {`${formatNumber(category.articleCount)} نوشته در این دسته`}
          </p>
        </section>

        {articles.length === 0 ? (
          <section className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-8 md:p-10 text-center max-w-2xl mx-auto">
            <BookOpen
              className="w-10 h-10 mx-auto mb-4 text-ember-600 dark:text-ember-200"
              aria-hidden="true"
            />
            <h2 className="text-xl font-bold text-stone-900 dark:text-white mb-2">
              در این دسته هنوز نوشته‌ای نیست
            </h2>
            <p className="text-sm text-stone-600 dark:text-stone-300 leading-relaxed mb-6">
              نوشته‌های تازهٔ وبلاگ را در صفحهٔ اصلی وبلاگ پیدا می‌کنید.
            </p>
            <Link
              href="/blog"
              className="inline-flex items-center px-6 py-2.5 rounded-full bg-gradient-to-l from-ember-500 to-ember-600 text-white font-semibold shadow-md hover:bg-ember-600 transition motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500 focus-visible:ring-offset-2 focus-visible:ring-offset-sand-50 dark:focus-visible:ring-offset-night-900"
            >
              مشاهده همهٔ نوشته‌ها
            </Link>
          </section>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {articles.map((article) => (
                <ArticleCard key={article.id} article={article} />
              ))}
            </div>
            <BlogPagination
              page={pagination.page}
              totalPages={pagination.totalPages}
              basePath={basePath}
              label="صفحه‌بندی نوشته‌های این دسته"
            />
          </>
        )}
      </div>
    </main>
  );
}
