"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  CalendarDays,
  ClipboardList,
  Clock,
  Download,
  Package,
  RefreshCw,
  Star,
  Ticket,
  Wallet,
  WalletCards,
  XCircle,
} from "lucide-react";
import StatCard from "@/components/dashboard/StatCard";
import { ProfitLossSection } from "@/components/dashboard/ProfitLossSection";
import HourlyBarChart from "@/components/dashboard/charts/HourlyBarChart";
import TrendChart from "@/components/dashboard/charts/TrendChart";
import DoughnutChart from "@/components/dashboard/charts/DoughnutChart";
import TopItemsBar from "@/components/dashboard/charts/TopItemsBar";
import PlanUpgradePrompt from "@/components/subscription/PlanUpgradePrompt";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { JalaliDateInput } from "@/components/forms/fields/JalaliDateInput";
import { formatFaDateTime } from "@/features/order/constants";
import { trendDayLabel } from "@/features/order/trend-view";
import { baseUnitLabel, formatBaseQuantity } from "@/features/inventory/stock";
import {
  PAYMENT_LABELS,
  categoryColor,
  centerTotal,
  hasDailyActivity,
  hasHourlyActivity,
  orderTypeSlices,
  paymentSlices,
  ratingBars,
  reportSectionState,
  sumDaily,
} from "@/features/reports/chart-series";
import { downloadCsv } from "@/features/reports/csv";
import {
  RANGE_PRESETS,
  presetRange,
  type RangePresetId,
} from "@/features/reports/presets";
import { isValidRange } from "@/features/reports/range";
import { reportOverviewSections } from "@/features/reports/sections";
import type {
  ReportSection,
  ReportsDayPoint,
  ReportsInventorySection,
  ReportsItemAggregate,
  ReportsOverview,
  ReportsPaymentAggregate,
  ReportsRatingsSummary,
} from "@/features/reports/types";
import { cn } from "@/libs/utils";
import { formatNumber, formatPrice } from "@/libs/price";
import { getReportsOverview } from "@/store/reports/action";
import { getCurrentPlan } from "@/store/subscription/action";
import { hasFeature } from "@/store/subscription/format";
import { useAppDispatch, useAppSelector } from "@/store/hooks";

type CsvRows = (string | number)[][];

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

/** A section title with its own export/action cluster. */
function SectionHeading({
  title,
  children,
}: {
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-xl font-bold text-stone-900 dark:text-stone-100">
        {title}
      </h2>
      {children && (
        <div className="flex flex-wrap items-center gap-2">{children}</div>
      )}
    </div>
  );
}

/** Skeleton blocks keep the page from jumping while the first payload loads. */
function LoadingBlocks() {
  return (
    <div className="space-y-6" aria-busy="true">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:gap-6 lg:grid-cols-4">
        {[0, 1, 2, 3].map((key) => (
          <Card
            key={key}
            className="animate-pulse motion-reduce:animate-none"
          >
            <div className="mb-4 h-10 w-10 rounded-xl bg-stone-100 dark:bg-white/10" />
            <div className="mb-2 h-3 w-24 rounded bg-stone-100 dark:bg-white/10" />
            <div className="h-5 w-32 rounded bg-stone-100 dark:bg-white/10" />
          </Card>
        ))}
      </div>
      <Card className="animate-pulse motion-reduce:animate-none">
        <div className="mb-4 h-4 w-40 rounded bg-stone-100 dark:bg-white/10" />
        <div className="h-[220px] rounded-xl bg-stone-100 dark:bg-white/10" />
      </Card>
      <p className="text-center text-sm text-stone-500 dark:text-stone-400">
        در حال دریافت گزارش‌ها...
      </p>
    </div>
  );
}

function salesCsvRows(daily: ReportsDayPoint[]): CsvRows {
  return [
    ["تاریخ", "تعداد سفارش", "درآمد"],
    ...daily.map((point) => [point.date, point.orders, point.revenue]),
  ];
}

function itemCsvRows(
  items: ReportsItemAggregate[],
  nameHeader: string
): CsvRows {
  return [
    [nameHeader, "تعداد", "درآمد"],
    ...items.map((item) => [item.name, item.qty, item.revenue]),
  ];
}

function paymentsCsvRows(payments: ReportsPaymentAggregate[]): CsvRows {
  return [
    ["روش پرداخت", "تعداد", "درآمد"],
    ...payments.map((payment) => [
      PAYMENT_LABELS[payment.method],
      payment.count,
      payment.revenue,
    ]),
  ];
}

