"use client";

import Link from "next/link";
import Image from "next/image";
import {
  Mail,
  Phone,
  MapPin,
  Instagram,
  Send,
  MessageCircle,
  Heart,
} from "lucide-react";
import { useAppSelector } from "@/store/hooks";
import {
  DASHBOARD_HREF,
  LOGIN_HREF,
  SIGNED_IN_CTA_LABEL,
} from "@/features/auth/cta";

export default function MainFooter() {
  const isAuthenticated = useAppSelector((state) => state.auth.isAuthenticated);
  const serviceLinks = isAuthenticated
    ? [
        { href: DASHBOARD_HREF, label: SIGNED_IN_CTA_LABEL },
        { href: "/pricing", label: "تعرفه‌ها" },
        { href: "/terms", label: "قوانین و مقررات" },
      ]
    : [
        { href: LOGIN_HREF, label: "ثبت‌نام" },
        { href: "/pricing", label: "تعرفه‌ها" },
        { href: "/terms", label: "قوانین و مقررات" },
        { href: LOGIN_HREF, label: "ورود" },
      ];

  return (
    <footer className="rtl text-right mt-24 px-4 md:px-10 pb-8 bg-sand-50 dark:bg-night-900">
      <div className="max-w-7xl mx-auto">
        {/* کارت اصلی فوتر */}
        <div className="bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 rounded-2xl shadow-sm overflow-hidden">
          {/* بخش برند و آیکون */}
          <div className="px-6 md:px-12 py-10 border-b border-stone-200 dark:border-white/10">
            <div className="flex flex-col md:flex-row items-center md:items-start gap-6">
              {/* نشان برند */}
              <div className="relative shrink-0">
                <div className="relative w-20 h-20 rounded-2xl bg-night-900 shadow-lg grid place-items-center overflow-hidden">
                  <Image
                    src="/logo-128.png"
                    alt="آوید"
                    width={60}
                    height={40}
                  />
                </div>
              </div>

              {/* نام و توضیحات برند */}
              <div className="text-center md:text-right flex-1">
                <h3 className="text-2xl font-extrabold text-stone-900 dark:text-white">
                  آوید
                </h3>
                <p className="text-sm text-stone-600 dark:text-stone-300 mt-2 max-w-md leading-relaxed">
                  پلتفرم منوی دیجیتال برای رستوران‌ها، کافی‌شاپ‌ها و فروشگاه‌ها.
                  منوی خود را در چند دقیقه بسازید و با یک اسکن QR به مشتریان خود
                  نشان دهید.
                </p>
              </div>

              {/* راه‌های ارتباطی */}
              <div className="flex items-center gap-3">
                {[
                  { icon: <Instagram className="w-5 h-5" />, label: "اینستاگرام", href: "/contact" },
                  { icon: <Send className="w-5 h-5" />, label: "تلگرام", href: "/contact" },
                  { icon: <MessageCircle className="w-5 h-5" />, label: "واتساپ", href: "/contact" },
                ].map((social) => (
                  <Link
                    key={social.label}
                    href={social.href}
                    aria-label={`${social.label} آوید`}
                    className="w-10 h-10 rounded-full bg-sand-50 dark:bg-white/5 border border-stone-200 dark:border-white/10 grid place-items-center text-stone-500 dark:text-stone-400 hover:text-ember-600 dark:hover:text-ember-200 hover:border-ember-500/30 transition-all motion-reduce:transition-none"
                  >
                    {social.icon}
                  </Link>
                ))}
              </div>
            </div>
          </div>

          {/* لینک‌ها و اطلاعات */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8 px-6 md:px-12 py-10">
            {/* دسترسی سریع */}
            <div>
              <h4 className="font-bold text-stone-900 dark:text-white mb-4">
                دسترسی سریع
              </h4>
              <ul className="space-y-2.5">
                {[
                  { href: "/", label: "صفحه اصلی" },
                  { href: "/features", label: "امکانات" },
                  { href: "/help", label: "راهنمای استفاده" },
                  { href: "/blog", label: "وبلاگ" },
                  { href: "/pricing", label: "تعرفه‌ها" },
                  { href: "/contact", label: "تماس با ما" },
                  { href: "/about", label: "درباره ما" },
                ].map((link) => (
                  <li key={link.href}>
                    <Link
                      href={link.href}
                      className="text-sm text-stone-600 dark:text-stone-300 hover:text-ember-600 dark:hover:text-ember-200 transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500 rounded-full px-1"
                    >
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>

            {/* خدمات */}
            <div>
              <h4 className="font-bold text-stone-900 dark:text-white mb-4">
                خدمات
              </h4>
              <ul className="space-y-2.5">
                {serviceLinks.map((link) => (
                  <li key={link.label}>
                    <Link
                      href={link.href}
                      className="text-sm text-stone-600 dark:text-stone-300 hover:text-ember-600 dark:hover:text-ember-200 transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500 rounded-full px-1"
                    >
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>

            {/* اطلاعات تماس */}
            <div>
              <h4 className="font-bold text-stone-900 dark:text-white mb-4">
                ارتباط با ما
              </h4>
              <ul className="space-y-3">
                <li className="flex items-center gap-3 text-sm text-stone-600 dark:text-stone-300">
                  <span className="w-8 h-8 rounded-lg bg-ember-100 dark:bg-ember-500/15 grid place-items-center shrink-0">
                    <Mail className="w-4 h-4 text-ember-700 dark:text-ember-100" />
                  </span>
                  <span dir="ltr">info@avyd.ir</span>
                </li>
                <li className="flex items-center gap-3 text-sm text-stone-600 dark:text-stone-300">
                  <span className="w-8 h-8 rounded-lg bg-ember-100 dark:bg-ember-500/15 grid place-items-center shrink-0">
                    <Phone className="w-4 h-4 text-ember-700 dark:text-ember-100" />
                  </span>
                  <span dir="ltr">۰۲۱-۱۲۳۴۵۶۷۸</span>
                </li>
                <li className="flex items-center gap-3 text-sm text-stone-600 dark:text-stone-300">
                  <span className="w-8 h-8 rounded-lg bg-ember-100 dark:bg-ember-500/15 grid place-items-center shrink-0">
                    <MapPin className="w-4 h-4 text-ember-700 dark:text-ember-100" />
                  </span>
                  تهران، خیابان ولیعصر، پلاک ۱۲۳
                </li>
              </ul>
            </div>

            {/* خبرنامه */}
            <div>
              <h4 className="font-bold text-stone-900 dark:text-white mb-4">
                خبرنامه
              </h4>
              <p className="text-sm text-stone-600 dark:text-stone-300 mb-4">
                برای دریافت آخرین اخبار و به‌روزرسانی‌ها با ما در تماس باشید.
              </p>
              <Link
                href="/contact"
                className="inline-block text-sm text-ember-700 dark:text-ember-500 hover:underline transition motion-reduce:transition-none"
              >
                تماس با ما
              </Link>
            </div>
          </div>

          {/* نماد اعتماد الکترونیکی */}
          <div className="border-t border-stone-200 dark:border-white/10 px-6 md:px-12 py-6 flex justify-center">
            <div
              aria-label="نماد اعتماد الکترونیکی"
              dangerouslySetInnerHTML={{
                __html:
                  "<a referrerpolicy='origin' target='_blank' href='https://trustseal.enamad.ir/?id=9512093&Code=MSvf5fqThPpIBXp1qwAEKE4agzldtGeN'><img referrerpolicy='origin' src='https://trustseal.enamad.ir/logo.aspx?id=9512093&Code=MSvf5fqThPpIBXp1qwAEKE4agzldtGeN' alt='' style='cursor:pointer' code='MSvf5fqThPpIBXp1qwAEKE4agzldtGeN'></a>",
              }}
            />
          </div>

          {/* نوار پایین */}
          <div className="border-t border-stone-200 dark:border-white/10 px-6 md:px-12 py-4">
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-stone-500 dark:text-stone-400">
              <p>
                © {new Date().getFullYear()} آوید. تمامی حقوق محفوظ است.
              </p>
              <p className="flex items-center gap-1">
                طراحی شده با
                <Heart className="w-3 h-3 text-red-500 dark:text-red-400 fill-red-500 dark:fill-red-400" />
                توسط تیم آوید
              </p>
            </div>
          </div>
        </div>
      </div>
    </footer>
  );
}
