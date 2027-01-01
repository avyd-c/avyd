import { Injectable } from '@nestjs/common';
import { Prisma, type Customer } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { toUuidOrNull } from '../../common/utils/uuid';

/** A customer row exactly as PostgreSQL stores it. */
export type CustomerRow = Customer;

/** What a create writes. `userId` is the tenant and is always explicit. */
export interface CustomerCreateInput {
  userId: string;
  name: string;
  phone: string;
  notes: string;
  /** #209: the email channel's address (optional). */
  email?: string | null;
  /** #209: marketing consent flag. */
  marketingOptOut?: boolean;
  /** `null` stores SQL NULL (no preferences), exactly like an update clear. */
  preferences?: Record<string, unknown> | null;
}

/**
 * What an update may change. Absent fields stay untouched; `preferences:
 * null` clears the column (SQL NULL), while `undefined` leaves it as is.
 */
export interface CustomerUpdateInput {
  name?: string;
  phone?: string;
  notes?: string;
  email?: string | null;
  marketingOptOut?: boolean;
  preferences?: Record<string, unknown> | null;
}

/** One page's filter: search narrows by phone OR name, both tenant-scoped. */
export interface CustomerListOptions {
  search?: string;
  /** Keep only customers with an open debt balance (`paid < total`). */
  hasDebt?: boolean;
  /**
   * `true` lists only archived (soft-deleted) customers; absent/false keeps
   * the live list. The archive view is a read of the deleted rows only.
   */
  archived?: boolean;
  skip: number;
  limit: number;
}

/**
 * The one-glance numbers the CRM list and profile render per customer:
 * how much they ordered, how much they bought in total, what they still owe
 * and when they last ordered. Aggregated over the tenant's live
 * (non-cancelled) orders and debt rows, matched by CRM id only: a row that
 * merely shares the customer's phone predates (or never got) the CRM link,
 * so it is not proven to be theirs and stays out of their stats.
 */
export interface CustomerStats {
  ordersCount: number;
  totalSpent: number;
  debtBalance: number;
  /** Debt rows with `paid < total` (still collectable). */
  openDebtsCount: number;
  lastOrderAt: Date | null;
}

export function emptyCustomerStats(): CustomerStats {
  return {
    ordersCount: 0,
    totalSpent: 0,
    debtBalance: 0,
    openDebtsCount: 0,
    lastOrderAt: null,
  };
}

/** A customer row plus its aggregated stats, ready for the wire. */
export type CustomerWithStats = CustomerRow & { stats: CustomerStats };

interface OrderStatsRow {
  customerId: string | null;
  customerPhone: string;
  ordersCount: number | string;
  totalSpent: number | string;
  lastOrderAt: Date | string | null;
}

interface DebtStatsRow {
  customerId: string | null;
  customerPhone: string;
  debtBalance: number | string;
  openDebtsCount: number | string;
}

const toInt = (value: number | string | null | undefined): number => {
  const n = typeof value === 'string' ? Number(value) : value;
  return typeof n === 'number' && Number.isFinite(n) ? Math.trunc(n) : 0;
};

/**
 * One JSON column value: `null` becomes SQL NULL (the column's "cleared"
 * state), an object is stored as JSON. `undefined` never reaches this helper —
 * callers omit the key so an absent field leaves the column untouched.
 */
function preferencesValue(
  preferences: Record<string, unknown> | null,
): Prisma.InputJsonValue | typeof Prisma.DbNull {
  return preferences === null
    ? Prisma.DbNull
    : (preferences as Prisma.InputJsonValue);
}

/** Maps the writable fields once, so create/update/restore agree. */
function updateData(
  input: CustomerUpdateInput,
): Prisma.CustomerUpdateManyMutationInput {
  return {
    ...(input.name !== undefined ? { name: input.name } : {}),
    ...(input.phone !== undefined ? { phone: input.phone } : {}),
    ...(input.notes !== undefined ? { notes: input.notes } : {}),
    ...(input.email !== undefined ? { email: input.email } : {}),
    ...(input.marketingOptOut !== undefined
      ? { marketingOptOut: input.marketingOptOut }
      : {}),
    ...(input.preferences !== undefined
      ? { preferences: preferencesValue(input.preferences) }
      : {}),
  };
}

