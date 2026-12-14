import { mapLatinDigits } from "@/libs/price";
import {
  REPLAY_POLICIES,
  type OrderQueueEntry,
  type ReplayErrorInput,
  type ReplayErrorKind,
} from "./offline-queue";

/**
 * The replay state machine behind the offline order queue (#291, slice C of
 * #212).
 *
 * `offline-queue.ts` owns the durable queue and classifies a failure;
 * this module decides what happens next: which entry may go on the wire, how
 * long to wait after a failure, and what the cashier has to resolve first.
 * Everything here is a pure function of its arguments - no React, no timers,
 * no storage - so `offline-replay.spec.ts` can pin the rules that a replay gets
 * wrong silently: a double-send, a retry storm against a 429, a conflict that
 * quietly disappears.
 */

// ---------------------------------------------------------------------------
// Backoff
// ---------------------------------------------------------------------------

/** First wait after a retryable failure. */
export const REPLAY_BACKOFF_BASE_MS = 5_000;
/** Ceiling for the wait; a throttled attempt jumps straight here. */
export const REPLAY_BACKOFF_MAX_MS = 5 * 60_000;
/** Each further failure waits this much longer. */
const REPLAY_BACKOFF_FACTOR = 2;

/**
 * How long to wait before retrying an entry that failed `attempts` times:
 * exponential from {@link REPLAY_BACKOFF_BASE_MS}, capped at
 * {@link REPLAY_BACKOFF_MAX_MS}. Nonsense input (negative, NaN) reads as zero
 * attempts, the same tolerance `backoffDelay` has.
 */
export function replayBackoffMs(
  attempts: number,
  baseMs: number = REPLAY_BACKOFF_BASE_MS,
  maxMs: number = REPLAY_BACKOFF_MAX_MS
): number {
  const base =
    Number.isFinite(baseMs) && baseMs > 0 ? baseMs : REPLAY_BACKOFF_BASE_MS;
  const ceiling =
    Number.isFinite(maxMs) && maxMs >= base ? maxMs : REPLAY_BACKOFF_MAX_MS;
  const steps = Number.isFinite(attempts) ? Math.max(0, Math.floor(attempts)) : 0;
  const wait = base * REPLAY_BACKOFF_FACTOR ** Math.min(steps, 16);
  return Math.min(Math.round(wait), ceiling);
}

// ---------------------------------------------------------------------------
// What one attempt means for the next one
// ---------------------------------------------------------------------------

/** The result of one replay attempt. */
export type ReplayOutcome =
  | { type: "sent" }
  | { type: "failed"; kind: ReplayErrorKind };

/** What the flush loop does after one attempt. */
export interface ReplayFollowUp {
  /** Wait before the next automatic attempt; `null` = do not retry on its own. */
  retryDelayMs: number | null;
  /** End the current round: the next entry would fail the same way. */
  stop: boolean;
  /** The session must be renewed before anything can be sent. */
  needsAuth: boolean;
  /** The entry stays failed until the cashier acts on it. */
  blocked: boolean;
}

/**
 * Translate one attempt into the next step, from `REPLAY_POLICIES`:
 * - sent: keep going with the next entry;
 * - transient: wait a growing backoff, then retry;
 * - throttled: wait the ceiling (the server just said the rate is too high);
 * - auth: stop until the session is renewed;
 * - price/item/manual: stop retrying this entry - a human resolves it.
 */
export function replayFollowUp(
  outcome: ReplayOutcome,
  attempts = 0
): ReplayFollowUp {
  if (outcome.type === "sent") {
    return {
      retryDelayMs: null,
      stop: false,
      needsAuth: false,
      blocked: false,
    };
  }

  const policy = REPLAY_POLICIES[outcome.kind];
  switch (outcome.kind) {
    case "transient":
      return {
        retryDelayMs: replayBackoffMs(attempts),
        stop: true,
        needsAuth: false,
        blocked: false,
      };
    case "throttled":
      return {
        retryDelayMs: REPLAY_BACKOFF_MAX_MS,
        stop: true,
        needsAuth: false,
        blocked: false,
      };
    case "auth":
      return {
        retryDelayMs: null,
        stop: true,
        needsAuth: true,
        blocked: false,
      };
    default:
      return {
        retryDelayMs: null,
        stop: false,
        needsAuth: false,
        blocked: policy.action !== "retry",
      };
  }
}

