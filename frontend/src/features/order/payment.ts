import { normalizeDigits } from "@/libs/price";

/**
 * Pure tender / payment helpers for the POS and the public checkout (#312).
 *
 * PURE BY DESIGN: no React, no Redux, no axios, no `window`. The components
 * render what these decide, and every rule the server enforces structurally is
 * mirrored here first so a 400 is never the first feedback:
 *
 *  - `allocateTenders` splits one remaining balance across several rows
 *    (part cash, part card, …) and refuses what `POST /order/tender` refuses:
 *    a non-positive row, an unknown method, the `online` method (it only
 *    exists through initiate/verify) and a sum above the remaining balance.
 *  - `estimateOrderCharges` mirrors the server's service-charge / tax / tip
 *    formula (basis points, rounded half up, tax on the net amount only) for
 *    the pre-create preview. It is a preview: the created order's own numbers
 *    are the truth and always replace it.
 *  - `receiptLines` turns whatever subset of an order payload is present into
 *    an ordered, labelled receipt (dashboard labels live here; public pages
 *    map the keys to their own translated dictionary).
 *  - `classifyTenderError` / `classifyVerifyError` map a rejected thunk onto
 *    one decision, the way `offline-queue.ts` classifies replay failures:
 *    status first (session, throttle, no answer), then the known error codes,
 *    then the Persian wording the envelope actually delivers today.
 *  - `stableSubmitKey` is the one-key-per-logical-submit rule: retrying the
 *    same fingerprint replays, editing the amount mints a new key.
 */

// ---------------------------------------------------------------------------
// Money
// ---------------------------------------------------------------------------

/** Highest tip the backend accepts (`order.tip_invalid` above it). */
export const MAX_TIP = 1_000_000_000;

/** 10000 basis points = 100%; the unit of `serviceChargeRate` / `taxRate`. */
export const RATE_BASIS_POINTS = 10_000;

/**
 * A non-negative integer rial amount. `NaN`, `Infinity`, negatives and
 * fractions are coerced: receipts never print a broken number.
 */
