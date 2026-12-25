"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { motion, useReducedMotion, AnimatePresence, MotionConfig } from "framer-motion";
import {
  BarChart3,
  CheckCircle,
  ChevronDown,
  ClipboardList,
  CreditCard,
  Headphones,
  Heart,
  MessageCircle,
  Palette,
  QrCode,
  Smartphone,
  Sparkles,
  Star,
  TrendingUp,
  Users,
  Wallet,
  Zap,
} from "lucide-react";
import MainHeader from "@/components/MainHeader";
import MainFooter from "@/components/MainFooter";
import AuthCtaLink from "@/components/AuthCtaLink";
import { Badge } from "@/components/Badge";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { getPlans } from "@/store/subscription/action";
import type { PlanKey } from "@/store/subscription/subscriptionSlice";
import type { PlanDuration } from "@/store/subscription/format";
import {
  PLAN_DURATIONS,
  durationBasePrice,
  durationDiscountPercent,
  durationLabel,
  durationPrice,
  durationPriceSuffix,
  formatToman,
} from "@/store/subscription/format";
import { starRatingLabel } from "@/features/rating/star-label";
import { formatNumber } from "@/libs/price";

/* ─── Hero Phone Mockup ─── */
function PhoneMockup() {
  return (
    <div className="relative mx-auto w-64 sm:w-72">
      <div className="relative rounded-2xl border-4 border-stone-800 dark:border-white/10 bg-stone-900 dark:bg-night-800 p-2 shadow-xl">
        <div className="rounded-2xl bg-sand-50 dark:bg-night-900 overflow-hidden">
          <div className="flex items-center justify-between px-5 py-2 text-[10px] text-stone-500 dark:text-stone-400">
            <span>۹:۴۱</span>
            <div className="h-4 w-16 rounded-full bg-stone-900 dark:bg-white/10" />
            <div className="flex gap-1" aria-hidden="true">
              <div className="h-2 w-2 rounded-full bg-stone-400 dark:bg-stone-500" />
              <div className="h-2 w-2 rounded-full bg-stone-400 dark:bg-stone-500" />
            </div>
          </div>

          <div className="bg-gradient-to-l from-ember-500 to-ember-600 px-4 py-3 text-white">
            <p className="text-sm font-bold">کافه آفتاب</p>
            <p className="text-[10px] text-white/80">منوی دیجیتال • سفارش آنلاین</p>
          </div>

          <div className="space-y-2 p-3">
            {[
              { name: "کافه لاتته", price: "۸۵,۰۰۰", color: "bg-amber-100 dark:bg-amber-500/15" },
              { name: "کیک شکلاتی", price: "۶۵,۰۰۰", color: "bg-rose-100 dark:bg-rose-500/15" },
              { name: "اسموتی توت‌فرنگی", price: "۷۲,۰۰۰", color: "bg-pink-100 dark:bg-pink-500/15" },
            ].map((item) => (
              <div
                key={item.name}
                className="flex items-center gap-3 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 p-2"
              >
                <div className={`h-10 w-10 rounded-lg ${item.color}`} aria-hidden="true" />
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-semibold text-stone-800 dark:text-stone-100 truncate">
                    {item.name}
                  </p>
                  <p className="text-[10px] text-stone-500 dark:text-stone-400">{item.price} تومان</p>
                </div>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-around border-t border-stone-200 dark:border-white/10 py-2" aria-hidden="true">
            <div className="h-2 w-2 rounded-full bg-ember-500" />
            <div className="h-2 w-2 rounded-full bg-stone-300 dark:bg-white/10" />
            <div className="h-2 w-2 rounded-full bg-stone-300 dark:bg-white/10" />
            <div className="h-2 w-2 rounded-full bg-stone-300 dark:bg-white/10" />
          </div>
        </div>
      </div>

      <motion.div
        animate={{ y: [0, -8, 0] }}
        transition={{ duration: 3, repeat: Infinity, ease: "easeInOut" }}
        className="absolute -top-4 -right-4 rounded-2xl bg-white dark:bg-night-800 shadow-sm border border-stone-200 dark:border-white/10 px-3 py-2 flex items-center gap-2"
      >
        <div className="h-8 w-8 rounded-full bg-green-100 dark:bg-green-500/15 grid place-items-center">
          <TrendingUp className="w-4 h-4 text-green-600 dark:text-green-400" />
        </div>
        <div>
          <p className="text-[10px] text-stone-500 dark:text-stone-400">فروش امروز</p>
          <p className="text-xs font-bold text-stone-900 dark:text-white">+۲۴٪</p>
        </div>
      </motion.div>

      <motion.div
        animate={{ y: [0, 8, 0] }}
        transition={{ duration: 3.5, repeat: Infinity, ease: "easeInOut" }}
        className="absolute -bottom-4 -left-4 rounded-2xl bg-white dark:bg-night-800 shadow-sm border border-stone-200 dark:border-white/10 px-3 py-2 flex items-center gap-2"
      >
        <div className="h-8 w-8 rounded-full bg-ember-100 dark:bg-ember-500/15 grid place-items-center">
          <Star className="w-4 h-4 text-ember-700 dark:text-ember-100" />
        </div>
        <div>
          <p className="text-[10px] text-stone-500 dark:text-stone-400">رضایت مشتری</p>
          <p className="text-xs font-bold text-stone-900 dark:text-white">۴.۹ از ۵</p>
        </div>
      </motion.div>
    </div>
  );
}

/* ─── Stats Counter ─── */
function AnimatedStat({
  value,
  suffix,
  label,
}: {
  value: number;
  suffix: string;
  label: string;
}) {
  const [count, setCount] = useState(0);
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    if (reduceMotion) {
      setCount(value);
      return;
    }
    const duration = 1200;
    const startTime = Date.now();
    let raf = 0;
    const tick = () => {
      const progress = Math.min((Date.now() - startTime) / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      setCount(Math.round(eased * value));
      if (progress < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, reduceMotion]);

  return (
    <div className="text-center">
      <p className="text-3xl md:text-4xl font-extrabold text-ember-700 dark:text-ember-100">
        {count.toLocaleString("fa-IR")}
        {suffix}
      </p>
      <p className="text-sm text-stone-500 dark:text-stone-400 mt-1">{label}</p>
    </div>
  );
}

/* ─── FAQ Item ─── */
function FaqItem({ question, answer }: { question: string; answer: string }) {
  const [open, setOpen] = useState(false);
  const reduceMotion = useReducedMotion();
  return (
    <div className="border-b border-stone-200 dark:border-white/10 last:border-0">
      <button
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="w-full flex items-center justify-between gap-3 py-4 text-right cursor-pointer group"
      >
        <span className="font-semibold text-stone-900 dark:text-white group-hover:text-ember-700 dark:group-hover:text-ember-100 transition-colors motion-reduce:transition-none min-w-0 flex-1">
          {question}
        </span>
        <ChevronDown
          className={`w-5 h-5 text-stone-400 dark:text-stone-500 transition-transform duration-300 motion-reduce:transition-none shrink-0 mr-2 ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={reduceMotion ? { opacity: 0 } : { height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={reduceMotion ? { opacity: 0 } : { height: 0, opacity: 0 }}
            transition={{ duration: reduceMotion ? 0 : 0.25 }}
            className="overflow-hidden"
          >
            <p className="pb-4 text-sm text-stone-600 dark:text-stone-300 leading-relaxed">
              {answer}
            </p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/* ─── Main Landing Page ─── */
export default function HomePage() {
  const dispatch = useAppDispatch();
  const catalogue = useAppSelector((state) => state.subscription.plans);
  const [duration, setDuration] = useState<PlanDuration>(1);
  const reduceMotion = useReducedMotion();

  // The catalogue drives the live names and prices; the static cards below are
  // the first paint (and the fallback if the request fails).
  useEffect(() => {
    dispatch(getPlans());
  }, [dispatch]);

  const features = [
    {
      icon: <QrCode className="w-6 h-6" />,
      title: "منوی QR بدون اپلیکیشن",
      desc: "مشتری با یک اسکن وارد منوی فارسی و سریع شما می‌شود؛ بدون نصب، بدون معطلی.",
    },
    {
      icon: <ClipboardList className="w-6 h-6" />,
      title: "سفارش و صندوق یکپارچه",
      desc: "ثبت سفارش سر میز، صندوق، شیفت و بدهی مشتری در یک پنل ساده و دقیق.",
    },
    {
      icon: <Zap className="w-6 h-6" />,
      title: "ویرایش آنی قیمت و موجودی",
      desc: "قیمت، موجودی و عکس را در چند ثانیه عوض کنید؛ همه گوشی‌ها همان لحظه به‌روز می‌شوند.",
    },
    {
      icon: <Palette className="w-6 h-6" />,
      title: "ظاهر هماهنگ با برند شما",
      desc: "رنگ، لوگو و چیدمان منو دقیقاً با حال‌وهوای کافه و رستوران شما تنظیم می‌شود.",
    },
    {
      icon: <BarChart3 className="w-6 h-6" />,
      title: "گزارش فروش و پرفروش‌ها",
      desc: "ببینید چه ساعتی، چه غذایی و با چه حاشیه سودی می‌فروشید و بهتر تصمیم بگیرید.",
    },
    {
      icon: <Users className="w-6 h-6" />,
      title: "مدیریت شعبه و پرسنل",
      desc: "دسترسی نقش‌دار برای صندوق‌دار، گارسون و مدیر؛ مناسب تک‌شعبه و زنجیره‌ای.",
    },
    {
      icon: <Wallet className="w-6 h-6" />,
      title: "بدون سخت‌افزار گران",
      desc: "با همان گوشی و لپ‌تاپ فعلی شروع کنید؛ بدون دستگاه اضافه و هزینه پنهان.",
    },
    {
      icon: <Headphones className="w-6 h-6" />,
      title: "پشتیبانی فارسی واقعی",
      desc: "آموزش راه‌اندازی، پاسخ سریع و همراهی قدم‌به‌قدم تا روز شلوغ جمعه.",
    },
  ];

  const steps = [
    {
      num: "۱",
      title: "ثبت‌نام با موبایل",
      desc: "فقط با شماره موبایل وارد شوید؛ بدون کارت بانکی و بدون فرم طولانی.",
    },
    {
      num: "۲",
      title: "ساخت منو در چند دقیقه",
      desc: "دسته‌بندی، غذا، قیمت و عکس را وارد کنید یا از قالب آماده کافه و رستوران شروع کنید.",
    },
    {
      num: "۳",
      title: "چاپ QR و شروع فروش",
      desc: "کد QR میزها را چاپ کنید؛ مشتری اسکن می‌کند، سفارش می‌دهد و شما می‌فروشید.",
    },
  ];

  // Static fallbacks: the landing page must render its prices before the
  // catalogue arrives (and when it never does). Names and amounts match the
  // seeded plans so a slow API never moves the price.
  const planCards: {
    key: PlanKey;
    name: string;
    price: number;
    desc: string;
    features: string[];
    cta: string;
    popular: boolean;
  }[] = [
    {
      key: "free",
      name: "پلن رایگان",
      price: 0,
      desc: "برای شروع و تست جدی",
      features: [
        "۱ منو",
        "۱۰ دسته‌بندی",
        "۱۰۰ آیتم",
        "QR اختصاصی",
        "بدون کارت بانکی",
      ],
      cta: "شروع رایگان",
      popular: false,
    },
    {
      key: "plus",
      name: "پلن پلاس",
      price: 450000,
      desc: "برای کافه و رستوران پرکار",
      features: [
        "۳ منو و ۳۰۰ آیتم",
        "سفارش، انبار و رسپی",
        "هوش مصنوعی (۱۰۰ درخواست در ماه)",
        "۲ کارمند و ۲ صندوق",
        "۱ گیگابایت فضا",
      ],
      cta: "انتخاب پلن پلاس",
      popular: true,
    },
    {
      key: "pro",
      name: "پلن پرو",
      price: 980000,
      desc: "برای کسب‌وکارهای پرکار و تیم‌های بزرگ",
      features: [
        "همه امکانات پلن پلاس",
        "منو، آیتم، کارمند و صندوق نامحدود",
        "هوش مصنوعی (۱۰۰۰ درخواست در ماه)",
        "فضای ذخیره‌سازی نامحدود",
        "پشتیبانی ویژه",
      ],
      cta: "انتخاب پلن پرو",
      popular: false,
    },
  ];

  const testimonials = [
    {
      name: "کافه آفتاب",
      role: "کافه • تهران",
      text: "از روزی که QR را روی میزها گذاشتیم، سفارش اشتباه تقریباً صفر شد و سرعت سرو بالا رفت. منو هم دقیقاً به رنگ کافه ماست.",
      rating: 5,
    },
    {
      name: "رستوران گل‌ها",
      role: "رستوران • اصفهان",
      text: "تغییر قیمت آخر هفته دیگر کابوس نیست؛ در یک دقیقه از گوشی عوض می‌کنم. گزارش پرفروش‌ها هم برای خرید هفتگی عالی است.",
      rating: 5,
    },
    {
      name: "فست‌فود تند",
      role: "فست‌فود • مشهد",
      text: "صندوق و شیفت و بدهی مشتری همه یکجاست. پرسنل جدید در یک روز یاد گرفتند و پشتیبانی واقعاً جواب می‌دهد.",
      rating: 5,
    },
  ];

  const faqs = [
    {
      q: "آیا برای ساخت منو به دانش فنی نیاز دارم؟",
      a: "نه. فرم‌ها فارسی و قدم‌به‌قدم‌اند. دسته‌بندی و غذا را وارد می‌کنید، عکس می‌گذارید و منتشر می‌کنید. اگر جایی گیر کنید، پشتیبانی راه‌اندازی همراه شماست.",
    },
    {
      q: "مشتری برای دیدن منو باید اپلیکیشن نصب کند؟",
      a: "نه. مشتری دوربین گوشی را روی QR می‌گیرد و منو در مرورگر باز می‌شود. روی همه گوشی‌ها سریع و خواناست و نیازی به نصب هیچ برنامه‌ای نیست.",
    },
    {
      q: "تغییر قیمت و ناموجود شدن غذا چقدر طول می‌کشد؟",
      a: "در حد چند ثانیه. از پنل یا گوشی تغییر می‌دهید و همه مشتری‌ها نسخه جدید را می‌بینند؛ بدون چاپ مجدد و بدون هزینه اضافه.",
    },
    {
      q: "برای چند شعبه مناسب است؟",
      a: "پلن‌های فعلی برای یک کسب‌وکار طراحی شده‌اند و هر پلن یک منو و QR اختصاصی می‌دهد. اگر چند شعبه دارید با ما تماس بگیرید تا با هم بهترین راه را پیدا کنیم.",
    },
    {
      q: "هزینه و لغو اشتراک چطور است؟",
      a: "پلن رایگان بدون هزینه است. برای پلن‌های پولی می‌توانید ماهانه، ۶ ماهه یا سالانه پرداخت کنید؛ ۶ ماهه ۱۰٪ و سالانه ۲۰٪ نسبت به ماهانه ارزان‌تر است. هزینه پنهانی نیست و هر وقت بخواهید می‌توانید لغو کنید.",
    },
  ];

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "SoftwareApplication",
        name: "آوید — منوی دیجیتال",
        applicationCategory: "BusinessApplication",
        operatingSystem: "Web",
        inLanguage: "fa-IR",
        offers: { "@type": "Offer", price: "0", priceCurrency: "IRR" },
      },
      {
        "@type": "FAQPage",
        mainEntity: faqs.map((f) => ({
          "@type": "Question",
          name: f.q,
          acceptedAnswer: { "@type": "Answer", text: f.a },
        })),
      },
    ],
  };

  return (
    <MotionConfig reducedMotion={reduceMotion ? "always" : "never"}>
      <MainHeader />

      <main className="rtl text-right bg-sand-50 dark:bg-night-900">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
        {/* ═══════════ HERO ═══════════ */}
        <section className="relative overflow-hidden pt-32 pb-16 md:pt-40 md:pb-24 bg-sand-50 dark:bg-night-900">
          <div className="relative max-w-7xl mx-auto px-4 md:px-10">
            <div className="flex flex-col lg:flex-row items-center gap-12 lg:gap-16">
              <div className="flex-1 text-center lg:text-right min-w-0">
                <motion.div
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.5 }}
                >
                  <Badge className="bg-ember-100 dark:bg-ember-500/15 text-ember-700 dark:text-ember-100 border border-ember-500/20 mb-6">
                    <Sparkles className="w-4 h-4" />
                    منوی دیجیتال فارسی برای رستوران و کافه
                  </Badge>
                </motion.div>

                <motion.h1
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.5, delay: 0.1 }}
                  className="text-4xl md:text-5xl lg:text-6xl font-extrabold text-stone-900 dark:text-white leading-[1.25]"
                >
                  منوی QR که{" "}
                  <span className="text-ember-700 dark:text-ember-500">
                    سریع‌تر می‌فروشد
                  </span>{" "}
                  و خطا را صفر می‌کند
                </motion.h1>

                <motion.p
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.5, delay: 0.2 }}
                  className="text-stone-600 dark:text-stone-300 text-lg leading-relaxed mt-6 max-w-xl mx-auto lg:mx-0"
                >
                  با آوید در چند دقیقه منوی دیجیتال بسازید: QR اختصاصی هر میز،
                  سفارش آنلاین، صندوق و گزارش فروش — بدون اپلیکیشن، بدون
                  سخت‌افزار گران، کاملاً فارسی و راست‌چین.
                </motion.p>

                <motion.div
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.5, delay: 0.3 }}
                  className="flex flex-wrap items-center justify-center lg:justify-start gap-3 mt-8"
                >
                  <AuthCtaLink
                    label="شروع رایگان"
                    className="px-8 py-3 rounded-full bg-gradient-to-l from-ember-500 to-ember-600 text-white font-semibold shadow-lg shadow-ember-500/25 hover:shadow-xl hover:shadow-ember-500/30 hover:opacity-90 transition-all active:scale-[0.98] motion-reduce:transform-none"
                  />
                  <Link
                    href="/pricing"
                    className="px-8 py-3 rounded-full border border-ember-500 text-ember-700 dark:text-ember-200 hover:bg-ember-500/10 font-semibold transition-all active:scale-[0.98] motion-reduce:transform-none"
                  >
                    دیدن تعرفه‌ها
                  </Link>
                </motion.div>

                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ duration: 0.5, delay: 0.5 }}
                  className="flex flex-wrap items-center justify-center lg:justify-start gap-x-6 gap-y-2 mt-8 text-sm text-stone-600 dark:text-stone-400"
                >
                  <span className="flex items-center gap-1.5">
                    <CheckCircle className="w-4 h-4 text-green-500 dark:text-green-400" />
                    بدون نیاز به کارت بانکی
                  </span>
                  <span className="flex items-center gap-1.5">
                    <CheckCircle className="w-4 h-4 text-green-500 dark:text-green-400" />
                    راه‌اندازی در چند دقیقه
                  </span>
                  <span className="flex items-center gap-1.5">
                    <CheckCircle className="w-4 h-4 text-green-500 dark:text-green-400" />
                    پشتیبانی فارسی
                  </span>
                </motion.div>
              </div>

              <motion.div
                initial={{ opacity: 0, x: -30 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.6, delay: 0.3 }}
                className="flex-1 flex justify-center w-full"
              >
                <PhoneMockup />
              </motion.div>
            </div>
          </div>
        </section>

        {/* ═══════════ STATS ═══════════ */}
        <section aria-label="آمار آوید" className="py-12 md:py-16 bg-white dark:bg-night-900 border-y border-stone-200 dark:border-white/10">
          <div className="max-w-7xl mx-auto px-4 md:px-10">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-8">
              <AnimatedStat value={500} suffix="+" label="کسب‌وکار فعال" />
              <AnimatedStat value={50000} suffix="+" label="منوی ساخته‌شده" />
              <AnimatedStat value={98} suffix="٪" label="رضایت کاربران" />
              <AnimatedStat value={24} suffix="/۷" label="پشتیبانی فارسی" />
            </div>
          </div>
        </section>

        {/* ═══════════ FEATURES ═══════════ */}
        <section aria-labelledby="home-features" className="py-20 md:py-28 bg-sand-50 dark:bg-night-900">
          <div className="max-w-7xl mx-auto px-4 md:px-10">
            <div className="text-center mb-14">
              <Badge className="bg-ember-100 dark:bg-ember-500/15 text-ember-700 dark:text-ember-100 border border-ember-500/20 mb-4">
                <Zap className="w-4 h-4" />
                امکانات کلیدی
              </Badge>
              <h2 id="home-features" className="text-3xl md:text-4xl font-bold text-stone-900 dark:text-white">
                همه‌چیز برای فروش بیشتر با منوی دیجیتال
              </h2>
              <p className="text-stone-600 dark:text-stone-300 mt-4 max-w-2xl mx-auto leading-relaxed">
                از QR روی میز تا صندوق و گزارش؛ ابزاری که هم کار شما را سبک می‌کند
                هم تجربه مشتری را بهتر.{" "}
                <Link href="/features" className="text-ember-700 dark:text-ember-200 font-semibold hover:underline transition-colors motion-reduce:transition-none">
                  همه امکانات
                </Link>
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              {features.map((feature, i) => (
                <motion.article
                  key={feature.title}
                  initial={{ opacity: 0, y: 20 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, margin: "-50px" }}
                  transition={{ duration: 0.4, delay: Math.min(i * 0.05, 0.2) }}
                  className="group rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-6 hover:shadow-md hover:border-ember-500/30 transition-all motion-reduce:transition-none"
                >
                  <div className="w-12 h-12 rounded-xl bg-ember-100 dark:bg-ember-500/15 text-ember-700 dark:text-ember-100 grid place-items-center mb-4 group-hover:scale-110 motion-reduce:group-hover:scale-100 transition-transform duration-300 motion-reduce:transition-none">
                    {feature.icon}
                  </div>
                  <h3 className="font-bold text-stone-900 dark:text-white mb-2">
                    {feature.title}
                  </h3>
                  <p className="text-sm text-stone-600 dark:text-stone-300 leading-relaxed">
                    {feature.desc}
                  </p>
                </motion.article>
              ))}
            </div>
          </div>
        </section>

        {/* ═══════════ HOW IT WORKS ═══════════ */}
        <section aria-labelledby="home-steps" className="py-20 md:py-28 bg-white dark:bg-night-900">
          <div className="max-w-7xl mx-auto px-4 md:px-10">
            <div className="text-center mb-14">
              <Badge tone="success" className="mb-4">
                <Smartphone className="w-4 h-4" />
                شروع آسان
              </Badge>
              <h2 id="home-steps" className="text-3xl md:text-4xl font-bold text-stone-900 dark:text-white">
                در ۳ قدم ساده شروع کنید
              </h2>
              <p className="text-stone-600 dark:text-stone-300 mt-4">
                امروز ثبت‌نام کنید، امشب روی میزهایتان QR بچسبانید.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
              {steps.map((step, i) => (
                <div key={step.num} className="relative text-center">
                  {i < steps.length - 1 && (
                    <div className="hidden md:block absolute top-12 left-0 w-full h-0.5 bg-ember-500/20" aria-hidden="true" />
                  )}
                  <div className="relative inline-flex items-center justify-center w-20 h-20 md:w-24 md:h-24 rounded-full bg-gradient-to-l from-ember-500 to-ember-600 text-white text-2xl md:text-3xl font-bold shadow-lg shadow-ember-500/25 mb-6">
                    {step.num}
                  </div>
                  <h3 className="text-lg md:text-xl font-bold text-stone-900 dark:text-white mb-2">
                    {step.title}
                  </h3>
                  <p className="text-sm text-stone-600 dark:text-stone-300 leading-relaxed max-w-xs mx-auto">
                    {step.desc}
                  </p>
                </div>
              ))}
            </div>

            <div className="text-center mt-10">
              <AuthCtaLink
                label="همین حالا ثبت‌نام کنید"
                className="inline-flex items-center gap-2 px-8 py-3 rounded-full bg-ember-500 text-white font-semibold shadow-md hover:bg-ember-600 transition-all active:scale-[0.98] motion-reduce:transform-none"
              />
            </div>
          </div>
        </section>

        {/* ═══════════ PRICING ═══════════ */}
        <section aria-labelledby="home-pricing" className="py-20 md:py-28 bg-sand-50 dark:bg-night-900">
          <div className="max-w-7xl mx-auto px-4 md:px-10">
            <div className="text-center mb-10">
              <Badge tone="info" className="mb-4">
                <CreditCard className="w-4 h-4" />
                تعرفه‌ها
              </Badge>
              <h2 id="home-pricing" className="text-3xl md:text-4xl font-bold text-stone-900 dark:text-white">
                پلن مناسب خود را انتخاب کنید
              </h2>
              <p className="text-stone-600 dark:text-stone-300 mt-4">
                بدون هزینه پنهان، لغو در هر زمان —{" "}
                <Link href="/pricing" className="text-ember-700 dark:text-ember-200 font-semibold hover:underline transition-colors motion-reduce:transition-none">
                  مقایسه کامل تعرفه‌ها
                </Link>
              </p>

              <div className="flex flex-wrap items-center justify-center gap-2 mt-8">
                {PLAN_DURATIONS.map((months) => (
                  <button
                    key={months}
                    type="button"
                    onClick={() => setDuration(months)}
                    className={`px-4 py-2 rounded-full text-sm font-medium transition-all motion-reduce:transition-none cursor-pointer ${
                      duration === months
                        ? "bg-ember-500 text-white"
                        : "border border-stone-300 dark:border-white/10 text-stone-700 dark:text-stone-300 hover:border-ember-500"
                    }`}
                  >
                    {durationLabel(months)}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 max-w-5xl mx-auto">
              {planCards.map((card) => {
                const livePlan = catalogue.find((p) => p.key === card.key);
                const name = livePlan?.name ?? card.name;
                const price = livePlan?.price ?? card.price;
                return (
                  <div
                    key={card.key}
                    className={`relative rounded-2xl bg-white dark:bg-night-800 border shadow-sm p-6 transition-all motion-reduce:transition-none hover:shadow-md ${
                      card.popular
                        ? "border-ember-500 md:scale-[1.02] motion-reduce:transform-none"
                        : "border-stone-200 dark:border-white/10"
                    }`}
                  >
                    {card.popular && (
                      <span className="absolute -top-3 right-1/2 translate-x-1/2">
                        <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium bg-ember-500 text-white border border-ember-500">
                          محبوب‌ترین
                        </span>
                      </span>
                    )}

                    <h3 className="text-xl font-bold text-stone-900 dark:text-white">
                      {name}
                    </h3>
                    <p className="text-sm text-stone-500 dark:text-stone-400 mt-1">
                      {card.desc}
                    </p>

                    <div className="mt-4 mb-6">
                      {price === 0 ? (
                        <span className="text-3xl font-extrabold text-stone-900 dark:text-white">
                          رایگان
                        </span>
                      ) : (
                        <>
                          <span className="text-3xl font-extrabold text-stone-900 dark:text-white">
                            {formatToman(durationPrice(price, duration))}
                          </span>
                          <span className="text-sm text-stone-500 dark:text-stone-400 ms-2">
                            {durationPriceSuffix(duration)}
                          </span>
                          {duration > 1 && (
                            <p className="mt-1 text-xs text-stone-500 dark:text-stone-400">
                              <span className="line-through">
                                {formatToman(
                                  durationBasePrice(price, duration)
                                )}
                              </span>
                              <span className="ms-2 font-medium text-green-600 dark:text-green-400">
                                {formatNumber(durationDiscountPercent(duration))}٪
                                تخفیف
                              </span>
                            </p>
                          )}
                        </>
                      )}
                    </div>

                    <ul className="space-y-3 mb-6">
                      {card.features.map((f) => (
                        <li
                          key={f}
                          className="flex items-center gap-2 text-sm text-stone-600 dark:text-stone-300"
                        >
                          <CheckCircle className="w-4 h-4 text-green-500 dark:text-green-400 shrink-0" />
                          {f}
                        </li>
                      ))}
                    </ul>

                    {card.key === "free" ? (
                      <AuthCtaLink
                        label={card.cta}
                        className={`block w-full text-center py-2.5 rounded-full font-semibold text-sm transition-all active:scale-[0.98] motion-reduce:transform-none ${
                          card.popular
                            ? "bg-gradient-to-l from-ember-500 to-ember-600 text-white shadow-md hover:opacity-90"
                            : "border border-ember-500 text-ember-700 dark:text-ember-200 hover:bg-ember-500/10"
                        }`}
                      />
                    ) : (
                      <Link
                        href={`/pricing?duration=${duration}`}
                        className={`block w-full text-center py-2.5 rounded-full font-semibold text-sm transition-all active:scale-[0.98] motion-reduce:transform-none ${
                          card.popular
                            ? "bg-gradient-to-l from-ember-500 to-ember-600 text-white shadow-md hover:opacity-90"
                            : "border border-ember-500 text-ember-700 dark:text-ember-200 hover:bg-ember-500/10"
                        }`}
                      >
                        {card.cta}
                      </Link>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* ═══════════ TESTIMONIALS ═══════════ */}
        <section aria-labelledby="home-reviews" className="py-20 md:py-28 bg-white dark:bg-night-900">
          <div className="max-w-7xl mx-auto px-4 md:px-10">
            <div className="text-center mb-14">
              <Badge tone="warning" className="mb-4">
                <Heart className="w-4 h-4" />
                نظرات کاربران
              </Badge>
              <h2 id="home-reviews" className="text-3xl md:text-4xl font-bold text-stone-900 dark:text-white">
                کافه‌ها و رستوران‌ها چه می‌گویند
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 max-w-5xl mx-auto">
              {testimonials.map((t) => (
                <figure
                  key={t.name}
                  className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-6 flex flex-col"
                >
                  <div
                    className="flex gap-1 mb-4"
                    role="img"
                    aria-label={starRatingLabel(t.rating)}
                  >
                    {Array.from({ length: t.rating }).map((_, j) => (
                      <Star
                        key={j}
                        aria-hidden="true"
                        className="w-4 h-4 text-yellow-500 dark:text-yellow-400 fill-yellow-500 dark:fill-yellow-400"
                      />
                    ))}
                  </div>
                  <blockquote className="text-sm text-stone-600 dark:text-stone-300 leading-relaxed mb-4 flex-1">
                    &ldquo;{t.text}&rdquo;
                  </blockquote>
                  <figcaption className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-gradient-to-l from-ember-500 to-ember-600 text-white grid place-items-center text-sm font-bold shrink-0">
                      {t.name[0]}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-stone-900 dark:text-white truncate">
                        {t.name}
                      </p>
                      <p className="text-xs text-stone-500 dark:text-stone-400">
                        {t.role}
                      </p>
                    </div>
                  </figcaption>
                </figure>
              ))}
            </div>
          </div>
        </section>

        {/* ═══════════ FAQ ═══════════ */}
        <section aria-labelledby="home-faq" className="py-20 md:py-28 bg-sand-50 dark:bg-night-900">
          <div className="max-w-3xl mx-auto px-4 md:px-10">
            <div className="text-center mb-10">
              <Badge tone="neutral" className="mb-4">
                <MessageCircle className="w-4 h-4" />
                سوالات متداول
              </Badge>
              <h2 id="home-faq" className="text-3xl md:text-4xl font-bold text-stone-900 dark:text-white">
                پاسخ سوالات شما
              </h2>
            </div>

            <div className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-6">
              {faqs.map((faq) => (
                <FaqItem key={faq.q} question={faq.q} answer={faq.a} />
              ))}
            </div>
          </div>
        </section>

        {/* ═══════════ CTA ═══════════ */}
        <section aria-label="شروع" className="py-20 md:py-28 bg-white dark:bg-night-900">
          <div className="max-w-7xl mx-auto px-4 md:px-10">
            <div className="relative overflow-hidden rounded-2xl bg-gradient-to-l from-ember-500 to-ember-600 text-white p-8 md:p-16 text-center shadow-lg shadow-ember-500/25">
              <div className="relative">
                <h2 className="text-3xl md:text-4xl font-extrabold mb-4 text-white leading-snug">
                  امشب منوی دیجیتال‌تان روی میز باشد
                </h2>
                <p className="text-white/90 text-base md:text-lg mb-8 max-w-xl mx-auto leading-relaxed">
                  ثبت‌نام کنید، منو را بسازید و QR را چاپ کنید — همه‌چیز در یک
                  عصر. فردا مشتری‌ها سریع‌تر سفارش می‌دهند.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-3">
                  <AuthCtaLink
                    label="شروع رایگان"
                    className="px-8 py-3 rounded-full bg-white text-ember-700 font-semibold shadow-lg hover:shadow-xl hover:opacity-90 transition-all active:scale-[0.98] motion-reduce:transform-none"
                  />
                  <Link
                    href="/contact"
                    className="px-8 py-3 rounded-full border border-white/60 text-white font-semibold hover:bg-white/10 transition-all active:scale-[0.98] motion-reduce:transform-none"
                  >
                    گفت‌وگو با ما
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ═══════════ ENAMAD ═══════════ */}
        <section
          aria-label="نماد اعتماد الکترونیکی"
          className="pb-4 bg-white dark:bg-night-900"
        >
          <div
            className="flex justify-center"
            dangerouslySetInnerHTML={{
              __html:
                "<a referrerpolicy='origin' target='_blank' href='https://trustseal.enamad.ir/?id=9366148&Code=wGtONAon2xY4AHxZLYeGHtd6oNOGpweJ'><img referrerpolicy='origin' src='https://trustseal.enamad.ir/logo.aspx?id=9366148&Code=wGtONAon2xY4AHxZLYeGHtd6oNOGpweJ' alt='' style='cursor:pointer' code='wGtONAon2xY4AHxZLYeGHtd6oNOGpweJ'></a>",
            }}
          />
        </section>
      </main>

      <MainFooter />
    </MotionConfig>
  );
}
