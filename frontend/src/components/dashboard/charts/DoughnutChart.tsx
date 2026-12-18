"use client";

import { useMemo } from "react";
import { useTheme } from "next-themes";
import { useReducedMotion } from "framer-motion";
import { Doughnut } from "react-chartjs-2";
import type { ChartData, ChartDataset, ChartOptions } from "chart.js";
import { Card } from "@/components/Card";
import { formatNumber } from "@/libs/price";
import {
  CHART_CATEGORICAL,
  CHART_PALETTE,
  chartTheme,
} from "@/features/reports/chart-theme";
import type { ChartState } from "@/features/reports/chart-series";
import ChartSummaryTable from "./ChartSummaryTable";
import { chartView, sliceSummary } from "./chart-summary";
import "./register";

export interface DoughnutChartProps {
  title: string;
  labels: string[];
  values: number[];
  /** Optional explicit segment colors; the shared palette is the default. */
  colors?: string[];
  state: ChartState;
  /** Formats the tooltip and legend values (count or money). */
  formatValue?: (value: number) => string;
  centerLabel?: string;
  centerValue?: string;
}

function buildData(
  labels: string[],
  values: number[],
  colors: string[] | undefined,
  isDark: boolean
): ChartData<"doughnut", number[], string> {
  const palette =
    colors && colors.length > 0 ? colors : CHART_CATEGORICAL;

  const dataset: ChartDataset<"doughnut", number[]> = {
    data: values,
    backgroundColor: values.map(
      (_, index) => palette[index % palette.length]
    ),
    borderColor: isDark ? CHART_PALETTE.night : CHART_PALETTE.cream,
    borderWidth: 2,
    hoverOffset: 4,
  };

  return { labels, datasets: [dataset] };
}

function buildOptions(
  formatValue: ((value: number) => string) | undefined,
  isDark: boolean,
  reducedMotion: boolean
): ChartOptions<"doughnut"> {
  const theme = chartTheme(isDark);

  return {
    responsive: true,
    maintainAspectRatio: false,
    cutout: "65%",
    animation: reducedMotion
      ? false
      : { duration: 700, easing: "easeOutQuart" },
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
              typeof item.parsed === "number" ? item.parsed : 0;
            const formatted = formatValue
              ? formatValue(value)
              : formatNumber(value);
            return `${item.label}: ${formatted}`;
          },
        },
      },
    },
  };
}

const STATE_MESSAGES: Record<Exclude<ChartState, "ready">, string> = {
  loading: "در حال دریافت...",
  empty: "داده‌ای برای نمایش نیست.",
  error: "دریافت این بخش ناموفق بود.",
};

/**
 * A 65% cutout doughnut with the legend below it (dots + Persian values).
 * `centerValue` / `centerLabel` render a small overlay in the hole — a total
 * or the bucket count, never a second chart.
 */
export default function DoughnutChart({
  title,
  labels,
  values,
  colors,
  state,
  formatValue,
  centerLabel,
  centerValue,
}: DoughnutChartProps) {
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === "dark";
  const reducedMotion = !!useReducedMotion();

  const data = useMemo(
    () => buildData(labels, values, colors, isDark),
    [labels, values, colors, isDark]
  );
  const options = useMemo(
    () => buildOptions(formatValue, isDark, reducedMotion),
    [formatValue, isDark, reducedMotion]
  );
  const view = chartView(state, title, STATE_MESSAGES);

  const palette = colors && colors.length > 0 ? colors : CHART_CATEGORICAL;

  return (
    <Card>
      <h3 className="mb-4 text-lg font-semibold text-stone-900 dark:text-stone-100">
        {title}
      </h3>

      <div className="relative h-[220px] md:h-[260px]">
        {view.role === "img" ? (
          <>
            <Doughnut
              data={data}
              options={options}
              role={view.role}
              aria-label={view.label}
            />
            {centerValue && (
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                <p className="text-xl font-bold text-stone-900 dark:text-stone-100">
                  {centerValue}
                </p>
                {centerLabel && (
                  <p className="text-xs text-stone-500 dark:text-stone-400">
                    {centerLabel}
                  </p>
                )}
              </div>
            )}
          </>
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
          summary={sliceSummary(title, labels, values, formatValue)}
        />
      )}

      {state === "ready" && (
        <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-2">
          {labels.map((label, index) => (
            <li
              key={`${label}-${index}`}
              className="inline-flex min-w-0 items-center gap-1.5 text-xs text-stone-600 dark:text-stone-300"
            >
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{
                  backgroundColor: palette[index % palette.length],
                }}
                aria-hidden
              />
              <span className="min-w-0 break-words">{label}</span>
              <span className="font-semibold text-stone-800 dark:text-stone-100">
                {formatValue
                  ? formatValue(values[index] ?? 0)
                  : formatNumber(values[index] ?? 0)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
