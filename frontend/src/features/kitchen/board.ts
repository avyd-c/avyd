import type { DsTone } from "@/libs/ds";
import { formatNumber } from "@/libs/price";
import { orderStatusLabel } from "@/features/order/constants";
import {
  POLL_MAX_MS,
  backoffDelay,
  isThrottled,
} from "@/features/order/live-feed";

/**
 * Pure helpers for the kitchen display (#203). No JSX, no I/O, no store.
 *
 * The two rules that are easy to get silently wrong live here:
 *
 * - **the timer is the server's**, never the device clock. `elapsedSeconds` is
 *   computed by the backend from the order's status history; this module only
 *   formats it, tones it, and can advance it by a monotonic delta measured
 *   since that answer arrived (`elapsedAt`). A kitchen tablet with a wrong
 *   clock must still show a correct prep time.
 * - **readiness is one move**: `preparing → ready`. The board offers the
 *   advance button only on a preparing ticket; `confirmed` and `ready` are
 *   display columns.
 */

/** The three columns of the kitchen board, in lifecycle order. */
export const KITCHEN_COLUMNS = [
  { status: "confirmed", label: orderStatusLabel("confirmed") },
  { status: "preparing", label: orderStatusLabel("preparing") },
  { status: "ready", label: orderStatusLabel("ready") },
] as const;

export type KitchenColumnStatus = (typeof KITCHEN_COLUMNS)[number]["status"];

/**
 * The minimum a ticket needs for these helpers: the real `KitchenOrderType`
 * satisfies it, and a spec can pass a plain object.
 */
export interface KitchenTicketLike {
  id: string;
  orderNumber?: string | null;
  status: string;
  kitchenEnteredAt?: string | null;
  elapsedSeconds?: number | null;
}

/** The column a status belongs to, or null for a non-kitchen status. */
export function kitchenColumnOf(status: string): KitchenColumnStatus | null {
  switch (status) {
    case "confirmed":
    case "preparing":
    case "ready":
      return status;
    default:
      // pending/served/completed/cancelled never appear in the kitchen queue,
      // but a stale row must fall out of the board, not into a column.
      return null;
  }
}

/** The server-computed wait, sanitised: non-finite or negative reads as 0. */
export function waitingSeconds(ticket: KitchenTicketLike): number {
  const seconds = ticket.elapsedSeconds;
  return typeof seconds === "number" && Number.isFinite(seconds) && seconds > 0
    ? Math.floor(seconds)
    : 0;
}

/**
 * Longest wait first inside a column (it is the one that needs attention).
 * Ties fall back to the server's `kitchenEnteredAt`, then the order number, so
 * the order never depends on the array order the response happened to carry.
 */
export function compareTickets(
  a: KitchenTicketLike,
  b: KitchenTicketLike
): number {
  const byWait = waitingSeconds(b) - waitingSeconds(a);
  if (byWait !== 0) return byWait;
  const byEntered = (a.kitchenEnteredAt ?? "").localeCompare(
    b.kitchenEnteredAt ?? ""
  );
  if (byEntered !== 0) return byEntered;
  return (a.orderNumber ?? "").localeCompare(b.orderNumber ?? "");
}

export function sortKitchenTickets<T extends KitchenTicketLike>(
  tickets: readonly T[]
): T[] {
  return [...tickets].sort(compareTickets);
}

/** One bucket per column, always all three present (zero-filled), sorted. */
export function groupKitchenTickets<T extends KitchenTicketLike>(
  tickets: readonly T[]
): Record<KitchenColumnStatus, T[]> {
  const groups: Record<KitchenColumnStatus, T[]> = {
    confirmed: [],
    preparing: [],
    ready: [],
  };
  for (const ticket of tickets) {
    const column = kitchenColumnOf(ticket.status);
    if (column) groups[column].push(ticket);
  }
  for (const column of KITCHEN_COLUMNS) {
    groups[column.status] = sortKitchenTickets(groups[column.status]);
  }
  return groups;
}

/** Column header counters; a non-kitchen status counts nowhere. */
export function kitchenColumnCounts(
  tickets: readonly KitchenTicketLike[]
): Record<KitchenColumnStatus, number> {
  const counts: Record<KitchenColumnStatus, number> = {
    confirmed: 0,
    preparing: 0,
    ready: 0,
  };
  for (const ticket of tickets) {
    const column = kitchenColumnOf(ticket.status);
    if (column) counts[column] += 1;
  }
  return counts;
}

/**
 * Whether the kitchen route accepts this move. The backend only allows
 * `preparing → ready`; offering the button anywhere else would only earn a
 * 400, so the rule is mirrored here for what the board renders.
 */
export function canMarkReady(status: string): boolean {
  return status === "preparing";
}

/** Persian digits with a leading zero, e.g. 5 → «۰۵». */
function pad2(value: number): string {
  return formatNumber(value).padStart(2, "۰");
}

/**
 * `elapsedSeconds` as a clock: `mm:ss`, or `h:mm:ss` past the first hour.
 * The value is the SERVER's; a missing/negative one reads as `۰۰:۰۰`.
 */
