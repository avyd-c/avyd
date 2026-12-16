import { Injectable } from '@nestjs/common';
import type {
  InventoryCount,
  InventoryCountLine,
  Prisma,
} from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { toUuidOrNull } from '../../common/utils/uuid';
import type { InventoryCountStatus } from '../inventory.constants';

/** A count with its lines, exactly as the service maps it to the wire. */
export type InventoryCountRow = InventoryCount & {
  lines: InventoryCountLine[];
};

/** One line of a new count: the frozen system quantity and, if already
 *  counted, the counted quantity and its variance (all base units). */
export interface InventoryCountLineCreateInput {
  itemId: string;
  itemNameSnapshot: string;
  baseUnit: string;
  systemQty: number;
  countedQty: number | null;
  variance: number | null;
}

/** What a create writes. `ownerId` is the tenant and is always explicit. */
export interface InventoryCountCreateInput {
  ownerId: string;
  notes: string;
  lines: InventoryCountLineCreateInput[];
}

/** One page's filter; every narrowing is tenant-scoped by `list`. */
export interface InventoryCountListOptions {
  status?: InventoryCountStatus;
  skip: number;
  limit: number;
}

/** A counted line update; both numbers are base units. */
export interface InventoryCountLineUpdate {
  countedQty: number;
  variance: number;
}

/** The item columns a count snapshot needs. */
export interface CountableItem {
  id: string;
  name: string;
  baseUnit: string;
  currentStock: number;
}

/** The transaction client, or the base client when none is given. */
type CountClient = Pick<
  PrismaService,
  'inventoryCount' | 'inventoryCountLine' | 'inventoryItem'
>;

/**
 * All Prisma access for the stock-count aggregate (#204).
 *
 * Every read and write puts `ownerId` (the tenant) in the `where`, so a
 * foreign row comes back as `null`/no rows and the service reports it as 404.
 * No HTTP exceptions are thrown here.
 */
@Injectable()
export class InventoryCountRepository {
  constructor(private readonly prisma: PrismaService) {}

  private client(tx?: Prisma.TransactionClient): CountClient {
    return tx ?? this.prisma;
  }

  async create(input: InventoryCountCreateInput): Promise<InventoryCountRow> {
    return this.prisma.inventoryCount.create({
      data: {
        ownerId: input.ownerId,
        notes: input.notes,
        lines: { create: input.lines },
      },
      include: {
        lines: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
      },
    });
  }

  /** One count of this tenant, or null. A malformed id is absent, not a
   *  PostgreSQL `22P02`. */
  async findOwnedById(
    ownerId: string,
    id: string,
    tx?: Prisma.TransactionClient,
  ): Promise<InventoryCountRow | null> {
    const uid = toUuidOrNull(ownerId);
    const cid = toUuidOrNull(id);
    if (!uid || !cid) return null;
    return this.client(tx).inventoryCount.findFirst({
      where: { id: cid, ownerId: uid },
      include: {
        lines: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
      },
    });
  }

  /** One bounded page of the tenant's counts, newest first, plus the count. */
  async list(
    ownerId: string,
    opts: InventoryCountListOptions,
  ): Promise<{ items: InventoryCountRow[]; total: number }> {
    const uid = toUuidOrNull(ownerId);
    if (!uid) return { items: [], total: 0 };
    const where: Prisma.InventoryCountWhereInput = { ownerId: uid };
    if (opts.status) where.status = opts.status;
    const [items, total] = await Promise.all([
      this.prisma.inventoryCount.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: opts.skip,
        take: opts.limit,
        include: {
          lines: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
        },
      }),
      this.prisma.inventoryCount.count({ where }),
    ]);
    return { items, total };
  }

  /**
   * Atomically moves the count out of one of `from` into `data`. The status in
   * the `where` is the gate: a second approval finds no row and returns 0, so
   * the caller can never post the same adjustments twice.
   */
  async claimStatus(
    ownerId: string,
    id: string,
    from: readonly InventoryCountStatus[],
    data: Prisma.InventoryCountUncheckedUpdateManyInput,
    tx?: Prisma.TransactionClient,
  ): Promise<number> {
    const uid = toUuidOrNull(ownerId);
    const cid = toUuidOrNull(id);
    if (!uid || !cid) return 0;
    const { count } = await this.client(tx).inventoryCount.updateMany({
      where: { id: cid, ownerId: uid, status: { in: [...from] } },
      data,
    });
    return count;
  }

  /** Rewrites the notes of a still-draft count; false when it moved on. */
  async updateDraftHeader(
    ownerId: string,
    id: string,
    notes: string,
    tx?: Prisma.TransactionClient,
  ): Promise<boolean> {
    const uid = toUuidOrNull(ownerId);
    const cid = toUuidOrNull(id);
    if (!uid || !cid) return false;
    const { count } = await this.client(tx).inventoryCount.updateMany({
      where: { id: cid, ownerId: uid, status: 'draft' },
      data: { notes },
    });
    return count > 0;
  }

  /** Sets one line's counted quantity/variance inside its own count. The
   *  relation filter keeps a line of another tenant (or of a count that left
   *  draft) unwritable even if its id leaked. */
  async updateDraftLine(
    ownerId: string,
    countId: string,
    lineId: string,
    input: InventoryCountLineUpdate,
    tx?: Prisma.TransactionClient,
  ): Promise<boolean> {
    const uid = toUuidOrNull(ownerId);
    const cid = toUuidOrNull(countId);
    const lid = toUuidOrNull(lineId);
    if (!uid || !cid || !lid) return false;
    const { count } = await this.client(tx).inventoryCountLine.updateMany({
      where: {
        id: lid,
        countId: cid,
        count: { ownerId: uid, status: 'draft' },
      },
      data: { countedQty: input.countedQty, variance: input.variance },
    });
    return count > 0;
  }

  /** Hard delete of a draft of this tenant; false when it moved on or is
   *  foreign. */
  async deleteDraft(ownerId: string, id: string): Promise<boolean> {
    const uid = toUuidOrNull(ownerId);
    const cid = toUuidOrNull(id);
    if (!uid || !cid) return false;
    const { count } = await this.prisma.inventoryCount.deleteMany({
      where: { id: cid, ownerId: uid, status: 'draft' },
    });
    return count > 0;
  }

  /** One live item of this tenant, or null (foreign and soft-deleted alike). */
  async findOwnedItem(
    ownerId: string,
    itemId: string,
  ): Promise<CountableItem | null> {
    const uid = toUuidOrNull(ownerId);
    const iid = toUuidOrNull(itemId);
    if (!uid || !iid) return null;
    return this.prisma.inventoryItem.findFirst({
      where: { id: iid, userId: uid, isDeleted: false },
      select: {
        id: true,
        name: true,
        baseUnit: true,
        currentStock: true,
      },
    });
  }
}