export function money(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

/**
 * What a free-text money control holds, as a number: Latin, Persian and
 * Arabic-Indic digits with optional separators are all read the same way.
 * `null` when nothing numeric remains, so "" and "abc" are one answer.
 */
export function parseMoneyInput(
  value: string | number | null | undefined
): number | null {
  if (value === null || value === undefined) return null;
  const text = normalizeDigits(String(value)).trim();
  if (text === "") return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}

/** Default of a "pay this much" control: the whole remaining balance. */
export function defaultTenderAmount(remaining: number): string {
  const left = money(remaining);
  return left > 0 ? String(left) : "";
}

/**
 * Is this tip control acceptable? Blank is an absent tip (the server defaults
 * it to 0), otherwise it must be a whole rial amount in `0..MAX_TIP`.
 */
export function isValidTipInput(
  value: string | number | null | undefined
): boolean {
  if (value === null || value === undefined || String(value).trim() === "") {
    return true;
  }
  const n = parseMoneyInput(value);
  return n !== null && Number.isInteger(n) && n >= 0 && n <= MAX_TIP;
}

/**
 * The tip to send, or the reason it cannot be sent yet. A blank or zero tip is
 * omitted (the server treats absent and 0 identically), a bad one carries a
 * Persian message the dashboard can show verbatim.
 */
export function parseTip(
  value: string | number | null | undefined
): { tip?: number; error?: string } {
  if (value === null || value === undefined || String(value).trim() === "") {
    return {};
  }
  const n = parseMoneyInput(value);
  if (n === null || !Number.isInteger(n) || n < 0 || n > MAX_TIP) {
    return {
      error: "مبلغ انعام باید عدد صحیح بین ۰ تا ۱٬۰۰۰٬۰۰۰٬۰۰۰ ریال باشد.",
    };
  }
  return n > 0 ? { tip: n } : {};
}

// ---------------------------------------------------------------------------
// Tender allocation (split payment)
// ---------------------------------------------------------------------------

export const TENDER_METHODS = ["cash", "card", "credit", "online"] as const;

export type TenderMethod = (typeof TENDER_METHODS)[number];

/** What the manual tender form may submit; `online` goes through the gateway. */
export const MANUAL_TENDER_METHODS = ["cash", "card", "credit"] as const;

export type ManualTenderMethod = (typeof MANUAL_TENDER_METHODS)[number];

export const TENDER_METHOD_FA: Record<TenderMethod, string> = {
  cash: "نقدی",
  card: "کارت",
  credit: "اعتباری",
  online: "آنلاین",
};

export function isTenderMethod(value: unknown): value is TenderMethod {
  return (
    typeof value === "string" &&
    (TENDER_METHODS as readonly string[]).includes(value)
  );
}

/**
 * The split draft after one of its rows was tendered: that row leaves the
 * form, the rest keep their order.
 *
 * A split batch can fail halfway. The succeeded rows already moved the
 * order's remaining balance, so leaving them in the draft makes the retry
 * re-allocate them against the shrunken balance and refuse with a false
 * over-tender - the cashier would have to delete paid rows by hand.
 */
export function withoutTenderRow<T extends { id: number | string }>(
  rows: readonly T[],
  succeededId: number | string
): T[] {
  const done = String(succeededId);
  return rows.filter((row) => String(row.id) !== done);
}

/** One row of the split form as the UI holds it. */
export interface TenderDraftRow {
  /** Stable row id, owned by the page (never sent). */
  id: number | string;
  method: string;
  amount: string | number;
}

/** One validated row, ready to become a `POST /order/tender` body. */
export interface AllocatedTenderRow {
  id: number | string;
  method: TenderMethod;
  amount: number;
}

export interface TenderAllocation {
  /** Every non-blank row is valid and the sum fits the remaining balance. */
  ok: boolean;
  /** Persian, display-ready. Only on `ok: false`. */
  error?: string;
  rows: AllocatedTenderRow[];
  /** Sum of `rows`. */
  allocated: number;
  /** Remaining balance after `rows` (= 0 when the rows overpay). */
  remaining: number;
  /** How much the rows exceed the balance by; 0 when they fit. */
  overpaid: number;
}

function allocation(
  rows: AllocatedTenderRow[],
  left: number,
  error?: string
): TenderAllocation {
  const allocated = rows.reduce((sum, row) => sum + row.amount, 0);
  const overpaid = Math.max(0, allocated - left);
  return {
    ok: error === undefined,
    ...(error ? { error } : {}),
    rows,
    allocated,
    remaining: Math.max(0, left - allocated),
    overpaid,
  };
}

/**
 * Validate the split rows against the balance still payable.
 *
 * Blank rows (an untouched extra row) are ignored, not errors. Partial payment
 * is allowed on purpose: paying 100 of 250 is how a split starts. Every
 * problem returns the same shape as a success, with `ok: false` and an
 * `error` the caller can render verbatim; `rows` still holds what parsed so
 * far so the UI can keep the user's input.
 */
export function allocateTenders(
  rows: readonly TenderDraftRow[],
  remaining: number
): TenderAllocation {
  const left = money(remaining);
  const parsed: AllocatedTenderRow[] = [];

  for (const row of rows ?? []) {
    const raw = row?.amount;
    if (raw === null || raw === undefined || String(raw).trim() === "") continue;
    const amount = parseMoneyInput(raw);
    if (amount === null || !Number.isInteger(amount) || amount <= 0) {
      return allocation(parsed, left, "مبلغ هر پرداخت باید عدد صحیح مثبت باشد.");
    }
    const method = row.method;
    if (!isTenderMethod(method)) {
      return allocation(parsed, left, "روش پرداخت نامعتبر است.");
    }
    if (method === "online") {
      return allocation(
        parsed,
        left,
        "پرداخت آنلاین از این فرم ثبت نمی‌شود؛ از دکمهٔ پرداخت آنلاین استفاده کنید."
      );
    }
    parsed.push({ id: row.id, method, amount });
  }

  if (parsed.length === 0) {
    return allocation(parsed, left, "مبلغ پرداخت را وارد کنید.");
  }
  if (left === 0) {
    return allocation(parsed, left, "این سفارش کاملاً پرداخت شده است.");
  }
  if (parsed.reduce((sum, row) => sum + row.amount, 0) > left) {
    return allocation(parsed, left, "جمع پرداخت‌ها از مانده بیشتر است.");
  }
  return allocation(parsed, left);
}

// ---------------------------------------------------------------------------
// Service charge / tax / tip preview and receipt
// ---------------------------------------------------------------------------

export interface EstimatedCharges {
  /** The amount the two rates are computed on (`subtotal - discount`). */
  net: number;
  serviceCharge: number;
  tax: number;
  tip: number;
  total: number;
}

function clampRate(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0;
  return Math.min(Math.max(Math.round(value), 0), RATE_BASIS_POINTS);
}

/**
 * The pre-create preview of the server's formula (contract §tip):
 * `serviceCharge = round(net * rate / 10000)`, `tax = round(net * taxRate /
 * 10000)` on the same `net` (never compounded), `total = net + both + tip`.
 *
 * Display only: when the order comes back its own `serviceCharge` / `tax` /
 * `tip` replace this estimate.
 */
export function estimateOrderCharges(input: {
  net: number;
  serviceChargeRate?: number;
  taxRate?: number;
  tip?: number;
}): EstimatedCharges {
  const net = money(input.net);
  const serviceCharge = Math.round(
    (net * clampRate(input.serviceChargeRate)) / RATE_BASIS_POINTS
  );
  const tax = Math.round(
    (net * clampRate(input.taxRate)) / RATE_BASIS_POINTS
  );
  const tip = Math.min(money(input.tip), MAX_TIP);
  return {
    net,
    serviceCharge,
    tax,
    tip,
    total: net + serviceCharge + tax + tip,
  };
}

export type ReceiptLineKey =
  | "subtotal"
  | "discount"
  | "serviceCharge"
  | "tax"
  | "tip"
  | "total"
  | "paidAmount"
  | "remaining";

export type ReceiptLineTone =
  | "neutral"
  | "discount"
  | "charge"
  | "total"
  | "paid"
  | "remaining";

export interface ReceiptLine {
  key: ReceiptLineKey;
  /** Always positive; the label carries the meaning (تخفیف is subtracted). */
  amount: number;
  tone: ReceiptLineTone;
}

/** The subset of an order payload a receipt can show. All optional. */
export interface ReceiptInput {
  subtotal?: number;
  discount?: number;
  serviceCharge?: number;
  tax?: number;
  tip?: number;
  total?: number;
  paidAmount?: number;
  remaining?: number;
  isPaid?: boolean;
}

/**
 * Ordered receipt rows from whatever the payload carries, so the POS, the
 * checkout confirmation and the order detail render the same breakdown:
 * subtotal → discount → service charge → tax → tip → total → paid → remaining.
 *
 * Zero-valued extras are dropped (an old order with no service charge should
 * not grow a «0» line), `subtotal`/`total` appear whenever the field exists,
 * and paid/remaining only when they say something (paid > 0, remaining > 0).
 */
export function receiptLines(input: ReceiptInput): ReceiptLine[] {
  const lines: ReceiptLine[] = [];
  const push = (
    key: ReceiptLineKey,
    value: number | undefined,
    tone: ReceiptLineTone
  ) => {
    if (value === undefined) return;
    const amount = money(value);
    if (amount > 0 || key === "subtotal" || key === "total") {
      lines.push({ key, amount, tone });
    }
  };

  push("subtotal", input.subtotal, "neutral");
  push("discount", input.discount, "discount");
  push("serviceCharge", input.serviceCharge, "charge");
  push("tax", input.tax, "charge");
  push("tip", input.tip, "charge");
  push("total", input.total, "total");
  push("paidAmount", input.paidAmount, "paid");
  // A paid order never shows a balance, even if a stale payload still carries
  // one: `isPaid` is the server's decision, `remaining` its snapshot.
  push("remaining", input.isPaid ? 0 : input.remaining, "remaining");
  return lines;
}

/** Persian labels for the dashboard surfaces (the public pages translate). */
export const RECEIPT_LABELS_FA: Record<ReceiptLineKey, string> = {
  subtotal: "جمع اقلام",
  discount: "تخفیف",
  serviceCharge: "حق سرویس",
  tax: "مالیات",
  tip: "انعام",
  total: "مبلغ کل",
  paidAmount: "پرداخت‌شده",
  remaining: "مانده",
};

/**
 * Dashboard text classes per receipt tone. The public pages do not use this
 * map: they colour with their menu-theme tokens instead.
 */
export const RECEIPT_TONE_CLASS: Record<ReceiptLineTone, string> = {
  neutral: "text-stone-600 dark:text-stone-300",
  discount: "text-green-600 dark:text-green-400",
  charge: "text-stone-600 dark:text-stone-300",
  total: "font-bold text-stone-900 dark:text-stone-100",
  paid: "text-green-600 dark:text-green-400",
  remaining: "font-semibold text-amber-700 dark:text-amber-300",
};

// ---------------------------------------------------------------------------
// Error classification
// ---------------------------------------------------------------------------

/** What a rejected order/payment request can tell the classifier. */
export interface OrderErrorInput {
  /** HTTP status; absent when the request never reached the server. */
  status?: number;
  /** Server error code from `errors[].code`, e.g. `order.tender_already_paid`. */
  code?: string;
  /** Server message, used only for wording the envelope delivers today. */
  message?: string;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : null;
}

/**
 * Pull `{status, code, message}` out of anything a `.unwrap()` rejection can
 * be: the bare envelope (thunks reject with `error.response.data`), an axios
 * error around it, a plain string, or a `SerializedError`.
 */
export function orderErrorInput(error: unknown): OrderErrorInput {
  if (typeof error === "string") return { message: error };
  const record = asRecord(error);
  if (!record) return {};

  const response = asRecord(record.response);
  const envelope = asRecord(response?.data) ?? record;
  if (!envelope) return {};

  const statusRaw =
    envelope.statusCode ?? response?.status ?? record.statusCode ?? record.status;
  const status =
    typeof statusRaw === "number" && Number.isFinite(statusRaw)
      ? statusRaw
      : undefined;

  const messageRaw = envelope.message ?? record.message;
  const message = typeof messageRaw === "string" ? messageRaw : undefined;

  let code: string | undefined;
  const errors = envelope.errors;
  if (Array.isArray(errors)) {
    for (const entry of errors) {
      const e = asRecord(entry);
      if (e && typeof e.code === "string" && e.code.trim()) {
        code = e.code.trim();
        break;
      }
    }
  }
  if (!code && typeof envelope.code === "string") code = envelope.code;

  return { status, code, message };
}

type SharedErrorKind = "throttled" | "auth";

/** Rules that outrank any code or wording: a dead session or a throttled server. */
function classifyByStatus(status: number | undefined): SharedErrorKind | null {
  if (status === 429) return "throttled";
  if (status === 401 || status === 403) return "auth";
  return null;
}

function matchesMarkers<T extends string>(
  text: string,
  table: ReadonlyArray<readonly [T, readonly string[]]>
): T | null {
  for (const [kind, markers] of table) {
    if (markers.some((marker) => text.includes(marker.toLowerCase()))) {
      return kind;
    }
  }
  return null;
}

export type TenderErrorKind =
  | "amount-invalid"
  | "already-paid"
  | "cancelled"
  | "credit-unavailable"
  | "idempotency-conflict"
  | "not-found"
  | "online-requires-verification"
  | "throttled"
  | "auth"
  | "transient"
  | "rejected";

const TENDER_CODE_KINDS: Record<string, TenderErrorKind> = {
  "order.tender_amount_invalid": "amount-invalid",
  "order.tender_already_paid": "already-paid",
  "order.tender_order_cancelled": "cancelled",
  "order.tender_credit_unavailable": "credit-unavailable",
  "order.tender_idempotency_conflict": "idempotency-conflict",
  "order.order_not_found": "not-found",
  "order.tender_online_requires_verification": "online-requires-verification",
};

/**
 * Wording markers, most specific first, taken from the backend's own catalog
 * (`backend/src/i18n/fa/order.json`). The envelope delivers domain errors as
 * translated Persian text, so this is what the client actually sees when no
 * `code` reaches it; an unmatched error falls back to `rejected`, where a
 * human decides.
 */
const TENDER_MARKERS: ReadonlyArray<readonly [TenderErrorKind, string[]]> = [
  // tender_already_paid - the catalog says «به‌طور کامل پرداخت», not «کاملاً».
  ["already-paid", ["کامل پرداخت", "کاملاً پرداخت"]],
  ["cancelled", ["لغو"]],
  // tender_idempotency_conflict - «این کلید پرداخت قبلاً …»
  ["idempotency-conflict", ["کلید پرداخت", "قبلاً ثبت", "idempotency"]],
  ["credit-unavailable", ["اعتباری", "نسیه"]],
  ["online-requires-verification", ["آنلاین"]],
  ["amount-invalid", ["مانده", "مبلغ پرداخت", "بیشتر از"]],
];

export function classifyTenderError(
  input: OrderErrorInput = {}
): TenderErrorKind {
  const status = input.status;
  const early = classifyByStatus(status);
  if (early) return early;

  const code = (input.code ?? "").trim();
  const byCode = TENDER_CODE_KINDS[code];
  if (byCode) return byCode;

  if (status === 404) return "not-found";

  /*
    Wording before the generic status buckets: the catalog text names the
    cause precisely, while a 5xx only says "something broke". A response with
    no wording at all still lands on transient for an absent/5xx status.
  */
  const text = `${code} ${input.message ?? ""}`.toLowerCase();
  const byMarker = matchesMarkers(text, TENDER_MARKERS);
  if (byMarker) return byMarker;

  if (status === undefined || status === 408 || status >= 500) {
    return "transient";
  }
  return "rejected";
}

export const TENDER_ERROR_MESSAGES: Record<TenderErrorKind, string> = {
  "amount-invalid": "مبلغ پرداخت معتبر نیست یا از ماندهٔ سفارش بیشتر است.",
  "already-paid": "این سفارش کاملاً پرداخت شده است.",
  cancelled: "این سفارش لغو شده و پرداخت روی آن ثبت نمی‌شود.",
  "credit-unavailable": "پرداخت اعتباری برای این سفارش ممکن نیست.",
  "idempotency-conflict": "این پرداخت قبلاً با مبلغ دیگری ثبت شده است.",
  "not-found": "سفارش پیدا نشد.",
  "online-requires-verification":
    "پرداخت آنلاین فقط از طریق درگاه ثبت می‌شود.",
  throttled: "درخواست‌ها زیاد است؛ کمی بعد دوباره تلاش کنید.",
  auth: "نشست شما منقضی شده است؛ دوباره وارد شوید.",
  transient: "اتصال برقرار نشد؛ دوباره تلاش کنید.",
  rejected: "ثبت پرداخت انجام نشد.",
};

export type VerifyErrorKind =
  | "not-found"
  | "not-pending"
  | "amount-changed"
  | "payment-pending"
  | "cancelled"
  | "gateway-failed"
  | "gateway-not-configured"
  | "throttled"
  | "auth"
  | "transient"
  | "rejected";

const VERIFY_CODE_KINDS: Record<string, VerifyErrorKind> = {
  "order.payment_not_found": "not-found",
  "order.payment_not_pending": "not-pending",
  "order.payment_amount_changed": "amount-changed",
  "order.payment_pending": "payment-pending",
  "order.tender_order_cancelled": "cancelled",
  "order.payment_verify_failed": "gateway-failed",
  "order.payment_gateway_not_configured": "gateway-not-configured",
};

/**
 * Verify-side wording, from the same catalog:
 * - `payment_gateway_not_configured` first, so «درگاه … پیکربندی نشده» is not
 *   swallowed by the generic gateway marker;
 * - `payment_not_pending` («قابل تأیید نیست») is a conflict, not a retry;
 * - `payment_verify_failed` («امکان تأیید پرداخت …») is the retryable outage;
 * - `payment_amount_changed` names the amount, `payment_pending` says a request
 *   is in flight, and a cancelled order says لغو.
 */
const VERIFY_MARKERS: ReadonlyArray<readonly [VerifyErrorKind, string[]]> = [
  ["gateway-not-configured", ["پیکربندی نشده", "not configured"]],
  ["not-pending", ["قابل تأیید نیست"]],
  [
    "gateway-failed",
    ["امکان تأیید پرداخت", "verify failed", "درگاه", "gateway"],
  ],
  ["payment-pending", ["در جریان"]],
  ["amount-changed", ["مبلغ"]],
  ["cancelled", ["لغو"]],
  ["not-found", ["یافت نشد"]],
];

export function classifyVerifyError(
  input: OrderErrorInput = {}
): VerifyErrorKind {
  const status = input.status;
  const early = classifyByStatus(status);
  if (early) return early;

  const code = (input.code ?? "").trim();
  const byCode = VERIFY_CODE_KINDS[code];
  if (byCode) return byCode;

  if (status === 404) return "not-found";

  const text = `${code} ${input.message ?? ""}`.toLowerCase();
  const byMarker = matchesMarkers(text, VERIFY_MARKERS);
  if (byMarker) return byMarker;

  if (status === undefined || status === 408 || status >= 500) {
    return "transient";
  }
  return "rejected";
}

/**
 * May the visitor retry the same verification?
 *
 * Retryable: a gateway outage, a network failure, throttling, a competing
 * payment (it may settle) and an unknown rejection. Not retryable: a payment
 * that can no longer be verified, a changed amount, a cancelled order or a
 * missing gateway config - those need a new payment (or an operator), and a
 * retry button would only mislead.
 */
export function isRetryableVerifyError(kind: VerifyErrorKind): boolean {
  switch (kind) {
    case "not-found":
    case "not-pending":
    case "amount-changed":
    case "cancelled":
    case "gateway-not-configured":
      return false;
    default:
      return true;
  }
}

export const VERIFY_ERROR_MESSAGES: Record<VerifyErrorKind, string> = {
  "not-found": "اطلاعات این پرداخت پیدا نشد.",
  "not-pending": "این پرداخت دیگر در انتظار تأیید نیست.",
  "amount-changed": "مبلغ سفارش تغییر کرده است؛ پرداخت را دوباره شروع کنید.",
  "payment-pending": "یک پرداخت دیگر برای این سفارش در جریان است.",
  cancelled: "این سفارش لغو شده است.",
  "gateway-failed":
    "تأیید پرداخت از سمت درگاه انجام نشد؛ کمی بعد دوباره تلاش کنید.",
  "gateway-not-configured":
    "پرداخت آنلاین روی این سرور فعال نیست.",
  throttled: "درخواست‌ها زیاد است؛ کمی بعد دوباره تلاش کنید.",
  auth: "نشست شما منقضی شده است؛ دوباره وارد شوید.",
  transient: "اتصال برقرار نشد؛ دوباره تلاش کنید.",
  rejected: "تأیید پرداخت انجام نشد.",
};

// ---------------------------------------------------------------------------
// One key per logical submit
// ---------------------------------------------------------------------------

export interface SubmitKey {
  key: string;
  /** The request body this key belongs to (a stable serialisation). */
  fingerprint: string;
}

/**
 * The idempotency key of one logical submit.
 *
 * Same fingerprint → the same key, so a retry after a lost response is
 * replayed by the server instead of writing a second tender; a changed
 * fingerprint (another amount, another method) → a fresh key, because the
 * server answers a reused key with a different body as a 409 conflict.
 * `mint` is injected (`offline-queue.newIdempotencyKey` in the app) so the
 * decision stays pure and testable.
 */
export function stableSubmitKey(
  previous: SubmitKey | null | undefined,
  fingerprint: string,
  mint: () => string
): SubmitKey {
  if (
    previous &&
    previous.fingerprint === fingerprint &&
    previous.key.trim() !== ""
  ) {
    return previous;
  }
  return { key: mint(), fingerprint };
}
