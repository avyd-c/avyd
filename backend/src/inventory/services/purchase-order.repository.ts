import { Injectable } from '@nestjs/common';
import type {
  Prisma,
  PurchaseOrderItem,
  PurchaseOrderReceipt,
} from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { toUuidOrNull } from '../../common/utils/uuid';
import type { PurchaseOrderStatus } from '../inventory.constants';

/**
 * The header and its lines: every read of a purchase order needs both, and
 * the lines keep the order the tenant entered them in.
 */
const PURCHASE_ORDER_INCLUDE = {
  items: { orderBy: { sortOrder: 'asc' } },
} satisfies Prisma.PurchaseOrderInclude;

/** One purchase order with its lines, exactly as stored. */
export type PurchaseOrderRow = Prisma.PurchaseOrderGetPayload<{
  include: typeof PURCHASE_ORDER_INCLUDE;
}>;

/** One line of a new purchase order; ids are resolved by the service. */
export interface PurchaseOrderItemCreateInput {
  itemId: string;
  itemNameSnapshot: string;
  unit: string;
  orderedQty: number;
  unitPrice: number;
  sortOrder: number;
}

/** What a draft creation writes. `ownerId` is the tenant and is explicit. */
export interface PurchaseOrderCreateInput {
  ownerId: string;
  supplierId: string;
  supplierNameSnapshot: string;
  notes: string;
  expectedAt: Date | null;
  items: PurchaseOrderItemCreateInput[];
}

/** One page's filter; every narrowing is tenant-scoped by `list`. */
export interface PurchaseOrderListOptions {
  status?: PurchaseOrderStatus;
  supplierId?: string;
  search?: string;
  skip: number;
  limit: number;
}

/** The inventory columns a purchase-order line is validated against. */
export interface InventoryItemSnapshot {
  id: string;
  name: string;
  baseUnit: string;
}

/**
 * All Prisma access for the PurchaseOrder aggregate (#204).
 *
 * Every read and write puts `ownerId` (the tenant) in the `where`, so a
 * foreign row comes back as `null`/no rows and the service reports it as 404.
 * No HTTP exceptions are thrown here.
 */
