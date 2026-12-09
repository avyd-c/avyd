import type { ReactNode } from "react";
import { TrendingDown, TrendingUp } from "lucide-react";
import { Badge } from "@/components/Badge";
import { Card } from "@/components/Card";
import Sparkline from "./charts/Sparkline";

type TrendTone = "up" | "down" | "neutral";

export interface KpiCardProps {
  icon: ReactNode;
  label: string;
  value: string;
  /** Day-over-day badge; `null`/absent means no honest comparison exists. */
  trend?: { label: string; tone: TrendTone } | null;
  /** Sparkline series; fewer than two finite points renders nothing. */
  spark?: number[];
  /** One compact line under the value (e.g. the in-progress breakdown). */
  hint?: string;
}

const TREND_BADGE_TONE: Record<
  TrendTone,
  "success" | "danger" | "neutral"
> = {
  up: "success",
  down: "danger",
  neutral: "neutral",
};

/**
 * One Daily Pulse KPI.
 *
 * Sized for the two-column phone grid first: every flexible child carries
 * `min-w-0`, the label truncates, and the top row wraps rather than pushing the
 * card wider than its column. The value is allowed to break only when a single
 * unbreakable number cannot fit.
 */
export default function KpiCard({
  icon,
  label,
  value,
  trend,
  spark,
  hint,
}: KpiCardProps) {
  const TrendIcon = trend?.tone === "down" ? TrendingDown : TrendingUp;

  return (
    <Card padded={false} className="min-w-0 p-4 md:p-5">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-espresso-50 text-espresso-700 dark:bg-caramel-500/15 dark:text-caramel-300 md:h-10 md:w-10">
          {icon}
        </span>

        {trend && (
          <Badge
            tone={TREND_BADGE_TONE[trend.tone]}
            className="shrink-0"
          >
            {trend.tone !== "neutral" && (
              <TrendIcon className="h-3.5 w-3.5" />
            )}
            {trend.label}
          </Badge>
        )}
      </div>

      <p className="mt-3 min-w-0 truncate text-xs text-stone-500 dark:text-stone-400 md:text-sm">
        {label}
      </p>
      <p className="mt-1 break-words text-xl font-bold tabular-nums text-stone-900 dark:text-stone-100 md:text-2xl">
        {value}
      </p>

      {hint && (
        <p className="mt-1 line-clamp-2 text-xs text-stone-500 dark:text-stone-400">
          {hint}
        </p>
      )}

      {spark && spark.length > 1 && (
        <div className="mt-2">
          <Sparkline values={spark} />
        </div>
      )}
    </Card>
  );
}
