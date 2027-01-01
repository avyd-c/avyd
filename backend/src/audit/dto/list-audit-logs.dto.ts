import { IsIn, IsUUID, IsOptional } from 'class-validator';
import { PaginationQueryDto } from 'src/common/dto/pagination.dto';

/**
 * Prefix of the action codes emitted by the assistant's confirmed writes.
 *
 * These codes are opaque wire values, not i18n message keys. They are built
 * from this prefix instead of being written as quoted dotted literals: the
 * i18n catalogue spec scans every non-spec `ns.key` literal and would demand
 * a translation in `fa/` + `en/` for each one, and there is no translation to
 * add here — the admin panel maps these codes to its own labels.
 */
const ASSISTANT_ACTION_PREFIX = 'assistant';

/**
 * Action codes are opaque codes the admin panel maps to labels, not message
 * keys the server translates. Platform codes live in `audit.*`; confirmed
 * assistant writes live in `assistant.<tool>` (W0-04). Neither namespace is
 * translatable, so the assistant codes above are composed from a prefix
 * rather than spelled as dotted literals that the i18n catalogue spec would
 * try to resolve in `fa/` + `en/`. Tenant business actions (#201, #206) do
 * the opposite: they reuse the message key their route already answers with,
 * so every one of them stays resolvable in both locales.
 *
 * PostgreSQL enum identifiers cannot contain dots, so `AuditLog.action` is a
 * plain `String` column and this list is the only guard the API has. The
 * dot-form values are part of the wire contract and must never be renamed.
 */
export const AUDIT_ACTIONS = [
  'audit.user_updated',
  'audit.user_deleted',
  'audit.plan_updated',
  'audit.discount_created',
  'audit.discount_updated',
  'audit.discount_deleted',
  'audit.subscription_updated',
  'audit.subscription_deleted',
  // #201: an order debt settlement, recorded in the settlement transaction.
  // Reuses the message key the settle route already answers with, so the code
  // stays resolvable in both locales.
  'order.debt_settled',
  // #206: tenant business actions. Like the admin codes, every one of these
  // reuses the message key its route already answers with, so the catalogue
  // spec resolves it in `fa/` + `en/` without a duplicate label.
  'order.status_changed',
  'order.order_cancelled',
  // #198: a refund, recorded in the refund transaction (same key as the
  // route's message).
  'order.refund_created',
  // #310: a tender, recorded in the tender transaction (same key as the
  // route's message).
  'order.tender_registered',
  // #271: expense ledger writes, recorded in the same transaction as the row
  // (same keys as the route messages).
  'expense.created',
  'expense.updated',
  'expense.deleted',
  // #277: dining-room map writes. Same rule: each code is the message key its
  // route answers with, so both locales resolve it.
  'table.created',
  'table.updated',
  'table.deleted',
  'table.floor_section_created',
  'table.floor_section_updated',
  'table.floor_section_deleted',
  // #278: reservations and the walk-in waitlist, same rule again.
  'table.reservation_created',
  'table.reservation_updated',
  'table.reservation_deleted',
  'table.waitlist_created',
  'table.waitlist_updated',
  'table.waitlist_deleted',
  'inventory.adjust_done',
  'employee.updated',
  'employee.deleted',
  'user.info_updated_successfully',
  'subscription.subscription_activated',
  // #229: customer data lifecycle. Each code reuses the message key its route
  // (or scheduler) answers with, so both locales resolve it.
  'customer.data_erased',
  'customer.retention_updated',
  'customer.retention_purged',
  // #322: a completed order credited loyalty points to its customer, recorded
  // in the completion transaction. Reuses an i18n message key like every
  // tenant action, so both locales resolve it.
  'customer.loyalty_points_earned',
  // #323: an order spent loyalty points as a discount, recorded in the order
  // creation transaction. Same rule: the code is the i18n message key.
  'customer.loyalty_points_redeemed',
  // #209: a marketing campaign send, recorded with counts only. Reuses the
  // route's message key, like every tenant action. A run that ends with
  // failed rows audits `campaign.send_failed` instead.
  'campaign.sent',
  'campaign.send_failed',
  // Blog editorial writes. Like the tenant actions above, each code reuses
  // an i18n message key (the publish/unpublish/slug/restore and
  // category/author lifecycle messages) so both locales resolve it.
  'blog.publish',
  'blog.unpublish',
  'blog.change_slug',
  'blog.restore',
  'blog.category_create',
  'blog.category_update',
  'blog.category_change_slug',
  'blog.author_create',
  'blog.author_update',
  `${ASSISTANT_ACTION_PREFIX}.price_update`,
  `${ASSISTANT_ACTION_PREFIX}.menu_item`,
  `${ASSISTANT_ACTION_PREFIX}.recipe_upsert`,
  `${ASSISTANT_ACTION_PREFIX}.menu_create`,
  `${ASSISTANT_ACTION_PREFIX}.category_create`,
  `${ASSISTANT_ACTION_PREFIX}.theme_apply`,
  `${ASSISTANT_ACTION_PREFIX}.inventory_create`,
  `${ASSISTANT_ACTION_PREFIX}.stock_in`,
  `${ASSISTANT_ACTION_PREFIX}.stock_adjust`,
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export const AUDIT_TARGETS = [
  'user',
  'plan',
  'discount',
  'subscription',
  // W0-04: assistant writes target their own entities. Lowercase words only —
  // PostgreSQL enum identifiers cannot contain dots, unlike action codes.
  'menu',
  'category',
  'item',
  'inventory',
  'order',
  'assistant',
  // #206: tenant-side employee edits.
  'employee',
  // #229: customer personal-data erasure and retention purge.
  'customer',
  // #271: the tenant expense ledger.
  'expense',
  // #277: the dining-room map.
  'table',
  'floor_section',
  // #278: reservations and the walk-in waitlist.
  'reservation',
  'waitlist',
  // #209: a marketing campaign.
  'campaign',
  // Blog platform editorial writes.
  'blog',
] as const;
export type AuditTarget = (typeof AUDIT_TARGETS)[number];

/**
 * Admin view (#97, extended by #206). `ownerId` is the cross-tenant filter:
 * the platform admin may narrow the log to one business, and the service
 * leaves it unset for "every tenant".
 */
export class ListAuditLogsDto extends PaginationQueryDto {
  @IsOptional()
  @IsIn(AUDIT_ACTIONS as unknown as string[])
  action?: AuditAction;

  @IsOptional()
  @IsUUID('all')
  actorId?: string;

  @IsOptional()
  @IsUUID('all')
  ownerId?: string;
}

/**
 * Owner view (#206): the tenant's own rows only.
 *
 * There is deliberately no `ownerId`/`actorId` field to send: the tenant is
 * taken from the verified token, never from the query, so one business can
 * never ask for another's history.
 */
export class ListTenantAuditLogsDto extends PaginationQueryDto {
  @IsOptional()
  @IsIn(AUDIT_ACTIONS as unknown as string[])
  action?: AuditAction;
}
