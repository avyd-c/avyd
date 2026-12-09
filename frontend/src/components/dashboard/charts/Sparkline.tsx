"use client";

import { useMemo } from "react";
import { useTheme } from "next-themes";
import { useReducedMotion } from "framer-motion";
import { Line } from "react-chartjs-2";
import type { ChartData, ChartOptions } from "chart.js";
import { CHART_PALETTE } from "@/features/reports/chart-theme";
import "./register";

export interface SparklineProps {
  /** One point per bucket, in display order. */
  values: number[];
  /** Overrides the theme-aware default (espresso, caramel in dark). */
  color?: string;
  /** Box height in pixels; the width follows the card. */
  height?: number;
}

/**
 * A decorative trend line for a KPI card.
 *
 * It carries no axis, no legend, no tooltip and no interaction: the KPI's own
 * label and value are the accessible content, so the canvas is hidden from
 * assistive tech. Fewer than two finite points is not a line — render nothing
 * rather than a flat, meaningless segment.
 */
export default function Sparkline({
  values,
  color,
  height = 36,
}: SparklineProps) {
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === "dark";
  const reducedMotion = !!useReducedMotion();

  const points = useMemo(
    () => values.filter((value) => Number.isFinite(value)),
    [values]
  );

  const lineColor =
    color ?? (isDark ? CHART_PALETTE.caramel : CHART_PALETTE.espresso);

  const data = useMemo<ChartData<"line", number[], string>>(
    () => ({
      labels: points.map((_, index) => String(index)),
      datasets: [
        {
          data: points,
          borderColor: lineColor,
          backgroundColor: lineColor,
          borderWidth: 2,
          pointRadius: 0,
          pointHoverRadius: 0,
          tension: 0.35,
          fill: false,
        },
      ],
    }),
    [points, lineColor]
  );

  const options = useMemo<ChartOptions<"line">>(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      animation: reducedMotion ? false : undefined,
      scales: {
        x: { display: false },
        y: { display: false },
      },
      plugins: {
        legend: { display: false },
        tooltip: { enabled: false },
      },
      elements: {
        point: { radius: 0, hoverRadius: 0 },
      },
    }),
    [reducedMotion]
  );

  if (points.length < 2) return null;

  return (
    <div
      role="presentation"
      aria-hidden="true"
      className="w-full"
      style={{ height }}
    >
      <Line data={data} options={options} />
    </div>
  );
}
