import { randomUUID } from 'crypto';
import {
  blockingReservationStatuses,
  RESERVATION_STATUSES,
} from '../reservation-status';
import { ReservationRepository } from './reservation.repository';

const ownerId = randomUUID();
const reservationId = randomUUID();
const tableId = randomUUID();

function setup() {
  const reservation = {
    create: jest.fn(),
    findFirst: jest.fn(),
    findMany: jest.fn().mockResolvedValue([]),
    count: jest.fn().mockResolvedValue(0),
    updateMany: jest.fn(),
    deleteMany: jest.fn(),
  };
  const table = { findFirst: jest.fn() };
  const prisma = { reservation, table };
  const repository = new ReservationRepository(prisma as never);
  return { repository, prisma, reservation, table };
}

/** The single argument of the first call to a mock. */
function firstArg(mock: jest.Mock): Record<string, unknown> {
  return (mock.mock.calls[0] as unknown as unknown[])[0] as Record<
    string,
    unknown
  >;
}

/** One stored reservation row. */
function reservationRow(overrides: Record<string, unknown> = {}) {
  return {
    id: reservationId,
    userId: ownerId,
    tableId,
    customerName: 'سارا',
    customerPhone: '',
    startsAt: new Date('2026-12-20T18:00:00.000Z'),
    endsAt: new Date('2026-12-20T19:30:00.000Z'),
    partySize: 4,
    notes: '',
    status: 'pending',
    createdAt: new Date('2026-12-14T10:00:00.000Z'),
    updatedAt: new Date('2026-12-14T10:00:00.000Z'),
    ...overrides,
  };
}

