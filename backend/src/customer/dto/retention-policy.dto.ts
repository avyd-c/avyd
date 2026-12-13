import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

/**
 * Retention categories the owner can configure (#229).
 *
 * Mirrors the `RetentionCategory` PostgreSQL enum one-for-one: the wire value
 * is the enum identifier, so a category the API accepts is never one the
 * database refuses.
 *
 * - `assistant_conversations` — whole assistant threads (and their turns)
 *   older than the window.
 * - `order_pii` — the customer name, phone and notes stored on orders that
 *   reached a final status; the financial columns are never touched.
 */
export const RETENTION_CATEGORIES = [
  'assistant_conversations',
  'order_pii',
] as const;
export type RetentionCategory = (typeof RETENTION_CATEGORIES)[number];

/**
 * Ten years. A bound, not a product limit: a mistyped value must not park
 * data forever while still looking like an active policy.
 */
export const RETENTION_MAX_DAYS = 3650;

export class RetentionPolicyDto {
  @IsIn(RETENTION_CATEGORIES as unknown as string[])
  category: RetentionCategory;

  /**
   * Days to keep this category's data. Zero is the documented off switch
   * (no purge), and the cap keeps a typo from disabling cleanup silently.
   */
  @IsInt({ message: 'customer.retention_days_invalid' })
  @Min(0, { message: 'customer.retention_days_invalid' })
  @Max(RETENTION_MAX_DAYS, { message: 'customer.retention_days_invalid' })
  @Type(() => Number)
  retentionDays: number;
}

/**
 * Body of `POST /customer/data/retention/update`.
 *
 * One entry per category the owner wants to change; categories not sent keep
 * their stored value. A duplicate category is rejected by the service
 * (`customer.retention_category_duplicate`), never silently last-wins.
 */
export class UpdateRetentionPoliciesDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(RETENTION_CATEGORIES.length)
  @ValidateNested({ each: true })
  @Type(() => RetentionPolicyDto)
  policies: RetentionPolicyDto[];
}
