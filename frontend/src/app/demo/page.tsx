import Link from "next/link";
import { noindexMetadata } from "@/features/seo/policy";
import { PublicStringsProvider } from "@/features/i18n/public-strings-context";
import DemoMenuClient from "./DemoMenuClient";

/*
 * The usable sample menu linked from the landing hero («دیدن منوی نمونه»):
 * a real diner view of a fixed cafe menu, rendered by the same theme
 * renderer as `/menu/[slug]` but with no backend menu, no registration
 * and no order submission. The banner above the menu is the only honest
 * framing it needs: everything below it behaves like a live menu.
 */
export const metadata = noindexMetadata({
  title: "منوی نمونه آوید — تجربه مشتری بدون ثبت‌نام",
  description: "تجربهٔ منوی دیجیتال آوید از دید مشتری؛ بدون ثبت‌نام و بدون نصب اپلیکیشن.",
  follow: true,
});

export default function DemoPage() {
  return (
    <PublicStringsProvider lang="fa">
      <div dir="rtl">
        <div className="relative z-10 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 border-b border-ember-500/20 bg-ember-100 dark:bg-ember-500/15 px-4 py-3 text-center text-sm text-ember-700 dark:text-ember-100">
          <span>
            این یک منوی نمونه است؛ بدون ثبت‌نام تجربه کنید، دقیقاً همان‌طور که
            مشتری می‌بیند.
          </span>
          <Link
            href="/login"
            className="font-semibold underline underline-offset-4 hover:opacity-80 transition-opacity motion-reduce:transition-none"
          >
            ساخت منوی رایگان من
          </Link>
        </div>
        <DemoMenuClient />
      </div>
    </PublicStringsProvider>
  );
}
