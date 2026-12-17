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
  skip: number;
  limit: number;
}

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

  /** One page of live customers, newest first, plus the filtered count. */
  async list(
    userId: string,
    opts: CustomerListOptions,
  ): Promise<{ items: CustomerRow[]; total: number }> {
    const uid = toUuidOrNull(userId);
    if (!uid) return { items: [], total: 0 };
    const search = opts.search?.trim();
    const where: Prisma.CustomerWhereInput = {
      userId: uid,
      deletedAt: null,
      ...(search
        ? {
            OR: [
              { phone: { contains: search, mode: 'insensitive' as const } },
              { name: { contains: search, mode: 'insensitive' as const } },
            ],
          }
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
    return { items, total };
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
   * Soft delete: the row stays so orders and the debt ledger keep their FK,
   * every read filters it out. Returns false when the id was already gone,
   * foreign or deleted.
   */
  async softDelete(userId: string, id: string): Promise<boolean> {
    const uid = toUuidOrNull(userId);
    const cid = toUuidOrNull(id);
    if (!uid || !cid) return false;
    const { count } = await this.prisma.customer.updateMany({
      where: { id: cid, userId: uid, deletedAt: null },
      data: { deletedAt: new Date() },
    });
    return count > 0;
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
