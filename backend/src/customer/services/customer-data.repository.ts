import { Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { toUuidOrNull } from '../../common/utils/uuid';
import { isFinalStatus, ORDER_STATUSES } from '../../order/order-status';
import {
  ERASED_CUSTOMER_NAME,
  ERASED_PHONE_PREFIX,
} from '../dto/erase-customer-data.dto';
import type { RetentionCategory } from '../dto/retention-policy.dto';

/** Final statuses: the only orders the retention purge may anonymize. */
const FINAL_ORDER_STATUSES = ORDER_STATUSES.filter(isFinalStatus);

/**
 * "This order still carries personal data", shared by the purge read and the
 * purge write. Repeating it inside the update is what makes a lost claim
 * harmless: the second runner matches no row and writes no audit row.
 */
function orderPiiPresent(): Prisma.OrderWhereInput {
  return {
    OR: [
      { customerName: { not: ERASED_CUSTOMER_NAME } },
      { customerPhone: { not: '' } },
      { notes: { not: '' } },
    ],
  };
}

/** The fields the retention read needs from one stored policy. */
export interface RetentionPolicyRow {
  category: RetentionCategory;
  retentionDays: number;
  updatedAt: Date;
}

/** One active window the purge scheduler works on. */
export interface ActiveRetentionPolicy {
  userId: string;
  category: RetentionCategory;
  retentionDays: number;
}

/** Financial rows kept (never deleted) after an erasure. */
export interface RetainedFinancial {
  orders: number;
  customerDebts: number;
  orderItems: number;
}

/**
 * All Prisma access for the customer-data lifecycle (#229): retention
 * windows, the export reads, the erasure writes and the purge batches.
 *
 * Every query is tenant-scoped by `userId` in the `where`, never by a read
 * followed by a comparison. No HTTP exceptions are thrown here.
 */
@Injectable()
export class CustomerDataRepository {
  constructor(private readonly prisma: PrismaService) {}

  // ── Retention ──────────────────────────────────────────────────────────

  /** The tenant's stored windows; a missing category means "keep forever". */
  async findRetentionPolicies(
    userId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<RetentionPolicyRow[]> {
    const uid = toUuidOrNull(userId);
    if (!uid) return [];
    const db = tx ?? this.prisma;
    return db.retentionPolicy.findMany({
      where: { userId: uid },
      select: { category: true, retentionDays: true, updatedAt: true },
    });
  }

  /**
   * One window, inserted or replaced. `[userId, category]` is the identity,
   * so a tenant can never hold two rows for the same category.
   */
  async upsertRetentionPolicy(
    userId: string,
    category: RetentionCategory,
    retentionDays: number,
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    const db = tx ?? this.prisma;
    await db.retentionPolicy.upsert({
      where: { userId_category: { userId, category } },
      create: { userId, category, retentionDays },
      update: { retentionDays },
    });
  }

  /** Every tenant/category with a real window; zero is the off switch. */
  async findActiveRetentionPolicies(): Promise<ActiveRetentionPolicy[]> {
    return this.prisma.retentionPolicy.findMany({
      where: { retentionDays: { gt: 0 } },
      select: { userId: true, category: true, retentionDays: true },
    });
  }

  // ── Export ─────────────────────────────────────────────────────────────

  /**
   * Live customers of one tenant, oldest first. A soft-deleted (or erased)
   * row is excluded here, so no export path can leak it.
   */
  async findExportCustomers(userId: string) {
    const uid = toUuidOrNull(userId);
    if (!uid) return [];
    return this.prisma.customer.findMany({
      where: { userId: uid, deletedAt: null },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
  }

  /** Every order of the tenant with its item snapshots in stored order. */
  async findExportOrders(userId: string) {
    const uid = toUuidOrNull(userId);
    if (!uid) return [];
    return this.prisma.order.findMany({
      where: { userId: uid },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      include: { items: { orderBy: { sortOrder: 'asc' } } },
    });
  }

  /** Every debt row of the tenant, with the order number it belongs to. */
  async findExportDebts(userId: string) {
    const uid = toUuidOrNull(userId);
    if (!uid) return [];
    return this.prisma.customerDebt.findMany({
      where: { userId: uid },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      include: { order: { select: { orderNumber: true } } },
    });
  }

  // ── Erasure ────────────────────────────────────────────────────────────

  /**
   * The tenant's customer for an explicit id, soft-deleted or not.
   *
   * Deliberately no `deletedAt` filter: an erased row is soft-deleted, and a
   * repeated erase must find it again to answer "already erased" instead of
   * a 404. The phone tombstone, not `deletedAt`, is the erased marker.
   */
  async findCustomerForErasure(
    userId: string,
    customerId: string,
    tx?: Prisma.TransactionClient,
  ) {
    const uid = toUuidOrNull(userId);
    const cid = toUuidOrNull(customerId);
    if (!uid || !cid) return null;
    const db = tx ?? this.prisma;
    return db.customer.findFirst({ where: { id: cid, userId: uid } });
  }

  /**
   * Overwrites the personal columns and soft-deletes the row.
   *
   * The unique `[userId, phone]` pair is freed because the stored phone
   * becomes the erased tombstone, so the same phone can be registered again.
   * The tombstone guard makes a concurrent erase lose here (count 0) instead
   * of rewriting the row and producing a second audit entry.
   */
  async anonymizeCustomer(
    userId: string,
    customerId: string,
    erasedAt: Date,
    tx?: Prisma.TransactionClient,
  ): Promise<number> {
    const db = tx ?? this.prisma;
    const { count } = await db.customer.updateMany({
      where: {
        id: customerId,
        userId,
        phone: { not: { startsWith: ERASED_PHONE_PREFIX } },
      },
      data: {
        name: ERASED_CUSTOMER_NAME,
        phone: `erased:${customerId}`,
        // #209: the email address is personal data too; the phone tombstone
        // is not the only column that must not survive an erasure.
        email: null,
        notes: '',
        preferences: Prisma.DbNull,
        deletedAt: erasedAt,
      },
    });
    return count;
  }

  /**
   * Anonymizes the orders that carried this customer: the FK when it exists,
   * or the unlinked order that stored the same phone. Financial columns,
   * items and status history are untouched.
   */
  async anonymizeOrdersOfCustomer(
    userId: string,
    customerId: string,
    phone: string,
    tx?: Prisma.TransactionClient,
  ): Promise<number> {
    const db = tx ?? this.prisma;
    const { count } = await db.order.updateMany({
      where: this.customerMatch(userId, customerId, phone),
      data: {
        customerName: ERASED_CUSTOMER_NAME,
        customerPhone: '',
        notes: '',
        // Link previously unlinked same-phone orders to the tombstoned
        // customer so replay counts them by customerId (#569).
        customerId,
      },
    });
    return count;
  }

  /**
   * Clears the stored phone on the debts of the erased customer and links
   * previously unlinked same-phone debts to it (#569), exactly as the order
   * anonymizer above, so replay counts stay stable.
   */
  async anonymizeDebtsOfCustomer(
    userId: string,
    customerId: string,
    phone: string,
    tx?: Prisma.TransactionClient,
  ): Promise<number> {
    const db = tx ?? this.prisma;
    const { count } = await db.customerDebt.updateMany({
      where: this.customerMatch(userId, customerId, phone),
      data: { customerPhone: '', customerId },
    });
    return count;
  }

  /**
   * The financial rows that stay after the erasure. Counted before the
   * anonymizing writes so the phone half of the match is still readable.
   *
   * Every count uses the same `customerMatch` predicate the anonymizers use:
   * an unlinked same-phone order is anonymized, so it must be reported too,
   * and the numbers stay consistent between the write and its replay.
   */
  async countRetainedFinancial(
    tx: Prisma.TransactionClient,
    userId: string,
    customerId: string,
    phone: string,
  ): Promise<RetainedFinancial> {
    const match = this.customerMatch(userId, customerId, phone);
    const [orders, customerDebts, orderItems] = await Promise.all([
      tx.order.count({ where: match }),
      tx.customerDebt.count({ where: match }),
      tx.orderItem.count({ where: { order: match } }),
    ]);
    return { orders, customerDebts, orderItems };
  }

  /**
   * Tombstones the recipient of every campaign dispatch of the erased
   * customer, in the caller's erasure transaction (#209).
   *
   * The `SetNull` FK never fires for a soft-deleted customer, so without this
   * the raw phone or email would survive the erasure inside
   * `campaign_dispatches.recipient`. `erased:<dispatchId>` is unique per row,
   * so the `[campaignId, recipient]` unique index stays satisfied even when
   * one campaign has several erased recipients - unlike `''`.
   */
  async anonymizeDispatchesOfCustomer(
    userId: string,
    customerId: string,
    tx: Prisma.TransactionClient,
  ): Promise<number> {
    const uid = toUuidOrNull(userId);
    const cid = toUuidOrNull(customerId);
    if (!uid || !cid) return 0;
    return tx.$executeRaw`
      UPDATE campaign_dispatches
      SET recipient = 'erased:' || id::text,
          "updatedAt" = now()
      WHERE "userId" = ${uid}::uuid AND "customerId" = ${cid}::uuid
    `;
  }

  // ── Retention purge ────────────────────────────────────────────────────

  /** The oldest conversation ids past the window, one bounded batch. */
  async findStaleConversationIds(
    userId: string,
    cutoff: Date,
    take: number,
  ): Promise<string[]> {
    const rows = await this.prisma.assistantConversation.findMany({
      where: { userId, updatedAt: { lt: cutoff } },
      orderBy: { updatedAt: 'asc' },
      take,
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  /** Deletes whole threads; their turns cascade. Tenant-scoped again. */
  async deleteConversations(
    userId: string,
    ids: string[],
    tx?: Prisma.TransactionClient,
  ): Promise<number> {
    if (ids.length === 0) return 0;
    const db = tx ?? this.prisma;
    const { count } = await db.assistantConversation.deleteMany({
      where: { id: { in: ids }, userId },
    });
    return count;
  }

  /**
   * The oldest finalized orders of one tenant that still carry personal
   * data. Only financial rows in a final status are eligible, and a row that
   * is already tombstoned no longer matches, which is what makes a second
   * run write nothing.
   */
  async findStaleOrderIds(
    userId: string,
    cutoff: Date,
    take: number,
  ): Promise<string[]> {
    const rows = await this.prisma.order.findMany({
      where: {
        userId,
        createdAt: { lt: cutoff },
        status: { in: FINAL_ORDER_STATUSES },
        ...orderPiiPresent(),
      },
      orderBy: { createdAt: 'asc' },
      take,
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  /**
   * Tombstones the personal columns of the given orders, never deletes.
   *
   * The personal-data predicate is repeated here: if another runner already
   * anonymized this batch (a lost or expired claim), the update matches no
   * row, returns 0 and the caller writes no second audit row.
   */
  async anonymizeOrdersByIds(
    userId: string,
    ids: string[],
    tx?: Prisma.TransactionClient,
  ): Promise<number> {
    if (ids.length === 0) return 0;
    const db = tx ?? this.prisma;
    const { count } = await db.order.updateMany({
      where: { id: { in: ids }, userId, ...orderPiiPresent() },
      data: {
        customerName: ERASED_CUSTOMER_NAME,
        customerPhone: '',
        notes: '',
      },
    });
    return count;
  }

  /** `[tenant, customerId]` or the unlinked order that stored the phone. */
  private customerMatch(userId: string, customerId: string, phone: string) {
    return {
      userId,
      OR: [{ customerId }, { customerId: null, customerPhone: phone }],
    };
  }
}
