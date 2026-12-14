import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../../audit/services/audit.service';
import { isUniqueViolation } from '../../common/prisma/prisma-errors';
import { withWireId, withWireIds } from '../../common/utils/wire';
import type { WithWireId } from '../../common/utils/wire';
import { CreateTableDto } from '../dto/create-table.dto';
import { UpdateTableDto } from '../dto/update-table.dto';
import { ListTablesDto } from '../dto/list-tables.dto';
import { CreateFloorSectionDto } from '../dto/create-floor-section.dto';
import { UpdateFloorSectionDto } from '../dto/update-floor-section.dto';
import { ListFloorSectionsDto } from '../dto/list-floor-sections.dto';
import { normalizeTableLabel, TableRepository } from './table.repository';
import type { FloorSectionRow, TableRow } from './table.repository';
import type { Prisma } from '../../generated/prisma/client';

/**
 * One table on the wire. The tenant key stays internal; `_id` is added at the
 * return boundary like every other root object.
 *
 * `occupied`/`activeOrderCount` are derived on every read from the tenant's
 * non-final orders that name this table, never stored: a cancelled or
 * completed order releases the table by its status alone. `reserved` is a
 * separate, additive flag (#278): a non-cancelled reservation whose window
 * contains now. It never changes what `occupied` means.
 */
export interface TableResponse {
  id: string;
  label: string;
  capacity: number;
  isActive: boolean;
  floorSectionId: string | null;
  occupied: boolean;
  activeOrderCount: number;
  reserved: boolean;
  createdAt: Date;
  updatedAt: Date;
}

