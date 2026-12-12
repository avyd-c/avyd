// app/settings/billing/page.tsx
"use client";

import { useEffect } from "react";
import Link from "next/link";
import { ArrowUpRight, CreditCard, RefreshCw } from "lucide-react";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { getCurrentPlan, getPlans } from "@/store/subscription/action";
import type {
  PlanLimitsResponse,
  PlanResponse,
  PlanSnapshotResponse,
  PlanSubscriptionResponse,
  PlanUsageResponse,
} from "@/store/subscription/subscriptionSlice";
import {
  NOT_IN_PLAN_LABEL,
  PLAN_DURATIONS,
  UNLIMITED_LABEL,
  describeLimit,
  durationLabel,
  formatToman,
  planFeatureRows,
  toFaDigits,
  usageRatio,
  type PlanDuration,
} from "@/store/subscription/format";
import {
  planRelation,
  subscriptionPhase,
} from "@/features/subscription/upgrade-estimate";

/**
 * The three counters the server reports a live usage number for. Every other
 * row of the table is a boolean feature, which has no usage — those rows show
 * the plan's own «فعال» / «غیرفعال».
 */
function usedOf(usage: PlanUsageResponse, key: string): number | undefined {
  if (key === "menus") return usage.menus;
  if (key === "categories") return usage.categories;
  if (key === "items") return usage.items;
  return undefined;
}

/** The cap behind a counter row. `undefined`/boolean rows resolve to `null`. */
function limitOf(limits: PlanLimitsResponse, key: string): number | null {
  if (key === "menus") return limits.menus;
  if (key === "categories") return limits.categories;
  if (key === "items") return limits.items;
  return null;
}

/**
 * «۳ از ۱۰۰ مورد» for a capped counter. An unlimited plan and a `0` cap both
 * have nothing to compare against, so they keep the plain limit label —
 * `describeLimit` keeps those two states apart.
 */
function usageText(used: number, limit: number | null): string {
  if (limit === null || limit === 0) return describeLimit(limit);
  return `${toFaDigits(used)} از ${describeLimit(limit)}`;
}

/** The AI quota line: «۱۲ از ۱۰۰», «نامحدود» or «غیرفعال» when AI is off. */
function aiQuotaText(
  allowed: boolean,
  limit: number | null,
  used: number
): string {
  if (!allowed || limit === 0) return NOT_IN_PLAN_LABEL;
  if (limit === null) return UNLIMITED_LABEL;
  return `${toFaDigits(used)} از ${toFaDigits(limit)}`;
}

/**
 * The term to preselect for a renewal: the current term's length when the
 * catalogue still sells it, otherwise the one-month default (a retired 3-month
 * term must not pre-fill a duration the purchase DTO rejects).
 */
function termDuration(
  subscription: PlanSubscriptionResponse | null | undefined
): PlanDuration {
  const months = subscription?.durationInMonths;
  return PLAN_DURATIONS.find((duration) => duration === months) ?? 1;
}

/** The pricing deep-link that pre-selects a plan and a term. */
function pricingHref(planKey: string, duration: PlanDuration): string {
  return `/pricing?plan=${encodeURIComponent(planKey)}&duration=${duration}`;
}

/**
 * The expiry/grace notice. There is no auto-renewal, so this is the only place
 * the owner is warned: due-soon (server `isExpiringSoon`), the 3-day grace
 * window after the end date, and the expired state after it. The grace window
 * keeps access but no upgrade credit, so the copy says «دسترسی» and never
 * promises value.
 */
