"use client";

import { CheckCircle2, Clock, Loader2, Package, XCircle } from "lucide-react";
import { languageDir } from "@/features/menu/languages";
import { DEFAULT_MENU_THEME } from "@/features/menu/themes";
import { formatString } from "@/features/i18n/public-strings";
import { usePublicStrings } from "@/features/i18n/public-strings-context";
import {
  formatDateTimeFor,
  orderStatusLabelFor,
  type OrderStatusCode,
} from "@/features/order/constants";
import {
  orderThemeTokens,
  type OrderThemeTokens,
} from "@/features/order/theme";
import type { OrderStatusEntryType } from "@/store/order/orderSlice";
import { cn } from "@/libs/utils";

/**
 * The customer-facing progress rail, in kitchen order. `cancelled` is
 * deliberately not a step: it is a terminal overlay (the banner below), so it
 * never fills a dot or moves the "current" badge.
 */
export const ORDER_TRACK_STEPS: OrderStatusCode[] = [
  "pending",
  "confirmed",
  "preparing",
  "ready",
  "served",
  "completed",
];

export const STEP_ICONS: Record<OrderStatusCode, typeof Clock> = {
  pending: Clock,
  confirmed: CheckCircle2,
  preparing: Loader2,
  ready: Package,
  served: Package,
  completed: CheckCircle2,
  cancelled: XCircle,
};

/**
 * The step after `status`, or `null` when there is none: `completed` and
 * `cancelled` are terminal, and an unknown code has no rail position at all.
 */
export function nextTrackStep(status: string): OrderStatusCode | null {
  if (status === "cancelled") return null;
  const index = ORDER_TRACK_STEPS.indexOf(status as OrderStatusCode);
  if (index < 0) return null;
  return ORDER_TRACK_STEPS[index + 1] ?? null;
}

/**
 * When `step` was reached, read off the public order's `statusHistory` — the
 * entry whose `to` is the step. First match wins; a step nobody recorded stays
 * timestamp-less rather than showing a wrong time.
 */
export function trackStepTimestamp(
  history: readonly OrderStatusEntryType[] | null | undefined,
  step: string
): string | undefined {
  const at = history?.find((entry) => entry.to === step)?.at;
  return at ? at : undefined;
}

export interface OrderTimelineProps {
  status: string;
  statusHistory?: OrderStatusEntryType[];
  lang: string;
  /** The menu theme's palette; defaults to the classic menu look. */
  tokens?: OrderThemeTokens;
}

/**
 * Step rail for the tracking page: every reached step is a filled dot joined
 * to the next by a solid connector, the current step is the only one labelled
 * by `track_current_status_badge`, and the steps still ahead stay faint. The
 * connector lives inside a stretched column so it always reaches the following
 * dot instead of stopping short of it. Under the rail sits the next-step line,
 * or nothing when the order is terminal — a cancelled order shows its notice
 * banner instead, and every string comes from `usePublicStrings()`.
 */
export function OrderTimeline({
  status,
  statusHistory,
  lang,
  tokens = orderThemeTokens(DEFAULT_MENU_THEME),
}: OrderTimelineProps) {
  const { strings: s } = usePublicStrings();
  const currentIndex = ORDER_TRACK_STEPS.indexOf(status as OrderStatusCode);
  const next = nextTrackStep(status);

  return (
    <section
      dir={languageDir(lang)}
      className={`${tokens.surface} rounded-2xl border ${tokens.surfaceBorder} shadow-sm p-5`}
    >
      <h2 className={`text-lg font-bold ${tokens.heading} mb-4`}>
        {s.track_timeline_title}
      </h2>
      {status === "cancelled" && (
        <p
          className={`mb-4 text-sm rounded-xl border ${tokens.errorSurface} ${tokens.error} p-3`}
        >
          {s.track_cancelled_notice}
        </p>
      )}
      <ol>
        {ORDER_TRACK_STEPS.map((step, i) => {
          const Icon = STEP_ICONS[step];
          const done = currentIndex >= 0 && i <= currentIndex;
          const active = currentIndex === i;
          const last = i === ORDER_TRACK_STEPS.length - 1;
          const at = trackStepTimestamp(statusHistory, step);
          return (
            <li key={step} className="flex gap-3">
              <div className="flex flex-col items-center shrink-0">
                <span
                  aria-current={active ? "step" : undefined}
                  className={cn(
                    "w-9 h-9 rounded-full flex items-center justify-center shrink-0",
                    done
                      ? tokens.accentSolid
                      : cn(tokens.field, tokens.faint)
                  )}
                >
                  <Icon size={16} />
                </span>
                {!last && (
                  <span
                    aria-hidden="true"
                    className={cn(
                      "w-0.5 flex-1 my-1 rounded-full",
                      done ? tokens.accentBg : tokens.rail
                    )}
                  />
                )}
              </div>
              <span
                className={cn(
                  "flex-1 min-w-0 text-sm pb-6 flex flex-wrap items-center gap-2",
                  active
                    ? cn("font-bold", tokens.heading)
                    : done
                      ? tokens.text
                      : tokens.faint
                )}
              >
                {orderStatusLabelFor(lang, step)}
                {active && (
                  <span
                    className={cn(
                      "text-xs rounded-full px-2 py-0.5",
                      tokens.rail,
                      tokens.accent
                    )}
                  >
                    {s.track_current_status_badge}
                  </span>
                )}
                {at && (
                  <span className={cn("text-xs", tokens.faint)}>
                    {formatString(s.track_timeline_step_at, {
                      date: formatDateTimeFor(lang, at),
                    })}
                  </span>
                )}
              </span>
            </li>
          );
        })}
      </ol>
      {next && (
        <p className={`text-sm ${tokens.text}`}>
          {formatString(s.track_next_step, {
            status: orderStatusLabelFor(lang, next),
          })}
        </p>
      )}
    </section>
  );
}
