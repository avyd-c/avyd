"use client";

import Link from "next/link";
import { TriangleAlert } from "lucide-react";

/**
 * Blog outage screen. A failed server fetch throws `BlogUnavailableError`
 * out of the page/metadata and lands here: a real error screen, never
 * empty or placeholder article content. (App Router boundaries render
 * with a 200 status — a known framework limitation; the boundary itself
 * is what keeps failures honest.)
 */
export default function BlogError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="bg-sand-50 dark:bg-night-900 text-start pt-32 pb-20">
      <div className="max-w-3xl mx-auto px-4 md:px-10">
        <section className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-8 md:p-10 text-center">
          <span className="inline-grid place-items-center w-14 h-14 rounded-2xl bg-ember-100 dark:bg-ember-500/15 mb-5">
            <TriangleAlert
              className="w-7 h-7 text-ember-700 dark:text-ember-100"
              aria-hidden="true"
            />
          </span>
          <h1 className="text-2xl font-extrabold text-stone-900 dark:text-white leading-relaxed mb-3">
            وبلاگ موقتاً در دسترس نیست
          </h1>
          <p className="text-sm text-stone-600 dark:text-stone-300 leading-relaxed mb-8 max-w-md mx-auto">
            در حال حاضر امکان دریافت نوشته‌ها وجود ندارد. لطفاً چند لحظهٔ
            دیگر دوباره تلاش کنید.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={reset}
              className="inline-flex items-center px-6 py-2.5 rounded-full bg-gradient-to-l from-ember-500 to-ember-600 text-white font-semibold shadow-md hover:bg-ember-600 transition motion-reduce:transition-none cursor-pointer active:scale-[0.97] motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500 focus-visible:ring-offset-2 focus-visible:ring-offset-sand-50 dark:focus-visible:ring-offset-night-900"
            >
              تلاش دوباره
            </button>
            <Link
              href="/"
              className="inline-flex items-center px-6 py-2.5 rounded-full border border-ember-500 text-ember-700 dark:text-ember-200 font-semibold hover:bg-ember-500 hover:text-white dark:hover:text-white transition motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500"
            >
              بازگشت به صفحه اصلی
            </Link>
          </div>
        </section>
      </div>
    </main>
  );
}
