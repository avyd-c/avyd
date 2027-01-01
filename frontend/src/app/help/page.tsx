import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowLeft,
  BookOpen,
  ClipboardList,
  Rocket,
  Users,
  type LucideIcon,
} from "lucide-react";
import {
  HELP_SECTIONS,
  helpArticleById,
  helpHref,
} from "@/features/help/registry";

const description =
  "راهنمای قدم‌به‌قدم آوید برای مالک کسب‌وکار، کارکنان و مشتریان؛ از ساخت اولین منو و QR تا سفارش، صندوق و شیفت.";

export const metadata: Metadata = {
  title: "راهنمای آوید",
  description,
  alternates: { canonical: "/help" },
  openGraph: {
    title: "راهنمای آوید",
    description,
    url: "/help",
  },
};

/** Registry-derived hrefs, so a slug rename can never strand the hero links. */
function hrefOf(id: string): string {
  const article = helpArticleById(id);
  return article ? helpHref(article) : "/help";
}

/** One lucide icon per help section, keyed by section id. */
const SECTION_ICONS: Record<string, LucideIcon> = {
  setup: Rocket,
  daily: ClipboardList,
  customers: Users,
};

const cardClassName =
  "group flex items-start gap-4 rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-6 hover:shadow-md hover:border-ember-500/30 transition-all motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500";

export default function HelpHomePage() {
  return (
    <main className="bg-sand-50 dark:bg-night-900 text-start pt-32 pb-20">
      <div className="max-w-7xl mx-auto px-4 md:px-10">
        <section className="text-center mb-14">
          <span className="inline-flex items-center gap-2 rounded-full bg-ember-100 dark:bg-ember-500/15 text-ember-700 dark:text-ember-100 px-4 py-1.5 text-sm font-medium mb-4">
            <BookOpen className="w-4 h-4" />
            راهنمای آوید
          </span>
          <h1 className="text-4xl md:text-5xl font-extrabold text-stone-900 dark:text-white leading-[1.3]">
            راهنمای آوید
          </h1>
          <p className="text-stone-600 dark:text-stone-300 text-lg mt-4 max-w-2xl mx-auto leading-relaxed">
            قدم‌به‌قدم، با همان دکمه‌هایی که در پنل می‌بینید؛ از ساخت اولین
            منو و آزمون QR تا سفارش، صندوق و شیفت. بدون ورود هم می‌توانید
            همهٔ راهنما را بخوانید.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-4 mt-8">
            <Link
              href={hrefOf("getting-started")}
              className="px-6 py-2.5 rounded-full bg-gradient-to-l from-ember-500 to-ember-600 text-white font-semibold shadow-md hover:bg-ember-600 transition motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500 focus-visible:ring-offset-2 focus-visible:ring-offset-sand-50 dark:focus-visible:ring-offset-night-900"
            >
              از صفر شروع کنید
            </Link>
            <Link
              href={hrefOf("staff")}
              className="text-ember-700 dark:text-ember-100 font-medium hover:underline underline-offset-4 transition motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500 rounded-full px-2 py-1"
            >
              راهنمای کارکنان
            </Link>
            <Link
              href={hrefOf("customers")}
              className="text-ember-700 dark:text-ember-100 font-medium hover:underline underline-offset-4 transition motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500 rounded-full px-2 py-1"
            >
              راهنمای مشتریان
            </Link>
          </div>
        </section>

        {HELP_SECTIONS.map((section) => {
          const Icon = SECTION_ICONS[section.id] ?? BookOpen;
          return (
            <section
              key={section.id}
              id={section.id}
              aria-label={section.title}
              className="mb-14 scroll-mt-32"
            >
              <h2 className="text-2xl font-bold text-stone-900 dark:text-white mb-2">
                {section.title}
              </h2>
              <p className="text-stone-600 dark:text-stone-300 leading-relaxed mb-6">
                {section.description}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                {section.articleIds.map((id) => {
                  const article = helpArticleById(id);
                  if (!article || article.status !== "published") return null;
                  return (
                    <Link
                      key={article.id}
                      href={helpHref(article)}
                      className={cardClassName}
                    >
                      <span className="w-12 h-12 rounded-xl bg-ember-100 dark:bg-ember-500/15 text-ember-700 dark:text-ember-100 grid place-items-center shrink-0 group-hover:scale-110 motion-reduce:group-hover:scale-100 transition-transform motion-reduce:transition-none">
                        <Icon className="w-6 h-6" />
                      </span>
                      <span className="flex-1 min-w-0">
                        <span className="block font-bold text-stone-900 dark:text-white mb-2">
                          {article.title}
                        </span>
                        <span className="block text-sm text-stone-600 dark:text-stone-300 leading-relaxed">
                          {article.summary}
                        </span>
                      </span>
                      <ArrowLeft className="w-5 h-5 shrink-0 self-center text-stone-400 dark:text-stone-500 group-hover:text-ember-600 dark:group-hover:text-ember-200 transition-colors motion-reduce:transition-none" />
                    </Link>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
    </main>
  );
}
