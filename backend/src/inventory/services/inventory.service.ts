import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { Readable } from 'stream';
import type {
  InventoryItem,
  InventoryTransaction,
  Prisma,
  StockProposal,
} from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { toUuidOrNull } from '../../common/utils/uuid';
import {
  withWireId,
  withWireIds,
  type WithWireId,
} from '../../common/utils/wire';
import type { TransactionType } from '../inventory.constants';
import {
  assertSameUnitType,
  getBaseUnit,
  getUnitType,
  normalizeUnit,
  toBaseQuantity,
  unitErrorKey,
  withUnitErrors,
} from './unit-conversion.service';
import { allocateFifo, InsufficientStockError } from './fifo.service';
import {
  exportInventoryRows,
  type InventoryCsvItem,
} from './inventory-csv.service';
import { PlanLimitsService } from '../../subscription/services/plan-limits.service';
import { MessageService } from '../../messaging/services/message.service';
import { PushService } from '../../push/services/push.service';
import { AuditService } from '../../audit/services/audit.service';
import { CreateInventoryItemDto } from '../dto/create-inventory-item.dto';
import { UpdateInventoryItemDto } from '../dto/update-inventory-item.dto';
import { ImportInventoryDto } from '../dto/import-inventory.dto';
import { StockInDto } from '../dto/stock-in.dto';
import { ConsumeStockDto } from '../dto/consume-stock.dto';
import { AdjustStockDto } from '../dto/adjust-stock.dto';
import { CreateProposalDto } from '../dto/create-proposal.dto';
import { DecideProposalDto } from '../dto/decide-proposal.dto';
import { ListProposalsQueryDto } from '../dto/inventory-query.dto';

const EPS = 1e-9;

/** One page of the streamed CSV export. Nothing larger is buffered. */
const CSV_PAGE_SIZE = 500;

export type { TransactionType };

export interface ConsumeBaseInput {
  itemId: string;
  qtyBase: number;
  originalQty: number;
  originalUnit: string;
  type: TransactionType;
  referenceType?: string;
  referenceId?: string;
  notes?: string;
  createdBy: string;
}

export interface ConsumptionAllocation {
  batchId: string | null;
  qtyBase: number;
  unitCost: number;
  totalCost: number;
}

export interface ConsumptionResult {
  groupId: string;
  totalQtyBase: number;
  totalCost: number;
  allocations: ConsumptionAllocation[];
  balanceAfter: number;
}

/**
 * Provenance for a stock-in that is part of a larger aggregate (#204): the
 * purchase-order line the batch fulfils and the ledger reference. Absent for
 * a manual goods receipt, exactly as before.
 */
export interface StockInLink {
  purchaseOrderItemId?: string;
  referenceType?: string;
  referenceId?: string;
}

/**
 * One batch a previous consumption was taken from. A return credits these
 * exact rows: re-deriving the batches with FIFO would credit the wrong stock
 * at the wrong price, because the oldest batches are normally the depleted
 * ones by the time the reversal happens.
 */
export interface ReturnAllocation {
  /** Null for an oversell deficit: only `currentStock` was ever deducted. */
  batchId: string | null;
  qtyBase: number;
  unitCost: number;
}

export interface ReturnInput {
  itemId: string;
  /** Non-empty. The batches and prices recorded by the original consumption. */
  allocations: ReturnAllocation[];
  /**
   * Display-only ledger columns. Optional: a reversal knows the base quantity
   * and the item's base unit, which is what the ledger actually means.
   */
  originalQty?: number;
  originalUnit?: string;
  /** Audit anchor: the SALE reference this return reverses. */
  referenceType?: string;
  referenceId?: string;
  notes?: string;
  createdBy: string;
}

export interface ReturnResult {
  groupId: string;
  totalQtyBase: number;
  totalCost: number;
  allocations: ReturnAllocation[];
  balanceAfter: number;
}

/** Row outcome literals for the bulk import. Const array, never an enum. */
export const IMPORT_ROW_STATUSES = ['created', 'updated', 'failed'] as const;
export type ImportRowStatus = (typeof IMPORT_ROW_STATUSES)[number];

export interface ImportRowResult {
  index: number;
  status: ImportRowStatus;
  /** Present on created/updated rows: the item id. */
  itemId?: string;
  /** Echo of the row's `name`. */
  name?: string;
  /** Failed rows only: a bare i18n key, never a rendered sentence. */
  reason?: string;
}

export interface ImportManySummary {
  total: number;
  created: number;
  updated: number;
  failed: number;
}

export interface ImportManyResult {
  summary: ImportManySummary;
  results: ImportRowResult[];
}

/** A `namespace.key` string, never a rendered sentence or driver message. */
const BARE_I18N_KEY = /^[a-z][a-z0-9_]*(?:\.[a-z0-9_]+)+$/i;

/**
 * Normalizes an item-search term before it reaches the Prisma `contains`.
 * Item names are stored with the Persian glyphs, but a search typed on an
 * Arabic keyboard carries ي (U+064A) / ك (U+0643) instead of ی (U+06CC) /
 * ک (U+06A9), and may carry tatweel (U+0640) or loose spacing. Mapping those
 * variants onto the stored forms is what makes «يوسف كريمـ» find «یوسف کریم».
 * An all-whitespace / all-tatweel term normalizes to `''`, which the caller
 * treats as no filter at all.
 */
