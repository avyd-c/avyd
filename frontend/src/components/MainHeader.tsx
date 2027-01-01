"use client";
import Link from "next/link";
import Image from "next/image";
import { useState, useEffect } from "react";
import { usePathname } from "next/navigation";
import { Menu, X } from "lucide-react";
import ThemeToggle from "./ThemeToggle";
import { useAppSelector } from "@/store/hooks";
import {
  DASHBOARD_HREF,
  LOGIN_HREF,
  SIGNED_IN_CTA_LABEL,
  SIGNED_OUT_CTA_LABEL,
} from "@/features/auth/cta";

export default function MainHeader() {
  const [isOpen, setIsOpen] = useState(false);
  const isAuthenticated = useAppSelector((state) => state.auth.isAuthenticated);
  const pathname = usePathname();

  useEffect(() => {
    const handleResize = () => {
      if (window.innerWidth >= 768) setIsOpen(false);
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  // Auto-close the mobile drawer on route change, mirroring the dashboard
  // Sidebar (`Sidebar.tsx` closes on `pathname`).
  useEffect(() => {
    setIsOpen(false);
  }, [pathname]);

  return (
    <header className="w-full flex justify-center z-50 rtl fixed top-4 right-0 left-0">
      <div className="w-full max-w-7xl mx-5 bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm rounded-2xl px-5 py-3 md:py-4 flex items-center justify-between gap-3 transition-all motion-reduce:transition-none">
        {/* لوگو و منو */}
        <div className="flex items-center gap-8">
          {/* لوگو */}
          <Link href="/" className="flex items-center gap-2">
            <Image
              src="/logo-128.png"
              alt="آوید"
              width={60}
              height={40}
              priority
            />
            <span className="text-xl font-extrabold text-stone-900 dark:text-white">
              آوید
            </span>
          </Link>

          {/* منو دسکتاپ */}
          <nav className="hidden md:flex items-center gap-6 font-medium text-sm text-right">
            {[
              { href: "/", label: "صفحه اصلی" },
              { href: "/features", label: "امکانات" },
              { href: "/help", label: "راهنما" },
              { href: "/blog", label: "وبلاگ" },
              { href: "/pricing", label: "تعرفه‌ها" },
              { href: "/about", label: "درباره ما" },
              { href: "/contact", label: "تماس با ما" },
            ].map(({ href, label }) => (
              <Link
                key={href}
                href={href}
                className="relative text-base text-stone-600 dark:text-stone-300 hover:text-ember-600 dark:hover:text-ember-200 transition duration-300 motion-reduce:transition-none before:absolute before:bottom-0 before:right-0 before:w-0 before:h-[2px] before:bg-ember-500 hover:before:w-full before:transition-all before:duration-300 before:rounded-full overflow-hidden"
              >
                {label}
              </Link>
            ))}
          </nav>
        </div>

        {/* اکشن‌ها: شروع + ورود + حالت شب */}
        <div className="hidden md:flex items-center gap-4">
          {isAuthenticated ? (
            <Link
              href={DASHBOARD_HREF}
              className="px-4 py-1.5 text-base rounded-full bg-ember-500 text-white shadow-sm hover:bg-ember-600 transition-all duration-300 motion-reduce:transition-none"
            >
              {SIGNED_IN_CTA_LABEL}
            </Link>
          ) : (
            <>
              <Link
                href={LOGIN_HREF}
                className="px-3 py-1.5 text-base font-medium rounded-full text-ember-600 dark:text-ember-200 border border-ember-500 hover:bg-ember-500 hover:text-white dark:hover:text-white transition-all duration-300 motion-reduce:transition-none"
              >
                {SIGNED_OUT_CTA_LABEL}
              </Link>

              <Link
                href={LOGIN_HREF}
                className="px-4 py-1.5 text-base rounded-full bg-ember-500 text-white shadow-sm hover:bg-ember-600 transition-all duration-300 motion-reduce:transition-none"
              >
                شروع رایگان
              </Link>
            </>
          )}
          <ThemeToggle />
        </div>

        {/* منوی موبایل */}
        <div className="md:hidden flex items-center gap-2">
          <ThemeToggle />
          <button
            onClick={() => setIsOpen(!isOpen)}
            aria-label={isOpen ? "بستن منو" : "باز کردن منو"}
            aria-expanded={isOpen}
            className="w-9 h-9 grid place-items-center rounded-lg text-stone-700 dark:text-white hover:bg-stone-100 dark:hover:bg-white/10 transition motion-reduce:transition-none cursor-pointer shrink-0"
          >
            {isOpen ? (
              <X className="w-6 h-6" />
            ) : (
              <Menu className="w-6 h-6" />
            )}
          </button>
        </div>
      </div>

      {/* منوی موبایل باز شده */}
      {isOpen && (
        <>
          <div
            onClick={() => setIsOpen(false)}
            aria-hidden="true"
            className="fixed inset-0 z-30 bg-black/30 backdrop-blur-sm md:hidden"
          />
          <div className="fixed top-20 inset-x-4 max-h-[70dvh] overflow-y-auto bg-white dark:bg-night-800 shadow-sm border border-stone-200 dark:border-white/10 rounded-2xl p-4 z-40 space-y-1 md:hidden text-right rtl">
            <div className="flex items-center justify-between gap-3 pb-2">
              <span className="text-sm font-semibold text-stone-900 dark:text-white">
                منو
              </span>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="بستن منو"
                className="w-9 h-9 grid place-items-center rounded-lg text-stone-500 dark:text-stone-400 hover:text-stone-900 dark:hover:text-white hover:bg-stone-100 dark:hover:bg-white/10 transition motion-reduce:transition-none cursor-pointer shrink-0"
              >
                <X className="w-6 h-6" />
              </button>
            </div>
            <Link
              href="/"
              className="block py-2 text-stone-600 dark:text-stone-300 hover:text-ember-600 dark:hover:text-ember-200 font-medium transition-colors motion-reduce:transition-none"
            >
              صفحه اصلی
            </Link>
            <Link
              href="/features"
              className="block py-2 text-stone-600 dark:text-stone-300 hover:text-ember-600 dark:hover:text-ember-200 font-medium transition-colors motion-reduce:transition-none"
            >
              امکانات
            </Link>
            <Link
              href="/help"
              className="block py-2 text-stone-600 dark:text-stone-300 hover:text-ember-600 dark:hover:text-ember-200 font-medium transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500 rounded-lg"
            >
              راهنما
            </Link>
            <Link
              href="/blog"
              className="block py-2 text-stone-600 dark:text-stone-300 hover:text-ember-600 dark:hover:text-ember-200 font-medium transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500 rounded-lg"
            >
              وبلاگ
            </Link>
            <Link
              href="/pricing"
              className="block py-2 text-stone-600 dark:text-stone-300 hover:text-ember-600 dark:hover:text-ember-200 font-medium transition-colors motion-reduce:transition-none"
            >
              تعرفه‌ها
            </Link>
            <Link
              href="/contact"
              className="block py-2 text-stone-600 dark:text-stone-300 hover:text-ember-600 dark:hover:text-ember-200 font-medium transition-colors motion-reduce:transition-none"
            >
              تماس با ما
            </Link>
            <Link
              href="/about"
              className="block py-2 text-stone-600 dark:text-stone-300 hover:text-ember-600 dark:hover:text-ember-200 font-medium transition-colors motion-reduce:transition-none"
            >
              درباره ما
            </Link>
            {isAuthenticated ? (
              <Link
                href={DASHBOARD_HREF}
                className="block text-white bg-ember-500 px-4 py-2.5 rounded-full text-center shadow-sm mt-2 hover:bg-ember-600 transition-colors motion-reduce:transition-none"
              >
                {SIGNED_IN_CTA_LABEL}
              </Link>
            ) : (
              <>
                <Link
                  href={LOGIN_HREF}
                  className="block py-2 text-ember-600 dark:text-ember-200 font-semibold transition-colors motion-reduce:transition-none"
                >
                  ورود / ثبت‌نام
                </Link>
                <Link
                  href={LOGIN_HREF}
                  className="block text-white bg-ember-500 px-4 py-2.5 rounded-full text-center shadow-sm mt-2 hover:bg-ember-600 transition-colors motion-reduce:transition-none"
                >
                  شروع رایگان
                </Link>
              </>
            )}
          </div>
        </>
      )}
    </header>
  );
}
