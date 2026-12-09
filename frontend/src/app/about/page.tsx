import type { Metadata } from "next";
import Link from "next/link";
import {
  Heart,
  Lightbulb,
  Target,
  Shield,
  Zap,
  TrendingUp,
  ArrowLeft,
  CheckCircle,
} from "lucide-react";
import MainHeader from "@/components/MainHeader";
import MainFooter from "@/components/MainFooter";
import AuthCtaLink from "@/components/AuthCtaLink";

export const metadata: Metadata = {
  title: "درباره آوید",
  description:
    "آوید تیمی فارسی‌زبان است که منوی دیجیتال ساده و سریع برای رستوران، کافه و فست‌فود می‌سازد: بدون اپلیکیشن، با صندوق و گزارش فروش و پشتیبانی واقعی.",
  alternates: { canonical: "/about" },
  openGraph: {
    title: "درباره آوید",
    description: "چرا آوید؟ مأموریت، ارزش‌ها و مسیری که با کافه‌ها و رستوران‌ها می‌رویم.",
    url: "/about",
  },
};

const values = [
  {
    icon: <Heart className="w-6 h-6" />,
    title: "مشتری‌مداری واقعی",
    desc: "کنار صندوق شما می‌ایستیم، نه پشت تیکت. اگر جمعه‌شب شلوغ شد، ما پاسخ می‌دهیم.",
  },
  {
    icon: <Zap className="w-6 h-6" />,
    title: "سادگی قبل از همه‌چیز",
    desc: "اگر گارسون جدید در یک روز یاد نگیرد، آن امکان را ساده‌تر می‌کنیم. پیچیدگی با ماست، نه با شما.",
  },
  {
    icon: <Shield className="w-6 h-6" />,
    title: "اعتماد و شفافیت",
    desc: "بدون هزینه پنهان، بدون قرارداد سنگین. قیمت روشن، لغو آزاد و داده فروش همیشه مال شماست.",
  },
  {
    icon: <TrendingUp className="w-6 h-6" />,
    title: "رشد با داده",
    desc: "گزارش پرفروش‌ها و ساعت شلوغ یعنی خرید دقیق‌تر و سود بیشتر؛ ما ابزارش را می‌دهیم.",
  },
];

const timeline = [
  {
    title: "از پشت میز کافه شروع شد",
    desc: "دیدیم منوی کاغذی همیشه قدیمی است، قیمت‌ها با ماژیک عوض می‌شوند و سفارش اشتباه پول و اعصاب می‌برد.",
  },
  {
    title: "اولین QR روی میز رفت",
    desc: "منویی ساختیم که با یک اسکن باز شود، سریع باشد و دقیقاً به رنگ همان کافه باشد.",
  },
  {
    title: "صندوق و گزارش اضافه شد",
    desc: "فهمیدیم منو به‌تنهایی کافی نیست؛ سفارش، شیفت، بدهی و گزارش فروش را یکجا کردیم.",
  },
  {
    title: "امروز: همراه صدها کسب‌وکار",
    desc: "از کافه تک‌میز تا زنجیره چندشعبه؛ هر روز با بازخورد واقعی بهتر می‌شویم.",
  },
];