export function formatElapsed(seconds: number | null | undefined): string {
  const safe =
    typeof seconds === "number" && Number.isFinite(seconds) && seconds > 0
      ? Math.floor(seconds)
      : 0;
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const rest = safe % 60;
  return hours > 0
    ? `${formatNumber(hours)}:${pad2(minutes)}:${pad2(rest)}`
    : `${pad2(minutes)}:${pad2(rest)}`;
}

/** Slow prep starts being flagged after five minutes. */
export const ELAPSED_WARNING_SECONDS = 5 * 60;
/** Late prep turns critical after ten. */
export const ELAPSED_DANGER_SECONDS = 10 * 60;

/** Badge tone for a wait; the hint text beside it is what says why. */
export function elapsedTone(seconds: number | null | undefined): DsTone {
  const safe = typeof seconds === "number" && Number.isFinite(seconds) ? seconds : 0;
  if (safe >= ELAPSED_DANGER_SECONDS) return "danger";
  if (safe >= ELAPSED_WARNING_SECONDS) return "warning";
  return "neutral";
}

/**
 * The word next to the timer, so a tone is never the only encoding:
 * «بحرانی» / «طول کشیده» / null while the wait is normal.
 */
export function elapsedHint(seconds: number | null | undefined): string | null {
  const tone = elapsedTone(seconds);
  if (tone === "danger") return "بحرانی";
  if (tone === "warning") return "طول کشیده";
  return null;
}

/**
 * The server's wait advanced by a MONOTONIC delta measured since that answer
 * arrived. This is the only local arithmetic allowed on a timer: it never reads
 * the device wall clock, so a changed clock cannot jump or freeze it, and every
 * poll re-anchors it from the next server answer.
 */
export function elapsedAt(baseSeconds: number, sinceMs: number): number {
  const base =
    Number.isFinite(baseSeconds) && baseSeconds > 0 ? Math.floor(baseSeconds) : 0;
  const extra =
    Number.isFinite(sinceMs) && sinceMs > 0 ? Math.floor(sinceMs / 1000) : 0;
  return base + extra;
}

/**
 * The ready cue's state between polls.
 *
 * `warmed` is the whole point: the FIRST server answer only seeds the ids
 * (every already-ready ticket did not "become" ready), and only later answers
 * can produce a cue. Without it the first poll of an empty store announces the
 * whole ready column at once.
 */
export interface ReadyCueState {
  /** Every ready ticket id announced (or seeded) this session. */
  announced: Set<string>;
  /** False until the first server answer has seeded the set. */
  warmed: boolean;
}

export function initialReadyCue(): ReadyCueState {
  return { announced: new Set(), warmed: false };
}

/**
 * One server answer folded into the cue state: returns the state to keep and
 * the ids worth announcing. The first answer returns no fresh ids by design;
 * ids are remembered even after a ticket leaves the column, so a filter switch
 * never re-announces an old ticket. Ids are deduped, and a non-ready ticket is
 * ignored.
 */
export function advanceReadyCue(
  state: ReadyCueState,
  tickets: readonly KitchenTicketLike[]
): { next: ReadyCueState; fresh: string[] } {
  const announced = new Set(state.announced);
  const fresh: string[] = [];
  for (const ticket of tickets) {
    if (ticket.status !== "ready" || !ticket.id || announced.has(ticket.id)) {
      continue;
    }
    announced.add(ticket.id);
    if (state.warmed) fresh.push(ticket.id);
  }
  return { next: { announced, warmed: true }, fresh };
}

/** The board's poll interval; the queue read is a cheap bounded page. */
export const KITCHEN_POLL_MS = 20_000;

/**
 * How long to wait after one poll. A throttled poll (429) jumps straight to
 * the ceiling; any other failure stretches the wait by one step each time.
 * Reuses the shared order-feed rules so there is one poller policy in the app.
 */
export function nextKitchenPollDelay(
  failures: number,
  error?: unknown,
  intervalMs: number = KITCHEN_POLL_MS
): number {
  return isThrottled(error) ? POLL_MAX_MS : backoffDelay(intervalMs, failures);
}

/** The minimum a station needs to be ordered/displayed. */
export interface StationLike {
  id?: string;
  name: string;
  isActive?: boolean;
  sortOrder?: number;
}

/**
 * Active stations first, then the owner's `sortOrder`, then the name. Used by
 * both the board's filter and the item form's assignment select, so the same
 * station appears in the same place everywhere.
 */
export function sortStations<T extends StationLike>(
  stations: readonly T[]
): T[] {
  return [...stations].sort((a, b) => {
    const byActive =
      Number(b.isActive !== false) - Number(a.isActive !== false);
    if (byActive !== 0) return byActive;
    const byOrder = (a.sortOrder ?? 0) - (b.sortOrder ?? 0);
    if (byOrder !== 0) return byOrder;
    return a.name.localeCompare(b.name, "fa");
  });
}
