import { BadRequestException, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { ListExpensesDto } from '../dto/list-expenses.dto';
import { ExpenseService } from './expense.service';

const ownerId = randomUUID();
const employeeId = randomUUID();
const expenseId = randomUUID();
const mediaId = randomUUID();

function setup() {
  const expenseRepository = {
    create: jest.fn(),
    findOwnedById: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
    list: jest.fn(),
  };
  const auditService = { record: jest.fn() };
  const tx = { marker: 'tx' };
  const prisma = {
    $transaction: jest.fn((work: (client: unknown) => unknown) => work(tx)),
    media: { findFirst: jest.fn() },
  };
  const service = new ExpenseService(
    expenseRepository as never,
    auditService as never,
    prisma as never,
  );
  return { service, expenseRepository, auditService, prisma, tx };
}

/** One stored expense row as the repository hands it back. */
function expenseRow(overrides: Record<string, unknown> = {}) {
  return {
    id: expenseId,
    userId: ownerId,
    category: 'rent',
    amount: 500_000,
    date: new Date('2026-12-01T00:00:00.000Z'),
    note: 'اجاره',
    receiptMediaId: null,
    createdAt: new Date('2026-12-01T10:00:00.000Z'),
    updatedAt: new Date('2026-12-01T10:00:00.000Z'),
    ...overrides,
  };
}

/** A minimal create body. */
function createDto(overrides: Record<string, unknown> = {}) {
  return {
    category: 'rent',
    amount: 500_000,
    date: '2026-12-14',
    ...overrides,
  };
}

describe('ExpenseService', () => {
  describe('create', () => {
    it('stores the row under the caller tenant and audits it in the same transaction', async () => {
      const ctx = setup();
      ctx.expenseRepository.create.mockResolvedValue(expenseRow());

      await ctx.service.create(ownerId, createDto() as never);

      expect(ctx.expenseRepository.create).toHaveBeenCalledWith(
        {
          userId: ownerId,
          category: 'rent',
          amount: 500_000,
          // A bare day is the local start of that day, the same expansion the
          // list filter uses.
          date: new Date(2026, 11, 14),
          note: '',
          receiptMediaId: null,
        },
        ctx.tx,
      );
      expect(ctx.auditService.record).toHaveBeenCalledWith(
        expect.objectContaining({
          actorId: ownerId,
          ownerId,
          action: 'expense.created',
          targetType: 'expense',
          targetId: expenseId,
        }),
        ctx.tx,
      );
    });

    it('returns the wire shape with _id and without the tenant key', async () => {
      const ctx = setup();
      ctx.expenseRepository.create.mockResolvedValue(expenseRow());

      const result = await ctx.service.create(ownerId, createDto() as never);

      expect(result).toMatchObject({
        id: expenseId,
        _id: expenseId,
        category: 'rent',
        amount: 500_000,
      });
      expect(result).not.toHaveProperty('userId');
    });

    it('rejects an unparseable date before any write', async () => {
      const ctx = setup();

      const failure = ctx.service.create(
        ownerId,
        createDto({ date: 'not-a-date' }) as never,
      );

      await expect(failure).rejects.toBeInstanceOf(BadRequestException);
      await expect(failure).rejects.toThrow('expense.date_invalid');
      expect(ctx.expenseRepository.create).not.toHaveBeenCalled();
      expect(ctx.auditService.record).not.toHaveBeenCalled();
      expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
    });

    it('accepts a receipt owned by the caller', async () => {
      const ctx = setup();
      ctx.prisma.media.findFirst.mockResolvedValue({ id: mediaId });
      ctx.expenseRepository.create.mockResolvedValue(
        expenseRow({ receiptMediaId: mediaId }),
      );

      await ctx.service.create(
        ownerId,
        createDto({ receiptMediaId: mediaId }) as never,
      );

      expect(ctx.prisma.media.findFirst).toHaveBeenCalledWith({
        where: { id: mediaId, ownerId },
        select: { id: true },
      });
      expect(ctx.expenseRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ receiptMediaId: mediaId }),
        ctx.tx,
      );
    });

    it('rejects a foreign receipt media id and writes nothing', async () => {
      const ctx = setup();
      // The owner-scoped read finds no row: the id exists, but elsewhere.
      ctx.prisma.media.findFirst.mockResolvedValue(null);

      const failure = ctx.service.create(
        ownerId,
        createDto({ receiptMediaId: mediaId }) as never,
      );

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('expense.receipt_media_not_found');
      expect(ctx.expenseRepository.create).not.toHaveBeenCalled();
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });

    it('records the employee in the audit details while the owner stays the actor', async () => {
      const ctx = setup();
      ctx.expenseRepository.create.mockResolvedValue(expenseRow());

      await ctx.service.create(ownerId, createDto() as never, employeeId);

      expect(ctx.auditService.record).toHaveBeenCalledWith(
        expect.objectContaining({
          actorId: ownerId,
          details: expect.objectContaining({ employeeId }) as unknown,
        }),
        ctx.tx,
      );
    });

    it('propagates an audit failure so the write rolls back with it', async () => {
      const ctx = setup();
      ctx.expenseRepository.create.mockResolvedValue(expenseRow());
      ctx.auditService.record.mockRejectedValue(new Error('audit down'));

      const failure = ctx.service.create(ownerId, createDto() as never);

      // The real $transaction rolls the insert back when the callback throws.
      await expect(failure).rejects.toThrow('audit down');
      expect(ctx.prisma.$transaction).toHaveBeenCalledTimes(1);
    });
  });

  describe('list', () => {
    it('pages with the DTO bounds and forwards every filter', async () => {
      const ctx = setup();
      ctx.expenseRepository.list.mockResolvedValue({
        items: [expenseRow()],
        total: 1,
      });
      const query = Object.assign(new ListExpensesDto(), {
        page: 2,
        limit: 10,
        from: '2026-12-01',
        to: '2026-12-31',
        category: 'rent',
        search: 'اجاره',
      });

      const result = await ctx.service.list(ownerId, query);

      expect(ctx.expenseRepository.list).toHaveBeenCalledWith(ownerId, {
        from: '2026-12-01',
        to: '2026-12-31',
        category: 'rent',
        search: 'اجاره',
        skip: 10,
        limit: 10,
      });
      expect(result.total).toBe(1);
      expect(result.items[0]).toMatchObject({ _id: expenseId });
    });
  });

  describe('getById', () => {
    it('returns the tenant row from an owner-scoped read', async () => {
      const ctx = setup();
      ctx.expenseRepository.findOwnedById.mockResolvedValue(expenseRow());

      const result = await ctx.service.getById(ownerId, expenseId);

      expect(ctx.expenseRepository.findOwnedById).toHaveBeenCalledWith(
        ownerId,
        expenseId,
      );
      expect(result).toMatchObject({ id: expenseId, _id: expenseId });
    });

    it('reports a foreign id exactly like a missing one', async () => {
      const ctx = setup();
      ctx.expenseRepository.findOwnedById.mockResolvedValue(null);

      const failure = ctx.service.getById(ownerId, randomUUID());

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('expense.not_found');
    });
  });

  describe('update', () => {
    it('writes the partial change and audits only the submitted fields', async () => {
      const ctx = setup();
      ctx.expenseRepository.findOwnedById.mockResolvedValue(expenseRow());
      ctx.expenseRepository.update.mockResolvedValue(
        expenseRow({ amount: 700_000 }),
      );

      const result = await ctx.service.update(ownerId, {
        id: expenseId,
        amount: 700_000,
      } as never);

      expect(ctx.expenseRepository.update).toHaveBeenCalledWith(
        ownerId,
        expenseId,
        {
          category: undefined,
          amount: 700_000,
          date: undefined,
          note: undefined,
          receiptMediaId: undefined,
        },
        ctx.tx,
      );
      const audit = ctx.auditService.record.mock.calls[0] as unknown as [
        { details: Record<string, unknown> },
      ];
      expect(audit[0].details).toEqual({ amount: 700_000 });
      expect(result).toMatchObject({ amount: 700_000, _id: expenseId });
    });

    it('clears the receipt with null without touching the media library', async () => {
      const ctx = setup();
      ctx.expenseRepository.findOwnedById.mockResolvedValue(
        expenseRow({ receiptMediaId: mediaId }),
      );
      ctx.expenseRepository.update.mockResolvedValue(
        expenseRow({ receiptMediaId: null }),
      );

      await ctx.service.update(ownerId, {
        id: expenseId,
        receiptMediaId: null,
      } as never);

      expect(ctx.prisma.media.findFirst).not.toHaveBeenCalled();
      expect(ctx.expenseRepository.update).toHaveBeenCalledWith(
        ownerId,
        expenseId,
        expect.objectContaining({ receiptMediaId: null }),
        ctx.tx,
      );
    });

    it('rejects an update with no fields as a bad request', async () => {
      const ctx = setup();
      ctx.expenseRepository.findOwnedById.mockResolvedValue(expenseRow());

      const failure = ctx.service.update(ownerId, { id: expenseId } as never);

      await expect(failure).rejects.toBeInstanceOf(BadRequestException);
      await expect(failure).rejects.toThrow('expense.nothing_to_update');
      expect(ctx.expenseRepository.update).not.toHaveBeenCalled();
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });

    it('rejects a null date instead of rewriting it to the epoch', async () => {
      const ctx = setup();
      ctx.expenseRepository.findOwnedById.mockResolvedValue(expenseRow());

      const failure = ctx.service.update(ownerId, {
        id: expenseId,
        date: null,
      } as never);

      await expect(failure).rejects.toBeInstanceOf(BadRequestException);
      await expect(failure).rejects.toThrow('expense.date_invalid');
      expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
      expect(ctx.expenseRepository.update).not.toHaveBeenCalled();
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });

    it('reports a foreign id as not found and writes nothing', async () => {
      const ctx = setup();
      ctx.expenseRepository.findOwnedById.mockResolvedValue(null);

      const failure = ctx.service.update(ownerId, {
        id: expenseId,
        amount: 1,
      } as never);

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('expense.not_found');
      expect(ctx.expenseRepository.update).not.toHaveBeenCalled();
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });

    it('rejects a foreign receipt media id before the write', async () => {
      const ctx = setup();
      ctx.expenseRepository.findOwnedById.mockResolvedValue(expenseRow());
      ctx.prisma.media.findFirst.mockResolvedValue(null);

      const failure = ctx.service.update(ownerId, {
        id: expenseId,
        receiptMediaId: mediaId,
      } as never);

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('expense.receipt_media_not_found');
      expect(ctx.expenseRepository.update).not.toHaveBeenCalled();
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });

    it('answers 404 without an audit row when the row vanished mid-update', async () => {
      const ctx = setup();
      ctx.expenseRepository.findOwnedById.mockResolvedValue(expenseRow());
      ctx.expenseRepository.update.mockResolvedValue(null);

      const failure = ctx.service.update(ownerId, {
        id: expenseId,
        amount: 1,
      } as never);

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('expense.not_found');
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });
  });

  describe('remove', () => {
    it('deletes the tenant row and audits its snapshot in the same transaction', async () => {
      const ctx = setup();
      ctx.expenseRepository.findOwnedById.mockResolvedValue(expenseRow());
      ctx.expenseRepository.delete.mockResolvedValue(true);

      const removed = ctx.service.remove(ownerId, expenseId);

      await expect(removed).resolves.toBeUndefined();

      expect(ctx.expenseRepository.delete).toHaveBeenCalledWith(
        ownerId,
        expenseId,
        ctx.tx,
      );
      expect(ctx.auditService.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'expense.deleted',
          targetId: expenseId,
          details: expect.objectContaining({
            category: 'rent',
            amount: 500_000,
          }) as unknown,
        }),
        ctx.tx,
      );
    });

    it('reports a foreign id as not found and deletes nothing', async () => {
      const ctx = setup();
      ctx.expenseRepository.findOwnedById.mockResolvedValue(null);

      const failure = ctx.service.remove(ownerId, expenseId);

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('expense.not_found');
      expect(ctx.expenseRepository.delete).not.toHaveBeenCalled();
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });

    it('answers 404 without an audit row when the row vanished mid-delete', async () => {
      const ctx = setup();
      ctx.expenseRepository.findOwnedById.mockResolvedValue(expenseRow());
      ctx.expenseRepository.delete.mockResolvedValue(false);

      const failure = ctx.service.remove(ownerId, expenseId);

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });
  });
});
