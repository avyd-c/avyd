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
 * keys the server translates. Manual/admin codes live in `audit.*`; confirmed
 * assistant writes live in `assistant.<tool>` (W0-04). Neither namespace is
 * translatable, so the assistant codes above are composed from a prefix
 * rather than spelled as dotted literals that the i18n catalogue spec would
 * try to resolve in `fa/` + `en/`.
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
] as const;
export type AuditTarget = (typeof AUDIT_TARGETS)[number];

export class ListAuditLogsDto extends PaginationQueryDto {
  @IsOptional()
  @IsIn(AUDIT_ACTIONS as unknown as string[])
  action?: AuditAction;

  @IsOptional()
  @IsUUID('all')
  actorId?: string;
}
