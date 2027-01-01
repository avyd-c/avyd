import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import type { Metadata } from "next";

// No `robots` here on purpose: Next.js already emits `<meta name="robots"
// content="noindex">` for 404 responses, and a second robots meta from this
// file is exactly the duplicate-directive conflict SEO-03 removes. The
// canonical stays explicitly cleared so no ancestor's canonical leaks in.
export const metadata: Metadata = {
  title: "صفحه پیدا نشد",
  alternates: { canonical: null },
};

export default function NotFound() {
  return (
    <main className="min-h-dvh flex items-center justify-center p-4 bg-sand-50 dark:bg-night-900">
      <div className="w-full max-w-md rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-6 text-center space-y-4">
        <span className="w-14 h-14 rounded-full bg-ember-100 dark:bg-ember-500/15 text-ember-700 dark:text-ember-100 flex items-center justify-center mx-auto">
          <AlertTriangle size={24} />
        </span>
        <h1 className="text-xl font-bold text-stone-900 dark:text-white">
          صفحه پیدا نشد
        </h1>
        <p className="text-sm text-stone-500 dark:text-stone-400 leading-relaxed">
          نشانی‌ای که باز کرده‌اید وجود ندارد یا جابه‌جا شده است.
        </p>
        <Link
          href="/"
          className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-ember-500 text-white text-sm hover:bg-ember-600 transition motion-reduce:transition-none"
        >
          بازگشت به خانه
        </Link>
      </div>
    </main>
  );
}