function ExpiryNotice({ snapshot }: { snapshot: PlanSnapshotResponse }) {
  const { plan, subscription } = snapshot;
  if (plan.price === 0 || !subscription) return null;
  const endDate = subscription.endDate;
  if (!endDate) return null;

  const phase = subscriptionPhase(endDate);
  const renewHref = pricingHref(plan.key, termDuration(subscription));

  let tone: "warning" | "danger";
  let title: string;
  let body: string;
  let cta: string;

  if (phase === "grace") {
    tone = "warning";
    title = "اشتراک شما به پایان رسیده و در مهلت ۳ روزه هستید.";
    body =
      "دسترسی شما فعلاً حفظ شده است؛ پس از پایان این مهلت قابلیت‌ها غیرفعال می‌شوند. تمدید خودکار وجود ندارد، پس اشتراک را تمدید کنید.";
    cta = "تمدید اشتراک";
  } else if (phase === "expired") {
    tone = "danger";
    title = "مهلت ۳ روزه اشتراک شما هم به پایان رسید.";
    body =
      "قابلیت‌های پلن فعلی غیرفعال شده‌اند. برای فعال‌سازی دوباره، اشتراک را تمدید کنید.";
    cta = "فعال‌سازی مجدد";
  } else if (phase === "active" && subscription.isExpiringSoon) {
    tone = "warning";
    title = `اشتراک شما ${toFaDigits(
      Math.max(0, subscription.daysRemaining ?? 0)
    )} روز دیگر به پایان می‌رسد.`;
    body =
      "برای جلوگیری از قطع دسترسی، پلن خود را تمدید کنید. تمدید خودکار وجود ندارد.";
    cta = "تمدید اشتراک";
  } else {
    return null;
  }

  const shell =
    tone === "danger"
      ? "bg-red-50 dark:bg-red-900/20 border-red-200 dark:border-red-800"
      : "bg-amber-50 dark:bg-amber-900/20 border-amber-200 dark:border-amber-800";
  const titleTone =
    tone === "danger"
      ? "text-red-800 dark:text-red-200"
      : "text-amber-800 dark:text-amber-200";
  const bodyTone =
    tone === "danger"
      ? "text-red-700 dark:text-red-300"
      : "text-amber-700 dark:text-amber-300";
  const ctaTone =
    tone === "danger"
      ? "bg-red-600 hover:bg-red-700 text-white"
      : "bg-amber-500 hover:bg-amber-600 text-white";

  return (
    <div
      className={`${shell} border rounded-2xl shadow-sm p-4 md:p-6 flex flex-col md:flex-row md:items-center justify-between gap-3`}
    >
      <div className="min-w-0">
        <p className={`text-sm font-semibold ${titleTone}`}>{title}</p>
        <p className={`text-xs mt-1 ${bodyTone}`}>{body}</p>
      </div>
      <Link
        href={renewHref}
        className={`${ctaTone} px-4 py-2 rounded-xl text-sm font-medium transition motion-reduce:transition-none active:scale-[0.98] motion-reduce:active:scale-100 cursor-pointer shrink-0`}
      >
        {cta}
      </Link>
    </div>
  );
}

