"use client";

import { useMemo } from "react";
import { useTheme } from "next-themes";
import { useReducedMotion } from "framer-motion";
import { Bar } from "react-chartjs-2";
import type { ChartData, ChartDataset, ChartOptions } from "chart.js";
import { Card } from "@/components/Card";
import { CHART_LOCALE, formatNumber } from "@/libs/price";
import { CHART_CATEGORICAL, chartTheme } from "@/features/reports/chart-theme";
import {
  topItemSeries,
  type ChartState,
} from "@/features/reports/chart-series";
import type { ReportsItemAggregate } from "@/features/reports/types";
import ChartSummaryTable from "./ChartSummaryTable";
import { chartView, topItemsSummary } from "./chart-summary";
import "./register";

export interface TopItemsBarProps {
  title: string;
  items: ReportsItemAggregate[];
  state: ChartState;
  /** Formats the revenue line in the tooltip. */
  formatValue?: (value: number) => string;
}

const axisValue = (value: string | number) =>
  typeof value === "number" ? value.toLocaleString(CHART_LOCALE) : value;

function buildData(
  items: ReportsItemAggregate[],
  isDark: boolean
): ChartData<"bar", number[], string> {
  const dataset: ChartDataset<"bar", number[]> = {
    label: "تعداد فروش",
    data: items.map((item) => item.qty),
    backgroundColor: items.map(
      (_, index) =>
        CHART_CATEGORICAL[index % CHART_CATEGORICAL.length]
    ),
    hoverBackgroundColor: isDark
      ? CHART_CATEGORICAL[1]
      : CHART_CATEGORICAL[0],
    borderRadius: 6,
    maxBarThickness: 22,
  };

  return {
    labels: items.map((item) => item.name),
    datasets: [dataset],
  };
}

function buildOptions(
  items: ReportsItemAggregate[],
  formatValue: ((value: number) => string) | undefined,
  isDark: boolean,
  reducedMotion: boolean
): ChartOptions<"bar"> {
  const theme = chartTheme(isDark);

  return {
    indexAxis: "y",
    responsive: true,
    maintainAspectRatio: false,
    animation: reducedMotion
      ? false
      : { duration: 700, easing: "easeOutQuart" },
    scales: {
      x: {
        beginAtZero: true,
        ticks: {
          color: theme.axis,
          font: { size: 11 },
          precision: 0,
          callback: axisValue,
        },
        grid: { color: theme.grid },
        border: { display: false },
      },
      y: {
        ticks: {
          color: theme.axis,
          font: { size: 11 },
          autoSkip: false,
        },
        grid: { display: false },
        border: { color: theme.grid },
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
          label: (item) =>
            `تعداد: ${formatNumber(
              typeof item.parsed.x === "number" ? item.parsed.x : 0
            )}`,
          afterLabel: (item) => {
            const revenue = items[item.dataIndex]?.revenue ?? 0;
            return `درآمد: ${
              formatValue ? formatValue(revenue) : formatNumber(revenue)
            }`;
          },
        },
      },
    },
  };
}

const STATE_MESSAGES: Record<Exclude<ChartState, "ready">, string> = {
  loading: "در حال دریافت پرفروش‌ترین آیتم‌ها...",
  empty: "در این بازه آیتمی فروخته نشده است.",
  error: "دریافت پرفروش‌ترین آیتم‌ها ناموفق بود.",
};

/** The top five items as horizontal bars; the tooltip adds revenue. */
export default function TopItemsBar({
  title,
  items,
  state,
  formatValue,
}: TopItemsBarProps) {
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === "dark";
  const reducedMotion = !!useReducedMotion();

  const top = useMemo(() => topItemSeries(items), [items]);
  const data = useMemo(() => buildData(top, isDark), [top, isDark]);
  const options = useMemo(
    () => buildOptions(top, formatValue, isDark, reducedMotion),
    [top, formatValue, isDark, reducedMotion]
  );
  const view = chartView(state, title, STATE_MESSAGES);

  return (
    <Card>
      <h3 className="mb-4 text-lg font-semibold text-stone-900 dark:text-stone-100">
        {title}
      </h3>
      <div style={{ height: Math.max(220, top.length * 40) }}>
        {view.role === "img" ? (
          <Bar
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
        <ChartSummaryTable summary={topItemsSummary(title, top, formatValue)} />
      )}
    </Card>
  );
}
