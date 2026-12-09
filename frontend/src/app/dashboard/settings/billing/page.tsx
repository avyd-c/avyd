// app/settings/billing/page.tsx
"use client";

import { useEffect } from "react";
import Link from "next/link";
import { ArrowUpRight, CreditCard } from "lucide-react";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { getCurrentPlan } from "@/store/subscription/action";
import type {
  PlanLimitsResponse,
  PlanSnapshotResponse,
  PlanUsageResponse,
} from "@/store/subscription/subscriptionSlice";
import {
  NOT_IN_PLAN_LABEL,
  UNLIMITED_LABEL,
  describeLimit,
  durationLabel,
  formatToman,
  planFeatureRows,
  toFaDigits,
  usageRatio,
} from "@/store/subscription/format";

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

function CurrentPlan({ snapshot }: { snapshot: PlanSnapshotResponse }) {
  const { plan, usage, subscription } = snapshot;
  const limits = plan.limits;
  const rows = planFeatureRows(limits);

  const aiAllowed = limits.ai === true;
  const aiLimit = aiAllowed ? limits.aiRequestsPerMonth : null;
  const aiUsed = usage.aiRequestsThisMonth;
  const aiRatio = aiAllowed ? usageRatio(aiUsed, aiLimit) : null;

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
              </p>
            )}
          </div>
          <Link
            href="/pricing"
            className="px-4 py-2 rounded-xl bg-ember-500 hover:bg-ember-600 text-white text-sm font-medium flex items-center gap-2 transition motion-reduce:transition-none active:scale-[0.98] motion-reduce:active:scale-100 cursor-pointer"
          >
            ارتقا پلن <ArrowUpRight className="w-4 h-4" />
          </Link>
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
  const { current, pending, error } = useAppSelector(
    (state) => state.subscription
  );

  useEffect(() => {
    dispatch(getCurrentPlan());
  }, [dispatch]);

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

      {current?.subscription?.isExpiringSoon && (
        <div className="bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-2xl shadow-sm p-4 md:p-6 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-amber-800 dark:text-amber-200">
              اشتراک شما {current.subscription.daysRemaining} روز دیگر به پایان می‌رسد.
            </p>
            <p className="text-xs text-amber-700 dark:text-amber-300 mt-1">
              برای جلوگیری از غیرفعال شدن قابلیت‌ها، پلن خود را ارتقا دهید.
            </p>
          </div>
          <Link
            href="/pricing"
            className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-sm font-medium transition motion-reduce:transition-none active:scale-[0.98] motion-reduce:active:scale-100 cursor-pointer"
          >
            ارتقا پلن
          </Link>
        </div>
      )}
      {current ? (
        <CurrentPlan snapshot={current} />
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