"use client";

import { Mail, Phone, MapPin, Send, Clock, MessageCircle } from "lucide-react";
import MainHeader from "@/components/MainHeader";
import MainFooter from "@/components/MainFooter";
import AuthCtaLink from "@/components/AuthCtaLink";

const contactMethods = [
  {
    icon: <Mail className="w-6 h-6" />,
    title: "ایمیل",
    value: "info@avyd.ir",
    hint: "پاسخ در کمتر از یک روز کاری",
    dir: "ltr" as const,
    href: "mailto:info@avyd.ir",
  },
  {
    icon: <Phone className="w-6 h-6" />,
    title: "تلفن",
    value: "۰۲۱-۱۲۳۴۵۶۷۸",
    hint: "شنبه تا پنجشنبه، ۹ تا ۱۸",
    dir: "ltr" as const,
    href: "tel:+982112345678",
  },
  {
    icon: <MapPin className="w-6 h-6" />,
    title: "آدرس",
    value: "تهران، خیابان ولیعصر، پلاک ۱۲۳",
    hint: "هماهنگی قبلی برای مراجعه حضوری",
    dir: "rtl" as const,
  },
  {
    icon: <Clock className="w-6 h-6" />,
    title: "ساعت پاسخگویی",
    value: "پشتیبانی فارسی، ۷ روز هفته",
    hint: "پیام بگذارید، سریع برمی‌گردیم",
    dir: "rtl" as const,
  },
];

export default function ContactPage() {
  return (
    <>
      <MainHeader />
      <main className="rtl bg-sand-50 dark:bg-night-900 text-right pt-32 pb-20">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              "@context": "https://schema.org",
              "@type": "ContactPage",
              name: "تماس با آوید",
              description: "راه‌های تماس با تیم آوید: ایمیل، تلفن.",
            }),
          }}
        />
        <div className="max-w-7xl mx-auto px-4 md:px-10">
          <section className="text-center mb-14">
            <span className="inline-flex items-center gap-2 rounded-full bg-ember-100 dark:bg-ember-500/15 text-ember-700 dark:text-ember-100 px-4 py-1.5 text-sm font-medium mb-4">
              <Send className="w-4 h-4" />
              تماس با آوید
            </span>
            <h1 className="text-4xl md:text-5xl font-extrabold text-stone-900 dark:text-white leading-[1.3]">
              با ما در <span className="text-ember-700 dark:text-ember-500">ارتباط</span> باشید
            </h1>
            <p className="text-stone-600 dark:text-stone-300 text-lg mt-4 max-w-2xl mx-auto leading-relaxed">
              سوال درباره تعرفه، راه‌اندازی یا مهاجرت از منوی کاغذی دارید؟
              مستقیم ایمیل بزنید یا زنگ بزنید — فارسی جواب می‌دهیم و قدم‌به‌قدم
              همراه‌تان هستیم.
            </p>
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-5 gap-8 items-start">
            <div className="lg:col-span-3 rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-6 md:p-8 space-y-4">
              <h2 className="text-xl font-bold text-stone-900 dark:text-white mb-2">
                تماس مستقیم
              </h2>
              <p className="text-sm text-stone-500 dark:text-stone-400 -mt-1 mb-4">
                برای پیام، ایمیل بزنید؛ برای موضوع فوری، تلفن سریع‌تر است.
              </p>
              <a
                href="mailto:info@avyd.ir"
                className="flex items-center gap-4 rounded-xl border border-stone-200 dark:border-white/10 bg-sand-50 dark:bg-night-900 p-4 hover:border-ember-500 transition motion-reduce:transition-none"
              >
                <span className="w-12 h-12 rounded-xl bg-ember-100 dark:bg-ember-500/15 text-ember-700 dark:text-ember-100 grid place-items-center shrink-0">
                  <Mail className="w-6 h-6" />
                </span>
                <span className="min-w-0">
                  <span className="block font-semibold text-stone-900 dark:text-white">
                    ایمیل
                  </span>
                  <span className="block text-sm text-stone-600 dark:text-stone-300" dir="ltr">
                    info@avyd.ir
                  </span>
                </span>
              </a>
              <a
                href="tel:+982112345678"
                className="flex items-center gap-4 rounded-xl border border-stone-200 dark:border-white/10 bg-sand-50 dark:bg-night-900 p-4 hover:border-ember-500 transition motion-reduce:transition-none"
              >
                <span className="w-12 h-12 rounded-xl bg-ember-100 dark:bg-ember-500/15 text-ember-700 dark:text-ember-100 grid place-items-center shrink-0">
                  <Phone className="w-6 h-6" />
                </span>
                <span className="min-w-0">
                  <span className="block font-semibold text-stone-900 dark:text-white">
                    تلفن
                  </span>
                  <span className="block text-sm text-stone-600 dark:text-stone-300" dir="ltr">
                    ۰۲۱-۱۲۳۴۵۶۷۸
                  </span>
                </span>
              </a>
              <p className="text-xs text-center text-stone-500 dark:text-stone-400 flex items-center justify-center gap-1.5 pt-2">
                <MessageCircle className="w-3.5 h-3.5" />
                اطلاعات شما محرمانه می‌ماند و برای تبلیغات استفاده نمی‌شود.
              </p>
            </div>

            <div className="lg:col-span-2 space-y-5">
              {contactMethods.map((method) => (
                <div
                  key={method.title}
                  className="flex items-start gap-4 rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-5"
                >
                  <div className="w-12 h-12 rounded-xl bg-ember-100 dark:bg-ember-500/15 text-ember-700 dark:text-ember-100 grid place-items-center shrink-0">
                    {method.icon}
                  </div>
                  <div className="min-w-0">
                    <h2 className="font-semibold text-stone-900 dark:text-white mb-1">
                      {method.title}
                    </h2>
                    {method.href ? (
                      <a
                        href={method.href}
                        className="text-sm font-medium text-ember-700 dark:text-ember-500 hover:underline break-words block transition motion-reduce:transition-none"
                        dir={method.dir}
                      >
                        {method.value}
                      </a>
                    ) : (
                      <p
                        className="text-sm font-medium text-stone-700 dark:text-stone-200 break-words"
                        dir={method.dir}
                      >
                        {method.value}
                      </p>
                    )}
                    <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
                      {method.hint}
                    </p>
                  </div>
                </div>
              ))}

              <div className="rounded-2xl bg-gradient-to-l from-ember-500 to-ember-600 text-white p-6 text-center shadow-md">
                <h2 className="font-bold mb-2 text-white">عجله دارید؟</h2>
                <p className="text-sm text-white/90 mb-4 leading-relaxed">
                  مستقیم ثبت‌نام کنید و در چند دقیقه منوی‌تان را بسازید؛
                  پشتیبانی بعدش هم کنارتان است.
                </p>
                <AuthCtaLink
                  label="شروع رایگان"
                  className="inline-block px-6 py-2.5 rounded-full bg-white text-ember-700 text-sm font-semibold hover:opacity-90 transition active:scale-[0.98] motion-reduce:transform-none"
                />
              </div>
            </div>
          </div>
        </div>
      </main>
      <MainFooter />
    </>
  );
}
