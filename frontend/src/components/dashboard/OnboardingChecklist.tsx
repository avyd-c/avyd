"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CheckCircle2,
  Circle,
  Loader2,
  Sparkles,
  X,
} from "lucide-react";
import { Card } from "@/components/Card";
import {
  onboardingProgress,
  onboardingSteps,
  shouldShowOnboarding,
  type OnboardingDataState,
  type OnboardingStepState,
} from "@/features/onboarding/steps";
import { formatNumber } from "@/libs/price";
import { cn } from "@/libs/utils";
import { getMenus } from "@/store/menu/action";
import { featureGate } from "@/store/subscription/format";
import { dismissOnboarding } from "@/store/ui/uiSlice";
import { isEmployeeRole } from "@/store/user/role";
import { useAppDispatch, useAppSelector } from "@/store/hooks";

/** Local read state of the one menu-list request this card may fire. */
type MenusLoad = "idle" | "loading" | "ready" | "error";

const STEP_ICON_CLASSES: Record<OnboardingStepState, string> = {
  done: "border-green-500/30 bg-green-500/10 text-green-600 dark:border-green-400/30 dark:bg-green-500/15 dark:text-green-400",
  todo: "border-stone-200 bg-white text-stone-400 dark:border-white/10 dark:bg-night-800 dark:text-stone-500",
  loading:
    "border-stone-200 bg-white text-stone-400 dark:border-white/10 dark:bg-night-800 dark:text-stone-500",
};

/**
 * First-run guide on `/dashboard`.
 *
 * A brand-new owner otherwise lands on the full panel with a default name, an
 * empty profile and ~20 sidebar links. The card derives its steps from real
 * state only (`features/onboarding/steps.ts`): the saved business name, the
 * menu count and, when the plan allows ordering, the order count. It loads the
 * menu list once when the dashboard has not already done so, keeps a step in a
 * loading state until that answer arrives (never a flash of "not done"), hides
 * the order step on plans that cannot take orders, and disappears once
 * dismissed (persisted in the `ui` slice) or complete.
 */
export default function OnboardingChecklist() {
  const dispatch = useAppDispatch();

  const user = useAppSelector((state) => state.user.user);
  const employee = isEmployeeRole(user?.role);
  const dismissed = useAppSelector((state) => state.ui.onboardingDismissed);
  const qrSeen = useAppSelector((state) => state.ui.qrSeen);
  const currentPlan = useAppSelector((state) => state.subscription.current);

  const menus = useAppSelector((state) => state.menu.menus);
  const menusTotal = useAppSelector((state) => state.menu.menusTotal);

  const ordersTotal = useAppSelector((state) => state.order.ordersTotal);
  const orderPending = useAppSelector((state) => state.order.pending);
  const orderError = useAppSelector((state) => state.order.error);

  const [menusLoad, setMenusLoad] = useState<MenusLoad>("idle");
  // One request per mount: the ref survives the StrictMode double-invoke and
  // the effect re-runs that the local state below causes.
  const menusRequested = useRef(false);

  const menusReady =
    menusTotal > 0 || menus.length > 0 || menusLoad === "ready";
  const menusState: OnboardingDataState = menusReady
    ? "ready"
    : menusLoad === "error"
      ? "error"
      : "loading";

  useEffect(() => {
    if (dismissed || employee || menusReady || menusRequested.current) return;
    menusRequested.current = true;
    setMenusLoad("loading");
    dispatch(getMenus({ page: 1, limit: 1 }))
      .unwrap()
      .then(() => setMenusLoad("ready"))
      .catch(() => setMenusLoad("error"));
  }, [dispatch, dismissed, employee, menusReady]);

  const ordersState: OnboardingDataState = orderPending
    ? "loading"
    : orderError
      ? "error"
      : "ready";

  const steps = onboardingSteps({
    businessName: user?.businessName,
    qrSeen,
    menus: {
      count: menusTotal,
      state: menusState,
      firstMenuId: menus[0]?.id ?? null,
    },
    orders: {
      count: ordersTotal,
      state: ordersState,
      gate: featureGate(currentPlan?.plan.limits, "orders"),
    },
  });
  const progress = onboardingProgress(steps);

  if (employee || !shouldShowOnboarding(steps, dismissed)) return null;

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-espresso-50 text-espresso-700 dark:bg-caramel-500/15 dark:text-caramel-300">
            <Sparkles className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <h3 className="text-lg font-semibold text-stone-900 dark:text-stone-100">
              شروع سریع
            </h3>
            <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
              چند قدم تا آماده شدن کسب‌وکارت.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => dispatch(dismissOnboarding())}
          aria-label="بستن راهنمای شروع"
          title="بستن"
          className="grid h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-lg text-stone-400 transition-colors hover:bg-stone-100 hover:text-stone-600 motion-reduce:transition-none dark:text-stone-500 dark:hover:bg-white/5 dark:hover:text-stone-300"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="mt-4">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-stone-500 dark:text-stone-400">
          <span>پیشرفت</span>
          <span>
            {formatNumber(progress.done)} از {formatNumber(progress.total)} قدم
          </span>
        </div>
        <div
          role="progressbar"
          aria-label="پیشرفت راهنمای شروع"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progress.percent}
          className="mt-2 h-2 overflow-hidden rounded-full bg-stone-100 dark:bg-white/10"
        >
          <div
            className="h-full rounded-full bg-espresso-500 transition-all motion-reduce:transition-none dark:bg-caramel-400"
            style={{ width: `${progress.percent}%` }}
          />
        </div>
      </div>

      <ul className="mt-4 divide-y divide-stone-100 dark:divide-white/5">
        {steps.map((step) => (
          <li key={step.id}>
            <Link
              href={step.href}
              className="group flex items-start gap-3 rounded-xl px-1 py-3 transition-colors hover:bg-stone-100/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/50 motion-reduce:transition-none dark:hover:bg-white/5"
            >
              <span
                className={cn(
                  "mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full border",
                  STEP_ICON_CLASSES[step.state]
                )}
              >
                {step.state === "done" ? (
                  <CheckCircle2 className="h-4 w-4" />
                ) : step.state === "loading" ? (
                  <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />
                ) : (
                  <Circle className="h-4 w-4" />
                )}
              </span>

              <span className="min-w-0 flex-1">
                <span
                  className={cn(
                    "block break-words text-sm font-medium",
                    step.state === "done"
                      ? "text-stone-500 dark:text-stone-400"
                      : "text-stone-900 dark:text-stone-100"
                  )}
                >
                  {step.label}
                </span>
                <span className="mt-0.5 block break-words text-xs text-stone-500 dark:text-stone-400">
                  {step.description}
                </span>
              </span>

              <ArrowLeft className="mt-1 h-4 w-4 shrink-0 text-stone-400 transition-transform group-hover:-translate-x-0.5 motion-reduce:transform-none motion-reduce:transition-none dark:text-stone-500" />
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}
