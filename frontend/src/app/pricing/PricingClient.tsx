"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { CheckCircle, ChevronDown, Sparkles, XCircle, Shield, Headphones, Zap } from "lucide-react";
import MainHeader from "@/components/MainHeader";
import MainFooter from "@/components/MainFooter";
import AuthCtaLink from "@/components/AuthCtaLink";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  getCurrentPlan,
  getPlans,
  purchaseSubscription,
} from "@/store/subscription/action";
import { purchaseFailure, purchaseStart } from "@/features/subscription/purchase-gate";
import {
  buyButtonState,
  canStartPurchase,
  type InFlightPlan,
} from "@/features/subscription/purchase-lock";
import {
  estimateUpgrade,
  hasSubscriptionAccess,
  planRelation,
  purchaseOutcome,
  subscriptionPhase,
} from "@/features/subscription/upgrade-estimate";
import type { PlanResponse } from "@/store/subscription/subscriptionSlice";
import type { PlanDuration } from "@/store/subscription/format";
import {
  PLAN_DURATIONS,
  durationBasePrice,
  durationDiscountPercent,
  durationLabel,
  durationPrice,
  durationPriceSuffix,
  formatToman,
  planFeatureRows,
} from "@/store/subscription/format";
import { formatNumber } from "@/libs/price";
import { notifyError, notifySuccess } from "@/libs/toast";

const faqs = [
  {
    q: "آیا شروع واقعاً رایگان است؟",
    a: "بله. پلن رایگان بدون کارت بانکی و بدون محدودیت زمانی است؛ منو و QR را می‌سازید و هر وقت آماده رشد بودید ارتقا می‌دهید.",
  },
  {
    q: "تفاوت ماهانه، ۶ ماهه و سالانه چیست؟",
    a: "امکانات هر سه یکی است و فقط مدت پرداخت فرق می‌کند: ۶ ماهه ۱۰٪ و سالانه ۲۰٪ نسبت به پرداخت ماهانه ارزان‌تر است. تمدید خودکار وجود ندارد؛ هر دوره را خودتان تمدید می‌کنید.",
  },
  {
    q: "کد تخفیف را کجا بزنم؟",
    a: "همین بالا در کادر «کد تخفیف» بنویسید و بعد دکمه خرید پلن پولی را بزنید؛ تخفیف قبل از رفتن به درگاه اعمال می‌شود.",
  },
  {
    q: "اگر چند شعبه داشته باشم چه؟",
    a: "پلن‌های فعلی برای یک کسب‌وکار طراحی شده‌اند. اگر چند شعبه دارید با ما تماس بگیرید تا با هم بهترین راه را پیدا کنیم.",
  },
  {
    q: "اگر اشتراک را تمدید نکنم چه می‌شود؟",
    a: "پس از پایان اشتراک، ۳ روز مهلت دسترسی دارید و بعد از آن به پلن رایگان برمی‌گردید. منو و اطلاعات‌تان پاک نمی‌شود؛ هر وقت تمدید کنید همان‌جاست.",
  },
];

/**
 * The call to action of a card. The free plan starts a signup; every paid plan
 * is purchased through the same checkout flow (`handleBuy` → /subscription/purchase),
 * so all three plans are actionable, not just displayed.
 */
