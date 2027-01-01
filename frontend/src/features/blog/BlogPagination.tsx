import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { formatNumber } from "@/libs/price";
import { pageHref, paginationWindow } from "./pagination";

/**
 * Real-anchor pagination for the blog lists (SSR: no client state).
 * RTL mapping matches the dashboard `Pagination`: ChevronRight is
 * "previous", ChevronLeft is "next". Disabled ends render as inert
 * spans so the control row never shifts between pages.
 */

const CONTROL_CLASS =
  "inline-flex items-center justify-center min-w-9 min-h-9 p-2 rounded-lg border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-stone-700 dark:text-stone-300 text-sm shadow-sm transition-all motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500 shrink-0";
const ENABLED_CLASS =
  "hover:border-ember-500/30 hover:text-ember-700 dark:hover:text-ember-100 active:scale-[0.97] motion-reduce:active:scale-100 cursor-pointer";
const DISABLED_CLASS = "opacity-40 cursor-not-allowed";

export default function BlogPagination({
  page,
  totalPages,
  basePath,
  label = "صفحه‌بندی وبلاگ",
}: {
  page: number;
  totalPages: number;
  basePath: string;
  label?: string;
}) {
  if (totalPages <= 1) return null;

  const windowPages = paginationWindow(page, totalPages);
  const hasPrev = page > 1;
  const hasNext = page < totalPages;

  return (
    <nav
      aria-label={label}
      className="flex flex-wrap items-center justify-center gap-2 mt-10"
    >
      {hasPrev ? (
        <Link
          href={pageHref(basePath, page - 1)}
          aria-label="صفحه قبل"
          className={`${CONTROL_CLASS} ${ENABLED_CLASS}`}
        >
          <ChevronRight className="w-5 h-5" aria-hidden="true" />
        </Link>
      ) : (
        <span
          aria-hidden="true"
          className={`${CONTROL_CLASS} ${DISABLED_CLASS}`}
        >
          <ChevronRight className="w-5 h-5" />
        </span>
      )}

      {windowPages.map((n) =>
        n === page ? (
          <span
            key={n}
            aria-current="page"
            className="inline-flex items-center justify-center min-w-9 min-h-9 px-2 rounded-lg bg-ember-500 text-white text-sm font-semibold shadow-sm shrink-0"
          >
            {formatNumber(n)}
          </span>
        ) : (
          <Link
            key={n}
            href={pageHref(basePath, n)}
            aria-label={`صفحه ${formatNumber(n)}`}
            className="inline-flex items-center justify-center min-w-9 min-h-9 px-2 rounded-lg border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-stone-700 dark:text-stone-300 text-sm shadow-sm hover:border-ember-500/30 hover:text-ember-700 dark:hover:text-ember-100 hover:bg-stone-100 dark:hover:bg-white/5 transition-all motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500 shrink-0"
          >
            {formatNumber(n)}
          </Link>
        )
      )}

      {hasNext ? (
        <Link
          href={pageHref(basePath, page + 1)}
          aria-label="صفحه بعد"
          className={`${CONTROL_CLASS} ${ENABLED_CLASS}`}
        >
          <ChevronLeft className="w-5 h-5" aria-hidden="true" />
        </Link>
      ) : (
        <span
          aria-hidden="true"
          className={`${CONTROL_CLASS} ${DISABLED_CLASS}`}
        >
          <ChevronLeft className="w-5 h-5" />
        </span>
      )}
    </nav>
  );
}