/**
 * All Prisma access for the Customer aggregate (#194).
 *
 * Every read and write that serves a request is tenant-scoped by putting
 * `userId` (or the `[userId, phone]` unique pair) in the `where`. A foreign row
 * therefore comes back as `null`/no rows, which the service reports as 404.
 * No HTTP exceptions are thrown here.
 */
@Injectable()
export class CustomerRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(
    input: CustomerCreateInput,
    tx?: Prisma.TransactionClient,
  ): Promise<CustomerRow> {
    const db = tx ?? this.prisma;
    return db.customer.create({
      data: {
        userId: input.userId,
        name: input.name,
        phone: input.phone,
        notes: input.notes,
        ...(input.email !== undefined ? { email: input.email } : {}),
        ...(input.marketingOptOut !== undefined
          ? { marketingOptOut: input.marketingOptOut }
          : {}),
        ...(input.preferences !== undefined
          ? { preferences: preferencesValue(input.preferences) }
          : {}),
      },
    });
  }

  /**
   * One live (not soft-deleted) customer of this tenant, or null. A malformed
   * id is absent rather than a PostgreSQL `22P02`.
   */
  async findOwnedById(
    userId: string,
    id: string,
    tx?: Prisma.TransactionClient,
  ): Promise<CustomerRow | null> {
    const uid = toUuidOrNull(userId);
    const cid = toUuidOrNull(id);
    if (!uid || !cid) return null;
    const db = tx ?? this.prisma;
    return db.customer.findFirst({
      where: { id: cid, userId: uid, deletedAt: null },
    });
  }

  /**
   * The `[tenant, phone]` row, soft-deleted or not.
   *
   * Deleted rows are included on purpose: the unique pair still covers them,
   * so resolution has to see the row to restore it instead of colliding on a
   * duplicate insert.
   */
  async findByPhone(
    userId: string,
    phone: string,
    tx?: Prisma.TransactionClient,
  ): Promise<CustomerRow | null> {
    const uid = toUuidOrNull(userId);
    if (!uid || !phone) return null;
    const db = tx ?? this.prisma;
    return db.customer.findUnique({
      where: { userId_phone: { userId: uid, phone } },
    });
  }

  /**
   * Resolves `[tenant, phone]` to one row in a single atomic statement:
   * inserts it when absent and clears `deletedAt` when a soft-deleted row
   * already owns the pair. Two concurrent orders for one new phone can never
   * mint two customers.
   */
  async upsertByPhone(
    input: { userId: string; phone: string; name: string },
    tx?: Prisma.TransactionClient,
  ): Promise<CustomerRow> {
    const db = tx ?? this.prisma;
    return db.customer.upsert({
      where: { userId_phone: { userId: input.userId, phone: input.phone } },
      create: { userId: input.userId, phone: input.phone, name: input.name },
      // The stored CRM name is never overwritten by an order; only the soft
      // delete is undone so the pair resolves to a live row again.
      update: { deletedAt: null },
    });
  }

  /**
   * Attaches the aggregated stats of each row in one pair of grouped reads
   * (orders, then debts), matched by CRM id only. Rows outside the tenant
   * never contribute: both reads carry `userId`. Empty input reads nothing.
   */
  async attachStats(
    userId: string,
    rows: CustomerRow[],
  ): Promise<CustomerWithStats[]> {
    const uid = toUuidOrNull(userId);
    if (!uid || rows.length === 0) {
      return rows.map((row) => ({ ...row, stats: emptyCustomerStats() }));
    }
    const ids = rows
      .map((row) => toUuidOrNull(row.id))
      .filter((id): id is string => id !== null);
    if (ids.length === 0) {
      return rows.map((row) => ({ ...row, stats: emptyCustomerStats() }));
    }
    const idList = Prisma.join(ids.map((id) => Prisma.sql`${id}`));
    const [orderRows, debtRows] = await Promise.all([
      this.prisma.$queryRaw<OrderStatsRow[]>`
        SELECT "customerId" AS "customerId",
               "customerPhone" AS "customerPhone",
               COUNT(*)::int AS "ordersCount",
               COALESCE(SUM(total), 0)::int AS "totalSpent",
               MAX("createdAt") AS "lastOrderAt"
        FROM orders
        WHERE "userId" = ${uid} AND status <> 'cancelled'
          AND "customerId" IN (${idList})
        GROUP BY "customerId", "customerPhone"`,
      this.prisma.$queryRaw<DebtStatsRow[]>`
        SELECT d."customerId" AS "customerId",
               d."customerPhone" AS "customerPhone",
               COALESCE(SUM(d.total - d.paid), 0)::int AS "debtBalance",
               COUNT(*) FILTER (WHERE d.paid < d.total)::int AS "openDebtsCount"
        FROM customer_debts d
        JOIN orders o ON o.id = d."orderId"
        WHERE d."userId" = ${uid} AND o.status <> 'cancelled'
          AND d."customerId" IN (${idList})
        GROUP BY d."customerId", d."customerPhone"`,
    ]);
    return rows.map((row) => {
      const stats = emptyCustomerStats();
      for (const group of orderRows) {
        if (group.customerId !== row.id) {
          continue;
        }
        stats.ordersCount += toInt(group.ordersCount);
        stats.totalSpent += toInt(group.totalSpent);
        const last = group.lastOrderAt ? new Date(group.lastOrderAt) : null;
        if (last && (!stats.lastOrderAt || last > stats.lastOrderAt)) {
          stats.lastOrderAt = last;
        }
      }
      for (const group of debtRows) {
        if (group.customerId !== row.id) {
          continue;
        }
        stats.debtBalance += toInt(group.debtBalance);
        stats.openDebtsCount += toInt(group.openDebtsCount);
      }
      return { ...row, stats };
    });
  }

  /**
   * One page of customers, newest first, plus the filtered count. Live rows
   * by default; `archived: true` pages the soft-deleted rows instead.
   */
  async list(
    userId: string,
    opts: CustomerListOptions,
  ): Promise<{ items: CustomerWithStats[]; total: number }> {
    const uid = toUuidOrNull(userId);
    if (!uid) return { items: [], total: 0 };
    const search = opts.search?.trim();
    const searchCondition: Prisma.CustomerWhereInput | null = search
      ? {
          OR: [
            { phone: { contains: search, mode: 'insensitive' as const } },
            { name: { contains: search, mode: 'insensitive' as const } },
          ],
        }
      : null;

    let debtCondition: Prisma.CustomerWhereInput | null = null;
    if (opts.hasDebt) {
      // `paid < total` compares two columns, which Prisma's typed where
      // cannot express, so the debtor ids come from one raw read and the
      // typed where only narrows to those rows. Id-only: an open debt that
      // merely shares a customer's phone is not linked to anyone yet.
      const debtorRows = await this.prisma.$queryRaw<
        { customerId: string | null }[]
      >`
        SELECT DISTINCT d."customerId" AS "customerId"
        FROM customer_debts d
        JOIN orders o ON o.id = d."orderId"
        WHERE d."userId" = ${uid} AND o.status <> 'cancelled' AND d.paid < d.total`;
      const debtorIds = debtorRows
        .map((row) => row.customerId)
        .filter((id): id is string => id !== null);
      debtCondition = { id: { in: debtorIds } };
      // No linked open debt anywhere in the tenant: the page is empty by
      // construction, and an empty `in: []` would be a Prisma error.
      if (debtorIds.length === 0) {
        return { items: [], total: 0 };
      }
    }

    const conditions = [searchCondition, debtCondition].filter(
      (condition): condition is Prisma.CustomerWhereInput => condition !== null,
    );
    const where: Prisma.CustomerWhereInput = {
      userId: uid,
      deletedAt: opts.archived ? { not: null } : null,
      // A lone search keeps the established top-level OR shape; combined
      // filters compose through AND so neither OR overwrites the other.
      ...(conditions.length === 1 && searchCondition
        ? { OR: searchCondition.OR }
        : conditions.length > 0
          ? { AND: conditions }
          : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.customer.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: opts.skip,
        take: opts.limit,
      }),
      this.prisma.customer.count({ where }),
    ]);
    return { items: await this.attachStats(userId, items), total };
  }

  /**
   * Updates one live customer of this tenant. `updateMany` keeps the
   * ownership guard in the same statement as the write; a foreign, deleted or
   * unknown id matches nothing and returns null. A unique collision on the
   * phone pair is left to bubble (`P2002`) for the service to translate.
   */
  async update(
    userId: string,
    id: string,
    input: CustomerUpdateInput,
    tx?: Prisma.TransactionClient,
  ): Promise<CustomerRow | null> {
    const uid = toUuidOrNull(userId);
    const cid = toUuidOrNull(id);
    if (!uid || !cid) return null;
    const db = tx ?? this.prisma;
    const { count } = await db.customer.updateMany({
      where: { id: cid, userId: uid, deletedAt: null },
      data: updateData(input),
    });
    if (count === 0) return null;
    return db.customer.findUnique({
      where: { id: cid, userId: uid, deletedAt: null },
    });
  }

  /** Undoes a soft delete and applies the same writable fields as `update`. */
  async restore(
    userId: string,
    id: string,
    input: CustomerUpdateInput = {},
    tx?: Prisma.TransactionClient,
  ): Promise<CustomerRow | null> {
    const uid = toUuidOrNull(userId);
    const cid = toUuidOrNull(id);
    if (!uid || !cid) return null;
    const db = tx ?? this.prisma;
    const { count } = await db.customer.updateMany({
      where: { id: cid, userId: uid },
      data: { deletedAt: null, ...updateData(input) },
    });
    if (count === 0) return null;
    return db.customer.findUnique({ where: { id: cid, userId: uid } });
  }

  /**
   * Soft delete, atomically guarded by the open-debt predicate: the row
   * stays so orders and the debt ledger keep their FK, every read filters it
   * out. One statement does both jobs — open means an id-linked debt with
   * `paid < total` on a non-cancelled order of this tenant — so a credit
   * order that creates an open debt can
   * never slip between a separate check and this delete (the old
   * check-then-delete TOCTOU). Returns false when the statement matched no
   * row: the id was already gone, foreign or deleted, OR an open debt
   * blocked the archive; the caller re-reads the live row to tell those
   * apart (409 vs 404).
   */
  async softDelete(userId: string, id: string): Promise<boolean> {
    const uid = toUuidOrNull(userId);
    const cid = toUuidOrNull(id);
    if (!uid || !cid) return false;
    const rows = await this.prisma.$queryRaw<{ id: string }[]>`
      UPDATE customers
      SET "deletedAt" = now()
      WHERE id = ${cid}::uuid
        AND "userId" = ${uid}::uuid
        AND "deletedAt" IS NULL
        AND NOT EXISTS (
          SELECT 1
          FROM customer_debts d
          JOIN orders o ON o.id = d."orderId"
          WHERE d."userId" = ${uid}::uuid
            AND d."customerId" = ${cid}::uuid
            AND d.paid < d.total
            AND o.status <> 'cancelled'
        )
      RETURNING id`;
    return rows.length > 0;
  }

  /**
   * Points every still-unlinked debt row of one phone at the customer.
   *
   * The customer is first proven to belong to this tenant: the rows being
   * relinked have no customer yet, so its tenant cannot be expressed as a
   * relation filter on them. Only then does the tenant- and phone-scoped
   * update run, so another business's customer id can never relink a ledger.
   */
  async linkDebtsByPhone(
    userId: string,
    phone: string,
    customerId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<number> {
    const uid = toUuidOrNull(userId);
    const cid = toUuidOrNull(customerId);
    if (!uid || !cid || !phone) return 0;
    const db = tx ?? this.prisma;
    const owned = await db.customer.findFirst({
      where: { id: cid, userId: uid },
      select: { id: true },
    });
    if (!owned) return 0;
    const { count } = await db.customerDebt.updateMany({
      where: { userId: uid, customerPhone: phone, customerId: null },
      data: { customerId: cid },
    });
    return count;
  }
}
