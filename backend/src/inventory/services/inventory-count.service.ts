import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import {
  CANCELLABLE_COUNT_STATUSES,
  type InventoryCountStatus,
} from '../inventory.constants';
import { CreateInventoryCountDto } from '../dto/create-inventory-count.dto';
import { UpdateInventoryCountDto } from '../dto/update-inventory-count.dto';
import { ListInventoryCountsDto } from '../dto/list-inventory-counts.dto';
import { InventoryCountIdDto } from '../dto/inventory-count-action.dto';
import { InventoryService } from './inventory.service';
import {
  InventoryCountRepository,
  type InventoryCountLineCreateInput,
  type InventoryCountRow,
} from './inventory-count.repository';
import {
  assertSameUnitType,
  toBaseQuantity,
  withUnitErrors,
} from './unit-conversion.service';

const EPS = 1e-9;

/** One line on the wire; all quantities are base units. */
export interface InventoryCountLineResponse {
  id: string;
  itemId: string;
  itemName: string;
  baseUnit: string;
  /** Frozen item stock when the count was opened. */
  systemQty: number;
  /** What was physically counted; null while still uncounted. */
  countedQty: number | null;
  /** countedQty − systemQty; null while still uncounted. */
  variance: number | null;
}

/** One stock count on the wire; the tenant key stays internal. */
export interface InventoryCountResponse {
  id: string;
  status: InventoryCountStatus;
  notes: string;
  countedBy: string | null;
  approvedBy: string | null;
  countedAt: Date | null;
  approvedAt: Date | null;
  cancelledAt: Date | null;
  /** Shared `groupId` of every ADJUSTMENT row the approval wrote. */
  resultingGroupId: string | null;
  lineCount: number;
  /** Lines whose variance is non-zero (what approval will adjust). */
  varianceLineCount: number;
  lines: InventoryCountLineResponse[];
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Converts a counted quantity from `unit` into the item's base unit.
 *
 * Unlike stock-in, a physical count may legitimately be zero, and
 * `toBaseQuantity` rejects a non-positive quantity, so zero is kept as zero
 * after the unit family is checked.
 */
function countedToBase(qty: number, unit: string, baseUnit: string): number {
  return withUnitErrors(() => {
    assertSameUnitType(unit, baseUnit);
    return qty === 0 ? 0 : toBaseQuantity(qty, unit).qtyBase;
  });
}

/**
 * Physical stock counts of one tenant (#204): draft → counted → approved,
 * with cancellation from draft/counted.
 *
 * Ownership is reported as absence, never `Forbidden`: every read and write is
 * tenant-scoped in the repository, so another business's count id answers 404
 * with the same key as a missing one.
 *
 * Approval is the ONLY stock write, and it is idempotent by construction: the
 * counted → approved transition is an atomic conditional claim inside the same
 * transaction that posts the adjustments, so a second approval (concurrent or
 * sequential) finds no claimable row and can never post twice.
 */
@Injectable()
export class InventoryCountService {
  constructor(
    private readonly countRepo: InventoryCountRepository,
    private readonly inventoryService: InventoryService,
    private readonly prisma: PrismaService,
  ) {}

  // ------------------------------------------------------------------ writes

  async create(ownerId: string, dto: CreateInventoryCountDto) {
    // Duplicate items would violate the [countId, itemId] unique index; the
    // pre-scan keeps it a 400 instead of a database error.
    const seen = new Set<string>();
    for (const line of dto.lines) {
      if (seen.has(line.itemId)) {
        throw new BadRequestException('inventory.count_duplicate_item');
      }
      seen.add(line.itemId);
    }

    const lines: InventoryCountLineCreateInput[] = [];
    for (const line of dto.lines) {
      const item = await this.countRepo.findOwnedItem(ownerId, line.itemId);
      if (!item) throw new NotFoundException('inventory.item_not_found');
      const countedQty =
        line.countedQty === undefined
          ? null
          : countedToBase(
              line.countedQty,
              line.unit ?? item.baseUnit,
              item.baseUnit,
            );
      lines.push({
        itemId: item.id,
        itemNameSnapshot: item.name,
        baseUnit: item.baseUnit,
        // Frozen now: later stock movements must not rewrite this session.
        systemQty: item.currentStock,
        countedQty,
        variance: countedQty === null ? null : countedQty - item.currentStock,
      });
    }

    const created = await this.countRepo.create({
      ownerId,
      notes: dto.notes ?? '',
      lines,
    });
    return this.toResponse(created);
  }

