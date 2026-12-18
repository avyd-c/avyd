"use client";

import { useMemo } from "react";
import { useTheme } from "next-themes";
import { useReducedMotion } from "framer-motion";
import { Bar } from "react-chartjs-2";
import type { ChartData, ChartDataset, ChartOptions } from "chart.js";
import { Card } from "@/components/Card";
import { CHART_LOCALE, formatNumber } from "@/libs/price";
import { CHART_PALETTE, chartTheme } from "@/features/reports/chart-theme";
import {
  hourLabel,
  type ChartState,
} from "@/features/reports/chart-series";
import type { ReportsHourPoint } from "@/features/reports/types";
import ChartSummaryTable from "./ChartSummaryTable";
import { chartView, hourlySummary } from "./chart-summary";
import "./register";

export interface HourlyBarChartProps {
  title: string;
  /** The contract's 24 zero-filled hour buckets. */
  data: ReportsHourPoint[];
  state: ChartState;
  /** Formats the revenue line in the tooltip. */
  formatValue?: (value: number) => string;
}

const axisValue = (value: string | number) =>
  typeof value === "number" ? value.toLocaleString(CHART_LOCALE) : value;

function buildData(data: ReportsHourPoint[], isDark: boolean): ChartData<"bar", number[], string> {
  const dataset: ChartDataset<"bar", number[]> = {
    label: "تعداد سفارش",
    data: data.map((point) => point.orders),
    backgroundColor: isDark
      ? "rgba(185, 128, 69, 0.75)"
      : "rgba(185, 128, 69, 0.6)",
    hoverBackgroundColor: CHART_PALETTE.caramel,
    borderRadius: 4,
    maxBarThickness: 14,
  };

  return {
    labels: data.map((point) => hourLabel(point.hour)),
    datasets: [dataset],
  };
}

function buildOptions(
  data: ReportsHourPoint[],
  formatValue: ((value: number) => string) | undefined,
  isDark: boolean,
  reducedMotion: boolean
): ChartOptions<"bar"> {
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
          font: { size: 10 },
          autoSkip: true,
          maxTicksLimit: 8,
        },
        grid: { display: false },
        border: { color: theme.grid },
      },
      y: {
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
          title: (items) => {
            const hour = data[items[0]?.dataIndex ?? 0]?.hour;
            return hour === undefined
              ? ""
              : `ساعت ${hourLabel(hour)}`;
          },
          label: (item) =>
            `تعداد سفارش: ${formatNumber(
              typeof item.parsed.y === "number" ? item.parsed.y : 0
            )}`,
          afterLabel: (item) => {
            const revenue = data[item.dataIndex]?.revenue ?? 0;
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
  loading: "در حال دریافت توزیع ساعتی...",
  empty: "در این بازه سفارشی ثبت نشده است.",
  error: "دریافت توزیع ساعتی ناموفق بود.",
};

/** Orders per local hour across the whole window; tooltip adds revenue. */
export default function HourlyBarChart({
  title,
  data,
  state,
  formatValue,
}: HourlyBarChartProps) {
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === "dark";
  const reducedMotion = !!useReducedMotion();

  const chartData = useMemo(() => buildData(data, isDark), [data, isDark]);
  const options = useMemo(
    () => buildOptions(data, formatValue, isDark, reducedMotion),
    [data, formatValue, isDark, reducedMotion]
  );
  const view = chartView(state, title, STATE_MESSAGES);

  return (
    <Card>
      <h3 className="mb-4 text-lg font-semibold text-stone-900 dark:text-stone-100">
        {title}
      </h3>
      <div className="h-[220px] md:h-[260px]">
        {view.role === "img" ? (
          <Bar
            data={chartData}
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
        <ChartSummaryTable summary={hourlySummary(title, data, formatValue)} />
      )}
    </Card>
  );
}
