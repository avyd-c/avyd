import Image from "next/image";
import Link from "next/link";
import { BookOpen } from "lucide-react";
import { formatFaDateTime } from "@/features/order/constants";
import type { BlogCard } from "./types";

/**
 * One blog card, shared by the list, category and related-articles grids.
 * The cover is the contract image (`/blog-media/<uuid>`) with its real
 * dimensions; without one a solid placeholder tile keeps the grid rhythm.
 */
export default function ArticleCard({
  article,
  titleAs = "h2",
}: {
  article: BlogCard;
  /** Card titles are h2 on list pages, h3 under a section heading. */
  titleAs?: "h2" | "h3";
}) {
  const href = `/blog/articles/${article.slug}`;
  const TitleTag = titleAs;

  return (
    <article className="group flex flex-col overflow-hidden rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm hover:shadow-md hover:border-ember-500/30 transition-all motion-reduce:transition-none min-w-0 h-full">
      {article.cover ? (
        <Link
          href={href}
          aria-label={article.title}
          className="block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500 focus-visible:ring-inset"
        >
          <Image
            src={article.cover.url}
            alt={article.cover.alt}
            width={article.cover.width}
            height={article.cover.height}
            sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
            className="h-48 w-full object-cover bg-stone-100 dark:bg-white/5"
          />
        </Link>
      ) : (
        <div
          aria-hidden="true"
          className="h-48 w-full bg-ember-50 dark:bg-white/5 grid place-items-center"
        >
          <BookOpen className="w-10 h-10 text-ember-600 dark:text-ember-200" />
        </div>
      )}

      <div className="flex flex-col gap-3 p-5 flex-1 min-w-0">
        {article.category && (
          <Link
            href={`/blog/category/${article.category.slug}`}
            className="inline-flex max-w-full items-center self-start rounded-full bg-ember-100 dark:bg-ember-500/15 text-ember-700 dark:text-ember-100 px-3 py-1 text-xs font-medium hover:bg-ember-200 dark:hover:bg-ember-500/25 transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500"
          >
            <span className="truncate">{article.category.name}</span>
          </Link>
        )}

        <TitleTag className="text-lg font-bold text-stone-900 dark:text-white leading-relaxed min-w-0">
          <Link
            href={href}
            className="line-clamp-2 break-words hover:text-ember-700 dark:hover:text-ember-100 transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500 rounded-sm"
          >
            {article.title}
          </Link>
        </TitleTag>

        {article.excerpt && (
          <p className="text-sm text-stone-600 dark:text-stone-300 leading-relaxed line-clamp-3 break-words min-w-0">
            {article.excerpt}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-stone-500 dark:text-stone-400 mt-auto pt-1 min-w-0">
          <span className="truncate max-w-full">
            {article.authorDisplayName}
          </span>
          <span aria-hidden="true" className="shrink-0">
            •
          </span>
          <time dateTime={article.firstPublishedAt}>
            {formatFaDateTime(article.firstPublishedAt, {
              monthName: true,
              dateOnly: true,
            })}
          </time>
        </div>
      </div>
    </article>
  );
}
