import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  Prisma,
  PurchaseOrderItem,
  PurchaseOrderReceipt,
} from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  isForeignKeyViolation,
  isUniqueViolation,
} from '../../common/prisma/prisma-errors';
import {
  RECEIVABLE_PURCHASE_ORDER_STATUSES,
  type PurchaseOrderStatus,
} from '../inventory.constants';
import { CreatePurchaseOrderDto } from '../dto/create-purchase-order.dto';
import { ListPurchaseOrdersDto } from '../dto/list-purchase-orders.dto';
import {
  CancelPurchaseOrderDto,
  PurchaseOrderIdDto,
} from '../dto/purchase-order-action.dto';
import {
  ReceivePurchaseOrderDto,
  ReceivePurchaseOrderLineDto,
} from '../dto/receive-purchase-order.dto';
import { UpdatePurchaseOrderDto } from '../dto/update-purchase-order.dto';
import { InventoryService } from './inventory.service';
import {
  PurchaseOrderRepository,
  type PurchaseOrderItemCreateInput,
  type PurchaseOrderRow,
} from './purchase-order.repository';
import { SupplierRepository } from './supplier.repository';
import {
  assertSameUnitType,
  normalizeUnit,
  withUnitErrors,
} from './unit-conversion.service';

const EPS = 1e-9;

/** Statuses a cancel may still claim: no stock has arrived in either. */
const CANCELLABLE_STATUSES = ['draft', 'approved'] as const;

/**
 * Raised when the idempotency claim loses a race: another request with the
 * same key already committed its receipt, so this transaction rolls back
 * before any stock write and the winner's result is replayed.
 */
class ReceiptReplayError extends Error {}

/** One purchase-order line on the wire, with its remaining quantity. */
export interface PurchaseOrderItemResponse {
  id: string;
  itemId: string;
  itemName: string;
  unit: string;
  orderedQty: number;
  receivedQty: number;
  remainingQty: number;
  /** Price per ONE `unit`, the same unit as `orderedQty`. */
  unitPrice: number;
  lineTotal: number;
  sortOrder: number;
}

/** One purchase order on the wire; the tenant key stays internal. */
export interface PurchaseOrderResponse {
  id: string;
  supplierId: string | null;
  supplierName: string;
  status: PurchaseOrderStatus;
  notes: string;
  expectedAt: Date | null;
  approvedAt: Date | null;
  receivedAt: Date | null;
  cancelledAt: Date | null;
  cancelReason: string;
  itemCount: number;
  /** Sum of `orderedQty * unitPrice` over the lines. */
  totalAmount: number;
  /** The part of `totalAmount` that has actually arrived. */
  receivedAmount: number;
  items: PurchaseOrderItemResponse[];
  createdAt: Date;
  updatedAt: Date;
}

/** One frozen line of an applied delivery. */
export interface PurchaseOrderReceiptLineResponse {
  purchaseOrderItemId: string;
  itemId: string;
  qty: number;
  batchId: string;
  transactionId: string;
}

/** The applied delivery; on a replay this is the first call's frozen result. */
export interface PurchaseOrderReceiptResponse {
  id: string;
  idempotencyKey: string;
  receivedAt: Date;
  lines: PurchaseOrderReceiptLineResponse[];
}

export interface ReceivePurchaseOrderResponse {
  purchaseOrder: PurchaseOrderResponse;
  receipt: PurchaseOrderReceiptResponse;
  /** True when the same idempotency key was answered from the receipt. */
  replayed: boolean;
}

/**
 * Purchasing orchestration (#204): suppliers of one tenant, purchase orders
 * through draft → approved → received (partial receipts allowed) → cancelled.
 *
 * Ownership is reported as absence, never `Forbidden`: every aggregate read is
 * tenant-scoped in the repositories, so another business's id answers 404
 * with the same key as a missing one.
 *
 * Receiving is the multi-write invariant: the receipt claim, the STOCK_IN
 * batch/transaction pair, the denormalized stock level and the line/status
 * updates all run in ONE `prisma.$transaction`. The receipt's unique
 * [purchaseOrderId, idempotencyKey] claim is written first, so a retried
 * delivery rolls back before it can double stock.
 */
