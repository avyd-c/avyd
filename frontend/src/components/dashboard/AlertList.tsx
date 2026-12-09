import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Clock,
  type LucideIcon,
} from "lucide-react";
import { Card } from "@/components/Card";
import type { AlertTone, DashboardAlert } from "@/features/dashboard/pulse";
import { cn } from "@/libs/utils";

const TONE_STYLES: Record<
  AlertTone,
  { icon: LucideIcon; tile: string }
> = {
  danger: {
    icon: AlertTriangle,
    tile: "bg-red-500/10 text-red-600 dark:bg-red-500/15 dark:text-red-400",
  },
  warning: {
    icon: Clock,
    tile: "bg-amber-500/10 text-amber-600 dark:bg-amber-500/15 dark:text-amber-400",
  },
  info: {
    icon: Activity,
    tile: "bg-espresso-50 text-espresso-700 dark:bg-caramel-500/15 dark:text-caramel-300",
  },
};

export interface AlertListProps {
  alerts: DashboardAlert[];
}

/**
 * The actionable rows of the Daily Pulse. Every row is one link, so the whole
 * target is tappable on a phone; the icon carries the severity, and the tone is
 * never the only signal (the title says what happened).
 */
export default function AlertList({ alerts }: AlertListProps) {
  if (alerts.length === 0) {
    return (
      <Card>
        <p className="text-center text-sm text-stone-500 dark:text-stone-400">
          هشدار فعالی وجود ندارد.
        </p>
      </Card>
    );
  }

  return (
    <Card>
      <ul className="divide-y divide-stone-100 dark:divide-white/5">
        {alerts.map((alert) => {
          const { icon: Icon, tile } = TONE_STYLES[alert.tone];

          return (
            <li key={alert.id}>
              <Link
                href={alert.href}
                className="flex items-start gap-3 rounded-xl px-1 py-3 transition-colors hover:bg-stone-100/60 motion-reduce:transition-none focus:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/50 dark:hover:bg-white/5"
              >
                <span
                  className={cn(
                    "grid h-9 w-9 shrink-0 place-items-center rounded-xl",
                    tile
                  )}
                >
                  <Icon className="h-4 w-4" />
                </span>

                <span className="min-w-0 flex-1">
                  <span className="block break-words text-sm font-semibold text-stone-900 dark:text-stone-100">
                    {alert.title}
                  </span>
                  {alert.detail && (
                    <span className="mt-0.5 block break-words text-xs text-stone-500 dark:text-stone-400">
                      {alert.detail}
                    </span>
                  )}
                </span>

                <ArrowLeft className="mt-2 h-4 w-4 shrink-0 text-stone-400 dark:text-stone-500" />
              </Link>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
