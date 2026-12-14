import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { ListFloorSectionsDto } from '../dto/list-floor-sections.dto';
import { ListTablesDto } from '../dto/list-tables.dto';
import { TableService } from './table.service';

/**
 * Typed matcher helper. `expect.objectContaining` is typed `any`, and assigning
 * it into an expected object trips the strict `no-unsafe-assignment` rule. The
 * matcher itself is unchanged; only the static type is `unknown`, which is what
 * the comparison actually accepts.
 */
const objectContaining = (expected: object): unknown =>
  expect.objectContaining(expected);

const ownerId = randomUUID();
const otherOwnerId = randomUUID();
const tableId = randomUUID();
const otherTableId = randomUUID();
const sectionId = randomUUID();
const employeeId = randomUUID();

/** One stored table row as the repository hands it back. */
function tableRow(overrides: Record<string, unknown> = {}) {
  return {
    id: tableId,
    userId: ownerId,
    floorSectionId: null,
    label: 'T-4',
    capacity: 4,
    isActive: true,
    createdAt: new Date('2026-12-14T10:00:00.000Z'),
    updatedAt: new Date('2026-12-14T10:00:00.000Z'),
    ...overrides,
  };
}

/** One stored floor section. */
function sectionRow(overrides: Record<string, unknown> = {}) {
  return {
    id: sectionId,
    userId: ownerId,
    name: 'سالن اصلی',
    sortOrder: 0,
    createdAt: new Date('2026-12-14T10:00:00.000Z'),
    updatedAt: new Date('2026-12-14T10:00:00.000Z'),
    ...overrides,
  };
}

function setup() {
  const tableRepository = {
    create: jest.fn(),
    findOwnedById: jest.fn(),
    findByLabelKey: jest.fn().mockResolvedValue(null),
    list: jest.fn().mockResolvedValue({ items: [], total: 0 }),
    update: jest.fn(),
    delete: jest.fn(),
    activeOrderCountsByLabel: jest.fn().mockResolvedValue(new Map()),
    reservedTableIds: jest.fn().mockResolvedValue(new Set()),
    countActiveForTenant: jest.fn().mockResolvedValue(0),
    countActiveOrdersByLabel: jest.fn().mockResolvedValue(0),
    findActiveByLabelOrId: jest.fn(),
    createFloorSection: jest.fn(),
    findOwnedFloorSectionById: jest.fn(),
    listFloorSections: jest.fn().mockResolvedValue({ items: [], total: 0 }),
    updateFloorSection: jest.fn(),
    deleteFloorSection: jest.fn(),
  };
  const auditService = {
    record: jest.fn().mockResolvedValue({ id: randomUUID() }),
  };
  const prisma: Record<string, jest.Mock> = {
    $transaction: jest.fn((arg: unknown) => {
      if (typeof arg === 'function') {
        return (arg as (tx: unknown) => unknown)(prisma);
      }
      return Promise.all(arg as Promise<unknown>[]);
    }),
  };
  const service = new TableService(
    tableRepository as never,
    auditService as never,
    prisma as never,
  );
  return { service, tableRepository, auditService, prisma };
}

function createDto(overrides: Record<string, unknown> = {}) {
  return { label: 'T-4', capacity: 4, ...overrides } as never;
}

