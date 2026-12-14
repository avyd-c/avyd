import { Injectable } from '@nestjs/common';
import type { Expense, Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { toUuidOrNull } from '../../common/utils/uuid';
import { resolveDateBound } from '../../common/utils/date-range';

/** One expense row exactly as PostgreSQL stores it. */
export type ExpenseRow = Expense;

/** What a create writes. `userId` is the tenant and is always explicit. */
export interface ExpenseCreateInput {
  userId: string;
  category: string;
  /** Toman, a positive integer. */
  amount: number;
  date: Date;
  note: string;
  receiptMediaId?: string | null;
}

/**
 * What an update may change. Absent fields stay untouched; `receiptMediaId:
 * null` clears the column, while `undefined` leaves it as is.
 */
export interface ExpenseUpdateInput {
  category?: string;
  amount?: number;
  date?: Date;
  note?: string;
  receiptMediaId?: string | null;
}

/** One page's filter: every narrowing is tenant-scoped by `list`. */
export interface ExpenseListOptions {
  from?: string;
  to?: string;
  category?: string;
  search?: string;
  skip: number;
  limit: number;
}

/** Maps the writable fields once, so update and any future path agree. */
function updateData(
  input: ExpenseUpdateInput,
): Prisma.ExpenseUpdateManyMutationInput {
  return {
    ...(input.category !== undefined ? { category: input.category } : {}),
    ...(input.amount !== undefined ? { amount: input.amount } : {}),
    ...(input.date !== undefined ? { date: input.date } : {}),
    ...(input.note !== undefined ? { note: input.note } : {}),
    ...(input.receiptMediaId !== undefined
      ? { receiptMediaId: input.receiptMediaId }
      : {}),
  };
}

/**
 * All Prisma access for the Expense aggregate (#271).
 *
 * Every read and write that serves a request puts `userId` (the tenant) in the
 * `where`, so a foreign row comes back as `null`/no rows and the service
 * reports it as 404. No HTTP exceptions are thrown here.
 */
@Injectable()
export class ExpenseRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(
    input: ExpenseCreateInput,
    tx?: Prisma.TransactionClient,
  ): Promise<ExpenseRow> {
    const db = tx ?? this.prisma;
    return db.expense.create({
      data: {
        userId: input.userId,
        category: input.category,
        amount: input.amount,
        date: input.date,
        note: input.note,
        ...(input.receiptMediaId
          ? { receiptMediaId: input.receiptMediaId }
          : {}),
      },
    });
  }

  /**
   * One expense of this tenant, or null. A malformed id is absent rather than
   * a PostgreSQL `22P02`.
   */
  async findOwnedById(
    userId: string,
    id: string,
    tx?: Prisma.TransactionClient,
  ): Promise<ExpenseRow | null> {
    const uid = toUuidOrNull(userId);
    const eid = toUuidOrNull(id);
    if (!uid || !eid) return null;
    const db = tx ?? this.prisma;
    return db.expense.findFirst({ where: { id: eid, userId: uid } });
  }

  /**
   * Updates one expense of this tenant. `updateMany` keeps the ownership guard
   * in the same statement as the write; a foreign or unknown id matches
   * nothing and returns null.
   */
  async update(
    userId: string,
    id: string,
    input: ExpenseUpdateInput,
    tx?: Prisma.TransactionClient,
  ): Promise<ExpenseRow | null> {
    const uid = toUuidOrNull(userId);
    const eid = toUuidOrNull(id);
    if (!uid || !eid) return null;
    const db = tx ?? this.prisma;
    const { count } = await db.expense.updateMany({
      where: { id: eid, userId: uid },
      data: updateData(input),
    });
    if (count === 0) return null;
    return db.expense.findFirst({ where: { id: eid, userId: uid } });
  }

  /** Hard delete scoped to the tenant; false when the id was foreign or gone. */
  async delete(
    userId: string,
    id: string,
    tx?: Prisma.TransactionClient,
  ): Promise<boolean> {
    const uid = toUuidOrNull(userId);
    const eid = toUuidOrNull(id);
    if (!uid || !eid) return false;
    const db = tx ?? this.prisma;
    const { count } = await db.expense.deleteMany({
      where: { id: eid, userId: uid },
    });
    return count > 0;
  }

  /**
   * One bounded page of the tenant's ledger, newest first, plus the count for
   * the same filter.
   *
   * `from`/`to` are expanded with `resolveDateBound`: a bare `YYYY-MM-DD`
   * means the whole LOCAL day (`gte` its start, `lte` its last millisecond),
   * exactly like the order list. `id` breaks `date`/`createdAt` ties so
   * pagination is stable when rows share a timestamp.
   */
  async list(
    userId: string,
    opts: ExpenseListOptions,
  ): Promise<{ items: ExpenseRow[]; total: number }> {
    const uid = toUuidOrNull(userId);
    if (!uid) return { items: [], total: 0 };

    const where: Prisma.ExpenseWhereInput = { userId: uid };
    if (opts.category) where.category = opts.category;

    const search = opts.search?.trim();
    if (search) {
      where.note = { contains: search, mode: 'insensitive' as const };
    }

    const date: Prisma.DateTimeFilter<'Expense'> = {};
    if (opts.from) {
      const from = resolveDateBound(opts.from, 'from');
      if (!Number.isNaN(from.getTime())) date.gte = from;
    }
    if (opts.to) {
      const to = resolveDateBound(opts.to, 'to');
      if (!Number.isNaN(to.getTime())) date.lte = to;
    }
    if (date.gte || date.lte) where.date = date;

    const [items, total] = await Promise.all([
      this.prisma.expense.findMany({
        where,
        orderBy: [{ date: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
        skip: opts.skip,
        take: opts.limit,
      }),
      this.prisma.expense.count({ where }),
    ]);
    return { items, total };
  }
}