@Injectable()
export class PurchaseOrderService {
  constructor(
    private readonly purchaseOrderRepo: PurchaseOrderRepository,
    private readonly supplierRepo: SupplierRepository,
    private readonly inventoryService: InventoryService,
    private readonly prisma: PrismaService,
  ) {}

  // ------------------------------------------------------------------ writes

  async create(ownerId: string, dto: CreatePurchaseOrderDto) {
    const supplier = await this.supplierRepo.findOwnedById(
      ownerId,
      dto.supplierId,
    );
    if (!supplier) throw new NotFoundException('inventory.supplier_not_found');

    const lines: PurchaseOrderItemCreateInput[] = [];
    for (const [index, line] of dto.items.entries()) {
      const item = await this.purchaseOrderRepo.findInventoryItem(
        ownerId,
        line.itemId,
      );
      if (!item) throw new NotFoundException('inventory.item_not_found');
      if (!Number.isFinite(line.qty) || line.qty <= 0) {
        throw new BadRequestException('inventory.invalid_quantity');
      }
      if (!Number.isFinite(line.unitPrice) || line.unitPrice < 0) {
        throw new BadRequestException('inventory.invalid_price');
      }
      // The ordered unit must be convertible to the item's base unit, exactly
      // like the stock-in the receipt will eventually run.
      const unit = withUnitErrors(() => {
        assertSameUnitType(line.unit, item.baseUnit);
        return normalizeUnit(line.unit);
      });
      lines.push({
        itemId: item.id,
        itemNameSnapshot: item.name,
        unit,
        orderedQty: line.qty,
        unitPrice: line.unitPrice,
        sortOrder: index,
      });
    }

    let created: PurchaseOrderRow;
    try {
      created = await this.purchaseOrderRepo.create({
        ownerId,
        supplierId: supplier.id,
        supplierNameSnapshot: supplier.name,
        notes: dto.notes ?? '',
        expectedAt: this.parseOptionalDate(dto.expectedAt),
        items: lines,
      });
    } catch (err) {
      // The supplier was deleted between the ownership read and the insert:
      // the FK is the authority, and it still answers 404, never a 500.
      if (isForeignKeyViolation(err)) {
        throw new NotFoundException('inventory.supplier_not_found');
      }
      throw err;
    }
    return this.toResponse(created);
  }

  async update(ownerId: string, dto: UpdatePurchaseOrderDto) {
    const order = await this.findOwned(ownerId, dto.purchaseOrderId);
    if (order.status !== 'draft') {
      throw new ConflictException('inventory.purchase_order_not_editable');
    }
    const hasChange =
      dto.supplierId !== undefined ||
      dto.notes !== undefined ||
      dto.expectedAt !== undefined;
    if (!hasChange) {
      throw new BadRequestException('inventory.no_fields_submitted');
    }
    let supplier: { id: string; name: string } | undefined;
    if (dto.supplierId !== undefined) {
      const found = await this.supplierRepo.findOwnedById(
        ownerId,
        dto.supplierId,
      );
      if (!found) throw new NotFoundException('inventory.supplier_not_found');
      supplier = found;
    }

    let updated: PurchaseOrderRow | null;
    try {
      updated = await this.purchaseOrderRepo.updateDraftHeader(
        ownerId,
        order.id,
        {
          ...(supplier
            ? {
                supplierId: supplier.id,
                supplierNameSnapshot: supplier.name,
              }
            : {}),
          ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
          ...(dto.expectedAt !== undefined
            ? { expectedAt: this.parseOptionalDate(dto.expectedAt) }
            : {}),
        },
      );
    } catch (err) {
      // The supplier was deleted between the ownership read and the write:
      // the FK is the authority, and it still answers 404, never a 500.
      if (isForeignKeyViolation(err)) {
        throw new NotFoundException('inventory.supplier_not_found');
      }
      throw err;
    }
    if (!updated) {
      // Lost a race with an approve/delete: report the current truth.
      return this.throwLostClaim(
        ownerId,
        order.id,
        'inventory.purchase_order_not_editable',
      );
    }
    return this.toResponse(updated);
  }

