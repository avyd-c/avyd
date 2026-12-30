"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import {
  Activity,
  BarChart3,
  ClipboardList,
  MenuSquare,
  Package,
  PlusCircle,
  RefreshCw,
  Settings,
  ShoppingCart,
  Wallet,
} from "lucide-react";
import AssistantSpotlight from "@/components/assistant/AssistantSpotlight";
import AlertList from "@/components/dashboard/AlertList";
import InsightTabs from "@/components/dashboard/InsightTabs";
import KpiCard from "@/components/dashboard/KpiCard";
import OnboardingChecklist from "@/components/dashboard/OnboardingChecklist";
import QuickLink from "@/components/dashboard/QuickLink";
import RecentOrders from "@/components/dashboard/RecentOrders";
import DoughnutChart from "@/components/dashboard/charts/DoughnutChart";
import HourlyBarChart from "@/components/dashboard/charts/HourlyBarChart";
import TrendChart from "@/components/dashboard/charts/TrendChart";
import PlanUpgradePrompt from "@/components/subscription/PlanUpgradePrompt";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import {
  categoryColor,
  hasDailyActivity,
  hasHourlyActivity,
  paymentSlices,
  reportSectionState,
  sliceSeries,
} from "@/features/reports/chart-series";
import { presetRange } from "@/features/reports/presets";
import type { ReportSection } from "@/features/reports/types";
import {
  activeBreakdown,
  averageTicket,
  buildAlerts,
  dayOverDay,
  topItemsWithShare,
} from "@/features/dashboard/pulse";
import {
  CHANGE_TONE_CLASSES,
  TREND_WINDOWS,
  trendChange,
  trendDayLabel,
  windowLabel,
  type TrendWindow,
} from "@/features/order/trend-view";
import { formatNumber, formatPrice } from "@/libs/price";
import { canSeeLink } from "@/libs/shell";
import { canUseCapability } from "@/features/employee/capabilities";
import { cn } from "@/libs/utils";
import { getOrders } from "@/store/order/action";
import { getReportsOverview } from "@/store/reports/action";
import { getCurrentPlan } from "@/store/subscription/action";
import { hasFeature } from "@/store/subscription/format";
import { navEntryVisible } from "@/features/subscription/nav-gate";
import { useAppDispatch, useAppSelector } from "@/store/hooks";

/** Neutral state for a section with nothing to draw yet (never a fake 0). */
function SectionNote({ children }: { children: ReactNode }) {
  return (
    <Card>
      <p className="text-center text-sm text-stone-500 dark:text-stone-400">
        {children}
      </p>
    </Card>
  );
}

/** The top-items card's own loading / empty / error copy. */
const TOP_ITEMS_MESSAGES = {
  loading: "در حال دریافت...",
  empty: "در این بازه فروشی ثبت نشده است.",
  error: "دریافت پرفروش‌ترین آیتم‌ها ناموفق بود.",
} as const;

/**
 * The owner's Daily Pulse.
 *
 * One `GET /reports/overview` per plan/window change carries every number on
 * this page (`sales` + `breakdowns` when orders are in the plan, `inventory`
 * when inventory is) and one `GET /orders` carries the recent list — the home
 * page no longer duplicates the summary, trend and inventory reads. The plan is
 * still the gate: while it is unknown nothing gated is dispatched, and a
 * feature the plan does not include never fires a request that can only 403.
 */