// ---------------------------------------------------------------------------
// Which entry goes next
// ---------------------------------------------------------------------------

/** Everything the planner knows about the world at one moment. */
export interface ReplayContext {
  online: boolean;
  /** Epoch ms; passed in so the spec never reads a clock. */
  now: number;
  /** This tab holds the replay lease (see `replay-lock.ts`). */
  locked?: boolean;
  /** A sign-in is needed before anything is sent. */
  needsAuth?: boolean;
  /** No entry may be sent before this epoch ms (a backoff in flight). */
  retryAt?: number;
}

/** The next move of the flush loop. */
export type ReplayDecision =
  | { type: "send"; entry: OrderQueueEntry }
  | {
      type: "wait";
      reason: "offline" | "auth" | "locked" | "backoff";
      delayMs: number;
    }
  | { type: "idle" };

/**
 * Can this entry be sent on its own, right now?
 *
 * Only manual orders: the dashboard has no slug to replay a public order
 * through `POST /order/public/:slug`, so those wait for the storefront.
 * `queued` is fresh work. A `failed` entry retries itself only when time is
 * the fix (`transient`, `throttled`) or a new session is (`auth`); a price
 * change, an unavailable item or a rejected payload would fail identically
 * until a human changes something.
 */
export function isReplayableNow(entry: OrderQueueEntry): boolean {
  if (entry.kind !== "manual") return false;
  if (entry.status === "synced") return false;
  if (entry.status === "queued") return true;
  return (
    entry.conflict === "transient" ||
    entry.conflict === "throttled" ||
    entry.conflict === "auth"
  );
}

/**
 * The next move: the oldest replayable entry, or the reason to wait.
 * Precedence mirrors `classifyReplayError` - a dead connection outranks
 * everything, then a dead session, then another tab's lease, then a backoff.
 */
export function planReplay(
  entries: readonly OrderQueueEntry[],
  context: ReplayContext
): ReplayDecision {
  if (!context.online) {
    return { type: "wait", reason: "offline", delayMs: 0 };
  }
  if (context.needsAuth) {
    return { type: "wait", reason: "auth", delayMs: 0 };
  }
  if (context.locked === false) {
    return { type: "wait", reason: "locked", delayMs: 0 };
  }

  const retryAt = Number.isFinite(context.retryAt) ? (context.retryAt as number) : 0;
  if (context.now < retryAt) {
    return { type: "wait", reason: "backoff", delayMs: retryAt - context.now };
  }

  const entry = entries.find(isReplayableNow);
  return entry ? { type: "send", entry } : { type: "idle" };
}

/**
 * The same entry, cleared back to `queued`: same key, same body, no failure
 * fields. A manual retry must not mint a new key - the server would then
 * create a second order instead of answering the first attempt.
 */
export function requeueEntry(entry: OrderQueueEntry): OrderQueueEntry {
  const base = {
    idempotencyKey: entry.idempotencyKey,
    createdAt: entry.createdAt,
    attempts: 0,
    status: "queued" as const,
  };
  return entry.kind === "manual"
    ? { ...base, kind: "manual", body: entry.body }
    : { ...base, kind: "public", body: entry.body };
}

// ---------------------------------------------------------------------------
// Reading a rejection
// ---------------------------------------------------------------------------

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : null;
}

/**
 * The `{ status, code, message }` `classifyReplayError` needs, from whatever a
 * thunk rejected with: the envelope itself (`handleError` rejects with
 * `error.response.data`), a raw axios error, or the plain string a network
 * failure produces. Anything unreadable reads as `{}` - "no answer", which the
 * classifier treats as transient.
 */
export function replayErrorInput(err: unknown): ReplayErrorInput {
  if (typeof err === "string") {
    const message = err.trim();
    return message ? { message } : {};
  }

  const obj = asRecord(err);
  if (!obj) return {};

  const response = asRecord(obj.response);
  const envelope = asRecord(response?.data) ?? obj;

  const rawStatus =
    typeof obj.statusCode === "number"
      ? obj.statusCode
      : typeof response?.status === "number"
        ? response.status
        : envelope.statusCode;
  const status = typeof rawStatus === "number" ? rawStatus : undefined;

  const message =
    typeof envelope.message === "string" && envelope.message.trim()
      ? envelope.message
      : typeof obj.message === "string" && obj.message.trim()
        ? obj.message
        : undefined;

  const errors = Array.isArray(envelope.errors) ? envelope.errors : [];
  const first = asRecord(errors[0]);
  const code =
    first && typeof first.code === "string" && first.code.trim()
      ? first.code
      : typeof obj.code === "string" && obj.code.trim()
        ? obj.code
        : undefined;

  return {
    ...(status !== undefined ? { status } : {}),
    ...(code ? { code } : {}),
    ...(message ? { message } : {}),
  };
}