  async approve(ownerId: string, dto: PurchaseOrderIdDto) {
    const order = await this.findOwned(ownerId, dto.purchaseOrderId);
    if (order.status !== 'draft') {
      throw new ConflictException('inventory.purchase_order_not_approvable');
    }
    const claimed = await this.purchaseOrderRepo.claimStatus(
      ownerId,
      order.id,
      ['draft'],
      { status: 'approved', approvedAt: new Date() },
    );
    if (claimed === 0) {
      await this.throwLostClaim(
        ownerId,
        order.id,
        'inventory.purchase_order_not_approvable',
      );
    }
    return this.toResponse(await this.findOwned(ownerId, order.id));
  }

  async cancel(ownerId: string, dto: CancelPurchaseOrderDto) {
    const order = await this.findOwned(ownerId, dto.purchaseOrderId);
    if (!this.isCancellable(order.status)) {
      throw new ConflictException('inventory.purchase_order_not_cancellable');
    }
    const claimed = await this.purchaseOrderRepo.claimStatus(
      ownerId,
      order.id,
      CANCELLABLE_STATUSES,
      {
        status: 'cancelled',
        cancelledAt: new Date(),
        cancelReason: dto.reason ?? '',
      },
    );
    if (claimed === 0) {
      await this.throwLostClaim(
        ownerId,
        order.id,
        'inventory.purchase_order_not_cancellable',
      );
    }
    return this.toResponse(await this.findOwned(ownerId, order.id));
  }

  async remove(ownerId: string, id: string): Promise<void> {
    const order = await this.findOwned(ownerId, id);
    if (order.status !== 'draft') {
      throw new ConflictException('inventory.purchase_order_not_deletable');
    }
    const deleted = await this.purchaseOrderRepo.deleteDraft(ownerId, order.id);
    if (!deleted) {
      await this.throwLostClaim(
        ownerId,
        order.id,
        'inventory.purchase_order_not_deletable',
      );
    }
  }

  // --------------------------------------------------------------- receiving

