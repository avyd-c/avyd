import { ChevronRight, ChevronLeft } from "lucide-react";
import { clampPage } from "@/libs/page-state";
import { pageWindow } from "./pagination-window";

type PaginationProps = {
  currentPage: number; // صفحه فعلی
  totalPages: number; // تعداد کل صفحات
  onPageChange: (page: number) => void; // هندل تغییر صفحه
};

/** DS v3 list pagination (RTL: ChevronRight = previous). */
export default function Pagination({
  currentPage: rawCurrentPage,
  totalPages,
  onPageChange,
}: PaginationProps) {
  if (totalPages <= 1) return null;

  const currentPage = clampPage(rawCurrentPage, totalPages);
  const pages = pageWindow(currentPage, totalPages);

  return (
    <nav
      aria-label="صفحه‌بندی"
      className="flex flex-wrap items-center justify-center gap-1 sm:gap-2 mt-6"
    >
      <button
        type="button"
        onClick={() => onPageChange(currentPage - 1)}
        disabled={currentPage === 1}
        aria-label="صفحه قبلی"
        className="p-2 rounded-lg border border-stone-200 dark:border-white/10 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-white/10 transition motion-reduce:transition-none disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer shrink-0"
      >
        <ChevronRight size={18} />
      </button>

      <div className="flex min-w-0 flex-wrap items-center justify-center gap-1">
        {pages.map((item, index) =>
          item === "ellipsis" ? (
            <span
              key={`ellipsis-${index}`}
              aria-hidden="true"
              className="flex w-5 items-center justify-center text-sm text-stone-500 select-none dark:text-stone-400"
            >
              …
            </span>
          ) : (
            <button
              key={item}
              type="button"
              onClick={() => onPageChange(item)}
              aria-current={item === currentPage ? "page" : undefined}
              className={
                item === currentPage
                  ? "min-w-9 min-h-9 px-1.5 sm:px-3 py-1 rounded-lg text-sm bg-ember-500 text-white transition motion-reduce:transition-none cursor-pointer shrink-0"
                  : "min-w-9 min-h-9 px-1.5 sm:px-3 py-1 rounded-lg text-sm border border-stone-200 dark:border-white/10 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-white/10 transition motion-reduce:transition-none cursor-pointer shrink-0"
              }
            >
              {item}
            </button>
          )
        )}
      </div>

      <button
        type="button"
        onClick={() => onPageChange(currentPage + 1)}
        disabled={currentPage === totalPages}
        aria-label="صفحه بعدی"
        className="p-2 rounded-lg border border-stone-200 dark:border-white/10 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-white/10 transition motion-reduce:transition-none disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer shrink-0"
      >
        <ChevronLeft size={18} />
      </button>
    </nav>
  );
}
