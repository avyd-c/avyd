import { IsIn, IsOptional } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination.dto';

/**
 * Why one points-ledger row exists (#322). Mirrors the PostgreSQL enum
 * `PointsReason`: the schema uses the enum, the DTO uses this array, and no
 * side ever spells a reason as a raw string.
 *
 * - `earn`   an order completed and credited its customer; the only positive
 *            reason that can carry an `expiresAt`.
 * - `redeem` points spent as an order discount (slice #323).
 * - `expire` an earned entry passed its `expiresAt` (written by the
 *            allocation-aware debit, never by a read).
 * - `adjust` a manual owner/admin correction; corrections are new rows, an
 *            existing row is never updated.
 */
export const POINTS_REASONS = ['earn', 'redeem', 'expire', 'adjust'] as const;
export type PointsReason = (typeof POINTS_REASONS)[number];

/**
 * Query for `GET /customer/:id/points`: one page of the customer's
 * append-only ledger, optionally narrowed to a single reason.
 */
export class ListCustomerPointsDto extends PaginationQueryDto {
  @IsOptional()
  @IsIn(POINTS_REASONS as unknown as string[])
  reason?: PointsReason;
}