/** One floor section on the wire. */
export interface FloorSectionResponse {
  id: string;
  name: string;
  sortOrder: number;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Dining-room map orchestration (#277).
 *
 * Ownership is reported as absence, never `Forbidden`: every repository read is
 * tenant-scoped, so another business's id is indistinguishable from a missing
 * one and answers 404 with the same key.
 *
 * Every write and its audit row share one transaction: a table is never
 * committed without its trail, nor audited without being written.
 */
@Injectable()
export class TableService {
  constructor(
    private readonly tableRepo: TableRepository,
    private readonly auditService: AuditService,
    private readonly prisma: PrismaService,
  ) {}

  // ---------------------------------------------------------------- tables

  async create(
    ownerId: string,
    dto: CreateTableDto,
    employeeId?: string,
  ): Promise<WithWireId<TableResponse>> {
    this.assertCapacity(dto.capacity);
    if (dto.floorSectionId) {
      await this.assertFloorSectionOwner(ownerId, dto.floorSectionId);
    }
    if (await this.tableRepo.findByLabelKey(ownerId, dto.label)) {
      throw new ConflictException('table.label_already_exists');
    }
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        const created = await this.tableRepo.create(
          {
            userId: ownerId,
            label: dto.label,
            capacity: dto.capacity,
            ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
            ...(dto.floorSectionId
              ? { floorSectionId: dto.floorSectionId }
              : {}),
          },
          tx,
        );
        await this.auditService.record(
          {
            actorId: ownerId,
            ownerId,
            action: 'table.created',
            targetType: 'table',
            targetId: created.id,
            details: {
              label: created.label,
              capacity: created.capacity,
              isActive: created.isActive,
              ...(created.floorSectionId
                ? { floorSectionId: created.floorSectionId }
                : {}),
              ...(employeeId ? { employeeId } : {}),
            },
          },
          tx,
        );
        return created;
      });
      return withWireId(
        this.toTableResponse(
          row,
          await this.activeOrderCount(ownerId, row.label),
          await this.isReserved(ownerId, row.id),
        ),
      );
    } catch (err) {
      // The pre-check is a read; a concurrent create can still win the unique
      // pair between it and the write. Same answer either way.
      if (isUniqueViolation(err)) {
        throw new ConflictException('table.label_already_exists');
      }
      throw err;
    }
  }

  async list(ownerId: string, query: ListTablesDto) {
    const { items, total } = await this.tableRepo.list(ownerId, {
      isActive: query.isActive,
      floorSectionId: query.floorSectionId,
      search: query.search,
      skip: (query.pageNumber - 1) * query.pageSize,
      limit: query.pageSize,
    });
    const counts = await this.tableRepo.activeOrderCountsByLabel(
      ownerId,
      items.map((row) => row.label),
    );
    const reserved = await this.tableRepo.reservedTableIds(
      ownerId,
      items.map((row) => row.id),
    );
    return {
      items: withWireIds(
        items.map((row) =>
          this.toTableResponse(
            row,
            counts.get(normalizeTableLabel(row.label)) ?? 0,
            reserved.has(row.id),
          ),
        ),
      ),
      total,
    };
  }

  async getById(ownerId: string, id: string) {
    const row = await this.tableRepo.findOwnedById(ownerId, id);
    if (!row) {
      throw new NotFoundException('table.not_found');
    }
    return withWireId(
      this.toTableResponse(
        row,
        await this.activeOrderCount(ownerId, row.label),
        await this.isReserved(ownerId, row.id),
      ),
    );
  }

  async update(ownerId: string, dto: UpdateTableDto, employeeId?: string) {
    const existing = await this.tableRepo.findOwnedById(ownerId, dto.id);
    if (!existing) {
      throw new NotFoundException('table.not_found');
    }
    if (dto.capacity !== undefined) this.assertCapacity(dto.capacity);
    if (dto.floorSectionId) {
      await this.assertFloorSectionOwner(ownerId, dto.floorSectionId);
    }
    // A rename may not land on another table's label. Case-insensitive, the
    // same key the order flow matches with; the unique index still guards the
    // exact race.
    if (
      dto.label !== undefined &&
      normalizeTableLabel(dto.label) !== normalizeTableLabel(existing.label)
    ) {
      const duplicate = await this.tableRepo.findByLabelKey(ownerId, dto.label);
      if (duplicate && duplicate.id !== existing.id) {
        throw new ConflictException('table.label_already_exists');
      }
    }
    const hasChange =
      dto.label !== undefined ||
      dto.capacity !== undefined ||
      dto.isActive !== undefined ||
      dto.floorSectionId !== undefined;
    // Nothing to change is a client mistake, not a silent no-op: an empty
    // Prisma `data` is not a meaningful write and would still mint an audit row.
    if (!hasChange) {
      throw new BadRequestException('table.nothing_to_update');
    }
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        // The label is the occupancy join key, so renaming it while an open
        // order still names the old one would orphan that order. Refused in
        // the same transaction as the write.
        if (dto.label !== undefined && dto.label !== existing.label) {
          await this.assertNotInUse(ownerId, existing.label, tx);
        }
        const updated = await this.tableRepo.update(
          ownerId,
          dto.id,
          {
            label: dto.label,
            capacity: dto.capacity,
            isActive: dto.isActive,
            floorSectionId: dto.floorSectionId,
          },
          tx,
        );
        // Lost a race with a delete: the guarded update matched nothing, so no
        // audit row may be written either.
        if (!updated) {
          throw new NotFoundException('table.not_found');
        }
        const changes: Record<string, unknown> = {};
        if (dto.label !== undefined) changes.label = dto.label;
        if (dto.capacity !== undefined) changes.capacity = dto.capacity;
        if (dto.isActive !== undefined) changes.isActive = dto.isActive;
        if (dto.floorSectionId !== undefined) {
          changes.floorSectionId = dto.floorSectionId;
        }
        await this.auditService.record(
          {
            actorId: ownerId,
            ownerId,
            action: 'table.updated',
            targetType: 'table',
            targetId: updated.id,
            details: {
              ...changes,
              ...(employeeId ? { employeeId } : {}),
            },
          },
          tx,
        );
        return updated;
      });
      return withWireId(
        this.toTableResponse(
          row,
          await this.activeOrderCount(ownerId, row.label),
          await this.isReserved(ownerId, row.id),
        ),
      );
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictException('table.label_already_exists');
      }
      throw err;
    }
  }

  async remove(
    ownerId: string,
    id: string,
    employeeId?: string,
  ): Promise<void> {
    const existing = await this.tableRepo.findOwnedById(ownerId, id);
    if (!existing) {
      throw new NotFoundException('table.not_found');
    }
    await this.prisma.$transaction(async (tx) => {
      await this.assertNotInUse(ownerId, existing.label, tx);
      const deleted = await this.tableRepo.delete(ownerId, id, tx);
      // Lost a race with another delete: nothing was removed, so nothing is
      // audited.
      if (!deleted) {
        throw new NotFoundException('table.not_found');
      }
      await this.auditService.record(
        {
          actorId: ownerId,
          ownerId,
          action: 'table.deleted',
          targetType: 'table',
          targetId: existing.id,
          details: {
            label: existing.label,
            capacity: existing.capacity,
            ...(existing.floorSectionId
              ? { floorSectionId: existing.floorSectionId }
              : {}),
            ...(employeeId ? { employeeId } : {}),
          },
        },
        tx,
      );
    });
  }

  // --------------------------------------------------------- floor sections

  async createFloorSection(
    ownerId: string,
    dto: CreateFloorSectionDto,
    employeeId?: string,
  ): Promise<WithWireId<FloorSectionResponse>> {
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await this.tableRepo.createFloorSection(
        {
          userId: ownerId,
          name: dto.name,
          ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
        },
        tx,
      );
      await this.auditService.record(
        {
          actorId: ownerId,
          ownerId,
          action: 'table.floor_section_created',
          targetType: 'floor_section',
          targetId: created.id,
          details: {
            name: created.name,
            sortOrder: created.sortOrder,
            ...(employeeId ? { employeeId } : {}),
          },
        },
        tx,
      );
      return created;
    });
    return withWireId(this.toFloorSectionResponse(row));
  }

  async listFloorSections(ownerId: string, query: ListFloorSectionsDto) {
    const { items, total } = await this.tableRepo.listFloorSections(ownerId, {
      search: query.search,
      skip: (query.pageNumber - 1) * query.pageSize,
      limit: query.pageSize,
    });
    return {
      items: withWireIds(items.map((row) => this.toFloorSectionResponse(row))),
      total,
    };
  }

  async getFloorSectionById(ownerId: string, id: string) {
    const row = await this.tableRepo.findOwnedFloorSectionById(ownerId, id);
    if (!row) {
      throw new NotFoundException('table.floor_section_not_found');
    }
    return withWireId(this.toFloorSectionResponse(row));
  }

  async updateFloorSection(
    ownerId: string,
    dto: UpdateFloorSectionDto,
    employeeId?: string,
  ) {
    const existing = await this.tableRepo.findOwnedFloorSectionById(
      ownerId,
      dto.id,
    );
    if (!existing) {
      throw new NotFoundException('table.floor_section_not_found');
    }
    if (dto.name === undefined && dto.sortOrder === undefined) {
      throw new BadRequestException('table.nothing_to_update');
    }
    const row = await this.prisma.$transaction(async (tx) => {
      const updated = await this.tableRepo.updateFloorSection(
        ownerId,
        dto.id,
        { name: dto.name, sortOrder: dto.sortOrder },
        tx,
      );
      if (!updated) {
        throw new NotFoundException('table.floor_section_not_found');
      }
      const changes: Record<string, unknown> = {};
      if (dto.name !== undefined) changes.name = dto.name;
      if (dto.sortOrder !== undefined) changes.sortOrder = dto.sortOrder;
      await this.auditService.record(
        {
          actorId: ownerId,
          ownerId,
          action: 'table.floor_section_updated',
          targetType: 'floor_section',
          targetId: updated.id,
          details: {
            ...changes,
            ...(employeeId ? { employeeId } : {}),
          },
        },
        tx,
      );
      return updated;
    });
    return withWireId(this.toFloorSectionResponse(row));
  }

  async removeFloorSection(
    ownerId: string,
    id: string,
    employeeId?: string,
  ): Promise<void> {
    const existing = await this.tableRepo.findOwnedFloorSectionById(
      ownerId,
      id,
    );
    if (!existing) {
      throw new NotFoundException('table.floor_section_not_found');
    }
    await this.prisma.$transaction(async (tx) => {
      const deleted = await this.tableRepo.deleteFloorSection(ownerId, id, tx);
      if (!deleted) {
        throw new NotFoundException('table.floor_section_not_found');
      }
      await this.auditService.record(
        {
          actorId: ownerId,
          ownerId,
          action: 'table.floor_section_deleted',
          targetType: 'floor_section',
          targetId: existing.id,
          details: {
            name: existing.name,
            ...(employeeId ? { employeeId } : {}),
          },
        },
        tx,
      );
    });
  }

  // ------------------------------------------------------ order integration

  /**
   * Canonicalises the `table` string of a new order (#277).
   *
   * Once a business has mapped its dining room, a submitted table must name
   * one of its ACTIVE tables — by label (case-insensitive) or by id — and the
   * stored value is that table's canonical label, so occupancy can match it
   * exactly. A business with no ACTIVE table keeps the legacy free-text
   * behaviour: the feature is opt-in and no existing order flow breaks.
   *
   * An unknown or retired table is a 400 (`table.table_not_available`), never
   * a 404: the order route exists, the submitted value is what is wrong.
   */
  async resolveOrderTable(
    ownerId: string,
    raw?: string | null,
  ): Promise<string> {
    const value = typeof raw === 'string' ? raw.trim() : '';
    if (!value) return '';
    const configured = await this.tableRepo.countActiveForTenant(ownerId);
    if (configured === 0) return value;
    const table = await this.tableRepo.findActiveByLabelOrId(ownerId, value);
    if (!table) {
      throw new BadRequestException('table.table_not_available');
    }
    return table.label;
  }

  // ---------------------------------------------------------------- helpers

  /**
   * Refuses to rename or delete a table an open order still names.
   *
   * `Order.table` is a free string, not a foreign key, so a rename or delete
   * rewrites nothing: the order would keep pointing at a label no table
   * carries. 409 (the request conflicts with existing state), never 404.
   */
  private async assertNotInUse(
    ownerId: string,
    label: string,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    const open = await this.tableRepo.countActiveOrdersByLabel(
      ownerId,
      label,
      tx,
    );
    if (open > 0) {
      throw new ConflictException('table.in_use');
    }
  }

  /**
   * The DTO already bounds capacity; this is the same rule for a direct caller
   * (a service is not only reached through the pipe).
   */
  private assertCapacity(capacity: number): void {
    if (!Number.isInteger(capacity) || capacity <= 0) {
      throw new BadRequestException('table.capacity_invalid');
    }
  }

  /**
   * A table may only join a floor section of the SAME tenant: the FK alone
   * proves the id exists, not who owns it. Foreign and unknown ids answer
   * identically (404), so no other business's map is ever named.
   */
  private async assertFloorSectionOwner(
    ownerId: string,
    floorSectionId: string,
  ): Promise<void> {
    const section = await this.tableRepo.findOwnedFloorSectionById(
      ownerId,
      floorSectionId,
    );
    if (!section) {
      throw new NotFoundException('table.floor_section_not_found');
    }
  }

  /** Open orders naming one table, with the same key the list uses. */
  private async activeOrderCount(
    ownerId: string,
    label: string,
  ): Promise<number> {
    const counts = await this.tableRepo.activeOrderCountsByLabel(ownerId, [
      label,
    ]);
    return counts.get(normalizeTableLabel(label)) ?? 0;
  }

  /** Whether a confirmed/seated booking still holds this table (#278). */
  private async isReserved(ownerId: string, tableId: string): Promise<boolean> {
    const ids = await this.tableRepo.reservedTableIds(ownerId, [tableId]);
    return ids.has(tableId);
  }

  private toTableResponse(
    row: TableRow,
    activeOrderCount: number,
    reserved: boolean,
  ): TableResponse {
    return {
      id: row.id,
      label: row.label,
      capacity: row.capacity,
      isActive: row.isActive,
      floorSectionId: row.floorSectionId ?? null,
      activeOrderCount,
      occupied: activeOrderCount > 0,
      reserved,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  private toFloorSectionResponse(row: FloorSectionRow): FloorSectionResponse {
    return {
      id: row.id,
      name: row.name,
      sortOrder: row.sortOrder,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }
}