function lowStockCsvRows(inventory: ReportsInventorySection): CsvRows {
  return [
    ["کالا", "موجودی فعلی", "حداقل موجودی", "واحد"],
    ...inventory.lowStock.map((item) => [
      item.name,
      item.currentStock,
      item.minStock,
      baseUnitLabel(item.baseUnit),
    ]),
  ];
}

function ratingsCsvRows(summary: ReportsRatingsSummary): CsvRows {
  return [
    ["آیتم", "امتیاز", "دیدگاه", "تاریخ"],
    ...summary.recent.map((review) => [
      review.itemName,
      review.stars,
      review.comment,
      review.createdAt,
    ]),
  ];
}

/** One multi-section CSV: a title row, then that section's own table. */
function fullReportCsvRows(report: ReportsOverview): CsvRows {
  const rows: CsvRows = [];
  const breakdowns = report.breakdowns;

  if (breakdowns) {
    rows.push(["روند روزانه"]);
    rows.push(...salesCsvRows(breakdowns.daily));
    rows.push([]);
    rows.push(["پرداخت‌ها"]);
    rows.push(...paymentsCsvRows(breakdowns.payments));
    rows.push([]);
    rows.push(["دسته‌بندی‌ها"]);
    rows.push(...itemCsvRows(breakdowns.categories, "دسته"));
    rows.push([]);
    rows.push(["پرفروش‌ترین آیتم‌ها"]);
    rows.push(...itemCsvRows(breakdowns.topItems, "آیتم"));
  }

  if (report.inventory) {
    rows.push([]);
    rows.push(["کم‌موجودی"]);
    rows.push(...lowStockCsvRows(report.inventory));
  }

  if (report.ratingsSummary) {
    rows.push([]);
    rows.push(["نظرات اخیر"]);
    rows.push(...ratingsCsvRows(report.ratingsSummary));
  }

  return rows;
}

function ExportButton({
  label,
  onClick,
  disabled,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="gap-1.5"
      onClick={onClick}
      disabled={disabled}
    >
      <Download className="h-4 w-4" />
      {label}
    </Button>
  );
}

