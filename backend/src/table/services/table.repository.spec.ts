import { randomUUID } from 'crypto';
import { activeOrderStatuses } from '../../order/order-status';
import { blockingReservationStatuses } from '../reservation-status';
import { normalizeTableLabel, TableRepository } from './table.repository';

const ownerId = randomUUID();
const tableId = randomUUID();
const sectionId = randomUUID();

function setup() {
  const table = {
    create: jest.fn(),
    findFirst: jest.fn(),
    findUnique: jest.fn(),
    findMany: jest.fn().mockResolvedValue([]),
    count: jest.fn().mockResolvedValue(0),
    updateMany: jest.fn(),
    deleteMany: jest.fn(),
  };
  const floorSection = {
    create: jest.fn(),
    findFirst: jest.fn(),
    findMany: jest.fn().mockResolvedValue([]),
    count: jest.fn().mockResolvedValue(0),
    updateMany: jest.fn(),
    deleteMany: jest.fn(),
  };
  const order = {
    groupBy: jest.fn().mockResolvedValue([]),
    count: jest.fn().mockResolvedValue(0),
  };
  const reservation = {
    groupBy: jest.fn().mockResolvedValue([]),
  };
  const prisma = { table, floorSection, order, reservation };
  const repository = new TableRepository(prisma as never);
  return { repository, prisma, table, floorSection, order, reservation };
}

/** The single argument of the first call to a mock. */
function firstArg(mock: jest.Mock): Record<string, unknown> {
  return (mock.mock.calls[0] as unknown as unknown[])[0] as Record<
    string,
    unknown
  >;
}

/** One stored table row. */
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

describe('normalizeTableLabel', () => {
  it('trims and folds case so a typed table matches its stored label', () => {
    expect(normalizeTableLabel(' T-4 ')).toBe('t-4');
    expect(normalizeTableLabel('t-4')).toBe(normalizeTableLabel('T-4'));
  });
});