function CurrentPlan({
  snapshot,
  plans,
}: {
  snapshot: PlanSnapshotResponse;
  plans: PlanResponse[];
}) {
  const { plan, usage, subscription } = snapshot;
  const limits = plan.limits;
  const rows = planFeatureRows(limits);

  const aiAllowed = limits.ai === true;
  const aiLimit = aiAllowed ? limits.aiRequestsPerMonth : null;
  const aiUsed = usage.aiRequestsThisMonth;
  const aiRatio = aiAllowed ? usageRatio(aiUsed, aiLimit) : null;

  const phase = subscriptionPhase(subscription?.endDate);
  const renewDuration = termDuration(subscription);
  const upgradePlans = plans
    .filter(
      (candidate) =>
        candidate.isActive &&
        planRelation(candidate.sortOrder, plan.sortOrder) === "upgrade"
    )
    .sort((a, b) => a.sortOrder - b.sortOrder);

  return (
    <>
      {/* خلاصه اشتراک فعلی */}
      <div className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-4 md:p-6 flex flex-col gap-4">
        <h2 className="text-lg font-semibold flex items-center gap-2 text-stone-900 dark:text-stone-100">
          <CreditCard className="w-5 h-5 text-ember-600 dark:text-ember-200" /> اشتراک فعلی
        </h2>
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 flex-wrap">
          <div className="min-w-0">
            <p className="text-xl font-bold text-stone-900 dark:text-stone-100">
              {plan.name}
            </p>
            <p className="text-stone-500 dark:text-stone-400 text-sm">
              {plan.description}
            </p>
            {plan.price === 0 ? (
              <p className="text-stone-500 dark:text-stone-400 text-sm">
                رایگان
              </p>
            ) : subscription?.durationInMonths ? (
              <p className="text-stone-500 dark:text-stone-400 text-sm">
                {durationLabel(subscription.durationInMonths)}
                {typeof subscription.pricePaid === "number" &&
                  ` — ${formatToman(subscription.pricePaid)} پرداخت‌شده`}
              </p>
            ) : (
              <p className="text-stone-500 dark:text-stone-400 text-sm">
                قیمت پایه ماهانه: {formatToman(plan.price)}
              </p>
            )}
            {subscription?.endDate && (
              <p className="text-stone-500 dark:text-stone-400 text-sm">
                اعتبار تا{" "}
                {new Date(subscription.endDate).toLocaleDateString("fa-IR")}
                {phase === "grace" && " — در مهلت ۳ روزه دسترسی"}
                {phase === "expired" && " — منقضی شده"}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {plan.price > 0 && (
              <Link
                href={pricingHref(plan.key, renewDuration)}
                className="px-4 py-2 rounded-xl bg-ember-500 hover:bg-ember-600 text-white text-sm font-medium flex items-center gap-2 transition motion-reduce:transition-none active:scale-[0.98] motion-reduce:active:scale-100 cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" /> تمدید پلن
              </Link>
            )}
            {upgradePlans.map((candidate) => (
              <Link
                key={candidate.id}
                href={pricingHref(candidate.key, renewDuration)}
                className="px-4 py-2 rounded-xl bg-white dark:bg-night-800 border border-stone-300 dark:border-white/10 text-stone-700 dark:text-stone-200 hover:border-ember-500 text-sm font-medium flex items-center gap-2 transition motion-reduce:transition-none active:scale-[0.98] motion-reduce:active:scale-100 cursor-pointer"
              >
                ارتقا به {candidate.name} <ArrowUpRight className="w-4 h-4" />
              </Link>
            ))}
            {plan.price === 0 && upgradePlans.length === 0 && (
              <Link
                href="/pricing"
                className="px-4 py-2 rounded-xl bg-ember-500 hover:bg-ember-600 text-white text-sm font-medium flex items-center gap-2 transition motion-reduce:transition-none active:scale-[0.98] motion-reduce:active:scale-100 cursor-pointer"
              >
                مشاهده پلن‌ها <ArrowUpRight className="w-4 h-4" />
              </Link>
            )}
          </div>
        </div>
      </div>

      {/* محدودیت‌ها و مصرف */}
      <div className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-4 md:p-6 space-y-4">
        <h2 className="text-lg font-semibold text-stone-900 dark:text-stone-100">جزئیات پلن و مصرف</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-right text-stone-700 dark:text-stone-300">
            <thead className="text-xs uppercase text-stone-500 dark:text-stone-400 border-b border-stone-200 dark:border-white/10">
              <tr>
                <th className="px-4 py-3 text-right">امکان</th>
                <th className="px-4 py-3 text-right">محدودیت پلن</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const used = usedOf(usage, row.key);
                return (
                  <tr
                    key={row.key}
                    className="border-b border-stone-100 dark:border-white/5 hover:bg-stone-50 dark:hover:bg-white/5 transition-colors motion-reduce:transition-none"
                  >
                    <td className="px-4 py-3">{row.label}</td>
                    <td className="px-4 py-3">
                      {used === undefined
                        ? row.value
                        : usageText(used, limitOf(limits, row.key))}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-medium text-stone-700 dark:text-stone-200">
              سهمیه هوش مصنوعی
            </p>
            <p className="text-sm text-stone-500 dark:text-stone-400">
              {aiQuotaText(aiAllowed, aiLimit, aiUsed)}
            </p>
          </div>
          {aiRatio !== null && (
            <div className="w-full h-2 bg-stone-200 dark:bg-white/10 rounded-full">
              <div
                className="h-full bg-ember-500 rounded-full transition-all duration-1000 motion-reduce:transition-none"
                style={{ width: `${aiRatio}%` }}
              />
            </div>
          )}
        </div>
      </div>
    </>
  );
}

export default function BillingPage() {
  const dispatch = useAppDispatch();
  const { current, plans, pending, error } = useAppSelector(
    (state) => state.subscription
  );

  useEffect(() => {
    dispatch(getCurrentPlan());
  }, [dispatch]);

  // The upgrade buttons need the catalogue's ranking, not just the current
  // plan; fetch it once when the page is opened directly.
  const hasPlans = plans.length > 0;
  useEffect(() => {
    if (!hasPlans) dispatch(getPlans());
  }, [dispatch, hasPlans]);

  return (
    <div className="space-y-6">
      {/* هدر */}
      <div>
        <h1 className="text-2xl font-bold text-stone-900 dark:text-white">
          صورت‌حساب
        </h1>
        <p className="text-stone-500 dark:text-stone-400">
          اشتراک فعلی، محدودیت‌ها و مصرف ماه جاری.
        </p>
      </div>

      {current && <ExpiryNotice snapshot={current} />}
      {current ? (
        <CurrentPlan snapshot={current} plans={plans} />
      ) : (
        <div className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-6 text-center">
          <p
            className={
              error
                ? "text-sm text-red-600 dark:text-red-400"
                : "text-stone-500 dark:text-stone-400"
            }
          >
            {error
              ? error
              : pending
                ? "در حال دریافت اطلاعات اشتراک..."
                : "اطلاعاتی برای نمایش وجود ندارد"}
          </p>
        </div>
      )}
    </div>
  );
}