  async update(ownerId: string, dto: UpdateInventoryCountDto) {
    const count = await this.findOwned(ownerId, dto.countId);
    if (count.status !== 'draft') {
      throw new ConflictException('inventory.count_not_editable');
    }
    if (dto.notes === undefined && !dto.lines?.length) {
      throw new BadRequestException('inventory.no_fields_submitted');
    }

    // Validate every line and convert every unit BEFORE the transaction, so
    // a bad input never partially writes.
    const byId = new Map(count.lines.map((line) => [line.id, line]));
    const lineUpdates = (dto.lines ?? []).map((input) => {
      const line = byId.get(input.lineId);
      if (!line) throw new NotFoundException('inventory.count_line_not_found');
      const countedQty = countedToBase(
        input.countedQty,
        input.unit ?? line.baseUnit,
        line.baseUnit,
      );
      return {
        lineId: line.id,
        countedQty,
        variance: countedQty - line.systemQty,
      };
    });

    await this.prisma.$transaction(async (tx) => {
      // The draft claim is the gate: a count submitted/approved concurrently
      // matches no row and the whole edit rolls back.
      const claimed = await this.countRepo.updateDraftHeader(
        ownerId,
        count.id,
        dto.notes ?? count.notes,
        tx,
      );
      if (!claimed) throw new ConflictException('inventory.count_not_editable');
      for (const line of lineUpdates) {
        const updated = await this.countRepo.updateDraftLine(
          count.id,
          line.lineId,
          { countedQty: line.countedQty, variance: line.variance },
          tx,
        );
        if (!updated) {
          throw new NotFoundException('inventory.count_line_not_found');
        }
      }
    });
    return this.getById(ownerId, count.id);
  }

  /** draft → counted: every line must have been counted first. */
  async submit(ownerId: string, actorId: string, dto: InventoryCountIdDto) {
    const count = await this.findOwned(ownerId, dto.countId);
    if (count.status !== 'draft') {
      throw new ConflictException('inventory.count_not_submittable');
    }
    if (count.lines.some((line) => line.countedQty === null)) {
      throw new BadRequestException('inventory.count_incomplete');
    }
    const claimed = await this.countRepo.claimStatus(
      ownerId,
      count.id,
      ['draft'],
      {
        status: 'counted',
        countedAt: new Date(),
        countedBy: actorId,
      },
    );
    if (claimed === 0) {
      throw new ConflictException('inventory.count_not_submittable');
    }
    return this.getById(ownerId, count.id);
  }

  /**
   * counted → approved, posting ONE `ADJUSTMENT` ledger row per line with a
   * non-zero variance. Claim and adjustments share one transaction: a failed
   * adjustment rolls the claim back (the count stays `counted`), and a second
   * approval matches no claimable row so it can never post again.
   */
  async approve(ownerId: string, actorId: string, dto: InventoryCountIdDto) {
    const count = await this.findOwned(ownerId, dto.countId);
    if (count.status !== 'counted') {
      throw new ConflictException('inventory.count_not_approvable');
    }
    const groupId = randomUUID();
    await this.prisma.$transaction(async (tx) => {
      const claimed = await this.countRepo.claimStatus(
        ownerId,
        count.id,
        ['counted'],
        {
          status: 'approved',
          approvedAt: new Date(),
          approvedBy: actorId,
          resultingGroupId: groupId,
        },
        tx,
      );
      if (claimed === 0) {
        throw new ConflictException('inventory.count_not_approvable');
      }
      // Re-read under the claim: the lines adjusted are exactly the ones the
      // approved snapshot holds.
      const locked = await this.countRepo.findOwnedById(ownerId, count.id, tx);
      if (!locked) throw new NotFoundException('inventory.count_not_found');
      for (const line of locked.lines) {
        if (line.variance === null || Math.abs(line.variance) <= EPS) continue;
        await this.inventoryService.applyCountAdjustment(tx, {
          ownerId,
          itemId: line.itemId,
          deltaBase: line.variance,
          countId: locked.id,
          groupId,
          notes: `stock count ${locked.id}`,
          createdBy: actorId,
        });
      }
    });
    return this.getById(ownerId, count.id);
  }