describe('TableService', () => {
  describe('create', () => {
    it('stores the table under the caller tenant and audits it in the same transaction', async () => {
      const ctx = setup();
      ctx.tableRepository.create.mockResolvedValue(tableRow());
      ctx.tableRepository.activeOrderCountsByLabel.mockResolvedValue(
        new Map([['t-4', 2]]),
      );

      const result = await ctx.service.create(ownerId, createDto());

      expect(ctx.tableRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: ownerId,
          label: 'T-4',
          capacity: 4,
        }),
        expect.anything(),
      );
      expect(ctx.auditService.record).toHaveBeenCalledWith(
        expect.objectContaining({
          ownerId,
          action: 'table.created',
          targetType: 'table',
          targetId: tableId,
        }),
        expect.anything(),
      );
      // The write response already carries the derived occupancy.
      expect(result).toMatchObject({
        id: tableId,
        _id: tableId,
        occupied: true,
        activeOrderCount: 2,
      });
      expect(result).not.toHaveProperty('userId');
    });

    it('rejects a zero, negative or fractional capacity before writing', async () => {
      for (const capacity of [0, -1, 1.5]) {
        const ctx = setup();

        await expect(
          ctx.service.create(ownerId, createDto({ capacity })),
        ).rejects.toMatchObject({ message: 'table.capacity_invalid' });
        expect(ctx.tableRepository.create).not.toHaveBeenCalled();
        expect(ctx.auditService.record).not.toHaveBeenCalled();
      }
    });

    it('rejects a duplicate label of the same tenant and writes nothing', async () => {
      const ctx = setup();
      ctx.tableRepository.findByLabelKey.mockResolvedValue(tableRow());

      await expect(
        ctx.service.create(ownerId, createDto()),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(ctx.tableRepository.create).not.toHaveBeenCalled();
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });

    it('translates a unique collision from a concurrent create', async () => {
      const ctx = setup();
      ctx.tableRepository.create.mockRejectedValue({ code: 'P2002' });

      await expect(
        ctx.service.create(ownerId, createDto()),
      ).rejects.toMatchObject({ message: 'table.label_already_exists' });
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });

    it('refuses a floor section of another tenant and writes nothing', async () => {
      const ctx = setup();
      ctx.tableRepository.findOwnedFloorSectionById.mockResolvedValue(null);

      await expect(
        ctx.service.create(ownerId, createDto({ floorSectionId: sectionId })),
      ).rejects.toMatchObject({
        message: 'table.floor_section_not_found',
      });
      expect(ctx.tableRepository.create).not.toHaveBeenCalled();
    });

    it('groups the table under an owned floor section', async () => {
      const ctx = setup();
      ctx.tableRepository.findOwnedFloorSectionById.mockResolvedValue(
        sectionRow(),
      );
      ctx.tableRepository.create.mockResolvedValue(
        tableRow({ floorSectionId: sectionId }),
      );

      await ctx.service.create(
        ownerId,
        createDto({ floorSectionId: sectionId }),
      );

      expect(ctx.tableRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ floorSectionId: sectionId }),
        expect.anything(),
      );
    });
  });

  describe('list', () => {
    it('derives occupancy for the whole page and scopes every read to the tenant', async () => {
      const ctx = setup();
      ctx.tableRepository.list.mockResolvedValue({
        items: [
          tableRow({ label: 'T-4' }),
          tableRow({ id: otherTableId, label: 'T-5' }),
        ],
        total: 2,
      });
      ctx.tableRepository.activeOrderCountsByLabel.mockResolvedValue(
        new Map([['t-4', 1]]),
      );
      const query = Object.assign(new ListTablesDto(), { page: 2, limit: 5 });

      const result = await ctx.service.list(ownerId, query);

      expect(ctx.tableRepository.list).toHaveBeenCalledWith(
        ownerId,
        expect.objectContaining({ skip: 5, limit: 5 }),
      );
      expect(ctx.tableRepository.activeOrderCountsByLabel).toHaveBeenCalledWith(
        ownerId,
        ['T-4', 'T-5'],
      );
      expect(result.items[0]).toMatchObject({
        occupied: true,
        activeOrderCount: 1,
      });
      expect(result.items[1]).toMatchObject({
        occupied: false,
        activeOrderCount: 0,
      });
      expect(result.total).toBe(2);
    });

    it('flags a table held by a live reservation without changing occupancy', async () => {
      const ctx = setup();
      ctx.tableRepository.list.mockResolvedValue({
        items: [tableRow()],
        total: 1,
      });
      ctx.tableRepository.reservedTableIds.mockResolvedValue(
        new Set([tableId]),
      );

      const result = await ctx.service.list(
        ownerId,
        Object.assign(new ListTablesDto(), {}),
      );

      // The booking is additive: no open order, so `occupied` stays false.
      expect(result.items[0]).toMatchObject({
        occupied: false,
        reserved: true,
      });
    });
  });

  describe('getById', () => {
    it('reads one table with its live occupancy', async () => {
      const ctx = setup();
      ctx.tableRepository.findOwnedById.mockResolvedValue(tableRow());
      ctx.tableRepository.activeOrderCountsByLabel.mockResolvedValue(
        new Map([['t-4', 1]]),
      );

      const result = await ctx.service.getById(ownerId, tableId);

      expect(ctx.tableRepository.findOwnedById).toHaveBeenCalledWith(
        ownerId,
        tableId,
      );
      expect(result).toMatchObject({ occupied: true, activeOrderCount: 1 });
    });

    it('reports a foreign table as absent without reading any order', async () => {
      const ctx = setup();
      ctx.tableRepository.findOwnedById.mockResolvedValue(null);

      await expect(
        ctx.service.getById(ownerId, tableId),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(
        ctx.tableRepository.activeOrderCountsByLabel,
      ).not.toHaveBeenCalled();
      expect(ctx.tableRepository.reservedTableIds).not.toHaveBeenCalled();
    });
  });

  describe('update', () => {
    it('rejects a foreign id before writing or auditing', async () => {
      const ctx = setup();
      ctx.tableRepository.findOwnedById.mockResolvedValue(null);

      await expect(
        ctx.service.update(ownerId, { id: tableId, capacity: 2 } as never),
      ).rejects.toMatchObject({ message: 'table.not_found' });
      expect(ctx.tableRepository.update).not.toHaveBeenCalled();
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });

    it('rejects a rename onto another table label', async () => {
      const ctx = setup();
      ctx.tableRepository.findOwnedById.mockResolvedValue(tableRow());
      ctx.tableRepository.findByLabelKey.mockResolvedValue(
        tableRow({ id: otherTableId, label: 'T-5' }),
      );

      await expect(
        ctx.service.update(ownerId, { id: tableId, label: 'T-5' } as never),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(ctx.tableRepository.update).not.toHaveBeenCalled();
    });

    it('accepts a case-only rename of the same table', async () => {
      const ctx = setup();
      ctx.tableRepository.findOwnedById.mockResolvedValue(tableRow());
      ctx.tableRepository.update.mockResolvedValue(tableRow({ label: 't-4' }));

      await ctx.service.update(ownerId, {
        id: tableId,
        label: 't-4',
      } as never);

      // The duplicate probe is skipped: the label still names this row.
      expect(ctx.tableRepository.findByLabelKey).not.toHaveBeenCalled();
      expect(ctx.tableRepository.update).toHaveBeenCalled();
    });

    it('refuses to rename a table an open order still names', async () => {
      const ctx = setup();
      ctx.tableRepository.findOwnedById.mockResolvedValue(tableRow());
      ctx.tableRepository.countActiveOrdersByLabel.mockResolvedValue(1);

      const failure = ctx.service.update(ownerId, {
        id: tableId,
        label: 'T-5',
      } as never);

      await expect(failure).rejects.toMatchObject({ message: 'table.in_use' });
      // The label is the occupancy join key: nothing is rewritten or audited.
      expect(ctx.tableRepository.update).not.toHaveBeenCalled();
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });

    it('allows a rename once no open order names the old label', async () => {
      const ctx = setup();
      ctx.tableRepository.findOwnedById.mockResolvedValue(tableRow());
      ctx.tableRepository.update.mockResolvedValue(tableRow({ label: 'T-5' }));

      await ctx.service.update(ownerId, {
        id: tableId,
        label: 'T-5',
      } as never);

      // The guard ran on the OLD label before the write.
      expect(ctx.tableRepository.countActiveOrdersByLabel).toHaveBeenCalled();
      expect(ctx.tableRepository.update).toHaveBeenCalled();
      expect(ctx.auditService.record).toHaveBeenCalled();
    });

    it('translates a unique collision on rename', async () => {
      const ctx = setup();
      ctx.tableRepository.findOwnedById.mockResolvedValue(tableRow());
      ctx.tableRepository.update.mockRejectedValue({ code: 'P2002' });

      const failure = ctx.service.update(ownerId, {
        id: tableId,
        label: 'T-5',
      } as never);

      await expect(failure).rejects.toMatchObject({
        message: 'table.label_already_exists',
      });
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });

    it('rejects an invalid capacity before writing', async () => {
      const ctx = setup();
      ctx.tableRepository.findOwnedById.mockResolvedValue(tableRow());

      await expect(
        ctx.service.update(ownerId, { id: tableId, capacity: 0 } as never),
      ).rejects.toMatchObject({ message: 'table.capacity_invalid' });
      expect(ctx.tableRepository.update).not.toHaveBeenCalled();
    });

    it('rejects an empty change set instead of auditing a no-op', async () => {
      const ctx = setup();
      ctx.tableRepository.findOwnedById.mockResolvedValue(tableRow());

      await expect(
        ctx.service.update(ownerId, { id: tableId } as never),
      ).rejects.toMatchObject({ message: 'table.nothing_to_update' });
      expect(ctx.tableRepository.update).not.toHaveBeenCalled();
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });

    it('updates the owned table and audits only the changed fields', async () => {
      const ctx = setup();
      ctx.tableRepository.findOwnedById.mockResolvedValue(tableRow());
      ctx.tableRepository.update.mockResolvedValue(tableRow({ capacity: 8 }));

      const result = await ctx.service.update(ownerId, {
        id: tableId,
        capacity: 8,
      } as never);

      expect(ctx.tableRepository.update).toHaveBeenCalledWith(
        ownerId,
        tableId,
        expect.objectContaining({ capacity: 8 }),
        expect.anything(),
      );
      expect(ctx.auditService.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'table.updated',
          details: objectContaining({ capacity: 8 }),
        }),
        expect.anything(),
      );
      expect(result).toMatchObject({ capacity: 8 });
    });

    it('clears the floor section when null is sent', async () => {
      const ctx = setup();
      ctx.tableRepository.findOwnedById.mockResolvedValue(
        tableRow({ floorSectionId: sectionId }),
      );
      ctx.tableRepository.update.mockResolvedValue(tableRow());

      await ctx.service.update(ownerId, {
        id: tableId,
        floorSectionId: null,
      } as never);

      // No ownership probe for a clear, and the null reaches the write.
      expect(
        ctx.tableRepository.findOwnedFloorSectionById,
      ).not.toHaveBeenCalled();
      expect(ctx.tableRepository.update).toHaveBeenCalledWith(
        ownerId,
        tableId,
        expect.objectContaining({ floorSectionId: null }),
        expect.anything(),
      );
    });

    it('refuses to move the table into another tenant section', async () => {
      const ctx = setup();
      ctx.tableRepository.findOwnedById.mockResolvedValue(tableRow());
      ctx.tableRepository.findOwnedFloorSectionById.mockResolvedValue(null);

      await expect(
        ctx.service.update(ownerId, {
          id: tableId,
          floorSectionId: sectionId,
        } as never),
      ).rejects.toMatchObject({ message: 'table.floor_section_not_found' });
      expect(ctx.tableRepository.update).not.toHaveBeenCalled();
    });
  });

  describe('remove', () => {
    it('reports a foreign table as absent and deletes nothing', async () => {
      const ctx = setup();
      ctx.tableRepository.findOwnedById.mockResolvedValue(null);

      await expect(ctx.service.remove(ownerId, tableId)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(ctx.tableRepository.delete).not.toHaveBeenCalled();
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });

    it('deletes the owned table and audits it', async () => {
      const ctx = setup();
      ctx.tableRepository.findOwnedById.mockResolvedValue(tableRow());
      ctx.tableRepository.delete.mockResolvedValue(true);

      await ctx.service.remove(ownerId, tableId, employeeId);

      expect(ctx.tableRepository.delete).toHaveBeenCalledWith(
        ownerId,
        tableId,
        expect.anything(),
      );
      expect(ctx.auditService.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'table.deleted',
          targetId: tableId,
          details: objectContaining({ label: 'T-4', employeeId }),
        }),
        expect.anything(),
      );
    });

    it('writes no audit row when the delete lost its race', async () => {
      const ctx = setup();
      ctx.tableRepository.findOwnedById.mockResolvedValue(tableRow());
      ctx.tableRepository.delete.mockResolvedValue(false);

      await expect(ctx.service.remove(ownerId, tableId)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });

    it('refuses to delete a table an open order still names', async () => {
      const ctx = setup();
      ctx.tableRepository.findOwnedById.mockResolvedValue(tableRow());
      ctx.tableRepository.countActiveOrdersByLabel.mockResolvedValue(1);

      const failure = ctx.service.remove(ownerId, tableId);

      await expect(failure).rejects.toMatchObject({ message: 'table.in_use' });
      expect(ctx.tableRepository.delete).not.toHaveBeenCalled();
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });
  });

  describe('floor sections', () => {
    it('creates a floor section and audits it', async () => {
      const ctx = setup();
      ctx.tableRepository.createFloorSection.mockResolvedValue(sectionRow());

      const result = await ctx.service.createFloorSection(ownerId, {
        name: 'سالن اصلی',
      } as never);

      expect(ctx.tableRepository.createFloorSection).toHaveBeenCalledWith(
        expect.objectContaining({ userId: ownerId, name: 'سالن اصلی' }),
        expect.anything(),
      );
      expect(ctx.auditService.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'table.floor_section_created',
          targetType: 'floor_section',
        }),
        expect.anything(),
      );
      expect(result).toMatchObject({ _id: sectionId });
    });

    it('reads only an owned floor section', async () => {
      const ctx = setup();
      ctx.tableRepository.findOwnedFloorSectionById.mockResolvedValue(null);

      await expect(
        ctx.service.getFloorSectionById(ownerId, sectionId),
      ).rejects.toMatchObject({ message: 'table.floor_section_not_found' });
    });

    it('lists the tenant page with the DTO bounds', async () => {
      const ctx = setup();
      const query = Object.assign(new ListFloorSectionsDto(), {
        page: 3,
        limit: 10,
        search: 'تراس',
      });

      await ctx.service.listFloorSections(ownerId, query);

      expect(ctx.tableRepository.listFloorSections).toHaveBeenCalledWith(
        ownerId,
        { search: 'تراس', skip: 20, limit: 10 },
      );
    });

    it('updates and audits a floor section', async () => {
      const ctx = setup();
      ctx.tableRepository.findOwnedFloorSectionById.mockResolvedValue(
        sectionRow(),
      );
      ctx.tableRepository.updateFloorSection.mockResolvedValue(
        sectionRow({ name: 'تراس' }),
      );

      const result = await ctx.service.updateFloorSection(ownerId, {
        id: sectionId,
        name: 'تراس',
      } as never);

      expect(ctx.auditService.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'table.floor_section_updated' }),
        expect.anything(),
      );
      expect(result).toMatchObject({ name: 'تراس' });
    });

    it('rejects an empty floor-section change set', async () => {
      const ctx = setup();
      ctx.tableRepository.findOwnedFloorSectionById.mockResolvedValue(
        sectionRow(),
      );

      await expect(
        ctx.service.updateFloorSection(ownerId, { id: sectionId } as never),
      ).rejects.toMatchObject({ message: 'table.nothing_to_update' });
      expect(ctx.tableRepository.updateFloorSection).not.toHaveBeenCalled();
    });

    it('deletes and audits a floor section of the tenant only', async () => {
      const ctx = setup();
      ctx.tableRepository.findOwnedFloorSectionById.mockResolvedValue(
        sectionRow(),
      );
      ctx.tableRepository.deleteFloorSection.mockResolvedValue(true);

      await ctx.service.removeFloorSection(ownerId, sectionId);

      expect(ctx.tableRepository.deleteFloorSection).toHaveBeenCalledWith(
        ownerId,
        sectionId,
        expect.anything(),
      );
      expect(ctx.auditService.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'table.floor_section_deleted' }),
        expect.anything(),
      );
    });

    it('reports a floor section that vanished before its update', async () => {
      const ctx = setup();
      ctx.tableRepository.findOwnedFloorSectionById.mockResolvedValue(
        sectionRow(),
      );
      ctx.tableRepository.updateFloorSection.mockResolvedValue(null);

      const failure = ctx.service.updateFloorSection(ownerId, {
        id: sectionId,
        name: 'تراس',
      } as never);

      await expect(failure).rejects.toMatchObject({
        message: 'table.floor_section_not_found',
      });
      // Nothing was written, so nothing is audited.
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });

    it('writes no audit row when the floor-section delete lost its race', async () => {
      const ctx = setup();
      ctx.tableRepository.findOwnedFloorSectionById.mockResolvedValue(
        sectionRow(),
      );
      ctx.tableRepository.deleteFloorSection.mockResolvedValue(false);

      const failure = ctx.service.removeFloorSection(ownerId, sectionId);

      await expect(failure).rejects.toMatchObject({
        message: 'table.floor_section_not_found',
      });
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });
  });

  describe('resolveOrderTable', () => {
    it('keeps free text when the tenant has no tables (backward compatible)', async () => {
      const ctx = setup();
      ctx.tableRepository.countActiveForTenant.mockResolvedValue(0);

      const label = await ctx.service.resolveOrderTable(ownerId, '  T-9 ');

      expect(label).toBe('T-9');
      // Nothing to match against: the map is never queried.
      expect(ctx.tableRepository.findActiveByLabelOrId).not.toHaveBeenCalled();
    });

    it('treats a tenant whose tables are all retired as unmapped (free text)', async () => {
      const ctx = setup();
      // Inactive tables do not count: a retired dining room must not lock the
      // business out of taking orders.
      ctx.tableRepository.countActiveForTenant.mockResolvedValue(0);

      const label = await ctx.service.resolveOrderTable(ownerId, 'T-9');

      expect(label).toBe('T-9');
      expect(ctx.tableRepository.findActiveByLabelOrId).not.toHaveBeenCalled();
    });

    it('returns the canonical label for a known active table', async () => {
      const ctx = setup();
      ctx.tableRepository.countActiveForTenant.mockResolvedValue(3);
      ctx.tableRepository.findActiveByLabelOrId.mockResolvedValue(
        tableRow({ label: 'T-4' }),
      );

      const label = await ctx.service.resolveOrderTable(ownerId, 't4');

      expect(ctx.tableRepository.findActiveByLabelOrId).toHaveBeenCalledWith(
        ownerId,
        't4',
      );
      // Stored canonically so occupancy matches exactly.
      expect(label).toBe('T-4');
    });

    it('forwards a UUID unchanged so a table can be named by id', async () => {
      const ctx = setup();
      ctx.tableRepository.countActiveForTenant.mockResolvedValue(1);
      ctx.tableRepository.findActiveByLabelOrId.mockResolvedValue(tableRow());

      await ctx.service.resolveOrderTable(ownerId, tableId);

      expect(ctx.tableRepository.findActiveByLabelOrId).toHaveBeenCalledWith(
        ownerId,
        tableId,
      );
    });

    it('rejects an unknown or retired table once the tenant has tables', async () => {
      const ctx = setup();
      ctx.tableRepository.countActiveForTenant.mockResolvedValue(1);
      ctx.tableRepository.findActiveByLabelOrId.mockResolvedValue(null);

      await expect(
        ctx.service.resolveOrderTable(ownerId, 'T-9'),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        ctx.service.resolveOrderTable(ownerId, 'T-9'),
      ).rejects.toMatchObject({ message: 'table.table_not_available' });
    });

    it('never reads another tenant map: the owner id is the scope', async () => {
      const ctx = setup();
      ctx.tableRepository.countActiveForTenant.mockResolvedValue(1);
      ctx.tableRepository.findActiveByLabelOrId.mockResolvedValue(tableRow());

      await ctx.service.resolveOrderTable(otherOwnerId, 'T-4');

      expect(ctx.tableRepository.countActiveForTenant).toHaveBeenCalledWith(
        otherOwnerId,
      );
      expect(ctx.tableRepository.countActiveForTenant).not.toHaveBeenCalledWith(
        ownerId,
      );
      expect(ctx.tableRepository.findActiveByLabelOrId).toHaveBeenCalledWith(
        otherOwnerId,
        'T-4',
      );
    });

    it('ignores a blank table without reading the map', async () => {
      const ctx = setup();

      expect(await ctx.service.resolveOrderTable(ownerId, '   ')).toBe('');
      expect(ctx.tableRepository.countActiveForTenant).not.toHaveBeenCalled();
    });
  });
});
