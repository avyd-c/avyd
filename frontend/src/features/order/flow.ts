import {
  STATUS_ACTION_LABEL,
  type OrderStatusCode,
} from "./constants";

/**
 * Simplified owner flow helpers.
 *
 * The backend status machine is unchanged: pending → confirmed → preparing →
 * ready → served → completed, with cancelled terminal from any non-final
 * status. These helpers collapse the owner's intermediate clicks by returning
 * the server-valid sequence one primary "advance" action should execute, in
 * order, one request per step. Pure, no I/O — safe for vitest and shared by
 * the order detail modal and the POS order manager.
 */

const OWNER_FLOW_STEPS: Record<OrderStatusCode, OrderStatusCode[]> = {
  pending: ["confirmed", "preparing"],
  confirmed: ["preparing"],
  preparing: ["ready"],
  ready: ["served", "completed"],
  served: ["completed"],
  completed: [],
  cancelled: [],
};

const COMPLETION_STEPS: Record<OrderStatusCode, OrderStatusCode[]> = {
  pending: ["confirmed", "preparing", "ready", "served", "completed"],
  confirmed: ["preparing", "ready", "served", "completed"],
  preparing: ["ready", "served", "completed"],
  ready: ["served", "completed"],
  served: ["completed"],
  completed: [],
  cancelled: [],
};

const OWNER_ADVANCE_LABEL: Record<OrderStatusCode, string | null> = {
  pending: "تایید و شروع آماده‌سازی",
  confirmed: STATUS_ACTION_LABEL.preparing,
  preparing: STATUS_ACTION_LABEL.ready,
  ready: "تحویل و تکمیل",
  served: STATUS_ACTION_LABEL.completed,
  completed: null,
  cancelled: null,
};

function hasStatus(map: Record<string, unknown>, status: string): boolean {
  return Object.prototype.hasOwnProperty.call(map, status);
}

/**
 * Server-valid status sequence for the primary advance action from `status`.
 * Each returned entry must be sent as its own `POST /order/status` call.
 * Terminal and unknown statuses return an empty list. The array is a fresh
 * copy so callers cannot mutate the table.
 */
export function ownerFlowSteps(status: string): OrderStatusCode[] {
  if (!hasStatus(OWNER_FLOW_STEPS, status)) return [];
  return [...OWNER_FLOW_STEPS[status as OrderStatusCode]];
}

/**
 * Full server-valid sequence to `completed` from `status`. Each entry is
 * its own `POST /order/status` call; the backend machine is unchanged.
 * Terminal and unknown statuses return an empty list, as a fresh copy so
 * callers cannot mutate the table.
 */
export function completionSteps(status: string): OrderStatusCode[] {
  if (!hasStatus(COMPLETION_STEPS, status)) return [];
  return [...COMPLETION_STEPS[status as OrderStatusCode]];
}

/**
 * Persian label for the condensed primary action from `status`; `null` when
 * there is nothing left to advance (completed, cancelled or unknown).
 */
export function ownerAdvanceLabel(status: string): string | null {
  if (!hasStatus(OWNER_ADVANCE_LABEL, status)) return null;
  return OWNER_ADVANCE_LABEL[status as OrderStatusCode];
}

/**
 * Whether the owner may still cancel: only completed and cancelled are
 * terminal. Unknown statuses are left to the server, which re-validates every
 * transition.
 */
export function ownerCanCancel(status: string): boolean {
  return status !== "completed" && status !== "cancelled";
}
