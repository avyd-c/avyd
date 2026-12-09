"use client";

import { ChevronRight, ChevronLeft } from "lucide-react";

type PaginationProps = {
  currentPage: number; // صفحه فعلی
  totalPages: number; // تعداد کل صفحات
  onPageChange: (page: number) => void; // هندل تغییر صفحه
};

export default function Pagination({
  currentPage,
  totalPages,
  onPageChange,
}: PaginationProps) {
  if (totalPages <= 1) return null;

  const pages = Array.from({ length: totalPages }, (_, i) => i + 1);

  return (
    <nav
      aria-label="صفحه‌بندی"
      className="flex items-center justify-center gap-2 mt-6"
    >
      {/* دکمه قبلی */}
      <button
        type="button"
        onClick={() => onPageChange(currentPage - 1)}
        disabled={currentPage === 1}
        aria-label="صفحه قبلی"
        className="p-2 rounded-lg border border-stone-200 dark:border-white/10 text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-white/10 transition motion-reduce:transition-none disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer shrink-0"
      >
        <ChevronRight size={18} />
      </button>

      {/* شماره صفحات */}
      <div className="flex items-center justify-center flex-wrap gap-1">
        {pages.map((page) => (
          <button
            key={page}
            type="button"
            onClick={() => onPageChange(page)}
            aria-current={page === currentPage ? "page" : undefined}
            className={`min-w-9 min-h-9 px-3 py-1 rounded-lg text-sm transition motion-reduce:transition-none cursor-pointer shrink-0 ${
              page === currentPage
                ? "bg-ember-500 text-white"
                : "border border-stone-200 dark:border-white/10 text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-white/10"
            }`}
          >
            {page}
          </button>
        ))}
      </div>

      {/* دکمه بعدی */}
      <button
        type="button"
        onClick={() => onPageChange(currentPage + 1)}
        disabled={currentPage === totalPages}
        aria-label="صفحه بعدی"
        className="p-2 rounded-lg border border-stone-200 dark:border-white/10 text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-white/10 transition motion-reduce:transition-none disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer shrink-0"
      >
        <ChevronLeft size={18} />
      </button>
    </nav>
  );
}
