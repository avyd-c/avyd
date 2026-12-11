/**
 * The editor badge for the ordering capability, from the shared plan gate.
 *
 * Ordering is a paid capability and the two surfaces that show it must never
 * disagree. The public menu payload carries `orderingEnabled`, which the
 * backend injects from exactly one rule: `plan.limits.orders === true`. The
 * owner editor derives the same answer from the same limit through the shared
 * `featureGate` in `@/store/subscription/format`; this module owns only how
 * that gate is painted.
 */
import type { DsTone } from "@/libs/ds";
import type { FeatureGate } from "@/store/subscription/format";

/** What the editor badge shows for one gate. */
export interface OrderingBadge {
  tone: DsTone;
  label: string;
  /** The plan cannot order, so an upgrade CTA belongs beside the badge. */
  upgrade: boolean;
}

const ORDERING_BADGES: Record<FeatureGate, OrderingBadge> = {
  unknown: {
    tone: "neutral",
    label: "در حال بررسی وضعیت سفارش‌گیری...",
    upgrade: false,
  },
  allowed: { tone: "success", label: "سفارش‌گیری فعال", upgrade: false },
  blocked: { tone: "neutral", label: "سفارش‌گیری غیرفعال", upgrade: true },
};

export function orderingBadge(gate: FeatureGate): OrderingBadge {
  return ORDERING_BADGES[gate];
}