@Injectable()
export class PurchaseOrderRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(input: PurchaseOrderCreateInput): Promise<PurchaseOrderRow> {
    return this.prisma.purchaseOrder.create({
      data: {
        ownerId: input.ownerId,
        supplierId: input.supplierId,
        supplierNameSnapshot: input.supplierNameSnapshot,
        notes: input.notes,
        expectedAt: input.expectedAt,
        items: {
          create: input.items.map((line) => ({
            itemId: line.itemId,
            itemNameSnapshot: line.itemNameSnapshot,
            unit: line.unit,
            orderedQty: line.orderedQty,
            unitPrice: line.unitPrice,
            sortOrder: line.sortOrder,
          })),
        },
      },
      include: PURCHASE_ORDER_INCLUDE,
    });
  }

  /**
   * One purchase order of this tenant, or null. A malformed id is absent
   * rather than a PostgreSQL `22P02`.
   */
  async findOwnedById(
    ownerId: string,
    id: string,
    tx?: Prisma.TransactionClient,
  ): Promise<PurchaseOrderRow | null> {
    const uid = toUuidOrNull(ownerId);
    const pid = toUuidOrNull(id);
    if (!uid || !pid) return null;
    const db = tx ?? this.prisma;
    return db.purchaseOrder.findFirst({
      where: { id: pid, ownerId: uid },
      include: PURCHASE_ORDER_INCLUDE,
    });
  }

  /** One bounded page of the tenant's purchase orders, newest first. */
  async list(
    ownerId: string,
    opts: PurchaseOrderListOptions,
  ): Promise<{ items: PurchaseOrderRow[]; total: number }> {
    const uid = toUuidOrNull(ownerId);
    if (!uid) return { items: [], total: 0 };

    const where: Prisma.PurchaseOrderWhereInput = { ownerId: uid };
    if (opts.status) where.status = opts.status;
    if (opts.supplierId) {
      const supplierId = toUuidOrNull(opts.supplierId);
      if (!supplierId) return { items: [], total: 0 };
      where.supplierId = supplierId;
    }
    const search = opts.search?.trim();
    if (search) {
      where.supplierNameSnapshot = { contains: search, mode: 'insensitive' };
    }

    const [items, total] = await Promise.all([
      this.prisma.purchaseOrder.findMany({
        where,
        include: PURCHASE_ORDER_INCLUDE,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: opts.skip,
        take: opts.limit,
      }),
      this.prisma.purchaseOrder.count({ where }),
    ]);
    return { items, total };
  }

  /**
   * Edits the header of one DRAFT order. The status predicate is part of the
   * write, so an order approved between the service's read and this call is
   * never edited; null means nothing matched.
   */
  async updateDraftHeader(
    ownerId: string,
    id: string,
    data: Prisma.PurchaseOrderUpdateManyMutationInput,
  ): Promise<PurchaseOrderRow | null> {
    const uid = toUuidOrNull(ownerId);
    const pid = toUuidOrNull(id);
    if (!uid || !pid) return null;
    const { count } = await this.prisma.purchaseOrder.updateMany({
      where: { id: pid, ownerId: uid, status: 'draft' },
      data,
    });
    if (count === 0) return null;
    return this.findOwnedById(uid, pid);
  }

  /**
   * Atomic lifecycle claim: moves the order only while it is still in one of
   * `from`, so two concurrent approvals (or a cancel racing a receive) cannot
   * both win. Returns the number of rows claimed, 0 or 1.
   */
  async claimStatus(
    ownerId: string,
    id: string,
    from: readonly PurchaseOrderStatus[],
    data: Prisma.PurchaseOrderUpdateManyMutationInput,
  ): Promise<number> {
    const uid = toUuidOrNull(ownerId);
    const pid = toUuidOrNull(id);
    if (!uid || !pid) return 0;
    const { count } = await this.prisma.purchaseOrder.updateMany({
      where: { id: pid, ownerId: uid, status: { in: [...from] } },
      data,
    });
    return count;
  }

  /** Hard delete of one DRAFT order (lines cascade); false when not matched. */
  async deleteDraft(ownerId: string, id: string): Promise<boolean> {
    const uid = toUuidOrNull(ownerId);
    const pid = toUuidOrNull(id);
    if (!uid || !pid) return false;
    const { count } = await this.prisma.purchaseOrder.deleteMany({
      where: { id: pid, ownerId: uid, status: 'draft' },
    });
    return count > 0;
  }

  /**
   * The inventory item a line will receive into, scoped to the tenant: a
   * foreign or soft-deleted item reads as absent, exactly like the stock-in
   * path's own lookup.
   */
  async findInventoryItem(
    ownerId: string,
    itemId: string,
  ): Promise<InventoryItemSnapshot | null> {
    const uid = toUuidOrNull(ownerId);
    const iid = toUuidOrNull(itemId);
    if (!uid || !iid) return null;
    return this.prisma.inventoryItem.findFirst({
      where: { id: iid, userId: uid, isDeleted: false },
      select: { id: true, name: true, baseUnit: true },
    });
  }

  /**
   * Takes the purchase-order row lock for the rest of the transaction, so
   * concurrent receipts against the same order serialize before either reads
   * the open quantities or recomputes the status.
   */
  async lockPurchaseOrder(
    id: string,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    await tx.$queryRaw`SELECT id FROM purchase_orders WHERE id = ${id}::uuid FOR UPDATE`;
  }

  /** The applied delivery with this replay key, or null (idempotency read). */
  async findReceipt(
    purchaseOrderId: string,
    idempotencyKey: string,
    tx?: Prisma.TransactionClient,
  ): Promise<PurchaseOrderReceipt | null> {
    const pid = toUuidOrNull(purchaseOrderId);
    if (!pid) return null;
    const db = tx ?? this.prisma;
    return db.purchaseOrderReceipt.findUnique({
      where: {
        purchaseOrderId_idempotencyKey: {
          purchaseOrderId: pid,
          idempotencyKey,
        },
      },
    });
  }

  /**
   * Claims the replay key inside the caller's transaction. The unique
   * [purchaseOrderId, idempotencyKey] index is what makes a concurrent retry
   * fail here, before any stock write.
   */
  async createReceipt(
    purchaseOrderId: string,
    idempotencyKey: string,
    tx: Prisma.TransactionClient,
  ): Promise<PurchaseOrderReceipt> {
    return tx.purchaseOrderReceipt.create({
      data: { purchaseOrderId, idempotencyKey },
    });
  }

  /** Freezes the applied lines on the receipt (a replay echoes them). */
  async finishReceipt(
    id: string,
    lines: Prisma.InputJsonValue,
    tx: Prisma.TransactionClient,
  ): Promise<PurchaseOrderReceipt> {
    return tx.purchaseOrderReceipt.update({ where: { id }, data: { lines } });
  }

  /**
   * Adds a received quantity under a SQL guard: the row is only updated while
   * `receivedQty + qty` stays within `orderedQty`, so two receipts of the same
   * open quantity can never both succeed. Returns rows updated (0 or 1).
   */
  async incrementReceived(
    purchaseOrderItemId: string,
    qty: number,
    tx: Prisma.TransactionClient,
  ): Promise<number> {
    return tx.$executeRaw`
      UPDATE purchase_order_items
      SET "receivedQty" = "receivedQty" + ${qty},
          "updatedAt" = now()
      WHERE id = ${purchaseOrderItemId}::uuid
        AND "receivedQty" + ${qty} <= "orderedQty" + 0.000000001
    `;
  }

  /** The order's lines as the transaction currently sees them. */
  async listItems(
    purchaseOrderId: string,
    tx: Prisma.TransactionClient,
  ): Promise<PurchaseOrderItem[]> {
    return tx.purchaseOrderItem.findMany({
      where: { purchaseOrderId },
      orderBy: { sortOrder: 'asc' },
    });
  }

  /** Writes the recomputed lifecycle status (the order row is already locked). */
  async updateStatus(
    id: string,
    status: PurchaseOrderStatus,
    extra: Prisma.PurchaseOrderUpdateManyMutationInput,
    tx: Prisma.TransactionClient,
  ): Promise<number> {
    const { count } = await tx.purchaseOrder.updateMany({
      where: { id },
      data: { status, ...extra },
    });
    return count;
  }
}