function normalizeItemSearch(term: string): string {
  // Escapes pin the codepoints: the Arabic and Persian glyphs are visually
  // near-identical, so literals here could silently match the wrong script.
  return term
    .replace(/\u064A/g, '\u06CC')
    .replace(/\u0643/g, '\u06A9')
    .replace(/\u0640/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * A failed import row carries a bare i18n key. HTTP exceptions already carry
 * one (`inventory.item_not_found`, …); unit-conversion failures map to their
 * own key so a mistyped unit is distinguishable from a bad quantity.
 */
function toImportFailureReason(err: unknown): string {
  const unitKey = unitErrorKey(err);
  if (unitKey) return unitKey;
  const message = err instanceof Error ? err.message : String(err);
  return BARE_I18N_KEY.test(message) ? message : 'inventory.invalid_quantity';
}

/**
 * Maps a stored proposal to the wire shape. The proposal response has always
 * carried `id` (never `_id`), so this stays a plain object.
 */
function mapProposal(doc: StockProposal) {
  return {
    id: doc.id,
    itemId: doc.itemId,
    itemNameSnapshot: doc.itemNameSnapshot,
    kind: doc.kind,
    qty: doc.qty,
    unit: doc.unit,
    unitPrice: doc.unitPrice ?? null,
    adjustmentDirection: doc.adjustmentDirection ?? null,
    notes: doc.notes ?? '',
    status: doc.status,
    proposedBy: doc.proposedByUserId ?? doc.proposedByEmployeeId ?? '',
    decidedBy: doc.decidedBy ?? null,
    decidedAt: doc.decidedAt ?? null,
    resultingGroupId: doc.resultingGroupId ?? null,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

/** Only the batch columns FIFO consumes; never a whole row. */
interface StockBatchSnapshot {
  id: string;
  remainingQty: number;
  unitCost: number;
  receivedAt: Date;
}

/** The item columns the low-stock inbox renders. */
interface LowStockItem {
  id: string;
  name: string;
  baseUnit: string;
  minStock: number;
}

/** One crossing held until the outer transaction that produced it commits. */
interface LowStockNotice {
  userId: string;
  item: LowStockItem;
  before: number;
  after: number;
}

@Injectable()
export class InventoryService {
  private readonly logger = new Logger(InventoryService.name);

  /**
   * Crossings raised inside an outer transaction, held until it commits (#24).
   * Keyed by the transaction client itself: it is unique per transaction, so
   * concurrent requests never share a queue, and a rolled-back transaction's
   * queue is unreachable and garbage-collected with its client.
   */
  private readonly pendingLowStock = new WeakMap<
    Prisma.TransactionClient,
    LowStockNotice[]
  >();

  constructor(
    private readonly prisma: PrismaService,
    private readonly planLimits: PlanLimitsService,
    // #206: stock adjustments append their audit row in the same transaction.
    // Required, like OrderService: a missing AuditModule must fail at
    // bootstrap instead of committing stock with no audit row.
    private readonly auditService: AuditService,
    @Optional() private readonly messageService?: MessageService,
    // #223: low-stock push after the stock transaction commits. Optional so
    // older manual constructions (specs) keep working; every driver of a
    // committed movement flushes through `flushLowStockInbox`.
    @Optional() private readonly pushService?: PushService,
  ) {}

  // ----------------------------------------------------------------- gates

  /**
   * The `inventory` capability: everything an owner does with their warehouse.
   *
   * One private helper so the feature literal is written once — a second
   * spelling of the same flag is a second place to forget it.
   */
  private async assertInventoryAllowed(userId: string): Promise<void> {
    await this.planLimits.assertFeatureAllowed(userId, 'inventory');
  }

  /**
   * The `receipts` capability.
   *
   * There is no separate receipt table in this codebase: a goods-receiving
   * receipt (رسپی ورود کالا) *is* a `stockIn`, so that one route is the whole
   * of it.
   */
  private async assertReceiptsAllowed(userId: string): Promise<void> {
    await this.planLimits.assertFeatureAllowed(userId, 'receipts');
  }

  // ----------------------------------------------------------------- actors

  /**
   * Splits one actor id into the two FK columns of an inventory ledger row
   * (#501).
   *
   * An owner/admin token is its own tenant (`actorId === ownerId`), so it
   * stays in the users column exactly as before. An employee token carries
   * `userId = employee.id` with the owner's id beside it; the employee id must
   * never reach a users FK, so it goes to the employee column instead. Every
   * ledger write resolves its actor here, so no call site can drift.
   */
  private actorColumns(
    ownerId: string,
    actorId?: string | null,
  ): { createdBy: string | null; createdByEmployeeId: string | null } {
    const actor = actorId ?? ownerId;
    return actor === ownerId
      ? { createdBy: ownerId, createdByEmployeeId: null }
      : { createdBy: null, createdByEmployeeId: actor };
  }

  /**
   * One ledger row on the wire (#501). `createdBy` keeps its single-id shape
   * by folding the employee column back into it, and the employee-only column
   * is dropped so an existing client never sees a new field.
   */
  private toTransactionWire(row: InventoryTransaction) {
    const { createdByEmployeeId: employeeActor, ...rest } = row;
    return withWireId({
      ...rest,
      createdBy: row.createdBy ?? employeeActor ?? null,
    });
  }

  // ------------------------------------------------------------------ setup

  private async findOwnedItem(userId: string, itemId: string) {
    return this.findItem(userId, itemId, false);
  }

  /**
   * `includeDeleted` exists for reversals only: soft-deleting an ingredient
   * must not strand stock that a live sale already deducted, or the sale it
   * belongs to could never be undone.
   */
  private async findItem(
    userId: string,
    itemId: string,
    includeDeleted: boolean,
  ) {
    const ownerId = toUuidOrNull(userId);
    const id = toUuidOrNull(itemId);
    if (!ownerId || !id) {
      throw new NotFoundException('inventory.item_not_found');
    }
    const item = await this.prisma.inventoryItem.findFirst({
      where: {
        id,
        userId: ownerId,
        ...(includeDeleted ? {} : { isDeleted: false }),
      },
    });
    if (!item) {
      throw new NotFoundException('inventory.item_not_found');
    }
    return item;
  }

  /**
   * Takes the item row lock for the rest of the transaction and returns the
   * authoritative stock level. Two consumptions of the same item therefore
   * serialize before either reads a batch, so the same batch quantity can
   * never be allocated twice. The sibling ledger / batch / denormalized-stock
   * writes all join the surrounding transaction.
   */
  private async lockItemStock(
    tx: Prisma.TransactionClient,
    itemId: string,
    userId: string,
  ): Promise<number> {
    const rows = await tx.$queryRaw<{ currentStock: number }[]>`
      SELECT "currentStock" FROM inventory_items
      WHERE id = ${itemId}::uuid
        AND "userId" = ${userId}::uuid
        AND "isDeleted" = false
      FOR UPDATE
    `;
    if (rows.length === 0) {
      throw new NotFoundException('inventory.item_not_found');
    }
    return rows[0].currentStock;
  }

  // ------------------------------------------------------------------ items

  async createItem(userId: string, dto: CreateInventoryItemDto) {
    await this.assertInventoryAllowed(userId);
    const { unitType, baseUnit, minStockBase } = withUnitErrors(() => {
      const canonical = normalizeUnit(dto.unit);
      const unitType = getUnitType(canonical);
      const baseUnit = getBaseUnit(canonical);
      const minUnit = dto.minStockUnit ?? dto.unit;
      assertSameUnitType(minUnit, canonical);
      // Zero is a valid threshold ("warn me only when it goes negative") and
      // `toBaseQuantity` rejects a non-positive quantity; keep it at zero.
      return {
        unitType,
        baseUnit,
        minStockBase:
          typeof dto.minStock === 'number' && dto.minStock > 0
            ? toBaseQuantity(dto.minStock, minUnit).qtyBase
            : 0,
      };
    });

    const item = await this.prisma.inventoryItem.create({
      data: {
        userId,
        name: dto.name,
        unitType,
        baseUnit,
        currentStock: 0,
        minStock: minStockBase,
        isActive: true,
        isDeleted: false,
        description: dto.description ?? '',
        allowNegative: dto.allowNegative ?? false,
      },
    });
    return withWireId(item);
  }

  async updateItem(userId: string, dto: UpdateInventoryItemDto) {
    await this.assertInventoryAllowed(userId);
    const item = await this.findOwnedItem(userId, dto.itemId);
    const data: Prisma.InventoryItemUpdateInput = {};
    if (dto.name !== undefined) data.name = dto.name;
    if (dto.description !== undefined) data.description = dto.description;
    if (dto.isActive !== undefined) data.isActive = dto.isActive;
    if (dto.allowNegative !== undefined) data.allowNegative = dto.allowNegative;
    if (dto.minStock !== undefined) {
      const minStock = dto.minStock;
      if (minStock > 0) {
        data.minStock = withUnitErrors(() => {
          const unit = dto.minStockUnit ?? item.baseUnit;
          assertSameUnitType(unit, item.baseUnit);
          return toBaseQuantity(minStock, unit).qtyBase;
        });
      } else {
        data.minStock = 0;
      }
    }
    if (Object.keys(data).length === 0) {
      throw new BadRequestException('inventory.no_fields_submitted');
    }
    const updated = await this.prisma.inventoryItem.update({
      where: { id: item.id },
      data,
    });
    return withWireId(updated);
  }

  async deleteItem(userId: string, itemId: string) {
    await this.assertInventoryAllowed(userId);
    const item = await this.findOwnedItem(userId, itemId);
    await this.prisma.inventoryItem.update({
      where: { id: item.id },
      data: { isDeleted: true, isActive: false },
    });
    return { id: item.id };
  }

  // ------------------------------------------------------------ bulk import

  /**
   * Bulk import (#112): one result per input row, in input order. A bad row
   * never aborts the batch — its exception becomes a `failed` entry carrying
   * the bare i18n key. Ownership is enforced per row inside
   * `createItem`/`updateItem` (`findOwnedItem` → `NotFoundException`, never
   * 403), so a foreign id reads as a failed row, not a rejection.
   */
  async importMany(
    userId: string,
    dto: ImportInventoryDto,
  ): Promise<ImportManyResult> {
    await this.assertInventoryAllowed(userId);
    const results: ImportRowResult[] = [];
    for (const [index, row] of dto.items.entries()) {
      try {
        if (!row.itemId) {
          const created = await this.createItem(userId, {
            name: row.name,
            unit: row.unit,
            minStock: row.minStock,
            minStockUnit: row.minStockUnit,
            description: row.description,
            allowNegative: row.allowNegative,
          });
          results.push({
            index,
            status: 'created',
            itemId: created.id,
            name: row.name,
          });
        } else {
          // `updateItem` has no `unit` field — the base unit is immutable —
          // so the row's unit is validated here for parity with the create
          // path (garbage fails the row) and otherwise only defaults
          // `minStockUnit`, which `updateItem` type-checks against the item.
          withUnitErrors(() => normalizeUnit(row.unit));
          const updated = await this.updateItem(userId, {
            itemId: row.itemId,
            name: row.name,
            minStock: row.minStock,
            minStockUnit: row.minStockUnit ?? row.unit,
            description: row.description,
            allowNegative: row.allowNegative,
          });
          results.push({
            index,
            status: 'updated',
            itemId: updated.id,
            name: row.name,
          });
        }
      } catch (err) {
        results.push({
          index,
          status: 'failed',
          name: row.name,
          reason: toImportFailureReason(err),
        });
      }
    }
    const created = results.filter((r) => r.status === 'created').length;
    const updated = results.filter((r) => r.status === 'updated').length;
    return {
      summary: {
        total: dto.items.length,
        created,
        updated,
        failed: results.length - created - updated,
      },
      results,
    };
  }

  async listItems(
    userId: string,
    query: {
      search?: string;
      lowStock?: boolean;
      includeInactive?: boolean;
      pageNumber?: number;
      pageSize?: number;
    } = {},
  ) {
    await this.assertInventoryAllowed(userId);
    const where: Prisma.InventoryItemWhereInput = {
      userId,
      isDeleted: false,
    };
    if (!query.includeInactive) where.isActive = true;
    // The guard stays on the normalized value: a term that is only padding
    // or tatweel normalizes to empty and applies no name filter, exactly
    // like an omitted search.
    const search = query.search ? normalizeItemSearch(query.search) : '';
    if (search) where.name = { contains: search, mode: 'insensitive' };
    if (query.lowStock) {
      // Column-to-column comparison is not expressible through the query
      // builder without a schema preview flag, so the ids are selected with a
      // parameterized query and the page is then read normally.
      const lowStock = await this.prisma.$queryRaw<{ id: string }[]>`
        SELECT id FROM inventory_items
        WHERE "userId" = ${userId}::uuid
          AND "isDeleted" = false
          AND "currentStock" <= "minStock"
      `;
      where.id = { in: lowStock.map((row) => row.id) };
    }
    // Validated and defaulted by `PaginationQueryDto`; the service layer
    // never clamps silently.
    const page = query.pageNumber ?? 1;
    const limit = query.pageSize ?? 20;
    const [items, total] = await Promise.all([
      this.prisma.inventoryItem.findMany({
        where,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.inventoryItem.count({ where }),
    ]);
    return { items: withWireIds(items), total, page, limit };
  }

  async getItemDetail(userId: string, itemId: string) {
    await this.assertInventoryAllowed(userId);
    const item = await this.findOwnedItem(userId, itemId);
    const [batches, transactions] = await Promise.all([
      this.prisma.stockBatch.findMany({
        where: { itemId: item.id, userId },
        orderBy: [{ receivedAt: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.inventoryTransaction.findMany({
        where: { itemId: item.id },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
    ]);
    const valuation = batches
      .filter((batch) => batch.remainingQty > EPS)
      .reduce(
        (acc, batch) => ({
          totalQty: acc.totalQty + batch.remainingQty,
          totalValue: acc.totalValue + batch.remainingQty * batch.unitCost,
        }),
        { totalQty: 0, totalValue: 0 },
      );
    return {
      item: withWireId(item),
      batches: withWireIds(batches),
      transactions: transactions.map((row) => this.toTransactionWire(row)),
      valuation,
    };
  }

  // ---------------------------------------------------------------- stock-in

  async stockIn(
    userId: string,
    dto: StockInDto,
    createdBy?: string,
    outerTx?: Prisma.TransactionClient,
    link?: StockInLink,
  ) {
    await this.assertReceiptsAllowed(userId);
    const item = await this.findOwnedItem(userId, dto.itemId);
    if (dto.qty === undefined || dto.qty === null || Number(dto.qty) <= 0) {
      throw new BadRequestException('inventory.invalid_quantity');
    }
    const qty = Number(dto.qty);
    const { qtyBase, originalUnit } = withUnitErrors(() => {
      assertSameUnitType(dto.unit, item.baseUnit);
      return {
        qtyBase: toBaseQuantity(qty, dto.unit).qtyBase,
        originalUnit: normalizeUnit(dto.unit),
      };
    });
    if (
      dto.unitPrice === undefined ||
      dto.unitPrice === null ||
      Number(dto.unitPrice) < 0
    ) {
      throw new BadRequestException('inventory.invalid_price');
    }
    // Price per base unit = total paid / base quantity (exact, no drift).
    const unitCost = (qty * Number(dto.unitPrice)) / qtyBase;
    const receivedAt = dto.receivedAt ? new Date(dto.receivedAt) : new Date();
    if (Number.isNaN(receivedAt.getTime())) {
      throw new BadRequestException('inventory.invalid_date');
    }
    const expiryDate = dto.expiryDate ? new Date(dto.expiryDate) : null;
    if (
      dto.expiryDate &&
      (expiryDate === null || Number.isNaN(expiryDate.getTime()))
    ) {
      throw new BadRequestException('inventory.invalid_date');
    }
    const originalQty = qty;
    const totalCost = qtyBase * unitCost;

    const run = async (tx: Prisma.TransactionClient) => {
      const startStock = await this.lockItemStock(tx, item.id, userId);
      const balanceAfter = startStock + qtyBase;
      const batch = await tx.stockBatch.create({
        data: {
          userId,
          itemId: item.id,
          batchNumber: dto.batchNumber ?? '',
          initialQty: qtyBase,
          remainingQty: qtyBase,
          originalQty,
          originalUnit,
          unitCost,
          totalCost,
          receivedAt,
          expiryDate,
          notes: dto.notes ?? '',
          isDepleted: false,
          // #204: a receipt from a purchase order links its batch back to the
          // ordered line; a manual stock-in leaves it null.
          ...(link?.purchaseOrderItemId
            ? { purchaseOrderItemId: link.purchaseOrderItemId }
            : {}),
        },
      });
      const transaction = await tx.inventoryTransaction.create({
        data: {
          userId,
          itemId: item.id,
          batchId: batch.id,
          type: 'STOCK_IN',
          direction: 'IN',
          qtyBase,
          baseUnit: item.baseUnit,
          originalQty,
          originalUnit,
          unitCost,
          totalCost,
          balanceAfter,
          groupId: null,
          referenceType: link?.referenceType ?? '',
          referenceId: link?.referenceId ?? '',
          itemNameSnapshot: item.name,
          notes: dto.notes ?? '',
          ...this.actorColumns(userId, createdBy),
        },
      });
      await tx.inventoryItem.update({
        where: { id: item.id },
        data: { currentStock: { increment: qtyBase } },
      });
      return {
        batch: withWireId(batch),
        transaction: this.toTransactionWire(transaction),
        balanceAfter,
      };
    };
    return outerTx ? run(outerTx) : this.prisma.$transaction(run);
  }

  // ------------------------------------------------------------- consumption

  /**
   * Public DTO entry-point (validates units, delegates to consumeBase).
   *
   * Deliberately ungated, along with `consumeBase` and `returnAllocations`: the
   * only callers are the order flow, which already gated on `orders`. A second
   * gate here would charge nothing extra — `assertFeatureAllowed` is a read —
   * but it would make every order depend on a warehouse flag the tenant may
   * legitimately not have paid for, and would refuse to give deducted stock
   * back on a cancellation.
   */
  async consume(
    userId: string,
    dto: ConsumeStockDto,
    createdBy?: string,
    outerTx?: Prisma.TransactionClient,
  ) {
    const item = await this.findOwnedItem(userId, dto.itemId);
    if (dto.qty === undefined || dto.qty === null || Number(dto.qty) <= 0) {
      throw new BadRequestException('inventory.invalid_quantity');
    }
    const qty = Number(dto.qty);
    const { qtyBase, originalUnit } = withUnitErrors(() => {
      assertSameUnitType(dto.unit, item.baseUnit);
      return {
        qtyBase: toBaseQuantity(qty, dto.unit).qtyBase,
        originalUnit: normalizeUnit(dto.unit),
      };
    });
    return this.consumeBase(
      userId,
      {
        itemId: item.id,
        qtyBase,
        originalQty: qty,
        originalUnit,
        type: dto.type,
        referenceType: dto.referenceType ?? '',
        referenceId: dto.referenceId ?? '',
        notes: dto.notes ?? '',
        createdBy: createdBy ?? userId,
      },
      outerTx,
    );
  }

  /**
   * Best-effort inbox copy and push when a decrease pushes stock to or below
   * the minimum (#110, #223). `MESSAGE_KINDS` has no `stock` kind, so the row
   * is filed as `info` — the body still names the item, which is what the
   * contract asserts.
   *
   * A crossing, not a level: only a decrease arriving from above the minimum
   * fires, so an already-low item stays quiet on later consumes and increases
   * never notify. Every failure is swallowed — the stock write already
   * succeeded, and neither channel may fail it.
   */
  private notifyLowStockInbox(
    userId: string,
    item: LowStockItem,
    before: number,
    after: number,
  ): void {
    if (!(before > item.minStock && after <= item.minStock)) return;
    this.notifyLowStockMessage(userId, item, after);
    this.notifyLowStockPush(userId, item, after);
  }

  /** Inbox half of one low-stock crossing; silent without a MessageService. */
  private notifyLowStockMessage(
    userId: string,
    item: LowStockItem,
    after: number,
  ): void {
    if (!this.messageService) return;
    const name = item.name;
    try {
      this.messageService
        .createMessage(userId, {
          title: `low stock: ${name}`,
          body: `${name} is at or below minimum stock: ${after} ${item.baseUnit} left (minimum ${item.minStock})`,
          kind: 'info',
        })
        .catch(() => {
          this.logger.warn(`low-stock inbox skipped for item ${name}`);
        });
    } catch {
      this.logger.warn(`low-stock inbox skipped for item ${name}`);
    }
  }

  /**
   * Push half of the same crossing (#223). Only reached through
   * `flushLowStockInbox` (or a movement that owns its transaction), so it runs
   * after the commit: a rolled-back movement never announces.
   */
  private notifyLowStockPush(
    userId: string,
    item: LowStockItem,
    after: number,
  ): void {
    if (!this.pushService) return;
    const name = item.name;
    try {
      this.pushService
        .notifyLowStock(userId, {
          id: item.id,
          name,
          currentStock: after,
          minStock: item.minStock,
          baseUnit: item.baseUnit,
        })
        .catch(() => {
          this.logger.warn(`low-stock push skipped for item ${name}`);
        });
    } catch {
      this.logger.warn(`low-stock push skipped for item ${name}`);
    }
  }

  /**
   * Holds a crossing until the outer transaction that produced it commits.
   *
   * Nothing is written from here: a rollback simply never flushes the queue,
   * so no false «low stock» message survives it (#24).
   */
  private queueLowStockInbox(
    tx: Prisma.TransactionClient,
    userId: string,
    item: LowStockItem,
    before: number,
    after: number,
  ): void {
    if (!this.messageService && !this.pushService) return;
    if (!(before > item.minStock && after <= item.minStock)) return;
    const notices = this.pendingLowStock.get(tx) ?? [];
    notices.push({ userId, item, before, after });
    this.pendingLowStock.set(tx, notices);
  }

  /**
   * Sends the low-stock notices (inbox + push) queued inside a transaction
   * that has now committed. Call it only after the commit succeeds: on a
   * rollback the queue must be dropped, never flushed.
   */
  flushLowStockInbox(tx: Prisma.TransactionClient): void {
    const notices = this.pendingLowStock.get(tx);
    if (!notices) return;
    this.pendingLowStock.delete(tx);
    for (const notice of notices) {
      this.notifyLowStockInbox(
        notice.userId,
        notice.item,
        notice.before,
        notice.after,
      );
    }
  }

  /**
   * Core FIFO consumption. Every batch touched gets its own transaction row
   * (shared `groupId`); costs come from the batches actually consumed.
   *
   * The item lock, both batch updates, the ledger rows and the denormalized
   * `currentStock` all live in one `$transaction`: a failure anywhere rolls
   * the whole movement back, and two concurrent consumers serialize on the
   * item row before either reads a batch.
   */
  async consumeBase(
    userId: string,
    input: ConsumeBaseInput,
    outerTx?: Prisma.TransactionClient,
  ): Promise<ConsumptionResult> {
    const item = await this.findOwnedItem(userId, input.itemId);
    let before = item.currentStock;

    const run = async (tx: Prisma.TransactionClient) => {
      const startStock = await this.lockItemStock(tx, item.id, userId);
      before = startStock;
      const batches = await tx.stockBatch.findMany({
        where: { itemId: item.id, remainingQty: { gt: 0 } },
        orderBy: [{ receivedAt: 'asc' }, { id: 'asc' }],
      });

      let allocations: ConsumptionAllocation[];
      try {
        const fifo = allocateFifo(
          batches.map((batch) => ({
            batchId: batch.id,
            remainingQty: batch.remainingQty,
            unitCost: batch.unitCost,
            receivedAt: batch.receivedAt,
          })),
          input.qtyBase,
        );
        allocations = fifo.allocations.map((allocation) => ({
          batchId: allocation.batchId,
          qtyBase: allocation.qty,
          unitCost: allocation.unitCost,
          totalCost: allocation.totalCost,
        }));
      } catch (err) {
        if (err instanceof InsufficientStockError && item.allowNegative) {
          allocations = this.buildOversellAllocations(batches, input.qtyBase);
        } else if (err instanceof InsufficientStockError) {
          // Bare key only: the filter renders it in the request language.
          // The requested/available counts stay server-side (logs), never on
          // the wire — they are operational detail, not a user message.
          throw new BadRequestException('inventory.insufficient_stock');
        } else {
          throw err;
        }
      }

      const groupId = randomUUID();
      const totalCost = allocations.reduce(
        (sum, allocation) => sum + allocation.totalCost,
        0,
      );
      let running = startStock;
      const rows: Prisma.InventoryTransactionCreateManyInput[] =
        allocations.map((allocation) => {
          running -= allocation.qtyBase;
          return {
            userId,
            itemId: item.id,
            batchId: allocation.batchId,
            type: input.type,
            direction: 'OUT',
            qtyBase: allocation.qtyBase,
            baseUnit: item.baseUnit,
            originalQty: input.originalQty,
            originalUnit: input.originalUnit,
            unitCost: allocation.unitCost,
            totalCost: allocation.totalCost,
            balanceAfter: running,
            groupId,
            referenceType: input.referenceType ?? '',
            referenceId: input.referenceId ?? '',
            itemNameSnapshot: item.name,
            notes: input.notes ?? '',
            ...this.actorColumns(userId, input.createdBy),
          };
        });
      await tx.inventoryTransaction.createMany({ data: rows });

      const groupedRemaining = new Map(
        batches.map((batch) => [batch.id, batch.remainingQty]),
      );
      for (const allocation of allocations) {
        if (!allocation.batchId) continue;
        const available = groupedRemaining.get(allocation.batchId) ?? 0;
        // An oversell deficit has no batch id: it is priced at the newest batch
        // but only moves the item's `currentStock`, so no batch is decremented
        // for it. PostgreSQL enforces `remainingQty >= 0` regardless.
        const take = Math.max(0, Math.min(available, allocation.qtyBase));
        if (take <= EPS) continue;
        const newRemaining = available - take;
        groupedRemaining.set(allocation.batchId, newRemaining);
        await tx.stockBatch.update({
          where: { id: allocation.batchId },
          data: {
            remainingQty: { decrement: take },
            isDepleted: newRemaining <= EPS,
          },
        });
      }
      await tx.inventoryItem.update({
        where: { id: item.id },
        data: { currentStock: { decrement: input.qtyBase } },
      });

      return {
        groupId,
        totalQtyBase: input.qtyBase,
        totalCost,
        allocations,
        balanceAfter: running,
      };
    };
    const result = outerTx
      ? await run(outerTx)
      : await this.prisma.$transaction(run);
    // Inside an outer transaction the write is not durable yet: hold the
    // notice and let the transaction's owner release it after the commit.
    if (outerTx) {
      this.queueLowStockInbox(
        outerTx,
        userId,
        item,
        before,
        result.balanceAfter,
      );
    } else {
      this.notifyLowStockInbox(userId, item, before, result.balanceAfter);
    }
    return result;
  }

  /**
   * Oversell plan for `allowNegative` items: take everything available via
   * FIFO, then record the deficit with no batch id at the newest batch's cost
   * so the ledger still shows a real per-unit price for every gram. The batch
   * id must stay null: no stock was deducted from that batch, and a cancel
   * would otherwise credit it with phantom stock.
   */
  private buildOversellAllocations(
    batches: StockBatchSnapshot[],
    qtyBase: number,
  ): ConsumptionAllocation[] {
    const ordered = [...batches].sort(
      (a, b) => a.receivedAt.getTime() - b.receivedAt.getTime(),
    );
    const available = ordered.reduce(
      (sum, batch) => sum + batch.remainingQty,
      0,
    );
    const allocations: ConsumptionAllocation[] = ordered
      .filter((batch) => batch.remainingQty > EPS)
      .map((batch) => ({
        batchId: batch.id,
        qtyBase: batch.remainingQty,
        unitCost: batch.unitCost,
        totalCost: Math.round(batch.remainingQty * batch.unitCost * 100) / 100,
      }));
    const deficit = qtyBase - available;
    if (deficit > EPS) {
      const last = ordered[ordered.length - 1];
      const unitCost = last ? last.unitCost : 0;
      allocations.push({
        batchId: null,
        qtyBase: deficit,
        unitCost,
        totalCost: Math.round(deficit * unitCost * 100) / 100,
      });
    }
    return allocations;
  }

  // ----------------------------------------------------------------- returns

  /**
   * Reverses a consumption by crediting the exact batches it was taken from,
   * at the price they were charged. Every credited batch gets its own
   * immutable RETURN/IN ledger row sharing one `groupId`; the ledger is never
   * rewritten or deleted.
   *
   * The allocations MUST come from the original `consumeSale` result rather
   * than a fresh FIFO pass. Two reasons: the batches that were consumed are
   * typically the *depleted* ones, so a `remainingQty > 0` query cannot see
   * them; and re-allocating would price the return from whatever stock happens
   * to be left instead of the stock that actually left. Credits are additive,
   * so a depleted batch is revived rather than refused — a reversal must never
   * be blocked by the state of the batches it is undoing. An allocation with a
   * null batch id is an oversell deficit: it restores `currentStock` only.
   */
  async returnAllocations(
    userId: string,
    input: ReturnInput,
    outerTx?: Prisma.TransactionClient,
  ): Promise<ReturnResult> {
    // A reversal must still find an ingredient that was soft-deleted after the
    // sale, otherwise the stock it holds can never be given back.
    const item = await this.findItem(userId, input.itemId, true);
    const allocations = input.allocations.filter(
      (allocation) => allocation.qtyBase > EPS,
    );
    if (allocations.length === 0) {
      throw new BadRequestException('inventory.invalid_quantity');
    }
    // The named batches must belong to this item — never credit stock that a
    // forged allocation points at. A malformed id matches nothing, so it lands
    // in the same 404 the ownership check already produced, never a 500.
    const ownedIds = [
      ...new Set(
        allocations
          .map((allocation) => toUuidOrNull(allocation.batchId))
          .filter((id): id is string => id !== null),
      ),
    ];

    const run = async (tx: Prisma.TransactionClient) => {
      // Re-read batch ownership inside the transaction (#565) instead of
      // trusting a pre-read that could go stale.
      let ownedSet = new Set<string>();
      const remainingByBatch = new Map<string, number>();
      if (ownedIds.length > 0) {
        const owned =
          (await tx.stockBatch.findMany({
            where: { id: { in: ownedIds }, itemId: item.id },
            select: { id: true, remainingQty: true },
          })) ?? [];
        ownedSet = new Set(owned.map((batch) => batch.id));
        for (const batch of owned) {
          remainingByBatch.set(batch.id, batch.remainingQty);
        }
      }
      const usable = allocations.filter(
        (allocation) =>
          allocation.batchId === null || ownedSet.has(allocation.batchId),
      );
      if (usable.length === 0) {
        throw new NotFoundException('inventory.item_not_found');
      }

      const startStock = await this.lockItemStock(tx, item.id, userId);
      const groupId = randomUUID();
      const totalQtyBase = usable.reduce(
        (sum, allocation) => sum + allocation.qtyBase,
        0,
      );
      let running = startStock;
      const rows: Prisma.InventoryTransactionCreateManyInput[] = usable.map(
        (allocation) => {
          running += allocation.qtyBase;
          return {
            userId,
            itemId: item.id,
            batchId: allocation.batchId,
            type: 'RETURN',
            direction: 'IN',
            qtyBase: allocation.qtyBase,
            baseUnit: item.baseUnit,
            // Fall back to the base-unit truth rather than writing a blank
            // display column.
            originalQty: input.originalQty ?? totalQtyBase,
            originalUnit: input.originalUnit || item.baseUnit,
            unitCost: allocation.unitCost,
            totalCost:
              Math.round(allocation.qtyBase * allocation.unitCost * 100) / 100,
            balanceAfter: running,
            groupId,
            referenceType: input.referenceType ?? '',
            referenceId: input.referenceId ?? '',
            itemNameSnapshot: item.name,
            notes: input.notes ?? '',
            ...this.actorColumns(userId, input.createdBy),
          };
        },
      );
      await tx.inventoryTransaction.createMany({ data: rows });

      for (const allocation of usable) {
        // An oversell deficit never touched a batch, so there is nothing to
        // credit there — `currentStock` below restores it instead.
        if (!allocation.batchId) continue;
        // Credit the batch and mark depleted only when nothing remains.
        const current = remainingByBatch.get(allocation.batchId) ?? 0;
        const newRemaining = current + allocation.qtyBase;
        await tx.stockBatch.update({
          where: { id: allocation.batchId },
          data: {
            remainingQty: { increment: allocation.qtyBase },
            isDepleted: newRemaining <= EPS,
          },
        });
      }
      await tx.inventoryItem.update({
        where: { id: item.id },
        data: { currentStock: { increment: totalQtyBase } },
      });

      return {
        groupId,
        totalQtyBase,
        totalCost: rows.reduce((sum, row) => sum + row.totalCost, 0),
        allocations: usable,
        balanceAfter: running,
      };
    };
    return outerTx ? run(outerTx) : this.prisma.$transaction(run);
  }

  // ----------------------------------------------------------------- adjust

  async adjust(
    userId: string,
    dto: AdjustStockDto,
    createdBy?: string,
    outerTx?: Prisma.TransactionClient,
    requestId?: string,
  ) {
    await this.assertInventoryAllowed(userId);
    const item = await this.findOwnedItem(userId, dto.itemId);
    if (!dto.delta || !Number.isFinite(Number(dto.delta))) {
      throw new BadRequestException('inventory.invalid_quantity');
    }
    const delta = Number(dto.delta);
    const { qtyBase, originalUnit } = withUnitErrors(() => {
      assertSameUnitType(dto.unit, item.baseUnit);
      return {
        qtyBase: toBaseQuantity(Math.abs(delta), dto.unit).qtyBase,
        originalUnit: normalizeUnit(dto.unit),
      };
    });

    if (delta > 0) {
      const unitCostPerUnit =
        dto.unitCost !== undefined ? Number(dto.unitCost) : 0;
      if (unitCostPerUnit < 0 || !Number.isFinite(unitCostPerUnit)) {
        throw new BadRequestException('inventory.invalid_price');
      }
      const unitCost = (Math.abs(delta) * unitCostPerUnit) / qtyBase;
      const totalCost = qtyBase * unitCost;
      const run = async (tx: Prisma.TransactionClient) => {
        const startStock = await this.lockItemStock(tx, item.id, userId);
        const balanceAfter = startStock + qtyBase;
        const batch = await tx.stockBatch.create({
          data: {
            userId,
            itemId: item.id,
            batchNumber: '',
            initialQty: qtyBase,
            remainingQty: qtyBase,
            originalQty: Math.abs(delta),
            originalUnit,
            unitCost,
            totalCost,
            receivedAt: new Date(),
            expiryDate: null,
            notes: dto.notes ?? '',
            isDepleted: false,
          },
        });
        const transaction = await tx.inventoryTransaction.create({
          data: {
            userId,
            itemId: item.id,
            batchId: batch.id,
            type: 'ADJUSTMENT',
            direction: 'IN',
            qtyBase,
            baseUnit: item.baseUnit,
            originalQty: Math.abs(delta),
            originalUnit,
            unitCost,
            totalCost,
            balanceAfter,
            groupId: null,
            referenceType: '',
            referenceId: '',
            itemNameSnapshot: item.name,
            notes: dto.notes ?? '',
            ...this.actorColumns(userId, createdBy),
          },
        });
        await tx.inventoryItem.update({
          where: { id: item.id },
          data: { currentStock: { increment: qtyBase } },
        });
        // #206: the stock move and its audit row commit together.
        await this.auditService.record(
          {
            actorId: userId,
            ownerId: userId,
            action: 'inventory.adjust_done',
            targetType: 'inventory',
            targetId: item.id,
            details: {
              itemId: item.id,
              itemName: item.name,
              delta,
              unit: originalUnit,
              qtyBase,
              balanceAfter,
              ...(createdBy && createdBy !== userId ? { createdBy } : {}),
            },
            ...(requestId ? { requestId } : {}),
          },
          tx,
        );
        return {
          batch: withWireId(batch),
          transaction: this.toTransactionWire(transaction),
          balanceAfter,
        };
      };
      return outerTx ? run(outerTx) : this.prisma.$transaction(run);
    }

    // A decrease goes through FIFO; it shares one transaction with the audit
    // row, so a failed consumption leaves neither a ledger move nor a row.
    let txRef: Prisma.TransactionClient | undefined;
    const run = async (tx: Prisma.TransactionClient) => {
      txRef = tx;
      const result = await this.consumeBase(
        userId,
        {
          itemId: item.id,
          qtyBase,
          originalQty: Math.abs(delta),
          originalUnit,
          type: 'ADJUSTMENT',
          notes: dto.notes ?? '',
          createdBy: createdBy ?? userId,
        },
        tx,
      );
      await this.auditService.record(
        {
          actorId: userId,
          ownerId: userId,
          action: 'inventory.adjust_done',
          targetType: 'inventory',
          targetId: item.id,
          details: {
            itemId: item.id,
            itemName: item.name,
            delta,
            unit: originalUnit,
            qtyBase,
            balanceAfter: result.balanceAfter,
            ...(createdBy && createdBy !== userId ? { createdBy } : {}),
          },
          ...(requestId ? { requestId } : {}),
        },
        tx,
      );
      return result;
    };
    const result = outerTx
      ? await run(outerTx)
      : await this.prisma.$transaction(run);
    // `consumeBase` queues low-stock notices against the transaction it runs
    // in. When adjust owns that transaction, release them only after the
    // commit; an outer owner (the order flow) flushes its own.
    if (!outerTx && txRef) this.flushLowStockInbox(txRef);
    return result;
  }

  // ------------------------------------------------------------- stock counts

  /**
   * Posts the stock half of ONE stock-count line during approval (#204).
   *
   * Deliberately separate from `adjust`: a count reconciles a whole line and
   * the workflow requires EXACTLY ONE `ADJUSTMENT` ledger row per non-zero
   * variance, while `adjust`/`consumeBase` write one row per consumed batch.
   * The batches are still decremented individually so their remaining
   * quantities keep matching `currentStock` (valuation reads them), and the
   * single ledger row carries the weighted cost of what FIFO actually took.
   *
   * Runs inside the caller's transaction: the count's status claim, the batch
   * changes, the ledger row and `currentStock` commit or roll back together.
   * Returns null for a zero variance (nothing to post).
   */
  async applyCountAdjustment(
    tx: Prisma.TransactionClient,
    input: {
      ownerId: string;
      itemId: string;
      deltaBase: number;
      countId: string;
      groupId: string;
      notes?: string;
      createdBy: string;
    },
  ): Promise<{ transactionId: string; balanceAfter: number } | null> {
    if (!Number.isFinite(input.deltaBase)) {
      // Never silently skip: the count would flip to approved unposted.
      throw new BadRequestException('inventory.invalid_quantity');
    }
    if (Math.abs(input.deltaBase) <= EPS) return null;
    const item = await tx.inventoryItem.findFirst({
      where: {
        id: input.itemId,
        userId: input.ownerId,
        isDeleted: false,
      },
    });
    if (!item) throw new NotFoundException('inventory.item_not_found');

    const startStock = await this.lockItemStock(tx, item.id, input.ownerId);
    const qtyBase = Math.abs(input.deltaBase);
    const notes = input.notes ?? '';

    if (input.deltaBase > 0) {
      // A surplus has no purchase price of its own: value it at the newest
      // known batch cost so the ledger stays priced, zero when there is none.
      const newest = await tx.stockBatch.findFirst({
        where: { itemId: item.id },
        orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }],
      });
      const unitCost = newest?.unitCost ?? 0;
      const totalCost = qtyBase * unitCost;
      const balanceAfter = startStock + qtyBase;
      const batch = await tx.stockBatch.create({
        data: {
          userId: input.ownerId,
          itemId: item.id,
          batchNumber: '',
          initialQty: qtyBase,
          remainingQty: qtyBase,
          originalQty: qtyBase,
          originalUnit: item.baseUnit,
          unitCost,
          totalCost,
          receivedAt: new Date(),
          expiryDate: null,
          notes,
          isDepleted: false,
        },
      });
      const transaction = await tx.inventoryTransaction.create({
        data: {
          userId: input.ownerId,
          itemId: item.id,
          batchId: batch.id,
          type: 'ADJUSTMENT',
          direction: 'IN',
          qtyBase,
          baseUnit: item.baseUnit,
          originalQty: qtyBase,
          originalUnit: item.baseUnit,
          unitCost,
          totalCost,
          balanceAfter,
          groupId: input.groupId,
          referenceType: 'INVENTORY_COUNT',
          referenceId: input.countId,
          itemNameSnapshot: item.name,
          notes,
          ...this.actorColumns(input.ownerId, input.createdBy),
        },
      });
      await tx.inventoryItem.update({
        where: { id: item.id },
        data: { currentStock: { increment: qtyBase } },
      });
      return { transactionId: transaction.id, balanceAfter };
    }

    const batches = await tx.stockBatch.findMany({
      where: { itemId: item.id, remainingQty: { gt: 0 } },
      orderBy: [{ receivedAt: 'asc' }, { id: 'asc' }],
    });
    let allocations: ConsumptionAllocation[];
    try {
      const fifo = allocateFifo(
        batches.map((batch) => ({
          batchId: batch.id,
          remainingQty: batch.remainingQty,
          unitCost: batch.unitCost,
          receivedAt: batch.receivedAt,
        })),
        qtyBase,
      );
      allocations = fifo.allocations.map((allocation) => ({
        batchId: allocation.batchId,
        qtyBase: allocation.qty,
        unitCost: allocation.unitCost,
        totalCost: allocation.totalCost,
      }));
    } catch (err) {
      if (err instanceof InsufficientStockError && item.allowNegative) {
        allocations = this.buildOversellAllocations(batches, qtyBase);
      } else if (err instanceof InsufficientStockError) {
        throw new BadRequestException('inventory.insufficient_stock');
      } else {
        throw err;
      }
    }

    const balanceAfter = startStock - qtyBase;
    const totalCost = allocations.reduce(
      (sum, allocation) => sum + allocation.totalCost,
      0,
    );
    // One row for the line: it can only name a batch when FIFO took exactly
    // one, and an oversell deficit names none (it never touched a batch).
    const onlyBatch = allocations.length === 1 ? allocations[0].batchId : null;

    const remaining = new Map(
      batches.map((batch) => [batch.id, batch.remainingQty]),
    );
    for (const allocation of allocations) {
      if (!allocation.batchId) continue;
      const available = remaining.get(allocation.batchId) ?? 0;
      const take = Math.max(0, Math.min(available, allocation.qtyBase));
      if (take <= EPS) continue;
      const left = available - take;
      remaining.set(allocation.batchId, left);
      await tx.stockBatch.update({
        where: { id: allocation.batchId },
        data: {
          remainingQty: { decrement: take },
          isDepleted: left <= EPS,
        },
      });
    }

    const transaction = await tx.inventoryTransaction.create({
      data: {
        userId: input.ownerId,
        itemId: item.id,
        batchId: onlyBatch,
        type: 'ADJUSTMENT',
        direction: 'OUT',
        qtyBase,
        baseUnit: item.baseUnit,
        originalQty: qtyBase,
        originalUnit: item.baseUnit,
        unitCost: totalCost / qtyBase,
        totalCost,
        balanceAfter,
        groupId: input.groupId,
        referenceType: 'INVENTORY_COUNT',
        referenceId: input.countId,
        itemNameSnapshot: item.name,
        notes,
        ...this.actorColumns(input.ownerId, input.createdBy),
      },
    });
    await tx.inventoryItem.update({
      where: { id: item.id },
      data: { currentStock: { decrement: qtyBase } },
    });
    // Same crossing rule as a consume: held until the approval transaction
    // commits, so a rollback never announces.
    this.queueLowStockInbox(tx, input.ownerId, item, startStock, balanceAfter);
    return { transactionId: transaction.id, balanceAfter };
  }

  // ------------------------------------------------------ stock proposals

  private async findOwnedProposal(ownerId: string, proposalId: string) {
    const userId = toUuidOrNull(ownerId);
    const id = toUuidOrNull(proposalId);
    if (!userId || !id) {
      throw new NotFoundException('inventory.proposal_not_found');
    }
    const proposal = await this.prisma.stockProposal.findFirst({
      where: { id, userId },
    });
    if (!proposal) {
      throw new NotFoundException('inventory.proposal_not_found');
    }
    return proposal;
  }

  /**
   * Files a stock movement for the owner to decide. Paperwork only: the
   * proposal is persisted as `pending` with no decision attached, and zero
   * `InventoryTransaction` / `StockBatch` rows are written.
   */
  async createProposal(
    ownerId: string,
    proposedBy: string,
    dto: CreateProposalDto,
  ) {
    const item = await this.findOwnedItem(ownerId, dto.itemId);
    if (dto.qty === undefined || dto.qty === null || Number(dto.qty) <= 0) {
      throw new BadRequestException('inventory.invalid_quantity');
    }
    if (dto.kind === 'STOCK_IN') {
      if (
        dto.unitPrice === undefined ||
        dto.unitPrice === null ||
        Number(dto.unitPrice) < 0
      ) {
        throw new BadRequestException('inventory.invalid_price');
      }
    }
    // Unit compatibility mirrors the underlying op (`stockIn` / `consume` /
    // `adjust` assert the same pair), so a proposal that could never execute
    // is refused at filing time.
    withUnitErrors(() => assertSameUnitType(dto.unit, item.baseUnit));
    const stored = await this.prisma.stockProposal.create({
      data: {
        userId: ownerId,
        itemId: item.id,
        itemNameSnapshot: item.name,
        kind: dto.kind,
        qty: Number(dto.qty),
        unit: dto.unit,
        unitPrice: dto.unitPrice ?? null,
        adjustmentDirection: dto.adjustmentDirection ?? null,
        notes: dto.notes ?? '',
        status: 'pending',
        // The actor is either the owner (a user token) or an employee (a
        // cashier token); the wire keeps one `proposedBy` id either way.
        proposedByUserId: proposedBy === ownerId ? ownerId : null,
        proposedByEmployeeId: proposedBy === ownerId ? null : proposedBy,
        decidedBy: null,
        decidedAt: null,
        resultingGroupId: null,
      },
    });
    return mapProposal(stored);
  }

  /**
   * Executes a pending proposal through the existing movement methods and
   * flips it to `approved`. The decision flip happens only after the movement
   * succeeds, so a failed execution (e.g. insufficient stock) leaves the
   * proposal `pending` and surfaces the underlying error.
   */
  async approveProposal(
    ownerId: string,
    decidedBy: string,
    dto: DecideProposalDto,
  ) {
    const proposal = await this.findOwnedProposal(ownerId, dto.proposalId);
    if (proposal.status !== 'pending') {
      throw new ConflictException('inventory.proposal_not_pending');
    }
    // Re-resolve: an item deleted after the proposal was filed reads as
    // absent, and the approval must not resurrect it.
    const itemId = proposal.itemId;
    await this.findOwnedItem(ownerId, itemId);
    const notes = proposal.notes ?? '';

    // The claim and the movement share one transaction. `updateMany` with
    // `status: pending` is the atomic gate: a second approval finds no row and
    // cannot execute the movement twice. A movement failure rolls the claim
    // back, so the proposal stays pending.
    let txRef: Prisma.TransactionClient | undefined;
    const updated = await this.prisma.$transaction(async (tx) => {
      txRef = tx;
      const claimed = await tx.stockProposal.updateMany({
        where: { id: proposal.id, userId: ownerId, status: 'pending' },
        data: { status: 'approved', decidedBy, decidedAt: new Date() },
      });
      if (claimed.count === 0) {
        throw new ConflictException('inventory.proposal_not_pending');
      }

      let resultingGroupId: string | null = null;
      if (proposal.kind === 'STOCK_IN') {
        await this.stockIn(
          ownerId,
          {
            itemId,
            qty: proposal.qty,
            unit: proposal.unit,
            unitPrice: proposal.unitPrice ?? 0,
            notes,
          },
          decidedBy,
          tx,
        );
      } else if (proposal.kind === 'CONSUME') {
        const result = await this.consume(
          ownerId,
          {
            itemId,
            qty: proposal.qty,
            unit: proposal.unit,
            type: 'STOCK_OUT',
            referenceType: '',
            referenceId: '',
            notes,
          },
          decidedBy,
          tx,
        );
        resultingGroupId = result.groupId;
      } else {
        const delta =
          proposal.adjustmentDirection === 'OUT' ? -proposal.qty : proposal.qty;
        const result = await this.adjust(
          ownerId,
          {
            itemId,
            delta,
            unit: proposal.unit,
            unitCost: proposal.unitPrice ?? 0,
            notes,
          },
          decidedBy,
          tx,
        );
        resultingGroupId = 'groupId' in result ? result.groupId : null;
      }

      return tx.stockProposal.update({
        where: { id: proposal.id },
        data: { resultingGroupId },
      });
    });
    // Only a committed movement may notify: a rolled-back approval queued
    // notices that are dropped with its transaction client (#24).
    if (txRef) this.flushLowStockInbox(txRef);
    return mapProposal(updated);
  }

  /**
   * Refuses a pending proposal. Paperwork only: no ledger or batch row is
   * written, and the ledger is never mutated or deleted. The decision is
   * claimed with a conditional `updateMany`, mirroring `approveProposal`: a
   * concurrent approval cannot be overwritten by a stale `pending` read, so
   * exactly one decision wins and the loser gets a 409.
   */
  async rejectProposal(
    ownerId: string,
    decidedBy: string,
    dto: DecideProposalDto,
  ) {
    const proposal = await this.findOwnedProposal(ownerId, dto.proposalId);
    if (proposal.status !== 'pending') {
      throw new ConflictException('inventory.proposal_not_pending');
    }
    const claimed = await this.prisma.stockProposal.updateMany({
      where: { id: proposal.id, userId: ownerId, status: 'pending' },
      data: {
        status: 'rejected',
        decidedBy,
        decidedAt: new Date(),
      },
    });
    if (claimed.count === 0) {
      throw new ConflictException('inventory.proposal_not_pending');
    }
    return mapProposal(await this.findOwnedProposal(ownerId, proposal.id));
  }

  async listProposals(
    ownerId: string,
    query: ListProposalsQueryDto = {} as ListProposalsQueryDto,
  ) {
    const where: Prisma.StockProposalWhereInput = { userId: ownerId };
    if (query.status) where.status = query.status;
    // Validated and defaulted by `PaginationQueryDto`.
    const page = query.pageNumber ?? 1;
    const limit = query.pageSize ?? 20;
    const [proposals, total] = await Promise.all([
      this.prisma.stockProposal.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.stockProposal.count({ where }),
    ]);
    return {
      proposals: proposals.map((proposal) => mapProposal(proposal)),
      total,
      page,
      limit,
    };
  }

  async getProposal(ownerId: string, id: string) {
    return mapProposal(await this.findOwnedProposal(ownerId, id));
  }

  // ------------------------------------------------------------------ reads

  /** FIFO cost preview for `qtyBase` without mutating anything. */
  async estimateCost(
    userId: string,
    itemId: string,
    qtyBase: number,
  ): Promise<{ totalCost: number; feasible: boolean; availableQty: number }> {
    await this.assertInventoryAllowed(userId);
    const item = await this.findOwnedItem(userId, itemId);
    const batches = await this.prisma.stockBatch.findMany({
      where: { itemId: item.id, userId, remainingQty: { gt: 0 } },
      orderBy: [{ receivedAt: 'asc' }, { id: 'asc' }],
    });
    const availableQty = batches.reduce(
      (sum, batch) => sum + batch.remainingQty,
      0,
    );
    try {
      const fifo = allocateFifo(
        batches.map((batch) => ({
          batchId: batch.id,
          remainingQty: batch.remainingQty,
          unitCost: batch.unitCost,
          receivedAt: batch.receivedAt,
        })),
        qtyBase,
      );
      return { totalCost: fifo.totalCost, feasible: true, availableQty };
    } catch (err) {
      if (err instanceof InsufficientStockError) {
        return { totalCost: 0, feasible: false, availableQty };
      }
      throw err;
    }
  }

  async getValuation(userId: string) {
    await this.assertInventoryAllowed(userId);
    const [items, batches] = await Promise.all([
      this.prisma.inventoryItem.findMany({
        where: { userId, isDeleted: false },
        select: {
          id: true,
          name: true,
          baseUnit: true,
          currentStock: true,
          minStock: true,
        },
      }),
      this.prisma.stockBatch.findMany({
        where: { userId, remainingQty: { gt: 0 } },
        select: { itemId: true, remainingQty: true, unitCost: true },
      }),
    ]);
    const byItem = new Map<string, { qty: number; value: number }>();
    for (const batch of batches) {
      const current = byItem.get(batch.itemId) ?? { qty: 0, value: 0 };
      current.qty += batch.remainingQty;
      current.value += batch.remainingQty * batch.unitCost;
      byItem.set(batch.itemId, current);
    }
    const lines = items.map((item) => {
      const valuation = byItem.get(item.id) ?? { qty: 0, value: 0 };
      return {
        itemId: item.id,
        name: item.name,
        baseUnit: item.baseUnit,
        qty: valuation.qty,
        value: Math.round(valuation.value * 100) / 100,
        // The authoritative level, not the batches: `allowNegative` prevents a
        // batch from going below zero, so an oversold item's shortfall exists
        // only on `currentStock` and would otherwise never read as low.
        lowStock: item.currentStock <= item.minStock,
      };
    });
    return {
      lines,
      totalValue:
        Math.round(lines.reduce((sum, line) => sum + line.value, 0) * 100) /
        100,
    };
  }

  async getLowStock(userId: string): Promise<WithWireId<InventoryItem>[]> {
    await this.assertInventoryAllowed(userId);
    const lowStock = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT id FROM inventory_items
      WHERE "userId" = ${userId}::uuid
        AND "isDeleted" = false
        AND "isActive" = true
        AND "currentStock" <= "minStock"
    `;
    if (lowStock.length === 0) return [];
    const items = await this.prisma.inventoryItem.findMany({
      where: { id: { in: lowStock.map((row) => row.id) }, userId },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
    return withWireIds(items);
  }

  /**
   * Current stock levels as a streamed CSV download (#113). Rows are pulled
   * one page at a time through an async generator, so an export never loads
   * the whole table into memory — `Readable.from` only pulls the next page
   * when the socket is ready for it.
   */
  private async *inventoryCsvRows(
    userId: string,
  ): AsyncGenerator<InventoryCsvItem> {
    for (let skip = 0; ; skip += CSV_PAGE_SIZE) {
      const rows = await this.prisma.inventoryItem.findMany({
        where: { userId, isDeleted: false },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        skip,
        take: CSV_PAGE_SIZE,
        select: {
          id: true,
          name: true,
          baseUnit: true,
          currentStock: true,
          minStock: true,
        },
      });
      for (const row of rows) {
        yield {
          _id: row.id,
          name: row.name,
          baseUnit: row.baseUnit,
          currentStock: row.currentStock,
          minStock: row.minStock,
        };
      }
      if (rows.length < CSV_PAGE_SIZE) return;
    }
  }

  async exportCsv(userId: string): Promise<{
    stream: Readable;
    filename: string;
  }> {
    await this.assertInventoryAllowed(userId);
    return {
      stream: Readable.from(exportInventoryRows(this.inventoryCsvRows(userId))),
      filename: 'inventory-export.csv',
    };
  }

  async getExpiring(userId: string, days = 30) {
    await this.assertInventoryAllowed(userId);
    const horizon = new Date();
    horizon.setDate(horizon.getDate() + days);
    const batches = await this.prisma.stockBatch.findMany({
      where: {
        userId,
        remainingQty: { gt: 0 },
        expiryDate: { not: null, lte: horizon },
        // A soft-deleted item keeps its batches: without this join filter its
        // stock would still surface in expiry alerts and reports (#24).
        item: { isDeleted: false },
      },
      include: { item: { select: { name: true, baseUnit: true } } },
      orderBy: { expiryDate: 'asc' },
    });
    // Flatten the owning item to `itemName`/`itemBaseUnit` only: the nested
    // `item` object must not leak onto the wire, and a batch whose item is
    // somehow absent still surfaces with nulls instead of breaking the list.
    return batches.map(({ item, ...rest }) => ({
      ...withWireId(rest),
      itemName: item?.name ?? null,
      itemBaseUnit: item?.baseUnit ?? null,
    }));
  }

  async getTransactions(
    userId: string,
    query: {
      itemId?: string;
      type?: TransactionType;
      pageNumber?: number;
      pageSize?: number;
    } = {},
  ) {
    await this.assertInventoryAllowed(userId);
    const where: Prisma.InventoryTransactionWhereInput = { userId };
    const itemId = query.itemId ? toUuidOrNull(query.itemId) : null;
    if (itemId) where.itemId = itemId;
    if (query.type) where.type = query.type;
    // Validated and defaulted by `PaginationQueryDto`.
    const page = query.pageNumber ?? 1;
    const limit = query.pageSize ?? 20;
    const [transactions, total] = await Promise.all([
      this.prisma.inventoryTransaction.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.inventoryTransaction.count({ where }),
    ]);
    return {
      transactions: transactions.map((row) => this.toTransactionWire(row)),
      total,
      page,
      limit,
    };
  }
}