export default function DashboardPage() {
  const dispatch = useAppDispatch();

  const user = useAppSelector((state) => state.user.user);
  const name = user?.businessName || user?.name;
  // D5: an employee lands here after login; the assistant CTA would only 403.
  const role = user?.role;
  const permissions = user?.permissions;
  const canReadOrders = canUseCapability(user, "orders:read");
  const canReadReports = canUseCapability(user, "reports:read");
  const {
    orders,
    pending: orderPending,
    error: orderError,
  } = useAppSelector((state) => state.order);
  const {
    overview,
    pending: overviewPending,
    error: overviewError,
  } = useAppSelector((state) => state.reports);
  const currentPlan = useAppSelector((state) => state.subscription.current);
  const planPending = useAppSelector((state) => state.subscription.pending);
  const planLimits = currentPlan?.plan.limits;

  const [planChecked, setPlanChecked] = useState(currentPlan !== null);
  const [days, setDays] = useState<TrendWindow>(7);

  /*
    The plan decides whether `/reports/overview` may include the sales and
    inventory sections at all. Fetch it once if the layout-level bootstrap has
    not resolved it; while it is unknown the page shows a neutral note, never a
    fabricated number and never a feature we guessed to be off.
  */
  useEffect(() => {
    if (currentPlan !== null || planChecked || planPending) return;
    let active = true;
    dispatch(getCurrentPlan())
      .unwrap()
      .catch(() => undefined)
      .finally(() => {
        if (active) setPlanChecked(true);
      });
    return () => {
      active = false;
    };
  }, [dispatch, currentPlan, planChecked, planPending]);

  const planReady = currentPlan !== null || planChecked;
  const planOrdersAllowed =
    planReady &&
    (currentPlan === null || hasFeature(currentPlan.plan.limits, "orders"));
  const planInventoryAllowed =
    planReady &&
    (currentPlan === null ||
      hasFeature(currentPlan.plan.limits, "inventory"));
  const ordersAllowed = planOrdersAllowed && canReadOrders;
  // `/reports/overview` is gated on `reports:read` for the whole payload (not
  // `orders:read`/`inventory:read`), so a reports-only employee still sees
  // the report sections the plan allows.
  const reportsOrdersAllowed = planOrdersAllowed && canReadReports;
  const reportsInventoryAllowed = planInventoryAllowed && canReadReports;

  /*
    `shifts`, `ratings` and `ratingsSummary` are deliberately absent: the home
    pulse does not render them, and an unrequested section costs the backend
    work for nothing.
  */
  const include = useMemo<ReportSection[]>(() => {
    const sections: ReportSection[] = [];
    if (reportsOrdersAllowed) sections.push("sales", "breakdowns");
    if (reportsInventoryAllowed) sections.push("inventory");
    return sections;
  }, [reportsOrdersAllowed, reportsInventoryAllowed]);

  // Local noon on both ends, so the backend's local calendar day matches ours.
  const range = useMemo(
    () => presetRange(days === 7 ? "7d" : "30d"),
    [days]
  );
  // Depend on the two strings, not the memo's object identity: a discarded
  // memo must not turn one window change into two identical requests.
  const from = range?.from;
  const to = range?.to;

  /*
    The reports slice is shared with `/dashboard/reports`. A payload for a
    different window (or a custom range) is stale data here, not this page's
    data: only an exact echo of the window this page asked for may be drawn.
  */
  const report = useMemo(() => {
    if (!overview) return null;
    const sameWindow =
      (overview.range.from ?? "") === (from ?? "") &&
      (overview.range.to ?? "") === (to ?? "");
    if (!sameWindow) return null;
    // The reports page shares this slice; a narrower include that lacks the
    // sections this page draws is stale for the home too.
    if (reportsOrdersAllowed && (!overview.sales || !overview.breakdowns)) {
      return null;
    }
    if (reportsInventoryAllowed && !overview.inventory) return null;
    return overview;
  }, [overview, from, to, reportsOrdersAllowed, reportsInventoryAllowed]);

  // One overview request per days/plan change, and only when a section is
  // actually allowed.
  useEffect(() => {
    if (!planReady || include.length === 0) return;
    dispatch(
      getReportsOverview({
        from,
        to,
        include,
      })
    );
  }, [dispatch, planReady, include, from, to]);

  // One recent-orders request per plan change; the refresh button repeats it
  // explicitly.
  useEffect(() => {
    if (!ordersAllowed) return;
    dispatch(getOrders({ page: 1, limit: 5 }));
  }, [dispatch, ordersAllowed]);

  const summary = report?.sales?.summary;
  const trend = report?.sales?.trend;
  const breakdowns = report?.breakdowns;
  const inventory = report?.inventory;

  const failed =
    include.length > 0 &&
    report === null &&
    overviewError !== null;

  const trendPoints = trend?.points ?? [];
  const trendState = reportSectionState(
    hasDailyActivity(trendPoints),
    overviewError !== null,
    report !== null
  );
  const dayChange = dayOverDay(trendPoints);
  const windowChange = trend
    ? trendChange(trend.totals.revenue, trend.previous.revenue)
    : null;

  const activeRows = activeBreakdown(summary?.byStatus ?? {});
  const activeHint =
    activeRows.length > 0
      ? activeRows
          .map((row) => `${formatNumber(row.count)} ${row.label}`)
          .join(" · ")
      : undefined;

  const hourly = breakdowns?.hourly ?? [];
  const hourlyState = reportSectionState(
    hasHourlyActivity(hourly),
    overviewError !== null,
    report !== null
  );

  const categories = breakdowns?.categories ?? [];
  const categoryTotal = categories.reduce(
    (sum, category) => sum + category.revenue,
    0
  );
  const categoriesState = reportSectionState(
    categories.length > 0,
    overviewError !== null,
    report !== null
  );

  const payments = paymentSlices(breakdowns?.payments ?? []);
  const paymentSeries = sliceSeries(payments);
  const paymentsTotal = payments.reduce(
    (sum, slice) => sum + slice.value,
    0
  );
  const paymentsState = reportSectionState(
    payments.length > 0,
    overviewError !== null,
    report !== null
  );

  const topItems = topItemsWithShare(breakdowns?.topItems ?? []);
  const topItemsState = reportSectionState(
    topItems.some((item) => item.qty > 0),
    overviewError !== null,
    report !== null
  );

  const insightTabs = [
    {
      id: "hours",
      label: "ساعات پیک",
      content: (
        <HourlyBarChart
          title="ساعات پیک سفارش‌ها"
          data={hourly}
          state={hourlyState}
          formatValue={formatPrice}
        />
      ),
    },
    {
      id: "categories",
      label: "دسته‌بندی",
      content: (
        <DoughnutChart
          title="سهم دسته‌بندی‌ها از فروش"
          labels={categories.map((category) => category.name)}
          values={categories.map((category) => category.revenue)}
          colors={categories.map((_, index) => categoryColor(index))}
          state={categoriesState}
          formatValue={formatPrice}
          centerLabel="فروش"
          centerValue={formatPrice(categoryTotal)}
        />
      ),
    },
    {
      id: "payments",
      label: "پرداخت‌ها",
      content: (
        <DoughnutChart
          title="روش‌های پرداخت"
          labels={paymentSeries.labels}
          values={paymentSeries.values}
          colors={paymentSeries.colors}
          state={paymentsState}
          formatValue={formatNumber}
          centerLabel="سفارش"
          centerValue={formatNumber(paymentsTotal)}
        />
      ),
    },
  ];

  /**
   * The hero's refresh and the error card's retry. The effects above own the
   * one-request-per-change rule; this is the explicit extra request the owner
   * asks for, with the same plan guard.
   */
  const refresh = () => {
    if (!planReady) return;
    if (include.length > 0) {
      dispatch(
        getReportsOverview({
          from,
          to,
          include,
        })
      );
    }
    if (ordersAllowed) {
      dispatch(getOrders({ page: 1, limit: 5 }));
    }
  };

  const refreshing = overviewPending || orderPending;
  const refreshDisabled =
    !planReady || include.length === 0 || refreshing;

  return (
    <div className="space-y-5 pb-4 md:space-y-7">
      {/* ---- hero ---- */}
      <Card padded={false} className="p-5 md:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <span className="inline-flex items-center rounded-full bg-espresso-50 px-3 py-1 text-xs font-medium text-espresso-700 dark:bg-caramel-500/15 dark:text-caramel-300">
              خوش آمدی
            </span>

            <h1 className="mt-4 text-2xl font-bold text-stone-900 dark:text-stone-100 md:text-3xl">
              {name ? `سلام ${name}` : "سلام، خوش اومدی!"}
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-stone-500 dark:text-stone-400">
              نبض امروز کسب‌وکارت: فروش، سفارش‌ها و هشدارهای مهم در یک نگاه.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canSeeLink({ role: ["user", "admin"] }, role, permissions) && (
              <Link
                href="/dashboard/menu/create"
                className="inline-flex items-center gap-2 rounded-full bg-espresso-500 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-espresso-600 active:scale-[0.97] motion-reduce:active:scale-100 motion-reduce:transition-none"
              >
                <PlusCircle className="h-4 w-4" />
                ساخت منوی جدید
              </Link>
            )}
            {canSeeLink(
              { capability: "reports:read" },
              role,
              permissions
            ) &&
              navEntryVisible(planLimits, "/dashboard/reports") && (
              <Link
                href="/dashboard/reports"
                className="inline-flex items-center gap-2 rounded-full border border-stone-200 bg-white px-5 py-2.5 text-sm font-semibold text-stone-700 transition hover:border-espresso-500 motion-reduce:transition-none dark:border-white/10 dark:bg-night-800 dark:text-stone-200 dark:hover:border-caramel-500"
              >
                <BarChart3 className="h-4 w-4" />
                گزارش‌ها
              </Link>
            )}
            <button
              type="button"
              onClick={refresh}
              disabled={refreshDisabled}
              aria-label="به‌روزرسانی داده‌ها"
              title="به‌روزرسانی"
              className="grid h-10 w-10 cursor-pointer place-items-center rounded-full border border-stone-200 bg-white text-stone-600 transition hover:border-espresso-500 hover:text-espresso-700 disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none dark:border-white/10 dark:bg-night-800 dark:text-stone-300 dark:hover:border-caramel-500 dark:hover:text-caramel-300"
            >
              <RefreshCw
                className={cn(
                  "h-4 w-4",
                  refreshing && "animate-spin motion-reduce:animate-none"
                )}
              />
            </button>
          </div>
        </div>
      </Card>

      {/* First-run guide: real-state steps only, persisted dismissal. */}
      <OnboardingChecklist />

      {!planReady ? (
        <SectionNote>در حال بررسی پلن اشتراک...</SectionNote>
      ) : (
        <>
          {!planOrdersAllowed && (
            <PlanUpgradePrompt
              title="سفارش‌دهی در پلن فعلی شما فعال نیست"
              description="برای دیدن آمار فروش، روند روزانه و پرفروش‌ترین آیتم‌ها پلن اشتراک خود را ارتقا دهید."
              href="/dashboard/settings/billing"
            />
          )}

          {failed ? (
            <Card>
              <div className="flex flex-col items-start gap-3">
                <p className="text-sm text-red-600 dark:text-red-400">
                  دریافت داده‌های امروز ناموفق بود.
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={refresh}
                >
                  تلاش دوباره
                </Button>
              </div>
            </Card>
          ) : reportsOrdersAllowed ? (
            <>
              {/* ---- four KPIs ---- */}
              <section>
                <h2 className="mb-4 text-xl font-bold text-stone-900 dark:text-stone-100">
                  نبض امروز
                </h2>
                <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                  <KpiCard
                    icon={<Wallet className="h-5 w-5" />}
                    label="فروش امروز"
                    value={
                      summary ? formatPrice(summary.revenue.today) : "—"
                    }
                    trend={dayChange}
                    spark={
                      trend
                        ? trend.points.map((point) => point.revenue)
                        : undefined
                    }
                  />
                  <KpiCard
                    icon={<ClipboardList className="h-5 w-5" />}
                    label="سفارش‌های امروز"
                    value={summary ? formatNumber(summary.today) : "—"}
                    spark={
                      trend
                        ? trend.points.map((point) => point.orders)
                        : undefined
                    }
                  />
                  <KpiCard
                    icon={<BarChart3 className="h-5 w-5" />}
                    label="میانگین سبد"
                    value={
                      summary
                        ? formatPrice(
                            averageTicket(
                              summary.revenue.today,
                              summary.today
                            )
                          )
                        : "—"
                    }
                  />
                  <KpiCard
                    icon={<Activity className="h-5 w-5" />}
                    label="در جریان"
                    value={summary ? formatNumber(summary.active) : "—"}
                    hint={summary ? activeHint : undefined}
                  />
                </div>
              </section>

              {/* ---- trend ---- */}
              <section>
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-xl font-bold text-stone-900 dark:text-stone-100">
                    روند فروش
                  </h2>
                  <div className="flex flex-wrap items-center gap-2">
                    {TREND_WINDOWS.map((option) => (
                      <button
                        key={option}
                        type="button"
                        aria-pressed={days === option}
                        onClick={() => setDays(option)}
                        className={cn(
                          "cursor-pointer rounded-full border px-3.5 py-1.5 text-sm transition motion-reduce:transition-none focus:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/50",
                          days === option
                            ? "border-espresso-500 bg-espresso-500 text-white hover:bg-espresso-600"
                            : "border-stone-200 bg-white text-stone-700 hover:border-espresso-500 dark:border-white/10 dark:bg-night-800 dark:text-stone-300 dark:hover:border-caramel-500"
                        )}
                      >
                        {windowLabel(option)}
                      </button>
                    ))}
                  </div>
                </div>

                <TrendChart
                  title={`فروش و سفارش‌های ${windowLabel(days)}`}
                  labels={trendPoints.map((point) =>
                    trendDayLabel(point.date)
                  )}
                  revenue={trendPoints.map((point) => point.revenue)}
                  orders={trendPoints.map((point) => point.orders)}
                  state={trendState}
                  formatValue={formatPrice}
                />

                {trend && (
                  <p className="mt-3 text-xs leading-relaxed text-stone-500 dark:text-stone-400">
                    مجموع {windowLabel(days)}:{" "}
                    {formatNumber(trend.totals.orders)} سفارش ·{" "}
                    {formatPrice(trend.totals.revenue)}
                    {windowChange && (
                      <>
                        {" · "}
                        <span
                          className={CHANGE_TONE_CLASSES[windowChange.tone]}
                        >
                          {windowChange.label} فروش نسبت به{" "}
                          {formatNumber(days)} روز قبل
                        </span>
                      </>
                    )}
                  </p>
                )}
              </section>

              {/* ---- insights ---- */}
              <section>
                <h2 className="mb-4 text-xl font-bold text-stone-900 dark:text-stone-100">
                  تحلیل فروش
                </h2>
                <InsightTabs tabs={insightTabs} />
              </section>

              {/* ---- actionable alerts ---- */}
              <section>
                <h2 className="mb-4 text-xl font-bold text-stone-900 dark:text-stone-100">
                  هشدارها
                </h2>
                {report === null ? (
                  <SectionNote>در حال بررسی هشدارها...</SectionNote>
                ) : (
                  <AlertList
                    alerts={buildAlerts({ summary, inventory })}
                  />
                )}
              </section>

              {/* ---- top items ---- */}
              <section>
                <h2 className="mb-4 text-xl font-bold text-stone-900 dark:text-stone-100">
                  پرفروش‌ترین آیتم‌ها
                </h2>
                <Card>
                  {topItemsState === "ready" ? (
                    <ul className="divide-y divide-stone-100 dark:divide-white/5">
                      {topItems.map((item) => (
                        <li
                          key={item.name}
                          className="py-3 first:pt-0 last:pb-0"
                        >
                          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                            <span className="min-w-0 break-words text-sm font-medium text-stone-900 dark:text-stone-100">
                              {item.name}
                            </span>
                            <span className="shrink-0 text-xs text-stone-500 dark:text-stone-400">
                              {formatNumber(item.qty)} عدد ·{" "}
                              {formatPrice(item.revenue)}
                            </span>
                          </div>
                          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-stone-100 dark:bg-white/10">
                            <div
                              className="h-full rounded-full bg-caramel-500 dark:bg-caramel-300"
                              style={{ width: `${item.share}%` }}
                            />
                          </div>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-stone-500 dark:text-stone-400">
                      {TOP_ITEMS_MESSAGES[topItemsState]}
                    </p>
                  )}
                </Card>
              </section>
            </>
          ) : reportsInventoryAllowed ? (
            <section>
              <h2 className="mb-4 text-xl font-bold text-stone-900 dark:text-stone-100">
                هشدارها
              </h2>
              {report === null ? (
                <SectionNote>در حال بررسی هشدارها...</SectionNote>
              ) : (
                <AlertList
                  alerts={buildAlerts({ summary: null, inventory })}
                />
              )}
            </section>
          ) : null}

          {ordersAllowed && (
            <RecentOrders
              orders={orders.slice(0, 5)}
              pending={orderPending}
              error={orderError !== null}
            />
          )}

          {!planInventoryAllowed && reportsOrdersAllowed && (
            <PlanUpgradePrompt
              title="انبارداری در پلن فعلی شما فعال نیست"
              description="برای دیدن ارزش موجودی، اقلام کم‌موجودی و بچ‌های نزدیک به انقضا پلن اشتراک خود را ارتقا دهید."
              href="/dashboard/settings/billing"
            />
          )}
        </>
      )}

      {canSeeLink({ role: ["user", "admin"] }, role, permissions) &&
        navEntryVisible(planLimits, "/dashboard/assistant") && (
          <AssistantSpotlight />
        )}

      <section>
        <h2 className="mb-4 text-xl font-bold text-stone-900 dark:text-stone-100">
          دسترسی سریع
        </h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:gap-6 xl:grid-cols-3">
          {canSeeLink({ role: ["user", "admin"] }, role, permissions) && (
            <>
              <QuickLink
                title="ساخت منو"
                description="ایجاد سریع منوی دیجیتال جدید"
                href="/dashboard/menu/create"
                icon={PlusCircle}
              />
              <QuickLink
                title="مدیریت منوها"
                description="ویرایش، حذف یا سازماندهی منوها"
                href="/dashboard/menus"
                icon={MenuSquare}
              />
            </>
          )}
          {canSeeLink({ capability: "orders:read" }, role, permissions) &&
            navEntryVisible(planLimits, "/dashboard/orders") && (
              <QuickLink
                title="سفارشات"
                description="پیگیری سفارشات فعال"
                href="/dashboard/orders"
                icon={ShoppingCart}
              />
            )}
          {canSeeLink({ capability: "inventory:read" }, role, permissions) &&
            navEntryVisible(planLimits, "/dashboard/inventory") && (
              <QuickLink
                title="انبارداری"
                description="کنترل موجودی و ورود کالا"
                href="/dashboard/inventory"
                icon={Package}
              />
            )}
          {canSeeLink({ capability: "reports:read" }, role, permissions) &&
            navEntryVisible(planLimits, "/dashboard/reports") && (
              <QuickLink
                title="گزارش‌ها"
                description="تحلیل فروش، پرداخت و روند کسب‌وکار"
                href="/dashboard/reports"
                icon={BarChart3}
              />
            )}
          {canSeeLink({ role: ["admin"] }, role, permissions) && (
            <QuickLink
              title="تنظیمات"
              description="مدیریت پروفایل، رمز عبور و بیشتر"
              href="/dashboard/settings"
              icon={Settings}
            />
          )}
        </div>
      </section>
    </div>
  );
}