/**
 * Should a failed first submit be parked in the queue instead of dropped?
 * Only when time can fix it: no answer, a timeout or a 5xx (transient), or a
 * 429 (throttled). A 4xx is the server's answer to this payload and would
 * replay identically; an auth failure is the session's to resolve, and the
 * queue is shared by the whole terminal, not by the cashier who owns the cart.
 */
export function shouldEnqueueOnCreateFailure(kind: ReplayErrorKind): boolean {
  return kind === "transient" || kind === "throttled";
}

// ---------------------------------------------------------------------------
// Price conflict
// ---------------------------------------------------------------------------

/** The two prices a price-conflict message may name. */
export interface PriceChange {
  /** The stale price the cashier saw, when the message names one. */
  from?: number;
  /** The server's current price, when the message names one. */
  to?: number;
}

/**
 * Best-effort read of the old/new prices out of a server message. The wire has
 * no structured price field today, so the numbers in the Persian sentence are
 * all there is: Latin/Persian/Arabic digits are normalised and grouped with any
 * of the separators they may carry. One number reads as the new price, two or
 * more as first=old, last=new; no number reads as `null` (the UI then shows the
 * message alone). Never throws.
 */
export function parsePriceChange(
  message?: string | null
): PriceChange | null {
  if (!message) return null;

  const tokens =
    mapLatinDigits(message).match(/\d+(?:[.,٬،\s]\d+)*/g) ?? [];
  const values: number[] = [];
  for (const token of tokens) {
    const digits = token.replace(/[^\d]/g, "");
    if (!digits) continue;
    const value = Number(digits);
    if (!Number.isFinite(value) || value <= 0) continue;
    if (values[values.length - 1] === value) continue;
    values.push(value);
  }

  if (values.length === 0) return null;
  if (values.length === 1) return { to: values[0] };
  return { from: values[0], to: values[values.length - 1] };
}

// ---------------------------------------------------------------------------
// The view the banner renders
// ---------------------------------------------------------------------------

export type ReplayEntryState =
  | "queued"
  | "sending"
  | "synced"
  | "failed"
  | "blocked";

/** One entry as the cashier sees it. */
export interface ReplayEntryView {
  key: string;
  kind: OrderQueueEntry["kind"];
  state: ReplayEntryState;
  /** Persian status word: در صف / در حال ارسال / همگام / خطا / نیاز به بررسی. */
  label: string;
  /** What the last failure means and what resolves it (Persian). */
  hint?: string;
  /** The server's own text for the last failure. */
  lastError?: string;
  conflict?: ReplayErrorKind;
  attempts: number;
  itemCount: number;
  customerName?: string;
  createdAt: string;
  /** The cashier may send it again now. */
  canRetry: boolean;
  /** The cashier may drop it from the queue. */
  canDiscard: boolean;
  /** Show the resolution step before a resubmit (price/item/rejected). */
  needsResolution: boolean;
  /** Old/new price read from the failure message, when it names any. */
  priceChange?: PriceChange;
}

/** In-session context the stored entry cannot know. */
export interface ReplayViewContext {
  /** Key currently on the wire. */
  sendingKey?: string | null;
  /**
   * Keys that synced in this session. Synced history from earlier sessions is
   * kept for dedupe but stays hidden - the banner is not a log.
   */
  settledKeys?: readonly string[];
}

/** Persian status word per state. */
export const REPLAY_ENTRY_STATE_LABEL: Record<ReplayEntryState, string> = {
  queued: "در صف",
  sending: "در حال ارسال",
  synced: "همگام",
  failed: "خطا",
  blocked: "نیاز به بررسی",
};

/**
 * Why a public order is listed but not sent: the dashboard has no slug to
 * replay it through `POST /order/public/:slug`.
 */
