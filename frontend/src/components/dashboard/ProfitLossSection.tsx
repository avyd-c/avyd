"use client";

import { useEffect, useState } from "react";
import {
  Banknote,
  CalendarDays,
  Download,
  RefreshCw,
  Scale,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import StatCard from "@/components/dashboard/StatCard";
import { JalaliDateInput } from "@/components/forms/fields/JalaliDateInput";
import PlanUpgradePrompt from "@/components/subscription/PlanUpgradePrompt";
import { cn } from "@/libs/utils";
import { formatNumber } from "@/libs/price";
import { notifyError, notifySuccess } from "@/libs/toast";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { exportProfitLoss, getProfitLoss } from "@/store/reports/action";
import {
  RANGE_PRESETS,
  presetRange,
  type RangePresetId,
} from "@/features/reports/presets";
import {
  formatProfitLossMargin,
  profitLossBarRows,
  profitLossCards,
  profitLossCashFlowRows,
  profitLossCsvFilename,
  profitLossLines,
  profitLossLoadState,
  profitLossMargin,
  profitLossRangeError,
  profitLossSummaryText,
} from "@/features/reports/profit-loss";

const CARD_ICONS = {
  revenue: <Wallet className="w-5 h-5" />,
  grossProfit: <TrendingUp className="w-5 h-5" />,
  netProfit: <Scale className="w-5 h-5" />,
  cashFlowNet: <Banknote className="w-5 h-5" />,
} as const;

const NET_STATUS_LABEL = {
  profit: "سودده",
  loss: "زیان‌ده",
  even: "سربه‌سر",
} as const;

interface ProfitLossSectionProps {
  /** The plan snapshot has landed (or failed) — nothing is fetched before. */
  planReady: boolean;
  /** The `orders` feature, which the statement reads. */
  ordersAllowed: boolean;
}

/**
 * Profit-and-loss section of `/dashboard/reports` (#273).
 *
 * Owns its own range because the statement requires BOTH ends while the
 * overview's range may be open-ended. Every figure also exists as text: the
 * cards print the amount, the bars print label + amount beside the width, and
 * `profitLossSummaryText` is the screen-reader sentence, so no meaning is
 * carried by colour alone.
 */
export function ProfitLossSection({
  planReady,
  ordersAllowed,
}: ProfitLossSectionProps) {
  const dispatch = useAppDispatch();
  const { report, pending, error } = useAppSelector(
    (state) => state.profitLoss
  );

  const [preset, setPreset] = useState<RangePresetId>("30d");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [exporting, setExporting] = useState(false);

  // Default window after mount, not during render: `presetRange` reads the
  // clock, so an SSR initial state would hydrate a different ISO string.
  useEffect(() => {
    const picked = presetRange("30d");
    if (picked) {
      setFrom(picked.from);
      setTo(picked.to);
    }
  }, []);

  const rangeError = from || to ? profitLossRangeError(from, to) : null;
  const rangeComplete = !!from && !!to && !rangeError;

  useEffect(() => {
    if (!planReady || !ordersAllowed || !rangeComplete) return;
    dispatch(getProfitLoss({ from, to }));
  }, [dispatch, planReady, ordersAllowed, rangeComplete, from, to]);

  if (!planReady) return null;

  const applyPreset = (id: RangePresetId) => {
    setPreset(id);
    const picked = presetRange(id);
    if (picked) {
      setFrom(picked.from);
      setTo(picked.to);
    }
  };

  const handleExport = () => {
    if (!ordersAllowed || !rangeComplete || exporting) return;
    setExporting(true);
    dispatch(exportProfitLoss({ from, to }))
      .unwrap()
      .then((blob) => {
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = profitLossCsvFilename(report);
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
        notifySuccess("فایل خروجی دانلود شد");
      })
      .catch((err) => notifyError(err))
      .finally(() => setExporting(false));
  };

  const loadState = profitLossLoadState({ report, pending, error });
  const cards = report ? profitLossCards(report) : [];
  const netCard = cards.find((card) => card.key === "netProfit");
  const lines = report ? profitLossLines(report) : [];
  const cashRows = report ? profitLossCashFlowRows(report) : [];
  const bars = report ? profitLossBarRows(report) : [];

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-bold text-stone-900 dark:text-stone-100">
          سود و زیان
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1.5"
            onClick={() => {
              if (ordersAllowed && rangeComplete) {
                dispatch(getProfitLoss({ from, to }));
              }
            }}
            disabled={!ordersAllowed || !rangeComplete || pending}
          >
            <RefreshCw
              className={cn(
                "h-4 w-4",
                pending && "animate-spin motion-reduce:animate-none"
              )}
            />
            به‌روزرسانی
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1.5"
            onClick={handleExport}
            disabled={!ordersAllowed || !rangeComplete || exporting}
          >
            <Download className="h-4 w-4" />
            {exporting ? "لطفا صبر کنید..." : "خروجی CSV"}
          </Button>
        </div>
      </div>

      {!ordersAllowed ? (
        <PlanUpgradePrompt
          title="گزارش سود و زیان در پلن فعلی شما فعال نیست"
          description="این گزارش از سفارش‌ها و هزینه‌ها ساخته می‌شود. برای دیدن آن، پلن اشتراک خود را ارتقا دهید."
          href="/dashboard/settings/billing"
        />
      ) : (
        <>
          <Card>
            <div className="mb-4 flex items-center gap-2">
              <CalendarDays className="h-5 w-5 text-ember-600 dark:text-ember-200" />
              <h3 className="text-lg font-semibold text-stone-900 dark:text-stone-100">
                بازه گزارش سود و زیان
              </h3>
            </div>

            <div className="-mx-1 flex snap-x gap-2 overflow-x-auto px-1 pb-1">
              {RANGE_PRESETS.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={preset === option.id}
                  onClick={() => applyPreset(option.id)}
                  className={cn(
                    "shrink-0 snap-start whitespace-nowrap rounded-full px-4 py-1.5 text-sm transition motion-reduce:transition-none cursor-pointer",
                    preset === option.id
                      ? "bg-ember-500 text-white hover:bg-ember-600"
                      : "border border-stone-200 bg-white text-stone-700 hover:border-ember-500 dark:border-white/10 dark:bg-night-800 dark:text-stone-300"
                  )}
                >
                  {option.label}
                </button>
              ))}
            </div>

            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <JalaliDateInput
                label="از تاریخ"
                value={from}
                onChange={(value) => {
                  setFrom(value);
                  setPreset("custom");
                }}
              />
              <JalaliDateInput
                label="تا تاریخ"
                value={to}
                onChange={(value) => {
                  setTo(value);
                  setPreset("custom");
                }}
              />
            </div>

            {rangeError && from && to && (
              <p className="mt-3 text-sm text-red-600 dark:text-red-400">
                {rangeError}
              </p>
            )}
            {report && (
              <p className="mt-3 text-xs text-stone-500 dark:text-stone-400">
                بازه مؤثر:{" "}
                <span dir="ltr">
                  {report.range.from} .. {report.range.to}
                </span>{" "}
                · {formatNumber(report.range.days)} روز
              </p>
            )}
          </Card>

          {loadState === "error" ? (
            <Card>
              <div className="flex flex-col items-start gap-3">
                <p className="text-sm text-red-600 dark:text-red-400">
                  دریافت گزارش سود و زیان ناموفق بود.
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    if (rangeComplete) dispatch(getProfitLoss({ from, to }));
                  }}
                >
                  تلاش دوباره
                </Button>
              </div>
            </Card>
          ) : !rangeComplete ? (
            <Card>
              <p className="text-sm text-stone-500 dark:text-stone-400">
                {rangeError ??
                  "برای دیدن گزارش سود و زیان، تاریخ شروع و پایان را انتخاب کنید."}
              </p>
            </Card>
          ) : loadState === "loading" || loadState === "idle" ? (
            <Card>
              <p className="text-sm text-stone-500 dark:text-stone-400">
                در حال دریافت گزارش سود و زیان...
              </p>
            </Card>
          ) : report ? (
            <>
              {loadState === "stale" && (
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
                      onClick={() => dispatch(getProfitLoss({ from, to }))}
                    >
                      تلاش دوباره
                    </Button>
                  </div>
                </Card>
              )}

              {pending && (
                <p className="text-xs text-stone-500 dark:text-stone-400">
                  در حال به‌روزرسانی گزارش...
                </p>
              )}

              <p className="sr-only">{profitLossSummaryText(report)}</p>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:gap-6 lg:grid-cols-4">
                {cards.map((card) => (
                  <StatCard
                    key={card.key}
                    icon={CARD_ICONS[card.key]}
                    label={card.label}
                    value={card.formatted}
                  />
                ))}
              </div>

              <Card>
                <p className="text-sm text-stone-600 dark:text-stone-300">
                  وضعیت سود:{" "}
                  <span className="font-semibold">
                    {netCard && netCard.status
                      ? NET_STATUS_LABEL[netCard.status]
                      : "نامشخص"}
                  </span>{" "}
                  · حاشیه سود خالص:{" "}
                  <span className="font-semibold">
                    {formatProfitLossMargin(profitLossMargin(report))}
                  </span>
                </p>
              </Card>

              <div className="grid grid-cols-1 gap-4 md:gap-6 lg:grid-cols-2">
                <Card>
                  <h3 className="mb-3 text-lg font-semibold text-stone-900 dark:text-stone-100">
                    صورت سود و زیان
                  </h3>
                  <ul className="divide-y divide-stone-100 dark:divide-white/5">
                    {lines.map((line) => (
                      <li
                        key={line.key}
                        className={cn(
                          "flex flex-wrap items-center justify-between gap-2 py-2 first:pt-0 last:pb-0",
                          line.kind === "total" &&
                            "border-t border-stone-200 dark:border-white/10"
                        )}
                      >
                        <span
                          className={cn(
                            "text-sm text-stone-600 dark:text-stone-300",
                            line.kind === "total" && "font-semibold"
                          )}
                        >
                          {line.label}
                        </span>
                        <span
                          className={cn(
                            "whitespace-nowrap text-stone-900 dark:text-stone-100",
                            line.kind === "total"
                              ? "text-base font-bold"
                              : "text-sm",
                            line.kind === "subtotal" && "font-semibold"
                          )}
                        >
                          {line.formatted}
                        </span>
                      </li>
                    ))}
                  </ul>
                </Card>

                <Card>
                  <h3 className="mb-3 text-lg font-semibold text-stone-900 dark:text-stone-100">
                    خلاصه تصویری
                  </h3>
                  <p className="mb-3 text-xs text-stone-500 dark:text-stone-400">
                    طول هر میله نسبت به بزرگ‌ترین رقم این گزارش است؛ مقدار هر
                    ردیف در متن آمده است.
                  </p>
                  <ul className="space-y-3">
                    {bars.map((bar) => (
                      <li key={bar.key}>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                          <span className="text-stone-600 dark:text-stone-300">
                            {bar.label}
                          </span>
                          <span className="whitespace-nowrap font-semibold text-stone-900 dark:text-stone-100">
                            {bar.formatted}
                          </span>
                        </div>
                        <div
                          className="mt-1 h-2 w-full overflow-hidden rounded-full bg-stone-100 dark:bg-white/10"
                          aria-hidden="true"
                          title={bar.ariaLabel}
                        >
                          <div
                            className={cn(
                              "h-full rounded-full",
                              bar.value < 0
                                ? "bg-red-500 dark:bg-red-400"
                                : "bg-ember-500 dark:bg-caramel-400"
                            )}
                            style={{ width: `${bar.width}%` }}
                          />
                        </div>
                      </li>
                    ))}
                  </ul>
                </Card>
              </div>

              <Card>
                <h3 className="mb-3 text-lg font-semibold text-stone-900 dark:text-stone-100">
                  جریان نقدی
                </h3>
                <dl className="space-y-2">
                  {cashRows.map((row) => (
                    <div
                      key={row.key}
                      className="flex flex-wrap items-center justify-between gap-2"
                    >
                      <dt className="text-sm text-stone-600 dark:text-stone-300">
                        {row.label}
                      </dt>
                      <dd className="whitespace-nowrap text-sm font-semibold text-stone-900 dark:text-stone-100">
                        {row.formatted}
                      </dd>
                    </div>
                  ))}
                </dl>
              </Card>
            </>
          ) : null}
        </>
      )}
    </section>
  );
}