  /**
   * Applies one delivery. A PO of 10 units receiving 6 increases stock by 6
   * and leaves the order open for 4; the same idempotency key can never apply
   * the 6 twice.
   */
  async receive(
    ownerId: string,
    dto: ReceivePurchaseOrderDto,
    actorId: string,
  ): Promise<ReceivePurchaseOrderResponse> {
    const order = await this.findOwned(ownerId, dto.purchaseOrderId);

    // Replay: the delivery was already applied. Nothing is written, and the
    // first call's frozen lines are echoed back. The order is re-read after
    // the receipt lookup so the answer is not a pre-receipt snapshot.
    const existing = await this.purchaseOrderRepo.findReceipt(
      order.id,
      dto.idempotencyKey,
    );
    if (existing) {
      return this.replay(await this.findOwned(ownerId, order.id), existing);
    }

    if (!this.isReceivable(order.status)) {
      throw new ConflictException('inventory.purchase_order_not_receivable');
    }
    // Fast pre-check outside the transaction so a bad request never opens
    // one; the guarded increment inside is the authority under concurrency.
    const requested = this.aggregateLines(dto.items);
    this.assertLinesWithinOrder(order, requested);

    let replayWon = false;
    await this.prisma
      .$transaction(async (tx) => {
        // Serialize receipts of the same order before reading open quantities.
        await this.purchaseOrderRepo.lockPurchaseOrder(order.id, tx);

        // A concurrent retry of the same delivery may have committed while
        // this request waited for the lock. Its receipt is the answer, not a
        // stale-status conflict or an over-receive: replay it.
        const raced = await this.purchaseOrderRepo.findReceipt(
          order.id,
          dto.idempotencyKey,
          tx,
        );
        if (raced) throw new ReceiptReplayError();

        const locked = await this.purchaseOrderRepo.findOwnedById(
          ownerId,
          order.id,
          tx,
        );
        if (!locked) {
          throw new NotFoundException('inventory.purchase_order_not_found');
        }
        if (!this.isReceivable(locked.status)) {
          throw new ConflictException(
            'inventory.purchase_order_not_receivable',
          );
        }
        this.assertLinesWithinOrder(locked, requested);

        let receipt: PurchaseOrderReceipt;
        try {
          // The idempotency claim is written FIRST: a concurrent retry loses
          // on the unique index and rolls back before any stock write.
          receipt = await this.purchaseOrderRepo.createReceipt(
            locked.id,
            dto.idempotencyKey,
            tx,
          );
        } catch (err) {
          if (isUniqueViolation(err)) throw new ReceiptReplayError();
          throw err;
        }

        // Deduplicate and sum quantities per PO line before any stock write
        // (#563): one stock-in and one increment per distinct line.
        const firstDtoByLine = new Map<string, (typeof dto.items)[number]>();
        for (const entry of dto.items) {
          if (!firstDtoByLine.has(entry.purchaseOrderItemId)) {
            firstDtoByLine.set(entry.purchaseOrderItemId, entry);
          }
        }

        const applied: PurchaseOrderReceiptLineResponse[] = [];
        for (const [lineId, qty] of requested) {
          const lineDto = firstDtoByLine.get(lineId)!;
          const line = locked.items.find(
            (candidate) => candidate.id === lineId,
          );
          if (!line) {
            throw new NotFoundException(
              'inventory.purchase_order_item_not_found',
            );
          }
          // One stock-in per delivered line: same conversion, batch cost and
          // FIFO bookkeeping as a manual goods receipt, plus the provenance
          // link to this purchase-order line.
          const stock = await this.inventoryService.stockIn(
            ownerId,
            {
              itemId: line.itemId,
              qty,
              unit: line.unit,
              unitPrice: line.unitPrice,
              ...(lineDto.batchNumber
                ? { batchNumber: lineDto.batchNumber }
                : {}),
              ...(lineDto.expiryDate ? { expiryDate: lineDto.expiryDate } : {}),
              notes: `PO ${locked.id}`,
            },
            actorId,
            tx,
            {
              purchaseOrderItemId: line.id,
              referenceType: 'PURCHASE_ORDER',
              referenceId: locked.id,
            },
          );
          const incremented = await this.purchaseOrderRepo.incrementReceived(
            line.id,
            qty,
            tx,
          );
          if (incremented === 0) {
            throw new BadRequestException(
              'inventory.purchase_order_over_receive',
            );
          }
          applied.push({
            purchaseOrderItemId: line.id,
            itemId: line.itemId,
            qty,
            batchId: stock.batch.id,
            transactionId: stock.transaction.id,
          });
        }

        const lines = await this.purchaseOrderRepo.listItems(locked.id, tx);
        const fullyReceived = lines.every(
          (line) => line.receivedQty >= line.orderedQty - EPS,
        );
        await this.purchaseOrderRepo.updateStatus(
          locked.id,
          fullyReceived ? 'received' : 'partially_received',
          fullyReceived ? { receivedAt: new Date() } : {},
          tx,
        );
        await this.purchaseOrderRepo.finishReceipt(
          receipt.id,
          applied as unknown as Prisma.InputJsonValue,
          tx,
        );
      })
      .catch((err: unknown) => {
        if (err instanceof ReceiptReplayError) {
          replayWon = true;
          return;
        }
        throw err;
      });

    const receipt = await this.purchaseOrderRepo.findReceipt(
      order.id,
      dto.idempotencyKey,
    );
    if (!receipt) {
      throw new ConflictException('inventory.purchase_order_receive_conflict');
    }
    if (replayWon) {
      return this.replay(await this.findOwned(ownerId, order.id), receipt);
    }
    const fresh = await this.findOwned(ownerId, order.id);
    return {
      purchaseOrder: this.toResponse(fresh),
      receipt: this.toReceiptResponse(receipt),
      replayed: false,
    };
  }

  // ------------------------------------------------------------------- reads

  async list(ownerId: string, query: ListPurchaseOrdersDto) {
    const { items, total } = await this.purchaseOrderRepo.list(ownerId, {
      status: query.status,
      supplierId: query.supplierId,
      search: query.search,
      skip: (query.pageNumber - 1) * query.pageSize,
      limit: query.pageSize,
    });
    return { items: items.map((row) => this.toResponse(row)), total };
  }

  async getById(ownerId: string, id: string) {
    return this.toResponse(await this.findOwned(ownerId, id));
  }

  // ---------------------------------------------------------------- internal

  /** One owned order or the 404 key (foreign ids report identically). */
  private async findOwned(
    ownerId: string,
    id: string,
  ): Promise<PurchaseOrderRow> {
    const order = await this.purchaseOrderRepo.findOwnedById(ownerId, id);
    if (!order) {
      throw new NotFoundException('inventory.purchase_order_not_found');
    }
    return order;
  }

