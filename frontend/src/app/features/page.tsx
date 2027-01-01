import type { Metadata } from "next";
import Link from "next/link";
import {
  Smartphone,
  Zap,
  Palette,
  QrCode,
  BarChart3,
  Shield,
  ClipboardList,
  Headphones,
  ArrowLeft,
  Users,
  Wallet,
  Star,
  CheckCircle,
} from "lucide-react";
import MainHeader from "@/components/MainHeader";
import MainFooter from "@/components/MainFooter";
import AuthCtaLink from "@/components/AuthCtaLink";
import { helpArticleById, helpHref } from "@/features/help/registry";

export const metadata: Metadata = {
  title: "امکانات منوی دیجیتال آوید",
  description:
    "منوی QR بدون اپلیکیشن، سفارش آنلاین، صندوق و شیفت، گزارش فروش، مدیریت شعبه و پرسنل و سفارشی‌سازی کامل ظاهر — همه امکانات آوید برای رستوران، کافه و فست‌فود.",
  alternates: { canonical: "/features" },
  openGraph: {
    title: "امکانات منوی دیجیتال آوید",
    description: "از QR روی میز تا صندوق و گزارش فروش؛ همه‌چیز برای فروش بیشتر.",
    url: "/features",
  },
};

/** Registry-derived so a help slug rename cannot strand this CTA. */
const gettingStartedArticle = helpArticleById("getting-started");
const gettingStartedHref = gettingStartedArticle
  ? helpHref(gettingStartedArticle)
  : "/help/getting-started";

const features = [
  {
    icon: <QrCode className="w-6 h-6" />,
    title: "منوی QR بدون اپلیکیشن",
    desc: "هر میز QR خودش را دارد. مشتری اسکن می‌کند و در مرورگر وارد منوی سریع و فارسی می‌شود؛ بدون نصب و بدون آموزش.",
  },
  {
    icon: <ClipboardList className="w-6 h-6" />,
    title: "سفارش، صندوق و شیفت",
    desc: "ثبت سفارش سر میز، باز و بستن شیفت، صندوق روزانه و بدهی مشتری — همه دقیق، همه فارسی، همه در یک پنل.",
  },
  {
    icon: <Zap className="w-6 h-6" />,
    title: "ویرایش آنی قیمت و موجودی",
    desc: "قیمت، عکس و موجودی را در چند ثانیه عوض کنید. ناموجود شدن یک غذا یعنی یک تپ، نه چاپ دوباره منو.",
  },
  {
    icon: <Palette className="w-6 h-6" />,
    title: "ظاهر هماهنگ با برند شما",
    desc: "لوگو، رنگ و چیدمان منو با حال‌وهوای کافه و رستوران شما تنظیم می‌شود؛ سه تم آماده و سفارشی‌سازی کامل.",
  },
  {
    icon: <BarChart3 className="w-6 h-6" />,
    title: "گزارش فروش و پرفروش‌ها",
    desc: "فروش روزانه، ساعت شلوغ، غذای پرفروش و رفتار مشتری را ببینید و خرید و قیمت‌گذاری را دقیق‌تر کنید.",
  },
  {
    icon: <Users className="w-6 h-6" />,
    title: "مدیریت شعبه و پرسنل",
    desc: "دسترسی نقش‌دار برای صندوق‌دار، گارسون و مدیر؛ مناسب تک‌شعبه و زنجیره‌ای با گزارش تجمیعی.",
  },
  {
    icon: <Smartphone className="w-6 h-6" />,
    title: "کاملاً واکنش‌گرا و سریع",
    desc: "منو روی گوشی قدیمی هم سریع باز می‌شود؛ بهینه برای اینترنت ضعیف و کاملاً راست‌چین و فارسی.",
  },
  {
    icon: <Wallet className="w-6 h-6" />,
    title: "بدون سخت‌افزار گران",
    desc: "با همان گوشی و لپ‌تاپ فعلی شروع کنید. بدون دستگاه اضافه، بدون هزینه نصب و بدون قرارداد سنگین.",
  },
  {
    icon: <Star className="w-6 h-6" />,
    title: "نظر و امتیاز مشتری",
    desc: "مشتری بعد از سرو امتیاز و نظر می‌دهد؛ شما نقاط ضعف را زود می‌فهمید و کیفیت را بالا نگه می‌دارید.",
  },
  {
    icon: <Shield className="w-6 h-6" />,
    title: "امن و قابل اتکا",
    desc: "پشتیبان‌گیری خودکار، دسترسی امن و نقش‌دار و ثبت همه تغییرها؛ اطلاعات فروش شما همیشه در امان است.",
  },
  {
    icon: <ClipboardList className="w-6 h-6" />,
    title: "دسته‌بندی و عکس حرفه‌ای",
    desc: "دسته‌بندی صبحانه، نوشیدنی و غذا با عکس بهینه و توضیح فارسی؛ منویی که اشتها را باز می‌کند.",
  },
  {
    icon: <Headphones className="w-6 h-6" />,
    title: "پشتیبانی فارسی واقعی",
    desc: "آموزش راه‌اندازی، پاسخ سریع و همراهی تا روز شلوغ؛ ما کنار صندوق شما هستیم، نه پشت تیکت.",
  },
];