export default function AboutPage() {
  return (
    <>
      <MainHeader />
      <main className="rtl bg-sand-50 dark:bg-night-900 text-right pt-32 pb-20">
        <div className="max-w-7xl mx-auto px-4 md:px-10">
          <section className="text-center mb-14">
            <span className="inline-flex items-center gap-2 rounded-full bg-ember-100 dark:bg-ember-500/15 text-ember-700 dark:text-ember-100 px-4 py-1.5 text-sm font-medium mb-4">
              <Heart className="w-4 h-4" />
              درباره آوید
            </span>
            <h1 className="text-4xl md:text-5xl font-extrabold text-stone-900 dark:text-white leading-[1.3]">
              ما برای صندوق شلوغ شما{" "}
              <span className="text-ember-700 dark:text-ember-500">ابزار ساده</span>{" "}
              می‌سازیم
            </h1>
            <p className="text-stone-600 dark:text-stone-300 text-lg mt-4 max-w-2xl mx-auto leading-relaxed">
              آوید منوی دیجیتال فارسی است: بدون اپلیکیشن، بدون سخت‌افزار گران،
              با سفارش آنلاین، صندوق و گزارش فروش — ساخته‌شده برای رستوران،
              کافه و فست‌فود ایران.
            </p>
            <div className="flex flex-wrap justify-center gap-3 mt-8">
              <AuthCtaLink
                label="شروع رایگان"
                className="px-8 py-3 rounded-full bg-gradient-to-l from-ember-500 to-ember-600 text-white font-semibold shadow-md hover:opacity-90 transition-all active:scale-[0.98] motion-reduce:transform-none"
              />
              <Link
                href="/contact"
                className="px-8 py-3 rounded-full border border-ember-500 text-ember-700 dark:text-ember-200 font-semibold hover:bg-ember-500/10 transition-all active:scale-[0.98] motion-reduce:transform-none"
              >
                گفت‌وگو با ما
              </Link>
            </div>
          </section>

          <section aria-label="مأموریت و چشم‌انداز" className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-14">
            <div className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-6 md:p-8">
              <div className="w-12 h-12 rounded-xl bg-ember-100 dark:bg-ember-500/15 text-ember-700 dark:text-ember-100 grid place-items-center mb-4">
                <Target className="w-6 h-6" />
              </div>
              <h2 className="text-xl font-bold text-stone-900 dark:text-white mb-2">
                مأموریت ما
              </h2>
              <p className="text-sm text-stone-600 dark:text-stone-300 leading-relaxed">
                هر کافه و رستورانی — از تک‌میز محلی تا زنجیره چندشعبه — بتواند در
                چند دقیقه منوی دیجیتال حرفه‌ای داشته باشد؛ بدون دانش فنی، بدون
                هزینه سنگین و بدون معطلی مشتری.
              </p>
            </div>
            <div className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-6 md:p-8">
              <div className="w-12 h-12 rounded-xl bg-ember-100 dark:bg-ember-500/15 text-ember-700 dark:text-ember-100 grid place-items-center mb-4">
                <Lightbulb className="w-6 h-6" />
              </div>
              <h2 className="text-xl font-bold text-stone-900 dark:text-white mb-2">
                چشم‌انداز ما
              </h2>
              <p className="text-sm text-stone-600 dark:text-stone-300 leading-relaxed">
                روزی که هیچ مشتری برای دیدن قیمت معطل نماند و هیچ مدیری برای
                فهمیدن پرفروش هفته حدس نزند؛ همه‌چیز روی یک QR و یک گزارش ساده.
              </p>
            </div>
          </section>

          <section aria-label="ارزش‌ها" className="mb-14">
            <h2 className="text-3xl font-bold text-stone-900 dark:text-white text-center mb-10">
              ارزش‌هایی که با آن‌ها کار می‌کنیم
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              {values.map((value) => (
                <div
                  key={value.title}
                  className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-6 hover:shadow-md hover:border-ember-500/30 transition-all motion-reduce:transition-none"
                >
                  <div className="w-12 h-12 rounded-xl bg-ember-100 dark:bg-ember-500/15 text-ember-700 dark:text-ember-100 grid place-items-center mb-4">
                    {value.icon}
                  </div>
                  <h3 className="font-bold text-stone-900 dark:text-white mb-2">
                    {value.title}
                  </h3>
                  <p className="text-sm text-stone-600 dark:text-stone-300 leading-relaxed">
                    {value.desc}
                  </p>
                </div>
              ))}
            </div>
          </section>

          <section aria-label="مسیر ما" className="mb-14">
            <h2 className="text-3xl font-bold text-stone-900 dark:text-white text-center mb-10">
              مسیر ما تا اینجا
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5 max-w-4xl mx-auto">
              {timeline.map((t, i) => (
                <div
                  key={t.title}
                  className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-6"
                >
                  <p className="text-xs font-bold text-ember-700 dark:text-ember-200 mb-2">
                    قدم {["اول", "دوم", "سوم", "چهارم"][i]}
                  </p>
                  <h3 className="font-bold text-stone-900 dark:text-white mb-2">
                    {t.title}
                  </h3>
                  <p className="text-sm text-stone-600 dark:text-stone-300 leading-relaxed">
                    {t.desc}
                  </p>
                </div>
              ))}
            </div>
          </section>

          <section aria-label="تعهد ما" className="mb-14">
            <div className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-6 md:p-8 max-w-4xl mx-auto">
              <h2 className="text-xl font-bold text-stone-900 dark:text-white mb-4 text-center">
                قول ما به شما
              </h2>
              <ul className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {[
                  "راه‌اندازی در یک عصر، بدون دانش فنی",
                  "بدون هزینه پنهان و لغو آزاد",
                  "سرعت بالا حتی با اینترنت ضعیف",
                  "پشتیبانی فارسی و پاسخ سریع",
                ].map((p) => (
                  <li
                    key={p}
                    className="flex items-center gap-2 text-sm text-stone-600 dark:text-stone-300"
                  >
                    <CheckCircle className="w-4 h-4 text-green-500 dark:text-green-400 shrink-0" />
                    {p}
                  </li>
                ))}
              </ul>
            </div>
          </section>

          <section className="text-center">
            <div className="rounded-2xl bg-gradient-to-l from-ember-500 to-ember-600 text-white p-8 md:p-14 shadow-lg shadow-ember-500/25 max-w-4xl mx-auto">
              <h2 className="text-3xl md:text-4xl font-extrabold mb-4 text-white">
                به خانواده آوید بپیوندید
              </h2>
              <p className="text-white/90 text-base md:text-lg mb-8">
                همین امروز منوی دیجیتال‌تان را بسازید؛ فردا روی میزهاست.
              </p>
              <AuthCtaLink
                label="شروع رایگان"
                className="inline-flex items-center gap-2 px-8 py-3 rounded-full bg-white text-ember-700 font-semibold shadow-md hover:opacity-90 transition-all active:scale-[0.98] motion-reduce:transform-none"
              >
                <ArrowLeft className="w-4 h-4" />
              </AuthCtaLink>
            </div>
          </section>
        </div>
      </main>
      <MainFooter />
    </>
  );
}
