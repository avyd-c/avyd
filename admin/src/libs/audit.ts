/**
 * Pure helpers for the admin audit-log viewer (#207).
 *
 * The backend `ListAuditLogsDto` is the wire contract: only `action`,
 * `actorId`, `ownerId`, `page` and `limit` are accepted, because the global
 * ValidationPipe is `whitelist + forbidNonWhitelisted`. `buildAuditQuery`
 * therefore emits exactly those keys and nothing else.
 *
 * Action codes are opaque wire values, not message keys: the admin panel maps
 * them to its own labels. An unknown code is shown verbatim, never blank, so a
 * newer backend code stays readable in an older panel.
 */

/** One row of `GET /audit` (`AuditLogResponse` on the backend). */
export interface AuditLog {
  id: string;
  actorId: string;
  ownerId: string | null;
  action: string;
  targetType: string;
  targetId: string;
  details: Record<string, unknown> | null;
  /**
   * Stored on the row but not part of today's `AuditLogResponse`; typed as
   * optional so the detail modal renders them the moment the backend exposes
   * them, without inventing values now.
   */
  source?: string | null;
  requestId?: string | null;
  conversationId?: string | null;
  createdAt: string | null;
}

/** A label in both locales. Persian is what the admin UI renders. */
export interface AuditLabel {
  fa: string;
  en: string;
}

export type AuditLocale = keyof AuditLabel;

/**
 * Mirror of backend `AUDIT_ACTIONS` (read-only copy for the filter dropdown).
 * The backend list is the guard; this one may lag and that is safe: a code
 * missing here still renders verbatim and can never be sent as an unknown key.
 */
export const AUDIT_ACTIONS = [
  "audit.user_updated",
  "audit.user_deleted",
  "audit.plan_updated",
  "audit.discount_created",
  "audit.discount_updated",
  "audit.discount_deleted",
  "audit.subscription_updated",
  "audit.subscription_deleted",
  "order.debt_settled",
  "order.status_changed",
  "order.order_cancelled",
  "inventory.adjust_done",
  "employee.updated",
  "employee.deleted",
  "user.info_updated_successfully",
  "subscription.subscription_activated",
  "assistant.price_update",
  "assistant.menu_item",
  "assistant.recipe_upsert",
  "assistant.menu_create",
  "assistant.category_create",
  "assistant.theme_apply",
  "assistant.inventory_create",
  "assistant.stock_in",
  "assistant.stock_adjust",
] as const;

/** Mirror of backend `AUDIT_TARGETS`. */
export const AUDIT_TARGETS = [
  "user",
  "plan",
  "discount",
  "subscription",
  "menu",
  "category",
  "item",
  "inventory",
  "order",
  "assistant",
  "employee",
] as const;

export const AUDIT_ACTION_LABELS: Record<string, AuditLabel> = {
  "audit.user_updated": { fa: "به‌روزرسانی کاربر", en: "User updated" },
  "audit.user_deleted": { fa: "حذف کاربر", en: "User deleted" },
  "audit.plan_updated": { fa: "به‌روزرسانی پلن", en: "Plan updated" },
  "audit.discount_created": { fa: "ایجاد کد تخفیف", en: "Discount created" },
  "audit.discount_updated": { fa: "به‌روزرسانی کد تخفیف", en: "Discount updated" },
  "audit.discount_deleted": { fa: "حذف کد تخفیف", en: "Discount deleted" },
  "audit.subscription_updated": { fa: "به‌روزرسانی اشتراک", en: "Subscription updated" },
  "audit.subscription_deleted": { fa: "حذف اشتراک", en: "Subscription deleted" },
  "order.debt_settled": { fa: "تسویه بدهی سفارش", en: "Order debt settled" },
  "order.status_changed": { fa: "تغییر وضعیت سفارش", en: "Order status changed" },
  "order.order_cancelled": { fa: "لغو سفارش", en: "Order cancelled" },
  "inventory.adjust_done": { fa: "اصلاح موجودی", en: "Inventory adjusted" },
  "employee.updated": { fa: "به‌روزرسانی کارمند", en: "Employee updated" },
  "employee.deleted": { fa: "حذف کارمند", en: "Employee deleted" },
  "user.info_updated_successfully": { fa: "به‌روزرسانی اطلاعات کاربر", en: "User info updated" },
  "subscription.subscription_activated": { fa: "فعال‌سازی اشتراک", en: "Subscription activated" },
  "assistant.price_update": { fa: "به‌روزرسانی قیمت (دستیار)", en: "Price updated (assistant)" },
  "assistant.menu_item": { fa: "ویرایش آیتم منو (دستیار)", en: "Menu item (assistant)" },
  "assistant.recipe_upsert": { fa: "ثبت دستور پخت (دستیار)", en: "Recipe upserted (assistant)" },
  "assistant.menu_create": { fa: "ایجاد منو (دستیار)", en: "Menu created (assistant)" },
  "assistant.category_create": { fa: "ایجاد دسته (دستیار)", en: "Category created (assistant)" },
  "assistant.theme_apply": { fa: "اعمال تم (دستیار)", en: "Theme applied (assistant)" },
  "assistant.inventory_create": { fa: "ایجاد موجودی (دستیار)", en: "Inventory created (assistant)" },
  "assistant.stock_in": { fa: "ورود موجودی (دستیار)", en: "Stock in (assistant)" },
  "assistant.stock_adjust": { fa: "اصلاح موجودی (دستیار)", en: "Stock adjusted (assistant)" },
};

