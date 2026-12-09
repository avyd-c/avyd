import { ChevronRight, ChevronLeft } from "lucide-react";
import { clampPage } from "@/libs/page-state";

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
  const pages = Array.from({ length: totalPages }, (_, i) => i + 1);

  return (
    <nav
      aria-label="صفحه‌بندی"
      className="flex items-center justify-center gap-2 mt-6"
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

      <div className="flex items-center gap-1">
        {pages.map((page) => (
          <button
            key={page}
            type="button"
            onClick={() => onPageChange(page)}
            aria-current={page === currentPage ? "page" : undefined}
            className={
              page === currentPage
                ? "min-w-9 min-h-9 px-3 py-1 rounded-lg text-sm bg-ember-500 text-white transition motion-reduce:transition-none cursor-pointer shrink-0"
                : "min-w-9 min-h-9 px-3 py-1 rounded-lg text-sm border border-stone-200 dark:border-white/10 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-white/10 transition motion-reduce:transition-none cursor-pointer shrink-0"
            }
          >
            {page}
          </button>
        ))}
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
