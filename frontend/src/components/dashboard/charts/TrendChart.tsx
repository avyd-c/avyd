"use client";

import { useMemo } from "react";
import { useTheme } from "next-themes";
import { useReducedMotion } from "framer-motion";
import { Chart } from "react-chartjs-2";
import type {
  ChartData,
  ChartDataset,
  ChartOptions,
  ScriptableContext,
} from "chart.js";
import { Card } from "@/components/Card";
import { CHART_LOCALE, formatNumber } from "@/libs/price";
import { CHART_PALETTE, chartTheme } from "@/features/reports/chart-theme";
import type { ChartState } from "@/features/reports/chart-series";
import ChartSummaryTable from "./ChartSummaryTable";
import { chartView, trendSummary } from "./chart-summary";
import "./register";

export interface TrendChartProps {
  title: string;
  /** One label per daily bucket, already formatted for display. */
  labels: string[];
  /** Revenue series, in the same order as `labels`. */
  revenue: number[];
  /** Order-count series, in the same order as `labels`. */
  orders: number[];
  state: ChartState;
  /** Formats the revenue value in the tooltip; the axis keeps Latin digits. */
  formatValue?: (value: number) => string;
}

/** Charts keep Latin digits on the axis — narrow and stable across locales. */
const axisValue = (value: string | number) =>
  typeof value === "number" ? value.toLocaleString(CHART_LOCALE) : value;

function buildData(
  labels: string[],
  revenue: number[],
  orders: number[],
  isDark: boolean
): ChartData<"bar" | "line", number[], string> {
  const ordersDataset: ChartDataset<"bar", number[]> = {
    type: "bar",
    label: "تعداد سفارش",
    data: orders,
    yAxisID: "orders",
    backgroundColor: isDark
      ? "rgba(185, 128, 69, 0.72)"
      : "rgba(185, 128, 69, 0.55)",
    hoverBackgroundColor: CHART_PALETTE.caramel,
    borderRadius: 6,
    borderSkipped: false,
    maxBarThickness: 18,
    order: 1,
  };

  const revenueDataset: ChartDataset<"line", number[]> = {
    type: "line",
    label: "فروش",
    data: revenue,
    yAxisID: "revenue",
    tension: 0.35,
    fill: true,
    borderWidth: 2,
    borderColor: CHART_PALETTE.espresso,
    pointBackgroundColor: CHART_PALETTE.espresso,
    pointBorderColor: CHART_PALETTE.cream,
    pointRadius: 3,
    pointHoverRadius: 5,
    backgroundColor: (context: ScriptableContext<"line">) => {
      const gradient = context.chart.ctx.createLinearGradient(
        0,
        0,
        0,
        context.chart.height || 300
      );
      gradient.addColorStop(
        0,
        isDark ? "rgba(216, 196, 172, 0.28)" : "rgba(111, 74, 50, 0.22)"
      );
      gradient.addColorStop(1, "rgba(111, 74, 50, 0)");
      return gradient;
    },
    order: 2,
  };

  return { labels, datasets: [ordersDataset, revenueDataset] };
}

function buildOptions(
  formatValue: ((value: number) => string) | undefined,
  isDark: boolean,
  reducedMotion: boolean
): ChartOptions<"bar" | "line"> {
  const theme = chartTheme(isDark);

  return {
    responsive: true,
    maintainAspectRatio: false,
    animation: reducedMotion
      ? false
      : { duration: 700, easing: "easeOutQuart" },
    interaction: { mode: "index", intersect: false },
    scales: {
      x: {
        ticks: {
          color: theme.axis,
          font: { size: 11 },
          autoSkip: true,
          maxTicksLimit: 8,
        },
        grid: { display: false },
        border: { color: theme.grid },
      },
      revenue: {
        type: "linear",
        position: "left",
        beginAtZero: true,
        ticks: {
          color: theme.axis,
          font: { size: 11 },
          callback: axisValue,
        },
        grid: { color: theme.grid },
        border: { display: false },
      },
      orders: {
        type: "linear",
        position: "right",
        beginAtZero: true,
        ticks: {
          color: theme.axis,
          font: { size: 11 },
          precision: 0,
          callback: axisValue,
        },
        grid: { display: false },
        border: { display: false },
      },
    },
    plugins: {
      legend: { display: false },
      tooltip: {
        backgroundColor: theme.tooltipBg,
        titleColor: theme.tooltipTitle,
        bodyColor: theme.tooltipBody,
        borderColor: theme.tooltipBorder,
        borderWidth: 1,
        padding: 10,
        cornerRadius: 10,
        callbacks: {
          label: (item) => {
            const value =
              typeof item.parsed.y === "number" ? item.parsed.y : 0;
            const formatted =
              item.dataset.yAxisID === "orders"
                ? formatNumber(value)
                : formatValue
                  ? formatValue(value)
                  : formatNumber(value);
            return `${item.dataset.label ?? ""}: ${formatted}`;
          },
        },
      },
    },
  };
}

const STATE_MESSAGES: Record<Exclude<ChartState, "ready">, string> = {
  loading: "در حال دریافت روند فروش...",
  empty: "در این بازه فروشی ثبت نشده است.",
  error: "دریافت روند فروش ناموفق بود.",
};

/**
 * Daily revenue (line, left axis) against order count (bars, right axis).
 * Mixed on purpose: the owner reads money and volume together, and two
 * separate charts would double the vertical space for one story.
 */
export default function TrendChart({
  title,
  labels,
  revenue,
  orders,
  state,
  formatValue,
}: TrendChartProps) {
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === "dark";
  const reducedMotion = !!useReducedMotion();

  const data = useMemo(
    () => buildData(labels, revenue, orders, isDark),
    [labels, revenue, orders, isDark]
  );
  const options = useMemo(
    () => buildOptions(formatValue, isDark, reducedMotion),
    [formatValue, isDark, reducedMotion]
  );
  const view = chartView(state, title, STATE_MESSAGES);

  return (
    <Card>
      <h3 className="mb-1 text-lg font-semibold text-stone-900 dark:text-stone-100">
        {title}
      </h3>
      <div className="mb-4 flex flex-wrap items-center gap-4 text-xs text-stone-600 dark:text-stone-300">
        <span className="inline-flex items-center gap-1.5">
          <span
            className="h-2.5 w-2.5 rounded-full bg-espresso-500 dark:bg-espresso-200"
            aria-hidden
          />
          فروش
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span
            className="h-2.5 w-2.5 rounded-full bg-caramel-500 dark:bg-caramel-300"
            aria-hidden
          />
          تعداد سفارش
        </span>
      </div>

      <div className="h-[220px] md:h-[300px]">
        {view.role === "img" ? (
          <Chart<"bar" | "line", number[], string>
            type="bar"
            data={data}
            options={options}
            role={view.role}
            aria-label={view.label}
          />
        ) : (
          <div
            role={view.role}
            className="grid h-full place-items-center px-4"
          >
            <p className="text-center text-sm text-stone-500 dark:text-stone-400">
              {view.message}
            </p>
          </div>
        )}
      </div>

      {state === "ready" && (
        <ChartSummaryTable
          summary={trendSummary(title, labels, revenue, orders, formatValue)}
        />
      )}
    </Card>
  );
}