export const AUDIT_TARGET_LABELS: Record<string, AuditLabel> = {
  user: { fa: "کاربر", en: "User" },
  plan: { fa: "پلن", en: "Plan" },
  discount: { fa: "کد تخفیف", en: "Discount" },
  subscription: { fa: "اشتراک", en: "Subscription" },
  menu: { fa: "منو", en: "Menu" },
  category: { fa: "دسته‌بندی", en: "Category" },
  item: { fa: "آیتم", en: "Item" },
  inventory: { fa: "موجودی", en: "Inventory" },
  order: { fa: "سفارش", en: "Order" },
  assistant: { fa: "دستیار", en: "Assistant" },
  employee: { fa: "کارمند", en: "Employee" },
};

/**
 * Label for an opaque code: the mapped label when known, the code itself when
 * unknown, and «—» when there is nothing to show. Never returns an empty
 * string, so a table cell can never look like missing data.
 */
export function auditLabel(
  labels: Record<string, AuditLabel>,
  code: string | null | undefined,
  locale: AuditLocale = "fa",
): string {
  const trimmed = code?.trim() ?? "";
  if (trimmed === "") return "—";
  return labels[trimmed]?.[locale] ?? trimmed;
}

export function actionLabel(
  code: string | null | undefined,
  locale: AuditLocale = "fa",
): string {
  return auditLabel(AUDIT_ACTION_LABELS, code, locale);
}

export function targetLabel(
  code: string | null | undefined,
  locale: AuditLocale = "fa",
): string {
  return auditLabel(AUDIT_TARGET_LABELS, code, locale);
}

/** The filter fields the page owns before paging is applied. */
export interface AuditQueryInput {
  action?: string;
  actorId?: string;
  ownerId?: string;
  page?: number;
  limit?: number;
}

/** Exactly the query keys `ListAuditLogsDto` declares. */
export const AUDIT_QUERY_KEYS = [
  "action",
  "actorId",
  "ownerId",
  "page",
  "limit",
] as const;

/** The `all` sentinel of the action dropdown is not a wire value. */
export const AUDIT_ACTION_ALL = "all";

/**
 * Build the `GET /audit` query: only declared DTO keys, blanks and the `all`
 * sentinel dropped, ids trimmed, `page`/`limit` clamped to the DTO bounds
 * (`page >= 1`, `1 <= limit <= 100`). Unknown input fields are ignored by
 * construction, so this helper can never produce a 400.
 */
export function buildAuditQuery(
  input: AuditQueryInput,
): Record<string, string | number> {
  const query: Record<string, string | number> = {};

  const action = input.action?.trim() ?? "";
  if (action !== "" && action !== AUDIT_ACTION_ALL) query.action = action;

  const actorId = input.actorId?.trim() ?? "";
  if (actorId !== "") query.actorId = actorId;

  const ownerId = input.ownerId?.trim() ?? "";
  if (ownerId !== "") query.ownerId = ownerId;

  if (input.page !== undefined && Number.isFinite(input.page)) {
    query.page = Math.max(1, Math.trunc(input.page));
  }
  if (input.limit !== undefined && Number.isFinite(input.limit)) {
    query.limit = Math.min(100, Math.max(1, Math.trunc(input.limit)));
  }

  return query;
}

/** Persian date-time for read-only surfaces; «—» for missing/invalid input. */
export function formatAuditDate(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("fa-IR");
}

/** Pretty JSON for the detail modal; «—» when the row carries no details. */
export function prettyDetails(
  details: Record<string, unknown> | null | undefined,
): string {
  if (details === null || details === undefined) return "—";
  try {
    return JSON.stringify(details, null, 2);
  } catch {
    return "—";
  }
}