describe('TableRepository', () => {
  describe('tables', () => {
    it('writes the tenant and drops unset optional columns', async () => {
      const ctx = setup();
      ctx.table.create.mockResolvedValue(tableRow());

      await ctx.repository.create({
        userId: ownerId,
        label: 'T-4',
        capacity: 4,
      });

      expect(firstArg(ctx.table.create)).toEqual({
        data: {
          userId: ownerId,
          label: 'T-4',
          labelKey: 't-4',
          capacity: 4,
        },
      });
    });

    it('attaches the floor section when one is given', async () => {
      const ctx = setup();
      ctx.table.create.mockResolvedValue(
        tableRow({ floorSectionId: sectionId }),
      );

      await ctx.repository.create({
        userId: ownerId,
        label: 'T-4',
        capacity: 4,
        isActive: false,
        floorSectionId: sectionId,
      });

      expect(firstArg(ctx.table.create).data).toMatchObject({
        isActive: false,
        floorSectionId: sectionId,
      });
    });

    it('runs on the caller transaction when one is given', async () => {
      const ctx = setup();
      const tx = { table: { create: jest.fn().mockResolvedValue(tableRow()) } };

      await ctx.repository.create(
        { userId: ownerId, label: 'T-4', capacity: 4 },
        tx as never,
      );

      expect(tx.table.create).toHaveBeenCalled();
      expect(ctx.table.create).not.toHaveBeenCalled();
    });

    it('scopes the single read by id AND tenant', async () => {
      const ctx = setup();
      ctx.table.findFirst.mockResolvedValue(tableRow());

      await ctx.repository.findOwnedById(ownerId, tableId);

      expect(ctx.table.findFirst).toHaveBeenCalledWith({
        where: { id: tableId, userId: ownerId },
      });
    });

    it('treats a malformed id as absent instead of querying', async () => {
      const ctx = setup();

      expect(await ctx.repository.findOwnedById(ownerId, 'nope')).toBeNull();
      expect(ctx.table.findFirst).not.toHaveBeenCalled();
    });

    it('probes a duplicate through the normalised key inside the tenant', async () => {
      const ctx = setup();
      ctx.table.findUnique.mockResolvedValue(tableRow());

      await ctx.repository.findByLabelKey(ownerId, ' T-4 ');

      // The same key the unique index guards: "T-4" and "t-4" cannot coexist.
      expect(ctx.table.findUnique).toHaveBeenCalledWith({
        where: { userId_labelKey: { userId: ownerId, labelKey: 't-4' } },
      });
    });

    it('lists one tenant page with the filters in the where', async () => {
      const ctx = setup();
      ctx.table.findMany.mockResolvedValue([tableRow()]);
      ctx.table.count.mockResolvedValue(1);

      const result = await ctx.repository.list(ownerId, {
        isActive: true,
        floorSectionId: sectionId,
        search: 'T',
        skip: 10,
        limit: 5,
      });

      const args = firstArg(ctx.table.findMany);
      expect(args.where).toMatchObject({
        userId: ownerId,
        isActive: true,
        floorSectionId: sectionId,
        label: { contains: 'T', mode: 'insensitive' },
      });
      expect(args).toMatchObject({ skip: 10, take: 5 });
      expect(result.total).toBe(1);
    });

    it('matches nothing for a malformed floor-section filter', async () => {
      const ctx = setup();

      const result = await ctx.repository.list(ownerId, {
        floorSectionId: 'not-a-uuid',
        skip: 0,
        limit: 20,
      });

      expect(result).toEqual({ items: [], total: 0 });
      expect(ctx.table.findMany).not.toHaveBeenCalled();
    });

    it('updates with the tenant in the same statement and reads the row back', async () => {
      const ctx = setup();
      ctx.table.updateMany.mockResolvedValue({ count: 1 });
      ctx.table.findFirst.mockResolvedValue(tableRow({ capacity: 8 }));

      const row = await ctx.repository.update(ownerId, tableId, {
        capacity: 8,
      });

      expect(firstArg(ctx.table.updateMany)).toMatchObject({
        where: { id: tableId, userId: ownerId },
        data: { capacity: 8 },
      });
      expect(row).toMatchObject({ capacity: 8 });
    });

    it('returns null when the guarded update matched a foreign or gone row', async () => {
      const ctx = setup();
      ctx.table.updateMany.mockResolvedValue({ count: 0 });

      expect(
        await ctx.repository.update(ownerId, tableId, { capacity: 8 }),
      ).toBeNull();
      expect(ctx.table.findFirst).not.toHaveBeenCalled();
    });

    it('deletes only the tenant row and reports whether it existed', async () => {
      const ctx = setup();
      ctx.table.deleteMany.mockResolvedValue({ count: 1 });

      expect(await ctx.repository.delete(ownerId, tableId)).toBe(true);
      expect(ctx.table.deleteMany).toHaveBeenCalledWith({
        where: { id: tableId, userId: ownerId },
      });

      ctx.table.deleteMany.mockResolvedValue({ count: 0 });
      expect(await ctx.repository.delete(ownerId, tableId)).toBe(false);
    });
  });

  describe('occupancy', () => {
    it('counts only non-final orders, scoped to the tenant and the requested labels', async () => {
      const ctx = setup();
      ctx.order.groupBy.mockResolvedValue([
        { table: 'T-4', _count: { _all: 2 } },
        { table: 't-4', _count: { _all: 1 } },
        { table: 'T-5', _count: { _all: 1 } },
      ]);

      const labels = ['T-4', 'T-5'];
      const counts = await ctx.repository.activeOrderCountsByLabel(
        ownerId,
        labels,
      );

      expect(firstArg(ctx.order.groupBy)).toMatchObject({
        by: ['table'],
        where: {
          userId: ownerId,
          // Exactly the open statuses: a cancelled/completed order is out,
          // so a table is released by the status move alone.
          status: { in: activeOrderStatuses() },
          table: { in: ['T-4', 'T-5'] },
        },
        _count: { _all: true },
      });
      // The final statuses can never keep a table occupied.
      const where = firstArg(ctx.order.groupBy).where as {
        status: { in: string[] };
      };
      expect(where.status.in).not.toContain('completed');
      expect(where.status.in).not.toContain('cancelled');
      // Case variants of the same label merge onto one key.
      expect(counts.get('t-4')).toBe(3);
      expect(counts.get('t-5')).toBe(1);
    });

    it('reads no orders for an empty label list or a malformed tenant', async () => {
      const ctx = setup();

      expect(
        await ctx.repository.activeOrderCountsByLabel(ownerId, []),
      ).toEqual(new Map());
      expect(
        await ctx.repository.activeOrderCountsByLabel('nope', ['T-4']),
      ).toEqual(new Map());
      expect(ctx.order.groupBy).not.toHaveBeenCalled();
    });

    it('flags only tables whose non-cancelled booking window contains now', async () => {
      const ctx = setup();
      ctx.reservation.groupBy.mockResolvedValue([
        { tableId },
        { tableId: null },
      ]);
      const now = new Date('2026-12-14T18:00:00.000Z');

      const reserved = await ctx.repository.reservedTableIds(
        ownerId,
        [tableId],
        now,
      );

      expect(firstArg(ctx.reservation.groupBy)).toMatchObject({
        by: ['tableId'],
        where: {
          userId: ownerId,
          tableId: { in: [tableId] },
          // Exactly the statuses the overlap guard blocks on.
          status: { in: blockingReservationStatuses() },
          // Half-open window contains now: a next-month booking is not
          // "reserved today", and an ended one releases with no write.
          startsAt: { lte: now },
          endsAt: { gt: now },
        },
      });
      expect(reserved).toEqual(new Set([tableId]));
    });

    it('reads no reservations for an empty table list or a malformed tenant', async () => {
      const ctx = setup();

      expect(await ctx.repository.reservedTableIds(ownerId, [])).toEqual(
        new Set(),
      );
      expect(await ctx.repository.reservedTableIds('nope', [tableId])).toEqual(
        new Set(),
      );
      expect(ctx.reservation.groupBy).not.toHaveBeenCalled();
    });
  });

  describe('order table lookup', () => {
    it('counts only ACTIVE tables of the tenant', async () => {
      const ctx = setup();
      ctx.table.count.mockResolvedValue(3);

      expect(await ctx.repository.countActiveForTenant(ownerId)).toBe(3);
      // A retired table must not count, or a business that deactivated its
      // whole dining room could never take an order again.
      expect(ctx.table.count).toHaveBeenCalledWith({
        where: { userId: ownerId, isActive: true },
      });
    });

    it('matches an active table by its normalised label', async () => {
      const ctx = setup();
      ctx.table.findFirst.mockResolvedValue(tableRow());

      await ctx.repository.findActiveByLabelOrId(ownerId, ' t-4 ');

      expect(firstArg(ctx.table.findFirst)).toMatchObject({
        where: {
          userId: ownerId,
          isActive: true,
          OR: [{ labelKey: 't-4' }],
        },
      });
    });

    it('adds the id clause only for a UUID so a label is never cast to an id', async () => {
      const ctx = setup();
      ctx.table.findFirst.mockResolvedValue(tableRow());

      await ctx.repository.findActiveByLabelOrId(ownerId, tableId);

      const where = firstArg(ctx.table.findFirst).where as {
        OR: Record<string, unknown>[];
      };
      expect(where.OR).toHaveLength(2);
      expect(where.OR[1]).toEqual({ id: tableId });
    });

    it('counts open orders naming a label, scoped to the tenant', async () => {
      const ctx = setup();
      ctx.order.count.mockResolvedValue(2);

      expect(
        await ctx.repository.countActiveOrdersByLabel(ownerId, ' T-4 '),
      ).toBe(2);
      expect(firstArg(ctx.order.count)).toEqual({
        where: {
          userId: ownerId,
          // Only non-final orders hold a table: a completed/cancelled one
          // must never block a rename or delete.
          status: { in: activeOrderStatuses() },
          table: { equals: 'T-4', mode: 'insensitive' },
        },
      });
    });
  });

  describe('floor sections', () => {
    it('creates under the tenant and keeps the display order', async () => {
      const ctx = setup();
      ctx.floorSection.create.mockResolvedValue({
        id: sectionId,
        userId: ownerId,
        name: 'تراس',
        sortOrder: 2,
      });

      await ctx.repository.createFloorSection({
        userId: ownerId,
        name: 'تراس',
        sortOrder: 2,
      });

      expect(firstArg(ctx.floorSection.create)).toEqual({
        data: { userId: ownerId, name: 'تراس', sortOrder: 2 },
      });
    });

    it('scopes the single read by id AND tenant', async () => {
      const ctx = setup();
      ctx.floorSection.findFirst.mockResolvedValue(null);

      expect(
        await ctx.repository.findOwnedFloorSectionById(ownerId, sectionId),
      ).toBeNull();
      expect(ctx.floorSection.findFirst).toHaveBeenCalledWith({
        where: { id: sectionId, userId: ownerId },
      });
    });

    it('lists the tenant by display order', async () => {
      const ctx = setup();

      await ctx.repository.listFloorSections(ownerId, {
        search: 'تراس',
        skip: 0,
        limit: 20,
      });

      const args = firstArg(ctx.floorSection.findMany);
      expect(args.where).toMatchObject({
        userId: ownerId,
        name: { contains: 'تراس', mode: 'insensitive' },
      });
      expect(args.orderBy).toEqual([
        { sortOrder: 'asc' },
        { createdAt: 'asc' },
        { id: 'asc' },
      ]);
    });

    it('updates and deletes with the ownership guard in the statement', async () => {
      const ctx = setup();
      ctx.floorSection.updateMany.mockResolvedValue({ count: 1 });
      ctx.floorSection.findFirst.mockResolvedValue({ id: sectionId });
      ctx.floorSection.deleteMany.mockResolvedValue({ count: 1 });

      await ctx.repository.updateFloorSection(ownerId, sectionId, {
        name: 'تراس',
      });
      expect(firstArg(ctx.floorSection.updateMany)).toMatchObject({
        where: { id: sectionId, userId: ownerId },
        data: { name: 'تراس' },
      });

      expect(await ctx.repository.deleteFloorSection(ownerId, sectionId)).toBe(
        true,
      );
      expect(ctx.floorSection.deleteMany).toHaveBeenCalledWith({
        where: { id: sectionId, userId: ownerId },
      });
    });
  });
});