describe('ReservationRepository', () => {
  describe('create', () => {
    it('writes the tenant and every submitted column, leaving status to the default', async () => {
      const ctx = setup();
      ctx.reservation.create.mockResolvedValue(reservationRow());
      const startsAt = new Date('2026-12-20T18:00:00.000Z');
      const endsAt = new Date('2026-12-20T19:30:00.000Z');

      await ctx.repository.create({
        userId: ownerId,
        tableId,
        customerName: 'سارا',
        customerPhone: '09120000000',
        startsAt,
        endsAt,
        partySize: 4,
        notes: 'کنار پنجره',
      });

      expect(firstArg(ctx.reservation.create).data).toEqual({
        userId: ownerId,
        tableId,
        customerName: 'سارا',
        customerPhone: '09120000000',
        startsAt,
        endsAt,
        partySize: 4,
        notes: 'کنار پنجره',
      });
    });

    it('runs on the caller transaction when one is given', async () => {
      const ctx = setup();
      const tx = {
        reservation: { create: jest.fn().mockResolvedValue(reservationRow()) },
      };

      await ctx.repository.create(
        {
          userId: ownerId,
          tableId,
          customerName: 'سارا',
          customerPhone: '',
          startsAt: new Date(),
          endsAt: new Date(),
          partySize: 2,
          notes: '',
        },
        tx as never,
      );

      expect(tx.reservation.create).toHaveBeenCalled();
      expect(ctx.reservation.create).not.toHaveBeenCalled();
    });
  });

  describe('reads', () => {
    it('scopes the single read by id AND tenant', async () => {
      const ctx = setup();
      ctx.reservation.findFirst.mockResolvedValue(reservationRow());

      await ctx.repository.findOwnedById(ownerId, reservationId);

      expect(firstArg(ctx.reservation.findFirst)).toEqual({
        where: { id: reservationId, userId: ownerId },
      });
    });

    it('treats a malformed id as absent instead of querying', async () => {
      const ctx = setup();

      expect(await ctx.repository.findOwnedById(ownerId, 'nope')).toBeNull();
      expect(ctx.reservation.findFirst).not.toHaveBeenCalled();
    });

    it('reads capacity through the tenant, never the bare FK id', async () => {
      const ctx = setup();
      ctx.table.findFirst.mockResolvedValue({ id: tableId, capacity: 4 });

      const table = await ctx.repository.findOwnedTable(ownerId, tableId);

      expect(firstArg(ctx.table.findFirst)).toEqual({
        where: { id: tableId, userId: ownerId },
        select: { id: true, capacity: true },
      });
      expect(table).toEqual({ id: tableId, capacity: 4 });
    });

    it('treats a malformed table id as absent', async () => {
      const ctx = setup();

      expect(await ctx.repository.findOwnedTable(ownerId, 'nope')).toBeNull();
      expect(ctx.table.findFirst).not.toHaveBeenCalled();
    });
  });

  describe('overlap probe', () => {
    it('matches a half-open overlap on the same table, excluding cancelled bookings', async () => {
      const ctx = setup();
      const startsAt = new Date('2026-12-20T18:00:00.000Z');
      const endsAt = new Date('2026-12-20T19:30:00.000Z');

      await ctx.repository.countOverlapping(ownerId, tableId, startsAt, endsAt);

      expect(firstArg(ctx.reservation.count)).toEqual({
        where: {
          userId: ownerId,
          tableId,
          status: { in: blockingReservationStatuses() },
          // Strict comparisons: [18:00, 19:30) does not overlap [19:30, 20:00).
          startsAt: { lt: endsAt },
          endsAt: { gt: startsAt },
        },
      });
      const where = firstArg(ctx.reservation.count).where as {
        status: { in: string[] };
      };
      expect(where.status.in).not.toContain('cancelled');
      expect(where.status.in).toEqual(
        RESERVATION_STATUSES.filter((status) => status !== 'cancelled'),
      );
    });

    it('excludes the row being updated so it never conflicts with itself', async () => {
      const ctx = setup();

      await ctx.repository.countOverlapping(
        ownerId,
        tableId,
        new Date('2026-12-20T18:00:00.000Z'),
        new Date('2026-12-20T19:30:00.000Z'),
        reservationId,
      );

      const where = firstArg(ctx.reservation.count).where as {
        id?: { not: string };
      };
      expect(where.id).toEqual({ not: reservationId });
    });

    it('reads nothing for a malformed table or tenant', async () => {
      const ctx = setup();

      expect(
        await ctx.repository.countOverlapping(
          'nope',
          tableId,
          new Date(),
          new Date(),
        ),
      ).toBe(0);
      expect(ctx.reservation.count).not.toHaveBeenCalled();
    });
  });

  describe('writes', () => {
    it('updates with the tenant in the same statement and reads the row back', async () => {
      const ctx = setup();
      ctx.reservation.updateMany.mockResolvedValue({ count: 1 });
      ctx.reservation.findFirst.mockResolvedValue(
        reservationRow({ status: 'confirmed' }),
      );

      const row = await ctx.repository.update(ownerId, reservationId, {
        status: 'confirmed',
        expectedStatus: 'pending',
        notes: 'کنار پنجره',
      });

      expect(firstArg(ctx.reservation.updateMany)).toEqual({
        // The read status is a precondition: a concurrent move matches nothing.
        where: { id: reservationId, userId: ownerId, status: 'pending' },
        data: { status: 'confirmed', notes: 'کنار پنجره' },
      });
      expect(row).toMatchObject({ status: 'confirmed' });
    });

    it('leaves the status out of the where when no status is written', async () => {
      const ctx = setup();
      ctx.reservation.updateMany.mockResolvedValue({ count: 1 });
      ctx.reservation.findFirst.mockResolvedValue(reservationRow());

      await ctx.repository.update(ownerId, reservationId, { notes: 'x' });

      expect(firstArg(ctx.reservation.updateMany)).toEqual({
        where: { id: reservationId, userId: ownerId },
        data: { notes: 'x' },
      });
    });

    it('returns null when the guarded update matched a foreign or gone row', async () => {
      const ctx = setup();
      ctx.reservation.updateMany.mockResolvedValue({ count: 0 });

      const row = await ctx.repository.update(ownerId, reservationId, {
        notes: 'x',
      });

      expect(row).toBeNull();
      expect(ctx.reservation.findFirst).not.toHaveBeenCalled();
    });

    it('deletes only the tenant row and reports whether it existed', async () => {
      const ctx = setup();
      ctx.reservation.deleteMany.mockResolvedValue({ count: 1 });

      expect(await ctx.repository.delete(ownerId, reservationId)).toBe(true);
      expect(firstArg(ctx.reservation.deleteMany)).toEqual({
        where: { id: reservationId, userId: ownerId },
      });
    });
  });

  describe('list', () => {
    it('pages the tenant agenda with the filters in the where', async () => {
      const ctx = setup();

      await ctx.repository.list(ownerId, {
        status: 'pending',
        tableId,
        skip: 20,
        limit: 10,
      });

      expect(firstArg(ctx.reservation.findMany)).toMatchObject({
        where: { userId: ownerId, status: 'pending', tableId },
        orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
        skip: 20,
        take: 10,
      });
      expect(ctx.reservation.count).toHaveBeenCalledWith({
        where: { userId: ownerId, status: 'pending', tableId },
      });
    });

    it('matches nothing for a malformed table filter instead of widening the page', async () => {
      const ctx = setup();

      const result = await ctx.repository.list(ownerId, {
        tableId: 'nope',
        skip: 0,
        limit: 10,
      });

      expect(result).toEqual({ items: [], total: 0 });
      expect(ctx.reservation.findMany).not.toHaveBeenCalled();
    });
  });
});