const audiences = [
  {
    title: "کافه و کافی‌شاپ",
    points: ["منوی نوشیدنی با عکس", "QR هر میز", "ویرایش فصلی سریع"],
  },
  {
    title: "رستوران",
    points: ["سفارش سر میز", "صندوق و شیفت", "گزارش پرفروش‌ها"],
  },
  {
    title: "فست‌فود و بیرون‌بر",
    points: ["سفارش سریع", "پیگیری سفارش", "منوی همیشه به‌روز"],
  },
];

export default function FeaturesPage() {
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: "امکانات منوی دیجیتال آوید",
    itemListElement: features.map((f, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: f.title,
      description: f.desc,
    })),
  };

  return (
    <>
      <MainHeader />
      <main className="rtl bg-sand-50 dark:bg-night-900 text-right pt-32 pb-20">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
        <div className="max-w-7xl mx-auto px-4 md:px-10">
          <section className="text-center mb-14">
            <span className="inline-flex items-center gap-2 rounded-full bg-ember-100 dark:bg-ember-500/15 text-ember-700 dark:text-ember-100 px-4 py-1.5 text-sm font-medium mb-4">
              <Zap className="w-4 h-4" />
              امکانات آوید
            </span>
            <h1 className="text-4xl md:text-5xl font-extrabold text-stone-900 dark:text-white leading-[1.3]">
              هرچه برای فروش با{" "}
              <span className="text-ember-700 dark:text-ember-500">منوی دیجیتال</span>{" "}
              لازم دارید
            </h1>
            <p className="text-stone-600 dark:text-stone-300 text-lg mt-4 max-w-2xl mx-auto leading-relaxed">
              از QR روی میز تا صندوق و گزارش فروش؛ یک ابزار ساده برای کاری که
              هر روز انجام می‌دهید: بهتر فروختن.
            </p>
            <div className="flex flex-wrap justify-center gap-3 mt-8">
              <AuthCtaLink
                label="شروع رایگان"
                className="px-8 py-3 rounded-full bg-gradient-to-l from-ember-500 to-ember-600 text-white font-semibold shadow-md hover:opacity-90 transition-all active:scale-[0.98] motion-reduce:transform-none"
              />
              <Link
                href="/pricing"
                className="px-8 py-3 rounded-full border border-ember-500 text-ember-700 dark:text-ember-200 font-semibold hover:bg-ember-500/10 transition-all active:scale-[0.98] motion-reduce:transform-none"
              >
                دیدن تعرفه‌ها
              </Link>
              <Link
                href={gettingStartedHref}
                className="px-8 py-3 rounded-full border border-ember-500 text-ember-700 dark:text-ember-200 font-semibold hover:bg-ember-500/10 transition-all active:scale-[0.98] motion-reduce:transform-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500"
              >
                راهنمای شروع کار
              </Link>
            </div>
          </section>

          <section aria-label="فهرست امکانات" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5 mb-20">
            {features.map((feature) => (
              <article
                key={feature.title}
                className="group rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-6 hover:shadow-md hover:border-ember-500/30 transition-all motion-reduce:transition-none"
              >
                <div className="w-12 h-12 rounded-xl bg-ember-100 dark:bg-ember-500/15 text-ember-700 dark:text-ember-100 grid place-items-center mb-4 group-hover:scale-110 motion-reduce:group-hover:scale-100 transition-transform motion-reduce:transition-none">
                  {feature.icon}
                </div>
                <h2 className="font-bold text-stone-900 dark:text-white mb-2 text-base">
                  {feature.title}
                </h2>
                <p className="text-sm text-stone-600 dark:text-stone-300 leading-relaxed">
                  {feature.desc}
                </p>
              </article>
            ))}
          </section>

          <section aria-label="مناسب چه کسب‌وکارهایی" className="mb-20">
            <h2 className="text-3xl font-bold text-stone-900 dark:text-white text-center mb-10">
              برای مدل کسب‌وکار شما
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 max-w-5xl mx-auto">
              {audiences.map((a) => (
                <div
                  key={a.title}
                  className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-6"
                >
                  <h3 className="text-lg font-bold text-stone-900 dark:text-white mb-4">
                    {a.title}
                  </h3>
                  <ul className="space-y-2.5">
                    {a.points.map((p) => (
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
              ))}
            </div>
          </section>

          <section className="text-center">
            <div className="rounded-2xl bg-gradient-to-l from-ember-500 to-ember-600 text-white p-8 md:p-12 shadow-lg shadow-ember-500/25 max-w-4xl mx-auto">
              <h2 className="text-2xl md:text-3xl font-extrabold mb-3 text-white">
                امروز امتحان کنید، امشب روی میز باشد
              </h2>
              <p className="text-white/90 mb-8">
                ثبت‌نام رایگان، بدون کارت بانکی. سوالی دارید؟{" "}
                <Link href="/contact" className="font-semibold underline underline-offset-4">
                  با ما حرف بزنید
                </Link>
                .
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