export default function ReportsPage() {
  const dispatch = useAppDispatch();
  const { overview, pending, error } = useAppSelector(
    (state) => state.reports
  );
  const currentPlan = useAppSelector((state) => state.subscription.current);
  const planPending = useAppSelector((state) => state.subscription.pending);

  const [planChecked, setPlanChecked] = useState(currentPlan !== null);
  const [preset, setPreset] = useState<RangePresetId>("7d");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");

  /*
    Same gate as the home/analytics pages: the plan decides whether `/orders/*`
    and `/inventory/*` answer at all. Fetch it once if the layout bootstrap has
    not resolved it; while it is unknown the page shows a neutral note, never a
    fabricated number.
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

  // A known plan is required before any locked section is requested: an
  // unknown (failed) plan must never be treated as "allowed" (#534).
  const planReady = currentPlan !== null;
  const ordersAllowed =
    currentPlan !== null &&
    hasFeature(currentPlan.plan.limits, "orders");
  const inventoryAllowed =
    currentPlan !== null &&
    hasFeature(currentPlan.plan.limits, "inventory");

  const presetWindow = preset === "custom" ? null : presetRange(preset);
  const from = preset === "custom" ? customFrom : presetWindow?.from ?? "";
  const to = preset === "custom" ? customTo : presetWindow?.to ?? "";
  const rangeValid =
    preset === "custom" ? isValidRange(customFrom, customTo) : true;

  /*
    `ratingsSummary` is the redesigned owner-wide figure; `ratings` is the old
    per-item aggregate and is deliberately never requested here. `include` is
    one comma-joined string by the time it reaches axios (`reportParams`).
    `shifts` stays in the list for employees too: the backend scopes that
    section to the token identity, so this page shows only their own shifts.
  */
  const include = useMemo<ReportSection[]>(
    () => reportOverviewSections({ ordersAllowed, inventoryAllowed }),
    [ordersAllowed, inventoryAllowed],
  );

  useEffect(() => {
    if (!planReady || !rangeValid) return;
    dispatch(getReportsOverview({ from, to, include }));
  }, [dispatch, planReady, rangeValid, from, to, include]);

  /**
   * The toolbar's refresh and both retry buttons. The effect above owns the
   * one-request-per-range-change rule; this is the explicit extra request a
   * user asks for, with the same guard as the effect.
   */
  const refresh = () => {
    if (!planReady || !rangeValid) return;
    dispatch(getReportsOverview({ from, to, include }));
  };

  /*
    A payload for another window is stale data, not this window's data. The
    server echoes `from`/`to` verbatim in `range`, so an exact echo is the only
    thing that may be drawn — otherwise the previous range's numbers would sit
    under the new range's controls for one frame.
  */
  const report = useMemo(() => {
    if (!overview) return null;
    const echoedFrom = overview.range.from ?? "";
    const echoedTo = overview.range.to ?? "";
    if (echoedFrom !== from || echoedTo !== to) return null;
    // A payload from the home page (or a narrower include) can echo the same
    // range and still lack a section this page renders. Treat it as loading,
    // never as "nothing here".
    if (!overview.shifts || !overview.ratingsSummary) return null;
    if (ordersAllowed && !overview.breakdowns) return null;
    if (inventoryAllowed && !overview.inventory) return null;
    return overview;
  }, [overview, from, to, ordersAllowed, inventoryAllowed]);

  const failed = report === null && error !== null;
  const staleError = report !== null && error !== null;
  const breakdowns = report?.breakdowns;
  const daily = breakdowns?.daily ?? [];
  const hourly = breakdowns?.hourly ?? [];
  const settled = breakdowns !== undefined;

  const dailyState = reportSectionState(
    hasDailyActivity(daily),
    false,
    settled
  );
  const hourlyState = reportSectionState(
    hasHourlyActivity(hourly),
    false,
    settled
  );

  const payments = paymentSlices(breakdowns?.payments ?? []);
  const paymentsState = reportSectionState(
    payments.length > 0,
    false,
    settled
  );

  const categories = breakdowns?.categories ?? [];
  const categoriesState = reportSectionState(
    categories.some((category) => category.revenue > 0),
    false,
    settled
  );

  const topItems = breakdowns?.topItems ?? [];
  const topItemsState = reportSectionState(
    topItems.some((item) => item.qty > 0),
    false,
    settled
  );

  const orderTypes = orderTypeSlices(breakdowns?.orderTypes ?? []);
  const orderTypesTotal = orderTypes.reduce(
    (sum, slice) => sum + slice.value,
    0
  );

  const totals = sumDaily(daily);
  const inventory = report?.inventory;
  const shifts = report?.shifts;
  const ratings = report?.ratingsSummary;
  const truncated = report?.range.truncated ?? false;
  const trendDays = report?.range.trendDays ?? 0;

  return (
    <div className="space-y-6 pb-4">
      {/* ---- shared range + export toolbar ---- */}
      <Card className="sticky top-0 z-10">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CalendarDays className="h-5 w-5 text-ember-600 dark:text-ember-200" />
            <h1 className="text-lg font-bold text-stone-900 dark:text-stone-100">
              بازه گزارش
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5"
              onClick={refresh}
              disabled={!planReady || !rangeValid || pending}
            >
              <RefreshCw
                className={cn(
                  "h-4 w-4",
                  pending && "animate-spin motion-reduce:animate-none"
                )}
              />
              به‌روزرسانی
            </Button>
            <ExportButton
              label="خروجی کامل"
              disabled={!report}
              onClick={() => {
                if (report) {
                  downloadCsv(
                    "report-overview.csv",
                    fullReportCsvRows(report)
                  );
                }
              }}
            />
          </div>
        </div>

        <div className="-mx-1 flex snap-x gap-2 overflow-x-auto px-1 pb-1">
          {RANGE_PRESETS.map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={preset === option.id}
              onClick={() => setPreset(option.id)}
              className={cn(
                "shrink-0 snap-start whitespace-nowrap rounded-full px-4 py-1.5 text-sm transition motion-reduce:transition-none cursor-pointer",
                preset === option.id
                  ? "bg-ember-500 text-white hover:bg-ember-600 dark:bg-ember-500 dark:hover:bg-ember-600"
                  : "border border-stone-200 bg-white text-stone-700 hover:border-ember-500 dark:border-white/10 dark:bg-night-800 dark:text-stone-300 dark:hover:border-ember-500"
              )}
            >
              {option.label}
            </button>
          ))}
        </div>

        {preset === "custom" && (
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <JalaliDateInput
              label="از تاریخ"
              value={customFrom}
              onChange={setCustomFrom}
            />
            <JalaliDateInput
              label="تا تاریخ"
              value={customTo}
              onChange={setCustomTo}
            />
          </div>
        )}

        {!rangeValid && (
          <p className="mt-3 text-sm text-red-600 dark:text-red-400">
            تاریخ شروع نمی‌تواند بعد از تاریخ پایان باشد.
          </p>
        )}

        {report && (
          <p className="mt-3 text-xs text-stone-500 dark:text-stone-400">
            بازه {formatNumber(trendDays)} روزه
          </p>
        )}
      </Card>

      {!planReady ? (
        <SectionNote>در حال بررسی پلن اشتراک...</SectionNote>
      ) : !rangeValid ? (
        <SectionNote>
          برای دیدن گزارش‌ها یک بازه معتبر انتخاب کنید.
        </SectionNote>
      ) : failed ? (
        <Card>
          <div className="flex flex-col items-start gap-3">
            <p className="text-sm text-red-600 dark:text-red-400">
              دریافت گزارش‌ها ناموفق بود.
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
      ) : report === null ? (
        <LoadingBlocks />
      ) : (
        <>
          {staleError && (
            <Card className="ring-1 ring-red-200 dark:ring-red-500/30">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-red-600 dark:text-red-400">
                  به‌روزرسانی گزارش ناموفق بود؛ آخرین داده‌های دریافت‌شده
                  نمایش داده می‌شود.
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
          )}

          {/* ---- sales ---- */}
          {ordersAllowed ? (
            breakdowns ? (
              <section className="space-y-4">
                <SectionHeading title="فروش">
                  <ExportButton
                    label="خروجی روزانه"
                    onClick={() =>
                      downloadCsv(
                        "report-sales.csv",
                        salesCsvRows(breakdowns.daily)
                      )
                    }
                  />
                </SectionHeading>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:gap-6 xl:grid-cols-5">
                  <StatCard
                    icon={<Wallet className="w-5 h-5" />}
                    label="فروش بازه"
                    value={formatPrice(totals.revenue)}
                  />
                  <StatCard
                    icon={<ClipboardList className="w-5 h-5" />}
                    label="تعداد سفارش"
                    value={formatNumber(totals.orders)}
                  />
                  <StatCard
                    icon={<BarChart3 className="w-5 h-5" />}
                    label="میانگین سبد"
                    value={formatPrice(totals.averageTicket)}
                  />
                  <StatCard
                    icon={<Ticket className="w-5 h-5" />}
                    label="تخفیف"
                    value={formatPrice(breakdowns.totals.discount)}
                  />
                  <StatCard
                    icon={<XCircle className="w-5 h-5" />}
                    label="سفارش‌های لغوشده"
                    value={formatNumber(breakdowns.totals.cancelledOrders)}
                  />
                </div>

                {!hasDailyActivity(daily) && (
                  <p className="text-sm text-stone-500 dark:text-stone-400">
                    در این بازه فروشی ثبت نشده است.
                  </p>
                )}

                <TrendChart
                  title="روند فروش روزانه"
                  labels={daily.map((point) => trendDayLabel(point.date))}
                  revenue={daily.map((point) => point.revenue)}
                  orders={daily.map((point) => point.orders)}
                  state={dailyState}
                  formatValue={formatPrice}
                />

                {truncated && (
                  <p className="text-xs text-stone-500 dark:text-stone-400">
                    روند ۳۰ روز اخیر نمایش داده می‌شود.
                  </p>
                )}
              </section>
            ) : (
              <SectionNote>
                داده‌ای برای تحلیل فروش در دسترس نیست.
              </SectionNote>
            )
          ) : (
            <PlanUpgradePrompt
              title="سفارش‌دهی در پلن فعلی شما فعال نیست"
              description="برای دیدن آمار فروش، روند روزانه و پرفروش‌ترین آیتم‌ها پلن اشتراک خود را ارتقا دهید."
              href="/dashboard/settings/billing"
            />
          )}

          {/* ---- breakdowns ---- */}
          {ordersAllowed && breakdowns && (
            <section className="space-y-4">
              <SectionHeading title="تحلیل فروش">
                <ExportButton
                  label="پرداخت‌ها"
                  onClick={() =>
                    downloadCsv(
                      "report-payments.csv",
                      paymentsCsvRows(breakdowns.payments)
                    )
                  }
                />
                <ExportButton
                  label="دسته‌بندی"
                  onClick={() =>
                    downloadCsv(
                      "report-categories.csv",
                      itemCsvRows(breakdowns.categories, "دسته")
                    )
                  }
                />
                <ExportButton
                  label="پرفروش‌ترین"
                  onClick={() =>
                    downloadCsv(
                      "report-top-items.csv",
                      itemCsvRows(breakdowns.topItems, "آیتم")
                    )
                  }
                />
              </SectionHeading>

              <div className="grid grid-cols-1 gap-4 md:gap-6 lg:grid-cols-3">
                <div className="lg:col-span-2">
                  <HourlyBarChart
                    title="ساعات پرترافیک"
                    data={hourly}
                    state={hourlyState}
                    formatValue={formatPrice}
                  />
                </div>
                <DoughnutChart
                  title="روش پرداخت"
                  labels={payments.map((slice) => slice.label)}
                  values={payments.map((slice) => slice.value)}
                  colors={payments.map((slice) => slice.color)}
                  state={paymentsState}
                  formatValue={formatNumber}
                  centerValue={centerTotal(
                    payments.reduce(
                      (sum, slice) => sum + slice.value,
                      0
                    ),
                    "سفارش"
                  )}
                  centerLabel="پرداخت"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 md:gap-6 lg:grid-cols-2">
                <DoughnutChart
                  title="ترکیب دسته‌بندی‌ها"
                  labels={categories.map((category) => category.name)}
                  values={categories.map((category) => category.revenue)}
                  colors={categories.map((_, index) =>
                    categoryColor(index)
                  )}
                  state={categoriesState}
                  formatValue={formatPrice}
                  centerValue={centerTotal(
                    categories.length,
                    "دسته"
                  )}
                  centerLabel="ترکیب"
                />
                <TopItemsBar
                  title="پرفروش‌ترین آیتم‌ها"
                  items={topItems}
                  state={topItemsState}
                  formatValue={formatPrice}
                />
              </div>

              <Card>
                <h3 className="mb-4 text-lg font-semibold text-stone-900 dark:text-stone-100">
                  نوع سفارش
                </h3>
                {orderTypes.length === 0 ? (
                  <p className="text-sm text-stone-500 dark:text-stone-400">
                    در این بازه سفارشی ثبت نشده است.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    {orderTypes.map((slice) => {
                      const width =
                        orderTypesTotal > 0
                          ? Math.round(
                              (slice.value / orderTypesTotal) * 100
                            )
                          : 0;
                      return (
                        <div
                          key={slice.label}
                          className="rounded-xl border border-stone-100 px-3 py-3 dark:border-white/5"
                        >
                          <div className="mb-2 flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-2 text-sm text-stone-700 dark:text-stone-300">
                              <span
                                className="h-2.5 w-2.5 rounded-full"
                                style={{ backgroundColor: slice.color }}
                                aria-hidden
                              />
                              {slice.label}
                            </span>
                            <span className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                              {formatNumber(slice.value)}
                            </span>
                          </div>
                          <div className="h-1.5 overflow-hidden rounded-full bg-stone-100 dark:bg-white/10">
                            <div
                              className="h-full rounded-full"
                              style={{
                                width: `${width}%`,
                                backgroundColor: slice.color,
                              }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </Card>
            </section>
          )}

          {/* ---- inventory ---- */}
          {inventoryAllowed ? (
            inventory ? (
              <section className="space-y-4">
                <SectionHeading title="انبار">
                  <ExportButton
                    label="خروجی کم‌موجودی"
                    onClick={() =>
                      downloadCsv(
                        "report-low-stock.csv",
                        lowStockCsvRows(inventory)
                      )
                    }
                  />
                </SectionHeading>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:gap-6 lg:grid-cols-4">
                  <StatCard
                    icon={<Package className="w-5 h-5" />}
                    label="ارزش کل موجودی"
                    value={formatPrice(inventory.totalValue)}
                  />
                  <StatCard
                    icon={<WalletCards className="w-5 h-5" />}
                    label="ارزش مصرف‌شده در بازه"
                    value={formatPrice(inventory.consumedValue)}
                  />
                  <StatCard
                    icon={<AlertTriangle className="w-5 h-5" />}
                    label="اقلام کم‌موجودی"
                    value={formatNumber(inventory.lowStockCount)}
                  />
                  <StatCard
                    icon={<Clock className="w-5 h-5" />}
                    label="بچ‌های نزدیک به انقضا"
                    value={formatNumber(inventory.expiringCount)}
                  />
                </div>

                <div className="grid grid-cols-1 gap-4 md:gap-6 lg:grid-cols-2">
                  <Card>
                    <h3 className="mb-3 text-lg font-semibold text-stone-900 dark:text-stone-100">
                      نیازمند خرید
                    </h3>
                    {inventory.lowStock.length === 0 ? (
                      <p className="text-sm text-stone-500 dark:text-stone-400">
                        همه اقلام موجودی کافی دارند.
                      </p>
                    ) : (
                      <ul className="space-y-2">
                        {inventory.lowStock.map((item) => (
                          <li
                            key={item.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-100 px-3 py-2 dark:border-white/5"
                          >
                            <span className="min-w-0 break-words text-sm font-medium text-stone-900 dark:text-stone-100">
                              {item.name}
                            </span>
                            <span className="whitespace-nowrap text-xs text-stone-500 dark:text-stone-400">
                              {formatBaseQuantity(item.currentStock, item.baseUnit)}{" "}
                              / {formatBaseQuantity(item.minStock, item.baseUnit)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                    <Link
                      href="/dashboard/inventory"
                      className="mt-3 inline-flex items-center gap-1 text-sm text-ember-700 transition hover:underline motion-reduce:transition-none dark:text-ember-100"
                    >
                      مدیریت انبار
                      <ArrowLeft className="h-4 w-4" />
                    </Link>
                  </Card>

                  <Card>
                    <h3 className="mb-3 text-lg font-semibold text-stone-900 dark:text-stone-100">
                      نزدیک به انقضا
                    </h3>
                    {inventory.expiring.length === 0 ? (
                      <p className="text-sm text-stone-500 dark:text-stone-400">
                        بچی نزدیک به انقضا نیست.
                      </p>
                    ) : (
                      <ul className="space-y-2">
                        {inventory.expiring.map((batch) => (
                          <li
                            key={batch.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-100 px-3 py-2 dark:border-white/5"
                          >
                            <span className="min-w-0 break-words text-sm font-medium text-stone-900 dark:text-stone-100">
                              {batch.name || "کالای حذف‌شده"}
                            </span>
                            <span className="whitespace-nowrap text-xs text-stone-500 dark:text-stone-400">
                              {formatFaDateTime(batch.expiryDate ?? undefined)}{" "}
                              · {formatNumber(batch.remainingQty)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                    <Link
                      href="/dashboard/inventory"
                      className="mt-3 inline-flex items-center gap-1 text-sm text-ember-700 transition hover:underline motion-reduce:transition-none dark:text-ember-100"
                    >
                      مدیریت انبار
                      <ArrowLeft className="h-4 w-4" />
                    </Link>
                  </Card>
                </div>
              </section>
            ) : (
              <SectionNote>
                داده‌ای برای وضعیت انبار در دسترس نیست.
              </SectionNote>
            )
          ) : (
            <PlanUpgradePrompt
              title="انبارداری در پلن فعلی شما فعال نیست"
              description="برای دیدن ارزش موجودی، اقلام کم‌موجودی و بچ‌های نزدیک به انقضا پلن اشتراک خود را ارتقا دهید."
              href="/dashboard/settings/billing"
            />
          )}

          {/* ---- shifts ---- */}
          <section>
            <SectionHeading title="شیفت‌ها" />
            {shifts && shifts.totals.sessions > 0 ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:gap-6 lg:grid-cols-4">
                <StatCard
                  icon={<Clock className="w-5 h-5" />}
                  label="نشست‌های بسته‌شده"
                  value={formatNumber(shifts.totals.sessions)}
                />
                <StatCard
                  icon={<Wallet className="w-5 h-5" />}
                  label="فروش نقدی"
                  value={formatPrice(shifts.totals.cashSalesTotal)}
                />
                <StatCard
                  icon={<ClipboardList className="w-5 h-5" />}
                  label="تعداد سفارش‌ها"
                  value={formatNumber(shifts.totals.orderCount)}
                />
                <StatCard
                  icon={<BarChart3 className="w-5 h-5" />}
                  label="مغایرت صندوق"
                  value={formatPrice(shifts.totals.discrepancy)}
                />
              </div>
            ) : (
              <SectionNote>در این بازه شیفتی بسته نشده است.</SectionNote>
            )}
          </section>

          {/* ---- ratings summary ---- */}
          <section className="space-y-4">
            <SectionHeading title="امتیازها">
              <ExportButton
                label="خروجی نظرات"
                disabled={!ratings || ratings.recent.length === 0}
                onClick={() => {
                  if (ratings) {
                    downloadCsv(
                      "report-ratings.csv",
                      ratingsCsvRows(ratings)
                    );
                  }
                }}
              />
            </SectionHeading>

            {ratings && ratings.count > 0 ? (
              <div className="grid grid-cols-1 gap-4 md:gap-6 lg:grid-cols-3">
                <Card className="flex flex-col items-center justify-center gap-2 text-center">
                  <p className="text-3xl font-bold text-stone-900 dark:text-stone-100">
                    {ratings.average === null
                      ? "بدون امتیاز"
                      : formatNumber(ratings.average)}
                  </p>
                  <p className="text-sm text-stone-500 dark:text-stone-400">
                    {formatNumber(ratings.count)} دیدگاه
                  </p>
                  <div className="flex items-center gap-1">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <Star
                        key={star}
                        className={cn(
                          "h-4 w-4",
                          ratings.average !== null &&
                            star <= Math.round(ratings.average)
                            ? "text-ember-500 dark:text-ember-200"
                            : "text-stone-300 dark:text-stone-600"
                        )}
                      />
                    ))}
                  </div>
                </Card>

                <Card className="lg:col-span-2">
                  <h3 className="mb-4 text-lg font-semibold text-stone-900 dark:text-stone-100">
                    توزیع امتیازها
                  </h3>
                  <div className="space-y-3">
                    {ratingBars(ratings.distribution).map((bar) => (
                      <div
                        key={bar.stars}
                        className="flex items-center gap-3"
                      >
                        <span className="inline-flex w-10 shrink-0 items-center gap-1 text-xs text-stone-500 dark:text-stone-400">
                          {formatNumber(bar.stars)}
                          <Star className="h-3.5 w-3.5 text-ember-500 dark:text-ember-200" />
                        </span>
                        <div className="h-2 flex-1 overflow-hidden rounded-full bg-stone-100 dark:bg-white/10">
                          <div
                            className="h-full rounded-full bg-ember-500 dark:bg-caramel-400"
                            style={{ width: `${bar.width}%` }}
                          />
                        </div>
                        <span className="w-10 shrink-0 text-end text-xs text-stone-600 dark:text-stone-300">
                          {formatNumber(bar.count)}
                        </span>
                      </div>
                    ))}
                  </div>
                </Card>

                <Card className="lg:col-span-3">
                  <h3 className="mb-3 text-lg font-semibold text-stone-900 dark:text-stone-100">
                    آخرین دیدگاه‌ها
                  </h3>
                  {ratings.recent.length === 0 ? (
                    <p className="text-sm text-stone-500 dark:text-stone-400">
                      هنوز دیدگاهی ثبت نشده است.
                    </p>
                  ) : (
                    <ul className="divide-y divide-stone-100 dark:divide-white/5">
                      {ratings.recent.map((review, index) => (
                        <li
                          key={`${review.createdAt}-${index}`}
                          className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="min-w-0 break-words text-sm font-medium text-stone-900 dark:text-stone-100">
                              {review.itemName || "آیتم حذف‌شده"}
                            </p>
                            <p className="inline-flex shrink-0 items-center gap-1 text-xs text-stone-500 dark:text-stone-400">
                              <Star className="h-3.5 w-3.5 text-ember-500 dark:text-ember-200" />
                              {formatNumber(review.stars)}
                            </p>
                          </div>
                          {review.comment && (
                            <p className="break-words text-sm text-stone-600 dark:text-stone-300">
                              {review.comment}
                            </p>
                          )}
                          <p className="text-xs text-stone-500 dark:text-stone-400">
                            {formatFaDateTime(review.createdAt)}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
              </div>
            ) : (
              <SectionNote>امتیازی برای نمایش نیست.</SectionNote>
            )}
          </section>
        </>
      )}

      {/* The P&L has its own range (both ends are required) and its own
          slice, so it stays usable even when the overview above failed. */}
      <ProfitLossSection planReady={planReady} ordersAllowed={ordersAllowed} />
    </div>
  );
}