  /**
   * A lifecycle claim that matched nothing lost a race: report the current
   * truth (gone → 404, still there → the action's conflict key), never a 500.
   */
  private async throwLostClaim(
    ownerId: string,
    id: string,
    conflictKey: string,
  ): Promise<never> {
    const current = await this.purchaseOrderRepo.findOwnedById(ownerId, id);
    if (!current) {
      throw new NotFoundException('inventory.purchase_order_not_found');
    }
    throw new ConflictException(conflictKey);
  }

  private isReceivable(status: string): boolean {
    return (RECEIVABLE_PURCHASE_ORDER_STATUSES as readonly string[]).includes(
      status,
    );
  }

  private isCancellable(status: string): boolean {
    return (CANCELLABLE_STATUSES as readonly string[]).includes(status);
  }

  /**
   * Sums repeated lines of the same ordered item: two rows for one purchase
   * line are one delivery of the total, so the remaining-quantity check must
   * see the sum, not each row separately.
   */
  private aggregateLines(
    items: ReceivePurchaseOrderLineDto[],
  ): Map<string, number> {
    const totals = new Map<string, number>();
    for (const line of items) {
      if (!Number.isFinite(line.qty) || line.qty <= 0) {
        throw new BadRequestException('inventory.invalid_quantity');
      }
      totals.set(
        line.purchaseOrderItemId,
        (totals.get(line.purchaseOrderItemId) ?? 0) + line.qty,
      );
    }
    return totals;
  }

  /** Every requested line must exist on this order and fit in what is open. */
  private assertLinesWithinOrder(
    order: PurchaseOrderRow,
    requested: Map<string, number>,
  ): void {
    for (const [lineId, qty] of requested) {
      const line = order.items.find((candidate) => candidate.id === lineId);
      if (!line) {
        throw new NotFoundException('inventory.purchase_order_item_not_found');
      }
      if (qty > line.orderedQty - line.receivedQty + EPS) {
        throw new BadRequestException('inventory.purchase_order_over_receive');
      }
    }
  }

  private replay(
    order: PurchaseOrderRow,
    receipt: PurchaseOrderReceipt,
  ): ReceivePurchaseOrderResponse {
    return {
      purchaseOrder: this.toResponse(order),
      receipt: this.toReceiptResponse(receipt),
      replayed: true,
    };
  }

  private parseOptionalDate(value?: string): Date | null {
    if (value === undefined || value === null || value === '') return null;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      throw new BadRequestException('inventory.invalid_date');
    }
    return date;
  }

  private toReceiptResponse(
    receipt: PurchaseOrderReceipt,
  ): PurchaseOrderReceiptResponse {
    return {
      id: receipt.id,
      idempotencyKey: receipt.idempotencyKey,
      receivedAt: receipt.receivedAt,
      lines: Array.isArray(receipt.lines)
        ? (receipt.lines as unknown as PurchaseOrderReceiptLineResponse[])
        : [],
    };
  }

  private toItemResponse(line: PurchaseOrderItem): PurchaseOrderItemResponse {
    return {
      id: line.id,
      itemId: line.itemId,
      itemName: line.itemNameSnapshot,
      unit: line.unit,
      orderedQty: line.orderedQty,
      receivedQty: line.receivedQty,
      remainingQty: Math.max(0, line.orderedQty - line.receivedQty),
      unitPrice: line.unitPrice,
      lineTotal: line.orderedQty * line.unitPrice,
      sortOrder: line.sortOrder,
    };
  }

  private toResponse(row: PurchaseOrderRow): PurchaseOrderResponse {
    const items = row.items.map((line) => this.toItemResponse(line));
    return {
      id: row.id,
      supplierId: row.supplierId ?? null,
      supplierName: row.supplierNameSnapshot,
      status: row.status as PurchaseOrderStatus,
      notes: row.notes,
      expectedAt: row.expectedAt ?? null,
      approvedAt: row.approvedAt ?? null,
      receivedAt: row.receivedAt ?? null,
      cancelledAt: row.cancelledAt ?? null,
      cancelReason: row.cancelReason,
      itemCount: items.length,
      totalAmount: items.reduce((sum, line) => sum + line.lineTotal, 0),
      receivedAmount: items.reduce(
        (sum, line) => sum + line.receivedQty * line.unitPrice,
        0,
      ),
      items,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }
}
