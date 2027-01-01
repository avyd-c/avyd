import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { BookOpen } from "lucide-react";
import ArticleCard from "@/features/blog/ArticleCard";
import BlogPagination from "@/features/blog/BlogPagination";
import { blogListMetadata } from "@/features/blog/metadata";
import { parseBlogPageParam } from "@/features/blog/page-param";
import { getBlogCategories, getBlogListPage } from "@/features/blog/server-api";
import { formatNumber } from "@/libs/price";

/** Blog content is edited in the dashboard — never serve a stale list. */
export const dynamic = "force-dynamic";

export function generateMetadata(): Metadata {
  return blogListMetadata();
}

const CHIP_CLASS =
  "inline-flex max-w-full items-center gap-1.5 rounded-full border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-stone-700 dark:text-stone-300 px-3.5 py-1.5 text-sm font-medium shadow-sm hover:border-ember-500/30 hover:text-ember-700 dark:hover:text-ember-100 transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500 shrink-0";

export default async function BlogHomePage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string | string[] }>;
}) {
  const { page: rawPage } = await searchParams;
  const parsed = parseBlogPageParam(rawPage);
  if (parsed.kind === "page-one") permanentRedirect("/blog");
  if (parsed.kind === "invalid") notFound();

  const page = parsed.page;
  const [result, categoriesResult] = await Promise.all([
    getBlogListPage(page),
    getBlogCategories(),
  ]);
  // Out-of-range pages are a real 404; an unavailable backend throws and
  // the segment error boundary renders the error screen.
  if (result.status === "missing") notFound();
  if (result.status !== "ok") notFound();

  const { items, totalPages } = result.data;
  const categories =
    categoriesResult.status === "ok" ? categoriesResult.data : [];

  return (
    <main className="bg-sand-50 dark:bg-night-900 text-start pt-32 pb-20">
      <div className="max-w-7xl mx-auto px-4 md:px-10">
        <section className="text-center mb-12">
          <span className="inline-flex items-center gap-2 rounded-full bg-ember-100 dark:bg-ember-500/15 text-ember-700 dark:text-ember-100 px-4 py-1.5 text-sm font-medium mb-4">
            <BookOpen className="w-4 h-4" aria-hidden="true" />
            وبلاگ آوید
          </span>
          <h1 className="text-4xl md:text-5xl font-extrabold text-stone-900 dark:text-white leading-[1.3]">
            وبلاگ آوید
          </h1>
          <p className="text-stone-600 dark:text-stone-300 text-lg mt-4 max-w-2xl mx-auto leading-relaxed">
            نوشته‌ها و تجربه‌های آوید دربارهٔ منوی دیجیتال، صندوق، انبار و
            مشتریان رستوران و کافه؛ برای اینکه ادارهٔ کسب‌وکارتان ساده‌تر و
            دقیق‌تر شود.
          </p>
        </section>

        {categories.length > 0 && (
          <nav
            aria-label="دسته‌بندی‌های وبلاگ"
            className="flex flex-wrap items-center justify-center gap-2 mb-12 min-w-0"
          >
            {categories.map((category) => (
              <Link
                key={category.id}
                href={`/blog/category/${category.slug}`}
                className={CHIP_CLASS}
              >
                <span className="truncate">{category.name}</span>
                <span className="text-stone-500 dark:text-stone-400 shrink-0">
                  ({formatNumber(category.articleCount)})
                </span>
              </Link>
            ))}
          </nav>
        )}

        {items.length === 0 ? (
          <section className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-8 md:p-10 text-center max-w-2xl mx-auto">
            <BookOpen
              className="w-10 h-10 mx-auto mb-4 text-ember-600 dark:text-ember-200"
              aria-hidden="true"
            />
            <h2 className="text-xl font-bold text-stone-900 dark:text-white mb-2">
              هنوز نوشته‌ای منتشر نشده است
            </h2>
            <p className="text-sm text-stone-600 dark:text-stone-300 leading-relaxed mb-6">
              اولین نوشته‌های وبلاگ به‌زودی منتشر می‌شوند. تا آن زمان
              راهنمای قدم‌به‌قدم آوید را می‌توانید بخوانید.
            </p>
            <Link
              href="/help"
              className="inline-flex items-center px-6 py-2.5 rounded-full bg-gradient-to-l from-ember-500 to-ember-600 text-white font-semibold shadow-md hover:bg-ember-600 transition motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500 focus-visible:ring-offset-2 focus-visible:ring-offset-sand-50 dark:focus-visible:ring-offset-night-900"
            >
              مشاهده راهنمای آوید
            </Link>
          </section>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {items.map((article) => (
                <ArticleCard key={article.id} article={article} />
              ))}
            </div>
            <BlogPagination page={page} totalPages={totalPages} basePath="/blog" />
          </>
        )}
      </div>
    </main>
  );
}
