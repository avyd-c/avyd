/**
 * Pure presentation rules for the dashboard Daily Pulse.
 *
 * Nothing here imports React, Chart.js or the store at runtime: the page
 * renders these results directly, and the rules they encode are the ones a
 * pulse gets wrong silently — an average ticket divided by zero orders, a
 * day-over-day badge invented against an empty yesterday, an "active" counter
 * that counts cancelled orders, or a share bar that is not relative to the
 * largest row of its own list. `pulse.spec.ts` pins every one of them.
 *
 * Types only from the store (`import type`), so this module stays safe for the
 * Node-environment vitest suite.
 */
import { formatNumber } from "@/libs/price";
import { ORDER_STATUS_FA } from "@/features/order/constants";
import {
  trendChange,
  type TrendChangeTone,
} from "@/features/order/trend-view";
import type {
  OrderTrendPointType,
  OrdersSummaryType,
} from "@/store/order/orderSlice";

/**
 * Money per order for the KPI card. Zero orders is the honest zero — never a
 * division by zero and never a fabricated value.
 */
export function averageTicket(revenue: number, orders: number): number {
  // `!(orders > 0)` also refuses NaN, which no comparison operator would catch.
  if (!(orders > 0)) return 0;
  return revenue / orders;
}

/** One day-over-day badge, in the same shape `trendChange` returns. */
export interface DayOverDayChange {
  label: string;
  tone: TrendChangeTone;
}

/**
 * Today against yesterday — the last two points of the ascending trend series.
 * Fewer than two points, or a yesterday with no revenue, has no honest
 * percentage, so it returns `null` instead of inventing a badge.
 */
export function dayOverDay(
  points: readonly OrderTrendPointType[]
): DayOverDayChange | null {
  if (points.length < 2) return null;
  const today = points[points.length - 1];
  const yesterday = points[points.length - 2];
  return trendChange(today.revenue, yesterday.revenue);
}

/** The five statuses the pulse counts as "in progress", in workflow order. */
export const ACTIVE_ORDER_STATUSES = [
  "pending",
  "confirmed",
  "preparing",
  "ready",
  "served",
] as const;

export type ActiveOrderStatus = (typeof ACTIVE_ORDER_STATUSES)[number];

/** One non-zero row of the in-progress breakdown. */
export interface ActiveBreakdownRow {
  status: string;
  label: string;
  count: number;
}

/**
 * The in-progress mix, in workflow order, with zero rows omitted. `completed`
 * and `cancelled` are deliberately not part of "in progress" even when the
 * summary carries them.
 */
export function activeBreakdown(
  byStatus: Record<string, number>
): ActiveBreakdownRow[] {
  const rows: ActiveBreakdownRow[] = [];

  for (const status of ACTIVE_ORDER_STATUSES) {
    const raw = byStatus?.[status] ?? 0;
    const count = Number.isFinite(raw) && raw > 0 ? Math.trunc(raw) : 0;
    if (count === 0) continue;
    rows.push({ status, label: ORDER_STATUS_FA[status], count });
  }

  return rows;
}

/** One sold item plus the width of its share bar. */
export interface TopItemWithShare {
  name: string;
  qty: number;
  revenue: number;
  /** 0-100, relative to the largest quantity in the same list. */
  share: number;
}

/**
 * Attach a 0-100 bar width to each item, relative to the largest quantity of
 * that same list (the rows of one list share a unit, like the assistant's
 * report rows). No quantity at all means every share is 0 — an empty track,
 * never a fabricated full bar.
 */
export function topItemsWithShare(
  items: readonly { name: string; qty: number; revenue: number }[]
): TopItemWithShare[] {
  let maxQty = 0;
  for (const item of items) {
    if (Number.isFinite(item.qty) && item.qty > maxQty) maxQty = item.qty;
  }

  return items.map((item) => {
    const share =
      maxQty > 0 && Number.isFinite(item.qty)
        ? Math.round(
            (Math.max(0, Math.min(item.qty, maxQty)) / maxQty) * 100
          )
        : 0;
    return {
      name: item.name,
      qty: item.qty,
      revenue: item.revenue,
      share,
    };
  });
}

export type AlertTone = "danger" | "warning" | "info";

/** One actionable row of the alerts card. */
export interface DashboardAlert {
  id: string;
  tone: AlertTone;
  title: string;
  detail: string;
  href: string;
}

/**
 * The inventory facts an alert needs. Deliberately narrower than
 * `ReportsInventorySection`: the counts are enough to raise the alert, and the
 * preview arrays may be absent (a failed preview must not hide a real count).
 */
export interface AlertInventory {
  lowStockCount: number;
  expiringCount: number;
  lowStock?: readonly { name: string }[];
  expiring?: readonly { name: string }[];
}

export interface AlertInput {
  summary?: Pick<OrdersSummaryType, "active" | "byStatus"> | null;
  inventory?: AlertInventory | null;
}

/** Only three names fit on one line of the alert row. */
const PREVIEW_ROWS = 3;

function positiveCount(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.trunc(value)
    : 0;
}

function previewNames(items: readonly { name: string }[] | undefined): string {
  return (items ?? [])
    .map((item) => item.name)
    .filter((name) => Boolean(name))
    .slice(0, PREVIEW_ROWS)
    .join("، ");
}

function activeDetail(byStatus: Record<string, number>): string {
  return activeBreakdown(byStatus)
    .map((row) => `${formatNumber(row.count)} ${row.label}`)
    .join(" · ");
}

/**
 * The actionable alerts, in reading order: orders in progress, then the two
 * inventory risks. A zero count never produces an alert — an empty array is the
 * honest answer for a quiet day, and the list renders its calm empty state.
 */
export function buildAlerts({
  summary,
  inventory,
}: AlertInput): DashboardAlert[] {
  const alerts: DashboardAlert[] = [];

  const active = positiveCount(summary?.active);
  if (active > 0) {
    alerts.push({
      id: "active-orders",
      tone: "info",
      title: `${formatNumber(active)} سفارش در جریان`,
      detail: activeDetail(summary?.byStatus ?? {}),
      href: "/dashboard/orders",
    });
  }

  const lowStock = positiveCount(inventory?.lowStockCount);
  if (lowStock > 0) {
    alerts.push({
      id: "low-stock",
      tone: "warning",
      title: `${formatNumber(lowStock)} قلم کم‌موجودی`,
      detail: previewNames(inventory?.lowStock),
      href: "/dashboard/inventory",
    });
  }

  const expiring = positiveCount(inventory?.expiringCount);
  if (expiring > 0) {
    alerts.push({
      id: "expiring",
      tone: "danger",
      title: `${formatNumber(expiring)} بچ نزدیک انقضا`,
      detail: previewNames(inventory?.expiring),
      href: "/dashboard/inventory",
    });
  }

  return alerts;
}
