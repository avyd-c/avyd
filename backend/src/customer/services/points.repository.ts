import { Injectable } from '@nestjs/common';
import { randomUUID } from 'crypto';
import type { PointsLedger, Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { toUuidOrNull } from '../../common/utils/uuid';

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

/** What one redeem writes (#323): the spent points land as a negative delta. */
export interface PointsRedeemInput {
  userId: string;
  customerId: string;
  orderId: string;
  /** Positive points to spend; the ledger row stores `-points`. */
  points: number;
  reference: string;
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

  /**
   * Inserts one redeem row only while the customer's ledger still covers it
   * (#323), or nothing.
   *
   * The balance is an aggregate, so there is no counter row to guard: the
   * guard is the `SUM(delta) >= points` subquery of the same INSERT. The
   * caller must hold the customer lock from `lockCustomer` for the whole
   * transaction, otherwise two concurrent statements could each pass the
   * subquery against the same snapshot and overspend together. Under that
   * lock the guard is a second line of defence: a stale quote writes nothing
   * instead of a negative balance. A replay of the same order inserts nothing
   * through the unique `reference`.
   */
  async createRedeemOnce(
    input: PointsRedeemInput,
    tx: Prisma.TransactionClient,
  ): Promise<number> {
    const uid = toUuidOrNull(input.userId);
    const cid = toUuidOrNull(input.customerId);
    const oid = toUuidOrNull(input.orderId);
    if (!uid || !cid || !oid) return 0;
    if (!Number.isInteger(input.points) || input.points <= 0) return 0;
    // The id is generated here, like Prisma's `uuid()` default: the table has
    // no database-side default.
    const id = randomUUID();
    const rows = await tx.$queryRaw<{ id: string }[]>`
      INSERT INTO points_ledger
        ("id", "userId", "customerId", "orderId", "delta", "reason", "reference")
      SELECT ${id}::uuid, ${uid}::uuid, ${cid}::uuid, ${oid}::uuid,
             ${-input.points}::int, 'redeem', ${input.reference}
      WHERE (
        SELECT COALESCE(SUM("delta"), 0) FROM points_ledger
        WHERE "userId" = ${uid}::uuid AND "customerId" = ${cid}::uuid
      ) >= ${input.points}::int
      ON CONFLICT ("reference") DO NOTHING
      RETURNING id
    `;
    return rows.length;
  }

  /**
   * Row lock on one live customer for the rest of the transaction (#323).
   *
   * The redeem guard reads a SUM, so two redemptions of one customer must not
   * run their guard on the same snapshot. Locking the customer first
   * serializes them: the second waits for the first to commit and its later
   * statements (READ COMMITTED, one snapshot each) see the committed debit.
   * Returns false for a foreign, unknown or soft-deleted id; nothing is locked
   * then.
   */
  async lockCustomer(
    userId: string,
    customerId: string,
    tx: Prisma.TransactionClient,
  ): Promise<boolean> {
    const uid = toUuidOrNull(userId);
    const cid = toUuidOrNull(customerId);
    if (!uid || !cid) return false;
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM customers
      WHERE id = ${cid}::uuid
        AND "userId" = ${uid}::uuid
        AND "deletedAt" IS NULL
      FOR UPDATE
    `;
    return rows.length > 0;
  }

  /**
   * Inserts a compensating restore row for a cancelled order's redemption, or
   * nothing when the order never redeemed (or already restored).
   *
   * The redeem row is the source of truth for how many points to credit back:
   * its (negative) delta is flipped. Idempotency is the unique `reference`
   * (`restore:<orderId>`), so re-running a cancellation inserts nothing.
   */
  async createRestoreOnce(
    orderId: string,
    tx: Prisma.TransactionClient,
  ): Promise<number> {
    const oid = toUuidOrNull(orderId);
    if (!oid) return 0;
    const reference = `restore:${orderId}`;
    const redeemReference = `redeem:${orderId}`;
    const rows = await tx.$queryRaw<{ id: string }[]>`
      INSERT INTO points_ledger
        ("id", "userId", "customerId", "orderId", "delta", "reason", "reference")
      SELECT ${randomUUID()}::uuid, pl."userId", pl."customerId", pl."orderId",
             -pl.delta, 'adjust', ${reference}
      FROM points_ledger pl
      WHERE pl.reference = ${redeemReference}
      ON CONFLICT ("reference") DO NOTHING
      RETURNING id
    `;
    return rows.length;
  }

  /** SUM(delta) of one customer's ledger; zero when it has no rows. */
  async balance(
    userId: string,
    customerId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<number> {
    const db = tx ?? this.prisma;
    const result = await db.pointsLedger.aggregate({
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
