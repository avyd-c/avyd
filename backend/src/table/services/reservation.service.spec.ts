import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { ListReservationsDto } from '../dto/list-reservations.dto';
import { ReservationService } from './reservation.service';

const ownerId = randomUUID();
const otherOwnerId = randomUUID();
const reservationId = randomUUID();
const tableId = randomUUID();
const employeeId = randomUUID();

function setup() {
  const reservationRepository = {
    create: jest.fn(),
    findOwnedById: jest.fn(),
    findOwnedTable: jest.fn(),
    countOverlapping: jest.fn().mockResolvedValue(0),
    update: jest.fn(),
    delete: jest.fn(),
    list: jest.fn().mockResolvedValue({ items: [], total: 0 }),
  };
  const auditService = {
    record: jest.fn().mockResolvedValue({ id: randomUUID() }),
  };
  const tx = { marker: 'tx' };
  const prisma = {
    $transaction: jest.fn((work: (client: unknown) => unknown) => work(tx)),
  };
  const service = new ReservationService(
    reservationRepository as never,
    auditService as never,
    prisma as never,
  );
  return { service, reservationRepository, auditService, prisma, tx };
}

/** One stored reservation row as the repository hands it back. */
function reservationRow(overrides: Record<string, unknown> = {}) {
  return {
    id: reservationId,
    userId: ownerId,
    tableId,
    customerName: 'سارا',
    customerPhone: '09120000000',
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

/** The tenant's table row the capacity check reads. */
function tableRow(overrides: Record<string, unknown> = {}) {
  return { id: tableId, capacity: 4, ...overrides };
}

/**
 * A PostgreSQL error as Prisma 7 + the pg driver adapter reports it. Unmapped
 * SQLSTATEs (23P01 is one) become P2039 with the adapter error - including the
 * original SQLSTATE - under `meta.driverAdapterError`.
 */
function prismaDatabaseError(sqlState: string, message: string) {
  return Object.assign(
    new Error(`Database error. Code: \`${sqlState}\`. Message: \`${message}\``),
    {
      code: 'P2039',
      meta: {
        driverAdapterError: {
          cause: {
            kind: 'postgres',
            code: sqlState,
            originalCode: sqlState,
            originalMessage: message,
            message,
          },
        },
      },
    },
  );
}

/** The exclusion constraint's message, as PostgreSQL renders it. */
const overlapMessage =
  'conflicting key value violates exclusion constraint "reservations_no_overlap"';

function createDto(overrides: Record<string, unknown> = {}) {
  return {
    tableId,
    customerName: 'سارا',
    startsAt: '2026-12-20T18:00:00.000Z',
    endsAt: '2026-12-20T19:30:00.000Z',
    partySize: 4,
    ...overrides,
  } as never;
}

const startsAt = new Date('2026-12-20T18:00:00.000Z');
const endsAt = new Date('2026-12-20T19:30:00.000Z');

describe('ReservationService', () => {
  describe('create', () => {
    it('stores the booking under the caller tenant and audits it in the same transaction', async () => {
      const ctx = setup();
      ctx.reservationRepository.findOwnedTable.mockResolvedValue(tableRow());
      ctx.reservationRepository.create.mockResolvedValue(reservationRow());

      const result = await ctx.service.create(ownerId, createDto(), employeeId);

      expect(ctx.reservationRepository.findOwnedTable).toHaveBeenCalledWith(
        ownerId,
        tableId,
        ctx.tx,
      );
      expect(ctx.reservationRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: ownerId,
          tableId,
          customerName: 'سارا',
          startsAt,
          endsAt,
          partySize: 4,
        }),
        ctx.tx,
      );
      expect(ctx.auditService.record).toHaveBeenCalledWith(
        expect.objectContaining({
          actorId: ownerId,
          ownerId,
          action: 'table.reservation_created',
          targetType: 'reservation',
          targetId: reservationId,
          details: expect.objectContaining({ employeeId }) as unknown,
        }),
        ctx.tx,
      );
      expect(result).toMatchObject({ id: reservationId, _id: reservationId });
      expect(result).not.toHaveProperty('userId');
    });

    it('rejects an overlapping booking of the same table and writes nothing', async () => {
      const ctx = setup();
      ctx.reservationRepository.findOwnedTable.mockResolvedValue(tableRow());
      ctx.reservationRepository.countOverlapping.mockResolvedValue(1);

      const failure = ctx.service.create(ownerId, createDto());

      await expect(failure).rejects.toBeInstanceOf(ConflictException);
      await expect(failure).rejects.toMatchObject({
        message: 'table.reservation_overlap',
      });
      expect(ctx.reservationRepository.create).not.toHaveBeenCalled();
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });

    it('maps the database exclusion violation to the same 409 as the sequential check', async () => {
      const ctx = setup();
      ctx.reservationRepository.findOwnedTable.mockResolvedValue(tableRow());
      // The pre-check counted zero; a concurrent booking committed first and
      // the reservations_no_overlap constraint rejected this insert.
      ctx.reservationRepository.create.mockRejectedValue(
        prismaDatabaseError('23P01', overlapMessage),
      );

      const failure = ctx.service.create(ownerId, createDto());

      await expect(failure).rejects.toBeInstanceOf(ConflictException);
      await expect(failure).rejects.toMatchObject({
        message: 'table.reservation_overlap',
      });
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });

    it('reads the exclusion SQLSTATE out of a raw-query P2010 as well', async () => {
      const ctx = setup();
      ctx.reservationRepository.findOwnedTable.mockResolvedValue(tableRow());
      // Raw-query failures carry the SQLSTATE in `meta`, with no adapter error.
      ctx.reservationRepository.create.mockRejectedValue({
        code: 'P2010',
        meta: { code: '23P01', message: overlapMessage },
      });

      await expect(
        ctx.service.create(ownerId, createDto()),
      ).rejects.toMatchObject({ message: 'table.reservation_overlap' });
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });

    it('rethrows an unrelated database error instead of claiming an overlap', async () => {
      const ctx = setup();
      ctx.reservationRepository.findOwnedTable.mockResolvedValue(tableRow());
      const dbError = prismaDatabaseError(
        '40001',
        'could not serialize access due to concurrent update',
      );
      ctx.reservationRepository.create.mockRejectedValue(dbError);

      await expect(ctx.service.create(ownerId, createDto())).rejects.toBe(
        dbError,
      );
    });

    it('passes the exact half-open window so a back-to-back booking is allowed', async () => {
      const ctx = setup();
      ctx.reservationRepository.findOwnedTable.mockResolvedValue(tableRow());
      ctx.reservationRepository.create.mockResolvedValue(reservationRow());

      await ctx.service.create(ownerId, createDto());

      // The repository decides adjacency with strict `<`/`>`: passing the
      // untouched window is what makes [18:00, 19:30) + [19:30, 20:00) legal.
      expect(ctx.reservationRepository.countOverlapping).toHaveBeenCalledWith(
        ownerId,
        tableId,
        startsAt,
        endsAt,
        undefined,
        ctx.tx,
      );
    });

    it('rejects a party larger than the table capacity and writes nothing', async () => {
      const ctx = setup();
      ctx.reservationRepository.findOwnedTable.mockResolvedValue(
        tableRow({ capacity: 2 }),
      );

      const failure = ctx.service.create(ownerId, createDto({ partySize: 3 }));

      await expect(failure).rejects.toBeInstanceOf(BadRequestException);
      await expect(failure).rejects.toMatchObject({
        message: 'table.reservation_capacity_exceeded',
      });
      expect(ctx.reservationRepository.create).not.toHaveBeenCalled();
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });

    it('reports a table of another tenant as absent and writes nothing', async () => {
      const ctx = setup();
      // findOwnedTable is tenant-scoped, so a foreign table is null, exactly
      // like a missing one.
      ctx.reservationRepository.findOwnedTable.mockResolvedValue(null);

      await expect(
        ctx.service.create(ownerId, createDto()),
      ).rejects.toMatchObject({ message: 'table.not_found' });
      expect(ctx.reservationRepository.create).not.toHaveBeenCalled();
    });

    it('rejects a window whose end is not after its start before any query', async () => {
      const ctx = setup();

      const failure = ctx.service.create(
        ownerId,
        createDto({
          startsAt: '2026-12-20T19:30:00.000Z',
          endsAt: '2026-12-20T19:30:00.000Z',
        }),
      );

      await expect(failure).rejects.toBeInstanceOf(BadRequestException);
      await expect(failure).rejects.toMatchObject({
        message: 'table.reservation_time_invalid',
      });
      expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
      expect(ctx.reservationRepository.create).not.toHaveBeenCalled();
    });

    it('rejects an unparseable date before any query', async () => {
      const ctx = setup();

      await expect(
        ctx.service.create(ownerId, createDto({ startsAt: 'not-a-date' })),
      ).rejects.toMatchObject({
        message: 'table.reservation_time_invalid',
      });
      expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
    });

    it('rejects a non-positive party size before any query', async () => {
      const ctx = setup();

      await expect(
        ctx.service.create(ownerId, createDto({ partySize: 0 })),
      ).rejects.toMatchObject({
        message: 'table.reservation_party_size_invalid',
      });
      expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
    });
  });

  describe('list', () => {
    it('returns the tenant page with _id and without the tenant key', async () => {
      const ctx = setup();
      ctx.reservationRepository.list.mockResolvedValue({
        items: [reservationRow()],
        total: 1,
      });
      const query = Object.assign(new ListReservationsDto(), {
        page: 2,
        limit: 5,
        status: 'pending',
      });

      const result = await ctx.service.list(ownerId, query);

      expect(ctx.reservationRepository.list).toHaveBeenCalledWith(ownerId, {
        status: 'pending',
        tableId: undefined,
        skip: 5,
        limit: 5,
      });
      expect(result.items[0]).toMatchObject({ _id: reservationId });
      expect(result.items[0]).not.toHaveProperty('userId');
      expect(result.total).toBe(1);
    });
  });

  describe('getById', () => {
    it('reads one owned reservation', async () => {
      const ctx = setup();
      ctx.reservationRepository.findOwnedById.mockResolvedValue(
        reservationRow(),
      );

      const result = await ctx.service.getById(ownerId, reservationId);

      expect(ctx.reservationRepository.findOwnedById).toHaveBeenCalledWith(
        ownerId,
        reservationId,
      );
      expect(result).toMatchObject({ _id: reservationId, status: 'pending' });
    });

    it('reports a foreign reservation as absent', async () => {
      const ctx = setup();
      ctx.reservationRepository.findOwnedById.mockResolvedValue(null);

      await expect(
        ctx.service.getById(ownerId, reservationId),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('update', () => {
    it('rejects a foreign id before writing or auditing', async () => {
      const ctx = setup();
      ctx.reservationRepository.findOwnedById.mockResolvedValue(null);

      const failure = ctx.service.update(ownerId, {
        id: reservationId,
        notes: 'x',
      } as never);

      await expect(failure).rejects.toMatchObject({
        message: 'table.reservation_not_found',
      });
      expect(ctx.reservationRepository.update).not.toHaveBeenCalled();
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });

    it('rejects an illegal status transition and writes nothing', async () => {
      const ctx = setup();
      ctx.reservationRepository.findOwnedById.mockResolvedValue(
        reservationRow({ status: 'pending' }),
      );

      const failure = ctx.service.update(ownerId, {
        id: reservationId,
        status: 'seated',
      } as never);

      await expect(failure).rejects.toBeInstanceOf(BadRequestException);
      await expect(failure).rejects.toMatchObject({
        message: 'table.reservation_status_invalid',
      });
      expect(ctx.reservationRepository.update).not.toHaveBeenCalled();
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });

    it('re-checks the overlap excluding itself when the window moves', async () => {
      const ctx = setup();
      ctx.reservationRepository.findOwnedById.mockResolvedValue(
        reservationRow(),
      );
      ctx.reservationRepository.findOwnedTable.mockResolvedValue(tableRow());
      ctx.reservationRepository.countOverlapping.mockResolvedValue(1);

      const failure = ctx.service.update(ownerId, {
        id: reservationId,
        endsAt: '2026-12-20T21:00:00.000Z',
      } as never);

      await expect(failure).rejects.toBeInstanceOf(ConflictException);
      // Its own row must not count as the conflict.
      expect(ctx.reservationRepository.countOverlapping).toHaveBeenCalledWith(
        ownerId,
        tableId,
        startsAt,
        new Date('2026-12-20T21:00:00.000Z'),
        reservationId,
        ctx.tx,
      );
      expect(ctx.reservationRepository.update).not.toHaveBeenCalled();
    });

    it('maps the exclusion violation when a moved window lands on an overlap', async () => {
      const ctx = setup();
      ctx.reservationRepository.findOwnedById.mockResolvedValue(
        reservationRow(),
      );
      ctx.reservationRepository.findOwnedTable.mockResolvedValue(tableRow());
      // The pre-check saw no conflict, but the moved row collided with one that
      // committed in between; the UPDATE is rejected by the constraint.
      ctx.reservationRepository.update.mockRejectedValue(
        prismaDatabaseError('23P01', overlapMessage),
      );

      const failure = ctx.service.update(ownerId, {
        id: reservationId,
        endsAt: '2026-12-20T21:00:00.000Z',
      } as never);

      await expect(failure).rejects.toBeInstanceOf(ConflictException);
      await expect(failure).rejects.toMatchObject({
        message: 'table.reservation_overlap',
      });
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });

    it('rejects a move that would seat more than the new table holds', async () => {
      const ctx = setup();
      ctx.reservationRepository.findOwnedById.mockResolvedValue(
        reservationRow({ partySize: 6 }),
      );
      ctx.reservationRepository.findOwnedTable.mockResolvedValue(
        tableRow({ capacity: 4 }),
      );

      await expect(
        ctx.service.update(ownerId, {
          id: reservationId,
          tableId: randomUUID(),
        } as never),
      ).rejects.toMatchObject({
        message: 'table.reservation_capacity_exceeded',
      });
      expect(ctx.reservationRepository.update).not.toHaveBeenCalled();
    });

    it('reports a table of another tenant as absent on move', async () => {
      const ctx = setup();
      ctx.reservationRepository.findOwnedById.mockResolvedValue(
        reservationRow(),
      );
      ctx.reservationRepository.findOwnedTable.mockResolvedValue(null);

      await expect(
        ctx.service.update(ownerId, {
          id: reservationId,
          tableId: randomUUID(),
        } as never),
      ).rejects.toMatchObject({ message: 'table.not_found' });
      expect(ctx.reservationRepository.update).not.toHaveBeenCalled();
    });

    it('rejects an empty change set instead of auditing a no-op', async () => {
      const ctx = setup();
      ctx.reservationRepository.findOwnedById.mockResolvedValue(
        reservationRow(),
      );

      await expect(
        ctx.service.update(ownerId, { id: reservationId } as never),
      ).rejects.toMatchObject({
        message: 'table.reservation_nothing_to_update',
      });
      expect(ctx.reservationRepository.update).not.toHaveBeenCalled();
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });

    it('treats a repeated status as no change', async () => {
      const ctx = setup();
      ctx.reservationRepository.findOwnedById.mockResolvedValue(
        reservationRow({ status: 'pending' }),
      );

      await expect(
        ctx.service.update(ownerId, {
          id: reservationId,
          status: 'pending',
        } as never),
      ).rejects.toMatchObject({
        message: 'table.reservation_nothing_to_update',
      });
      expect(ctx.reservationRepository.update).not.toHaveBeenCalled();
    });

    it('updates and audits only the changed fields', async () => {
      const ctx = setup();
      ctx.reservationRepository.findOwnedById.mockResolvedValue(
        reservationRow(),
      );
      ctx.reservationRepository.findOwnedTable.mockResolvedValue(tableRow());
      ctx.reservationRepository.update.mockResolvedValue(
        reservationRow({ notes: 'کنار پنجره' }),
      );

      const result = await ctx.service.update(ownerId, {
        id: reservationId,
        notes: 'کنار پنجره',
      } as never);

      // A note-only edit cannot create a new conflict: no overlap probe.
      expect(ctx.reservationRepository.countOverlapping).not.toHaveBeenCalled();
      expect(ctx.auditService.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'table.reservation_updated',
          details: expect.objectContaining({
            notes: 'کنار پنجره',
          }) as unknown,
        }),
        ctx.tx,
      );
      expect(result).toMatchObject({ notes: 'کنار پنجره' });
    });

    it('cancelling releases the window without an overlap probe', async () => {
      const ctx = setup();
      ctx.reservationRepository.findOwnedById.mockResolvedValue(
        reservationRow({ status: 'confirmed' }),
      );
      ctx.reservationRepository.findOwnedTable.mockResolvedValue(tableRow());
      ctx.reservationRepository.update.mockResolvedValue(
        reservationRow({ status: 'cancelled' }),
      );

      await ctx.service.update(ownerId, {
        id: reservationId,
        status: 'cancelled',
      } as never);

      expect(ctx.reservationRepository.countOverlapping).not.toHaveBeenCalled();
      expect(ctx.reservationRepository.update).toHaveBeenCalledWith(
        ownerId,
        reservationId,
        expect.objectContaining({ status: 'cancelled' }),
        ctx.tx,
      );
    });

    it('answers a lost status race as invalid, with no second write or audit', async () => {
      const ctx = setup();
      ctx.reservationRepository.findOwnedById
        .mockResolvedValueOnce(reservationRow({ status: 'confirmed' }))
        .mockResolvedValueOnce(reservationRow({ status: 'cancelled' }));
      ctx.reservationRepository.findOwnedTable.mockResolvedValue(tableRow());
      ctx.reservationRepository.update.mockResolvedValue(null);

      const failure = ctx.service.update(ownerId, {
        id: reservationId,
        status: 'seated',
      } as never);

      await expect(failure).rejects.toMatchObject({
        message: 'table.reservation_status_invalid',
      });
      // One guarded write only: the failed move never retries blindly.
      expect(ctx.reservationRepository.update).toHaveBeenCalledTimes(1);
      expect(ctx.reservationRepository.update).toHaveBeenCalledWith(
        ownerId,
        reservationId,
        expect.objectContaining({
          status: 'seated',
          expectedStatus: 'confirmed',
        }),
        ctx.tx,
      );
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });

    it('writes no audit row when the guarded update lost its race with a delete', async () => {
      const ctx = setup();
      ctx.reservationRepository.findOwnedById
        .mockResolvedValueOnce(reservationRow())
        .mockResolvedValueOnce(null);
      ctx.reservationRepository.findOwnedTable.mockResolvedValue(tableRow());
      ctx.reservationRepository.update.mockResolvedValue(null);

      await expect(
        ctx.service.update(ownerId, {
          id: reservationId,
          notes: 'x',
        } as never),
      ).rejects.toMatchObject({ message: 'table.reservation_not_found' });
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });
  });

  describe('remove', () => {
    it('reports a foreign reservation as absent and deletes nothing', async () => {
      const ctx = setup();
      ctx.reservationRepository.findOwnedById.mockResolvedValue(null);

      await expect(
        ctx.service.remove(ownerId, reservationId),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(ctx.reservationRepository.delete).not.toHaveBeenCalled();
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });

    it('deletes the owned reservation and audits it', async () => {
      const ctx = setup();
      ctx.reservationRepository.findOwnedById.mockResolvedValue(
        reservationRow(),
      );
      ctx.reservationRepository.delete.mockResolvedValue(true);

      await ctx.service.remove(ownerId, reservationId, employeeId);

      expect(ctx.reservationRepository.delete).toHaveBeenCalledWith(
        ownerId,
        reservationId,
        ctx.tx,
      );
      expect(ctx.auditService.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'table.reservation_deleted',
          targetType: 'reservation',
          targetId: reservationId,
          details: expect.objectContaining({ employeeId }) as unknown,
        }),
        ctx.tx,
      );
    });

    it('writes no audit row when the delete lost its race', async () => {
      const ctx = setup();
      ctx.reservationRepository.findOwnedById.mockResolvedValue(
        reservationRow(),
      );
      ctx.reservationRepository.delete.mockResolvedValue(false);

      await expect(
        ctx.service.remove(ownerId, reservationId),
      ).rejects.toMatchObject({ message: 'table.reservation_not_found' });
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });
  });

  describe('tenant isolation', () => {
    it('scopes every read to the caller tenant, never another business', async () => {
      const ctx = setup();
      ctx.reservationRepository.findOwnedById.mockResolvedValue(null);

      await expect(
        ctx.service.getById(otherOwnerId, reservationId),
      ).rejects.toBeInstanceOf(NotFoundException);

      expect(ctx.reservationRepository.findOwnedById).toHaveBeenCalledWith(
        otherOwnerId,
        reservationId,
      );
      expect(ctx.reservationRepository.findOwnedById).not.toHaveBeenCalledWith(
        ownerId,
        reservationId,
      );
    });
  });
});