export const PUBLIC_ENTRY_HINT =
  "سفارش مشتری از این پنل ارسال نمی‌شود؛ از صفحهٔ منوی مشتری پیگیری کنید.";

/** Persian sentence per failure bucket: what it means and what resolves it. */
export const REPLAY_KIND_HINTS: Record<ReplayErrorKind, string> = {
  transient: "اتصال برقرار نشد؛ به‌صورت خودکار دوباره تلاش می‌شود.",
  throttled:
    "سرور درخواست‌ها را محدود کرده است؛ با تأخیر بیشتری دوباره تلاش می‌شود.",
  auth: "نشست شما منقضی شده است؛ دوباره وارد شوید و سپس تلاش کنید.",
  "item-unavailable":
    "یکی از آیتم‌های این سفارش دیگر قابل سفارش نیست؛ سفارش را اصلاح کنید یا حذف کنید.",
  "price-conflict":
    "قیمت آیتم‌ها تغییر کرده است؛ قیمت سرور ملاک است. ارسال با قیمت روز یا حذف را انتخاب کنید.",
  rejected: "سرور این سفارش را نپذیرفت؛ متن خطا را بررسی کنید.",
};

/** The hint for a failure bucket, or `undefined` when nothing failed. */
export function replayKindHint(
  kind?: ReplayErrorKind
): string | undefined {
  return kind ? REPLAY_KIND_HINTS[kind] : undefined;
}

/**
 * How many units the order holds: the quantities summed, not the number of
 * lines. The banner prints it as «N آیتم» beside the order, and a cashier
 * counts what will be served - a line of 2 is two items. Invalid lines
 * (only possible for an in-memory entry) count as zero.
 */
export function orderItemCount(entry: OrderQueueEntry): number {
  return entry.body.items.reduce(
    (sum, line) =>
      sum + (Number.isFinite(line.qty) && line.qty > 0 ? line.qty : 0),
    0
  );
}

/**
 * One entry as a view. `sendingKey` outranks the stored status (the write has
 * not landed yet), a public order is `blocked` because this panel cannot
 * replay it, and a failed entry is `blocked` when only a human can resolve it.
 */
export function replayEntryView(
  entry: OrderQueueEntry,
  context: ReplayViewContext = {}
): ReplayEntryView {
  const sending = context.sendingKey === entry.idempotencyKey;

  let state: ReplayEntryState;
  if (sending) state = "sending";
  else if (entry.status === "synced") state = "synced";
  else if (entry.kind !== "manual") state = "blocked";
  else if (entry.status === "queued") state = "queued";
  else {
    state =
      entry.conflict === "price-conflict" ||
      entry.conflict === "item-unavailable" ||
      entry.conflict === "rejected" ||
      entry.conflict === undefined
        ? "blocked"
        : "failed";
  }

  const needsResolution = state === "blocked" && entry.kind === "manual";
  const hint =
    entry.kind === "manual"
      ? replayKindHint(entry.conflict)
      : PUBLIC_ENTRY_HINT;

  return {
    key: entry.idempotencyKey,
    kind: entry.kind,
    state,
    label: REPLAY_ENTRY_STATE_LABEL[state],
    ...(hint ? { hint } : {}),
    ...(entry.lastError ? { lastError: entry.lastError } : {}),
    ...(entry.conflict ? { conflict: entry.conflict } : {}),
    attempts: entry.attempts,
    itemCount: orderItemCount(entry),
    ...(entry.body.customerName?.trim()
      ? { customerName: entry.body.customerName.trim() }
      : {}),
    createdAt: entry.createdAt,
    canRetry: entry.kind === "manual" && (state === "failed" || state === "blocked"),
    canDiscard: state !== "sending",
    needsResolution,
    ...(entry.conflict === "price-conflict"
      ? { priceChange: parsePriceChange(entry.lastError) ?? undefined }
      : {}),
  };
}

/**
 * The banner's list: every pending entry plus the ones that synced in this
 * session, in replay order. Old synced history is filtered out.
 */
export function replayEntryViews(
  entries: readonly OrderQueueEntry[],
  context: ReplayViewContext = {}
): ReplayEntryView[] {
  const settled = new Set(context.settledKeys ?? []);
  return entries
    .filter(
      (entry) =>
        entry.status !== "synced" || settled.has(entry.idempotencyKey)
    )
    .map((entry) => replayEntryView(entry, context));
}