const ctaFor = (plan: PlanResponse) => {
  if (plan.price === 0) return { label: "شروع رایگان" };
  return { label: "انتخاب پلن" };
};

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
        <span className="font-semibold text-stone-900 dark:text-white group-hover:text-ember-600 dark:group-hover:text-ember-500 transition-colors motion-reduce:transition-none min-w-0 flex-1">
          {question}
        </span>
        <ChevronDown
          className={`w-5 h-5 text-stone-400 dark:text-stone-500 transition-transform motion-reduce:transition-none duration-300 shrink-0 mr-2 ${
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

/**
 * Client half of /pricing. The server page (`page.tsx`) fetches the plan
 * catalogue first (`fetchPlansServer`) so crawlers and first paint already
 * carry plan names/prices/features in the HTML; this component keeps every
 * interaction (duration toggle, discount code, purchase) and still refreshes
 * the catalogue through Redux on mount. Redux wins once loaded; SSR plans
 * are the fallback while pending or when the refresh fails.
 */
export default function PricingClient({
  initialPlans,
}: {
  initialPlans: PlanResponse[];
}) {
  const dispatch = useAppDispatch();
  const router = useRouter();
  const {
    plans: reduxPlans,
    current,
    pending,
    error,
  } = useAppSelector((state) => state.subscription);
  const plans = reduxPlans.length > 0 ? reduxPlans : initialPlans;
  const isAuthenticated = useAppSelector((state) => state.auth.isAuthenticated);

  const [discountCode, setDiscountCode] = useState("");
  const [buying, setBuying] = useState<InFlightPlan>(null);
  // The synchronous half of the lock: two clicks can land before React
  // re-renders the disabled buttons, so `handleBuy` guards on the ref too.
  const purchaseInFlight = useRef<InFlightPlan>(null);
  const [duration, setDuration] = useState<PlanDuration>(1);
  // Deep-linked plan (`/pricing?plan=pro`): highlighted so the owner lands on
  // the plan the billing page sent them for.
  const [selectedPlanKey, setSelectedPlanKey] = useState<string | null>(null);

  const handleBuy = async (plan: PlanResponse) => {
    // At most one purchase may be in flight: ignore a second click instead
    // of starting a parallel checkout.
    if (!canStartPurchase(purchaseInFlight.current)) return;
    // The current URL (including `?plan=pro&duration=6`) is the return target,
    // so the same plan term is selected again after login.
    const returnTo = window.location.pathname + window.location.search;
    const start = purchaseStart(isAuthenticated, returnTo);
    if (start.action === "login") {
      // A guest never reaches `POST /subscription/purchase` - and therefore
      // never the refresh interceptor's technical auth message.
      router.push(start.href);
      return;
    }
    purchaseInFlight.current = plan.id;
    setBuying(plan.id);
    try {
      const result = await dispatch(
        purchaseSubscription({
          planKey: plan.key,
          durationInMonths: duration,
          discountCode: discountCode?.trim() || undefined,
        })
      ).unwrap();
      // A fully credited upgrade activates with amount 0 and no gateway URL:
      // redirecting to the empty link would be a broken page.
      const outcome = purchaseOutcome(result?.data);
      if (outcome.action === "redirect") {
        window.location.href = outcome.url;
      } else if (outcome.action === "activated") {
        notifySuccess(result?.message, "پلن شما فعال شد.");
        dispatch(getCurrentPlan());
      } else {
        notifyError(null, "لینک پرداخت دریافت نشد. دوباره تلاش کنید.");
      }
    } catch (err) {
      // A 401 here means the session died mid-click (the interceptor already
      // spent its one refresh): send the owner to login instead of painting
      // the refresh-token message. Domain rejections (e.g. plan not
      // purchasable) keep their translated server message.
      const failure = purchaseFailure(err, returnTo);
      if (failure.action === "login") {
        router.push(failure.href);
      } else {
        notifyError(err, "خرید ناموفق بود.");
      }
    } finally {
      // Success (redirect), error and a missing payment link all release the
      // lock, so the buttons re-enable.
      purchaseInFlight.current = null;
      setBuying(null);
    }
  };

  useEffect(() => {
    dispatch(getPlans());
  }, [dispatch]);

  // The upgrade estimate and the no-downgrade lock need the owner's current
  // plan. The dashboard guard already loads it; this covers a direct visit to
  // /pricing after a reload (the subscription slice is not persisted).
  useEffect(() => {
    if (isAuthenticated) dispatch(getCurrentPlan());
  }, [dispatch, isAuthenticated]);

  // The landing/billing pages deep-link into a term and a plan
  // (`/pricing?plan=pro&duration=6`). Read them without `useSearchParams` —
  // that would force a Suspense boundary at build.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const requested = Number(params.get("duration"));
    const match = PLAN_DURATIONS.find((months) => months === requested);
    if (match) setDuration(match);
    const planKey = params.get("plan");
    if (planKey) setSelectedPlanKey(planKey);
  }, []);

  const currentPlan = current?.plan ?? null;
  const phase = subscriptionPhase(current?.subscription?.endDate);
  const access = hasSubscriptionAccess(phase);

  return (
    <>
      <MainHeader />
      <main className="rtl bg-sand-50 dark:bg-night-900 text-right pt-32 pb-20">
        <div className="max-w-7xl mx-auto px-4 md:px-10">
          <section className="text-center mb-10">
            <span className="inline-flex items-center gap-2 rounded-full bg-ember-100 dark:bg-ember-500/15 text-ember-700 dark:text-ember-100 px-4 py-1.5 text-sm font-medium mb-4">
              <Sparkles className="w-4 h-4" />
              تعرفه‌های شفاف آوید
            </span>
            <h1 className="text-4xl md:text-5xl font-extrabold text-stone-900 dark:text-white leading-[1.3]">
              با پلن رایگان شروع کنید،{" "}
              <span className="text-ember-700 dark:text-ember-500">وقتی رشد کردید</span>{" "}
              ارتقا دهید
            </h1>
            <p className="text-stone-600 dark:text-stone-300 text-lg mt-4 max-w-2xl mx-auto leading-relaxed">
              بدون هزینه پنهان، بدون قرارداد سنگین، بدون تمدید خودکار. پرداخت ۶
              ماهه ۱۰٪ و پرداخت سالانه ۲۰٪ ارزان‌تر از ماهانه است.
            </p>
            <div className="flex flex-wrap justify-center gap-x-6 gap-y-2 mt-6 text-sm text-stone-500 dark:text-stone-400">
              <span className="flex items-center gap-1.5">
                <Shield className="w-4 h-4 text-green-500 dark:text-green-400" />
                بدون نیاز به کارت بانکی برای شروع
              </span>
              <span className="flex items-center gap-1.5">
                <Zap className="w-4 h-4 text-green-500 dark:text-green-400" />
                فعال‌سازی فوری
              </span>
              <span className="flex items-center gap-1.5">
                <Headphones className="w-4 h-4 text-green-500 dark:text-green-400" />
                پشتیبانی فارسی
              </span>
            </div>
          </section>

          <div className="max-w-md mx-auto mb-8">
            <label htmlFor="discount" className="block text-sm font-medium text-stone-700 dark:text-stone-300 mb-2">کد تخفیف (اختیاری)</label>
            <input
              id="discount"
              value={discountCode}
              onChange={(e) => setDiscountCode(e.target.value)}
              className="w-full py-2.5 px-3 rounded-xl border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-900 dark:text-stone-100 transition motion-reduce:transition-none focus:outline-none focus:ring-2 focus:ring-ember-500"
              placeholder="مثلاً: AVID20"
              dir="ltr"
              autoComplete="off"
            />
            <p className="text-xs text-stone-500 dark:text-stone-400 mt-1.5">
              اگر از ما کد دارید، اول اینجا بنویسید بعد خرید بزنید.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2 mb-8">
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

          <section aria-label="پلن‌ها" className="grid grid-cols-1 md:grid-cols-3 gap-6 max-w-5xl mx-auto mb-16">
            {plans.map((plan) => {
              const popular = plan.key === "plus";
              const features = planFeatureRows(plan.limits);
              const cta = ctaFor(plan);
              const buy = buyButtonState(buying, plan.id);
              // The owner's live plan ranks the catalogue: lower plans are not
              // sellable (no downgrade), the same plan is a renewal, and a
              // higher one gets the prorated estimate.
              const relation =
                access && currentPlan
                  ? planRelation(plan.sortOrder, currentPlan.sortOrder)
                  : "upgrade";
              const blocked = relation === "downgrade";
              const estimate =
                access && relation === "upgrade" && plan.price > 0
                  ? estimateUpgrade({
                      basePrice: durationPrice(plan.price, duration),
                      subscription: current?.subscription,
                    })
                  : null;
              const selected = selectedPlanKey === plan.key;
              const ctaLabel = relation === "current" ? "تمدید پلن" : cta.label;
              return (
                <div
                  key={plan.id}
                  className={`relative rounded-2xl border p-6 shadow-sm bg-white dark:bg-night-800 transition-all motion-reduce:transition-none hover:shadow-md flex flex-col ${
                    popular
                      ? "border-ember-500"
                      : "border-stone-200 dark:border-white/10"
                  } ${
                    selected ? "ring-2 ring-ember-500" : ""
                  }`}
                  aria-current={selected ? "true" : undefined}
                >
                  {popular && (
                    <span className="absolute -top-3 right-1/2 translate-x-1/2 inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium bg-ember-500 text-white border border-ember-500">
                      محبوب‌ترین
                    </span>
                  )}

                  <h2 className="text-xl font-bold text-stone-900 dark:text-white">
                    {plan.name}
                  </h2>
                  <p className="text-sm text-stone-500 dark:text-stone-400 mt-1 min-h-5">
                    {plan.description}
                  </p>

                  <div className="mt-4 mb-6">
                    <span className="text-3xl font-extrabold text-ember-600 dark:text-ember-200">
                      {plan.price === 0
                        ? "رایگان"
                        : formatToman(durationPrice(plan.price, duration))}
                    </span>
                    {plan.price > 0 && (
                      <span className="text-sm text-stone-500 dark:text-stone-400 ms-2">
                        {durationPriceSuffix(duration)}
                      </span>
                    )}
                    {plan.price > 0 && duration > 1 && (
                      <p className="mt-1 text-xs text-stone-500 dark:text-stone-400">
                        <span className="line-through">
                          {formatToman(
                            durationBasePrice(plan.price, duration)
                          )}
                        </span>
                        <span className="ms-2 font-medium text-green-600 dark:text-green-400">
                          {formatNumber(durationDiscountPercent(duration))}٪
                          تخفیف
                        </span>
                      </p>
                    )}
                  </div>

                  {estimate && (
                    <div className="mb-6 rounded-xl border border-ember-200 dark:border-ember-500/20 bg-ember-50 dark:bg-ember-500/10 px-3 py-2">
                      <p className="text-sm font-medium text-ember-700 dark:text-ember-200">
                        برآورد قابل پرداخت پس از کسر اعتبار:{" "}
                        {formatToman(estimate.payable)}
                      </p>
                      <p className="mt-0.5 text-xs text-stone-500 dark:text-stone-400">
                        این مبلغ تخمینی است؛ مبلغ نهایی سمت سرور محاسبه می‌شود.
                      </p>
                    </div>
                  )}

                  <ul className="space-y-3 mb-6 flex-1">
                    {features.map((f) => (
                      <li
                        key={f.key}
                        className="flex items-center gap-2 text-sm text-stone-600 dark:text-stone-300"
                      >
                        {f.allowed ? (
                          <CheckCircle className="w-4 h-4 text-green-500 dark:text-green-400 shrink-0" />
                        ) : (
                          <XCircle className="w-4 h-4 text-stone-400 dark:text-stone-500 shrink-0" />
                        )}
                        {f.label}: {f.value}
                      </li>
                    ))}
                  </ul>

                  {blocked && (
                    <p className="mb-3 rounded-xl bg-stone-100 dark:bg-white/5 px-3 py-2 text-xs text-stone-600 dark:text-stone-300">
                      پلن فعلی شما بالاتر است؛ امکان تغییر به پلن پایین‌تر وجود
                      ندارد. برای ادامه، پلن فعلی را تمدید کنید یا ارتقا دهید.
                    </p>
                  )}

                  {blocked ? (
                    <button
                      type="button"
                      disabled
                      className="block w-full text-center py-2.5 rounded-full font-semibold text-sm border border-stone-300 dark:border-white/10 text-stone-400 dark:text-stone-500 opacity-60 cursor-not-allowed"
                    >
                      تغییر به پلن پایین‌تر ممکن نیست
                    </button>
                  ) : plan.price === 0 ? (
                    <AuthCtaLink
                      label={cta.label}
                      className={`block w-full text-center py-2.5 rounded-full font-semibold text-sm transition-all motion-reduce:transition-none active:scale-[0.98] motion-reduce:active:scale-100 cursor-pointer ${
                        popular
                          ? "bg-gradient-to-l from-ember-500 to-ember-600 text-white shadow-md hover:opacity-90"
                          : "border border-ember-500 text-ember-700 dark:text-ember-200 hover:bg-ember-500 hover:text-white"
                      }`}
                    />
                  ) : (
                    <button
                      type="button"
                      disabled={buy.disabled}
                      onClick={() => handleBuy(plan)}
                      className={`block w-full text-center py-2.5 rounded-full font-semibold text-sm transition-all motion-reduce:transition-none active:scale-[0.98] motion-reduce:active:scale-100 cursor-pointer disabled:cursor-not-allowed ${
                        popular
                          ? "bg-gradient-to-l from-ember-500 to-ember-600 text-white shadow-md hover:opacity-90 disabled:opacity-60"
                          : "border border-ember-500 text-ember-700 dark:text-ember-200 hover:bg-ember-500 hover:text-white disabled:opacity-60"
                      }`}
                    >
                      {buy.pending ? "لطفا صبر کنید..." : ctaLabel}
                    </button>
                  )}
                </div>
              );
            })}

            {plans.length === 0 && (
              <div className="md:col-span-3 text-center py-6">
                {error ? (
                  <p className="text-sm text-red-500">{error}</p>
                ) : (
                  <p className="text-stone-500 dark:text-stone-400">
                    {pending ? "در حال دریافت پلن‌ها..." : "هیچ پلنی وجود ندارد"}
                  </p>
                )}
              </div>
            )}
          </section>

          <section aria-label="چرا آوید" className="grid grid-cols-1 sm:grid-cols-3 gap-5 max-w-5xl mx-auto mb-16">
            {[
              { icon: <Shield className="w-5 h-5" />, title: "بدون ریسک", desc: "رایگان شروع کنید؛ بدون قرارداد و تمدید خودکار." },
              { icon: <Zap className="w-5 h-5" />, title: "راه‌اندازی امروز", desc: "امروز ثبت‌نام، امشب QR روی میز." },
              { icon: <Headphones className="w-5 h-5" />, title: "همراه شما", desc: "آموزش و پشتیبانی فارسی تا روز شلوغ." },
            ].map((c) => (
              <div key={c.title} className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-6 text-center">
                <div className="w-11 h-11 rounded-xl bg-ember-100 dark:bg-ember-500/15 text-ember-700 dark:text-ember-100 grid place-items-center mx-auto mb-3">
                  {c.icon}
                </div>
                <h3 className="font-bold text-stone-900 dark:text-white mb-1">{c.title}</h3>
                <p className="text-sm text-stone-600 dark:text-stone-300">{c.desc}</p>
              </div>
            ))}
          </section>

          <section aria-label="سوالات متداول تعرفه" className="max-w-3xl mx-auto">
            <h2 className="text-2xl font-bold text-stone-900 dark:text-white text-center mb-8">
              سوالات متداول تعرفه‌ها
            </h2>
            <div className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-6">
              {faqs.map((faq, i) => (
                <FaqItem key={i} question={faq.q} answer={faq.a} />
              ))}
            </div>
            <p className="text-center text-sm text-stone-500 dark:text-stone-400 mt-6">
              هنوز مطمئن نیستید؟{" "}
              <Link href="/contact" className="text-ember-700 dark:text-ember-200 font-semibold hover:underline transition-colors motion-reduce:transition-none">
                با ما حرف بزنید
              </Link>{" "}
              یا{" "}
              <Link href="/features" className="text-ember-700 dark:text-ember-200 font-semibold hover:underline transition-colors motion-reduce:transition-none">
                امکانات را ببینید
              </Link>
              .
            </p>
          </section>
        </div>
      </main>
      <MainFooter />
    </>
  );
}
