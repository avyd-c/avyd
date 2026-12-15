import { Injectable } from '@nestjs/common';
import type { PointsLedger, Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

/** One ledger row exactly as PostgreSQL stores it. */
export type PointsLedgerRow = PointsLedger;

/**
 * What one earn writes. `reference` is the idempotency key (`earn:<orderId>`)
 * and `expiresAt` is `null` when the tenant configured no expiry.
 */
export interface PointsEarnInput {
  userId: string;
  customerId: string;
  orderId: string;
  /** Positive points, already floored by the service. */
  delta: number;
  reference: string;
  expiresAt: Date | null;
}

/** One page of a customer's ledger, optionally narrowed to one reason. */
export interface PointsListOptions {
  reason?: PointsLedger['reason'];
  skip: number;
  limit: number;
}

/**
 * All Prisma access for the loyalty points ledger (#322).
 *
 * Every read keeps `userId` and `customerId` in the `where`: the tenant filter
 * is part of the query, never a check after the read. The ledger is
 * append-only by design — there is no update or delete method, so no code path
 * can rewrite history. No HTTP exceptions are thrown here.
 */
@Injectable()
export class PointsRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Inserts one earn row, or nothing when its `reference` already exists.
   *
   * `createMany({ skipDuplicates: true })` is PostgreSQL `ON CONFLICT DO
   * NOTHING`, which returns `{ count: 0 }` for a replay without raising. A
   * caught `P2002` would be wrong inside a transaction: the failed statement
   * leaves the PostgreSQL transaction aborted, so the surrounding order
   * completion could not continue. The returned count is what tells the
   * service whether it may write the audit row.
   */
  async createEarnOnce(
    input: PointsEarnInput,
    tx?: Prisma.TransactionClient,
  ): Promise<number> {
    const db = tx ?? this.prisma;
    const { count } = await db.pointsLedger.createMany({
      data: [
        {
          userId: input.userId,
          customerId: input.customerId,
          orderId: input.orderId,
          delta: input.delta,
          reason: 'earn',
          reference: input.reference,
          expiresAt: input.expiresAt,
        },
      ],
      skipDuplicates: true,
    });
    return count;
  }

  /** SUM(delta) of one customer's ledger; zero when it has no rows. */
  async balance(userId: string, customerId: string): Promise<number> {
    const result = await this.prisma.pointsLedger.aggregate({
      where: { userId, customerId },
      _sum: { delta: true },
    });
    return result._sum.delta ?? 0;
  }

  /**
   * Sum of still-valid earn deltas expiring in `(from, to]`.
   *
   * A read only: the sweep that would write `expire` rows is a later slice, so
   * this is the one expiry signal the balance API can give today.
   */
  async expiringBetween(
    userId: string,
    customerId: string,
    from: Date,
    to: Date,
  ): Promise<number> {
    const result = await this.prisma.pointsLedger.aggregate({
      where: {
        userId,
        customerId,
        reason: 'earn',
        expiresAt: { gt: from, lte: to },
      },
      _sum: { delta: true },
    });
    return result._sum.delta ?? 0;
  }

  /** One page of the customer's ledger, newest first, plus the filtered total. */
  async list(
    userId: string,
    customerId: string,
    opts: PointsListOptions,
  ): Promise<{ items: PointsLedgerRow[]; total: number }> {
    const where: Prisma.PointsLedgerWhereInput = {
      userId,
      customerId,
      ...(opts.reason ? { reason: opts.reason } : {}),
    };
    // `id` breaks ties: two rows written in the same millisecond still page
    // deterministically and never appear twice.
    const [items, total] = await Promise.all([
      this.prisma.pointsLedger.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: opts.skip,
        take: opts.limit,
      }),
      this.prisma.pointsLedger.count({ where }),
    ]);
    return { items, total };
  }
}