  /** draft|counted → cancelled. Writes no stock: nothing was adjusted yet. */
  async cancel(ownerId: string, dto: InventoryCountIdDto) {
    const count = await this.findOwned(ownerId, dto.countId);
    if (
      !(CANCELLABLE_COUNT_STATUSES as readonly string[]).includes(count.status)
    ) {
      throw new ConflictException('inventory.count_not_cancellable');
    }
    const claimed = await this.countRepo.claimStatus(
      ownerId,
      count.id,
      CANCELLABLE_COUNT_STATUSES,
      { status: 'cancelled', cancelledAt: new Date() },
    );
    if (claimed === 0) {
      throw new ConflictException('inventory.count_not_cancellable');
    }
    return this.getById(ownerId, count.id);
  }

  /** Hard delete of a draft; a counted/approved count is history. */
  async remove(ownerId: string, id: string): Promise<void> {
    const count = await this.findOwned(ownerId, id);
    if (count.status !== 'draft') {
      throw new ConflictException('inventory.count_not_deletable');
    }
    const deleted = await this.countRepo.deleteDraft(ownerId, count.id);
    if (!deleted) {
      throw new ConflictException('inventory.count_not_deletable');
    }
  }

  // ------------------------------------------------------------------- reads

  async list(ownerId: string, query: ListInventoryCountsDto) {
    const { items, total } = await this.countRepo.list(ownerId, {
      status: query.status,
      skip: (query.pageNumber - 1) * query.pageSize,
      limit: query.pageSize,
    });
    return { items: items.map((row) => this.toResponse(row)), total };
  }

  async getById(ownerId: string, id: string) {
    return this.toResponse(await this.findOwned(ownerId, id));
  }

  // ---------------------------------------------------------------- internal

  /** One owned count or the 404 key (foreign ids report identically). */
  private async findOwned(
    ownerId: string,
    id: string,
  ): Promise<InventoryCountRow> {
    const count = await this.countRepo.findOwnedById(ownerId, id);
    if (!count) throw new NotFoundException('inventory.count_not_found');
    return count;
  }

  private toResponse(row: InventoryCountRow): InventoryCountResponse {
    const lines: InventoryCountLineResponse[] = row.lines.map((line) => ({
      id: line.id,
      itemId: line.itemId,
      itemName: line.itemNameSnapshot,
      baseUnit: line.baseUnit,
      systemQty: line.systemQty,
      countedQty: line.countedQty ?? null,
      variance: line.variance ?? null,
    }));
    return {
      id: row.id,
      status: row.status as InventoryCountStatus,
      notes: row.notes,
      countedBy: row.countedBy ?? null,
      approvedBy: row.approvedBy ?? null,
      countedAt: row.countedAt ?? null,
      approvedAt: row.approvedAt ?? null,
      cancelledAt: row.cancelledAt ?? null,
      resultingGroupId: row.resultingGroupId ?? null,
      lineCount: lines.length,
      varianceLineCount: lines.filter(
        (line) => line.variance !== null && Math.abs(line.variance) > EPS,
      ).length,
      lines,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }
}
