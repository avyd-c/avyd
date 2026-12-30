"use client";

import {
  CheckCircle2,
  ChefHat,
  ClipboardList,
  Clock,
  UtensilsCrossed,
} from "lucide-react";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { orderStatusToTone } from "@/features/order/board";
import { orderStatusLabel, orderTypeLabel } from "@/features/order/constants";
import {
  canMarkReady,
  elapsedAt,
  elapsedHint,
  elapsedTone,
  formatElapsed,
  kitchenColumnOf,
} from "@/features/kitchen/board";
import type { KitchenColumnStatus } from "@/features/kitchen/board";
import type { KitchenOrderType } from "@/store/kitchen/kitchenSlice";
import { formatNumber } from "@/libs/price";

interface KitchenTicketProps {
  order: KitchenOrderType;
  /** Monotonic seconds since the last server answer (see `useSecondsSinceServer`). */
  extraSeconds: number;
  /** True while this ticket's advance is in flight. */
  marking: boolean;
  /** True while any advance is in flight (the slice has one shared write flag). */
  busy: boolean;
  /** False for a read-only kitchen grant (`kitchen:read` without `kitchen:write`). */
  canAdvanceReady?: boolean;
  onMarkReady: (orderId: string) => void;
}

const STATUS_ICON: Record<KitchenColumnStatus, typeof Clock> = {
  confirmed: ClipboardList,
  preparing: ChefHat,
  ready: CheckCircle2,
};

const TIMER_TEXT: Record<string, string> = {
  neutral: "text-stone-700 dark:text-stone-200",
  warning: "text-amber-700 dark:text-amber-300",
  danger: "text-red-600 dark:text-red-400",
};

/**
 * One kitchen ticket (#203): the order header, its lines with the station each
 * is routed to, the SERVER-computed prep timer and the one advance the kitchen
 * route allows (`preparing → ready`).
 *
 * Everything a cook needs to decide is text, not colour: the status badge and
 * the timer carry a word and an icon, and the tone only reinforces them.
 */
export function KitchenTicket({
  order,
  extraSeconds,
  marking,
  busy,
  canAdvanceReady = true,
  onMarkReady,
}: KitchenTicketProps) {
  const column = kitchenColumnOf(order.status);
  const StatusIcon = column ? STATUS_ICON[column] : Clock;
  const seconds = elapsedAt(order.elapsedSeconds, extraSeconds * 1000);
  const hint = elapsedHint(seconds);
  const tone = elapsedTone(seconds);

  return (
    <article
      aria-label={`سفارش ${order.orderNumber}`}
      className="rounded-2xl border border-stone-200 bg-cream-50 p-4 shadow-sm space-y-3 dark:border-white/10 dark:bg-night-800"
    >
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p
            dir="ltr"
            className="font-bold text-stone-900 dark:text-stone-100 truncate"
          >
            {order.orderNumber}
          </p>
          <p className="mt-0.5 text-xs text-stone-500 dark:text-stone-400 truncate">
            {order.customerName}
            {order.table ? ` · میز ${order.table}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1 shrink-0">
          <Badge tone="neutral">
            <UtensilsCrossed size={12} aria-hidden="true" />
            {orderTypeLabel(order.type)}
          </Badge>
          <Badge tone={orderStatusToTone(order.status)}>
            <StatusIcon size={12} aria-hidden="true" />
            {orderStatusLabel(order.status)}
          </Badge>
        </div>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-stone-100 px-3 py-2 dark:bg-white/5">
        <span className="inline-flex items-center gap-1.5">
          <Clock
            size={16}
            aria-hidden="true"
            className={TIMER_TEXT[tone] ?? TIMER_TEXT.neutral}
          />
          <span
            className={`text-lg font-bold tabular-nums ${
              TIMER_TEXT[tone] ?? TIMER_TEXT.neutral
            }`}
          >
            {formatElapsed(seconds)}
          </span>
        </span>
        {hint && <Badge tone={tone}>{hint}</Badge>}
      </div>

      <ul className="divide-y divide-stone-200 dark:divide-white/5">
        {order.items.map((item) => (
          <li
            key={item.id}
            className="flex items-center justify-between gap-2 py-1.5 text-sm"
          >
            <span className="min-w-0 flex-1 truncate text-stone-800 dark:text-stone-100">
              {item.name}
              {item.stationName && (
                <span className="ms-2 text-xs text-stone-500 dark:text-stone-400">
                  ({item.stationName})
                </span>
              )}
            </span>
            <span className="shrink-0 rounded-full bg-ember-100 px-2 py-0.5 text-xs font-semibold text-ember-700 dark:bg-ember-500/15 dark:text-ember-100">
              ×{formatNumber(item.qty)}
            </span>
          </li>
        ))}
        {order.items.length === 0 && (
          <li className="py-1.5 text-xs text-stone-500 dark:text-stone-400">
            آیتمی ثبت نشده است.
          </li>
        )}
      </ul>

      <footer>
        {canMarkReady(order.status) ? (
          canAdvanceReady ? (
            <Button
              type="button"
              onClick={() => onMarkReady(order.id)}
              disabled={marking || busy}
              className="w-full min-h-11"
              aria-label={`اعلام آمادگی سفارش ${order.orderNumber}`}
            >
              <CheckCircle2 size={18} aria-hidden="true" className="me-1.5" />
              {marking ? "در حال ثبت..." : "آماده شد"}
            </Button>
          ) : (
            <p className="text-center text-xs text-stone-500 dark:text-stone-400">
              فقط مشاهده — دسترسی اعلام آمادگی فعال نیست.
            </p>
          )
        ) : order.status === "ready" ? (
          <p className="text-center text-xs font-medium text-green-700 dark:text-green-300">
            آماده است — در انتظار سرو
          </p>
        ) : (
          <p className="text-center text-xs text-stone-500 dark:text-stone-400">
            شروع آماده‌سازی از صفحه سفارش‌ها انجام می‌شود.
          </p>
        )}
      </footer>
    </article>
  );
}
