import { ReactNode } from "react";
import { TrendingDown, TrendingUp } from "lucide-react";
import { Card, CardContent } from "@/components/Card";
import { Badge } from "@/components/Badge";
import type { DsTone } from "@/libs/ds";

type TrendTone = "up" | "down" | "neutral";

interface StatCardProps {
  icon: ReactNode;
  label: string;
  value: string | number;
  /** Signed change against the previous period, e.g. «+۱۲٪». */
  trend?: string;
  trendTone?: TrendTone;
}

const TREND_TONES: Record<TrendTone, DsTone> = {
  up: "success",
  down: "danger",
  neutral: "neutral",
};

/** DS v3 StatCard — flat Card shell, ember icon tile, Badge trend. */
export default function StatCard({
  icon,
  label,
  value,
  trend,
  trendTone = "up",
}: StatCardProps) {
  const TrendIcon = trendTone === "down" ? TrendingDown : TrendingUp;

  return (
    <Card>
      <CardContent className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <span className="w-10 h-10 rounded-xl bg-ember-100 dark:bg-ember-500/15 text-ember-700 dark:text-ember-100 grid place-items-center shrink-0">
            {icon}
          </span>

          {trend && (
            <Badge tone={TREND_TONES[trendTone]}>
              {trendTone !== "neutral" && <TrendIcon className="w-4 h-4" />}
              {trend}
            </Badge>
          )}
        </div>

        <div>
          <p className="text-sm text-stone-500 dark:text-stone-400">{label}</p>
          <p className="text-2xl font-bold text-stone-900 dark:text-stone-100 mt-1">
            {value}
          </p>
        </div>
      </CardContent>
    </Card>
  );
}
