"use client";

import Link from "next/link";
import { CreditCard } from "lucide-react";
import type { PlanKey } from "@/libs/api-errors";

const PLAN_FA_LABEL: Record<PlanKey, string> = {
  free: "پلن رایگان",
  plus: "پلن پلاس",
  pro: "پلن پرو",
};

/**
 * Shown in place of a capability the current plan does not include (or that the
 * owner has already saturated). Keeps the disabled action visible-ish but
 * routes the owner to the dashboard billing section instead of letting them
 * fire a request that can only end in a "دسترسی ندارید" toast.
 *
 * When `requiredPlan` is present it came verbatim from the backend 403
 * `subscription.plan_limit_exceeded` envelope (`requiredPlan: PlanKey|null`,
 * never matched on the translated message) — see `getPlanLimitRequiredPlan`
 * in `@/libs/api-errors`.
 */
export default function PlanUpgradePrompt({
  title,
  description,
  href = "/dashboard/settings/billing",
  requiredPlan,
}: {
  title: string;
  description: string;
  /**
   * Where the upgrade action leads. The dashboard billing section by default;
   * pass `/pricing` only for a public surface outside the dashboard.
   */
  href?: string;
  /** Verbatim backend upgrade target; `null` = already on the top plan. */
  requiredPlan?: PlanKey | null;
}) {
  return (
    <div className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-6 flex flex-col items-start gap-4">
      <div className="flex items-center gap-2 text-stone-900 dark:text-stone-100">
        <CreditCard className="w-5 h-5 text-ember-600 dark:text-ember-200" />
        <h2 className="text-lg font-semibold">{title}</h2>
      </div>
      <p className="text-sm text-stone-600 dark:text-stone-300">{description}</p>
      {requiredPlan !== undefined && (
        <p className="text-sm text-stone-700 dark:text-stone-200">
          {requiredPlan === null
            ? "پلن فعلی شما بالاترین پلن است."
            : `پلن مورد نیاز: ${PLAN_FA_LABEL[requiredPlan] ?? requiredPlan}`}
        </p>
      )}
      <Link
        href={href}
        className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-ember-500 dark:bg-ember-500 text-white text-sm hover:bg-ember-600 dark:hover:bg-ember-600 transition motion-reduce:transition-none cursor-pointer"
      >
        خرید اشتراک
      </Link>
    </div>
  );
}