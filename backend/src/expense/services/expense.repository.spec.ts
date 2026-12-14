import { randomUUID } from 'crypto';
import { ExpenseRepository } from './expense.repository';

const ownerId = randomUUID();
const expenseId = randomUUID();
const mediaId = randomUUID();

function setup() {
  const expense = {
    create: jest.fn(),
    findFirst: jest.fn(),
    findMany: jest.fn().mockResolvedValue([]),
    count: jest.fn().mockResolvedValue(0),
    updateMany: jest.fn(),
    deleteMany: jest.fn(),
  };
  const prisma = { expense };
  const repository = new ExpenseRepository(prisma as never);
  return { repository, prisma, expense };
}

/** One stored expense row. */
function expenseRow(overrides: Record<string, unknown> = {}) {
  return {
    id: expenseId,
    userId: ownerId,
    category: 'rent',
    amount: 500_000,
    date: new Date('2026-12-01T00:00:00.000Z'),
    note: '',
    receiptMediaId: null,
    createdAt: new Date('2026-12-01T10:00:00.000Z'),
    updatedAt: new Date('2026-12-01T10:00:00.000Z'),
    ...overrides,
  };
}

/** The single argument of the first call to a mock. */
function firstArg(mock: jest.Mock): Record<string, unknown> {
  return (mock.mock.calls[0] as unknown as unknown[])[0] as Record<
    string,
    unknown
  >;
}

describe('ExpenseRepository', () => {
  describe('create', () => {
    it('writes the tenant and every submitted column', async () => {
      const ctx = setup();
      ctx.expense.create.mockResolvedValue(expenseRow());
      const date = new Date('2026-12-14T10:00:00.000Z');

      await ctx.repository.create({
        userId: ownerId,
        category: 'rent',
        amount: 500_000,
        date,
        note: 'اجاره',
      });

      expect(firstArg(ctx.expense.create).data).toEqual({
        userId: ownerId,
        category: 'rent',
        amount: 500_000,
        date,
        note: 'اجاره',
      });
    });

    it('attaches the receipt only when one is given', async () => {
      const ctx = setup();
      ctx.expense.create.mockResolvedValue(
        expenseRow({ receiptMediaId: mediaId }),
      );

      await ctx.repository.create({
        userId: ownerId,
        category: 'supplies',
        amount: 1000,
        date: new Date('2026-12-14T10:00:00.000Z'),
        note: '',
        receiptMediaId: mediaId,
      });

      expect(firstArg(ctx.expense.create).data).toMatchObject({
        receiptMediaId: mediaId,
      });
    });

    it('runs on the caller transaction when one is given', async () => {
      const ctx = setup();
      const tx = {
        expense: { create: jest.fn().mockResolvedValue(expenseRow()) },
      };

      await ctx.repository.create(
        {
          userId: ownerId,
          category: 'rent',
          amount: 500_000,
          date: new Date('2026-12-14T10:00:00.000Z'),
          note: '',
        },
        tx as never,
      );

      expect(tx.expense.create).toHaveBeenCalledTimes(1);
      expect(ctx.expense.create).not.toHaveBeenCalled();
    });
  });

  describe('findOwnedById', () => {
    it('puts the tenant in the where', async () => {
      const ctx = setup();
      ctx.expense.findFirst.mockResolvedValue(expenseRow());

      await ctx.repository.findOwnedById(ownerId, expenseId);

      expect(ctx.expense.findFirst).toHaveBeenCalledWith({
        where: { id: expenseId, userId: ownerId },
      });
    });

    it('does not query at all for a malformed id', async () => {
      const ctx = setup();

      const row = await ctx.repository.findOwnedById(ownerId, 'nope');

      expect(row).toBeNull();
      expect(ctx.expense.findFirst).not.toHaveBeenCalled();
    });
  });

  describe('update', () => {
    it('keeps ownership in the same statement as the write', async () => {
      const ctx = setup();
      ctx.expense.updateMany.mockResolvedValue({ count: 1 });
      ctx.expense.findFirst.mockResolvedValue(expenseRow({ amount: 700_000 }));

      const result = await ctx.repository.update(ownerId, expenseId, {
        amount: 700_000,
      });

      expect(result).toMatchObject({ amount: 700_000 });
      expect(ctx.expense.updateMany).toHaveBeenCalledWith({
        where: { id: expenseId, userId: ownerId },
        data: { amount: 700_000 },
      });
    });

    it('omits absent fields and can clear the receipt with null', async () => {
      const ctx = setup();
      ctx.expense.updateMany.mockResolvedValue({ count: 1 });
      ctx.expense.findFirst.mockResolvedValue(expenseRow());

      await ctx.repository.update(ownerId, expenseId, {
        receiptMediaId: null,
      });

      expect(firstArg(ctx.expense.updateMany).data).toEqual({
        receiptMediaId: null,
      });
    });

    it('reports a foreign or gone id as absent without reading it back', async () => {
      const ctx = setup();
      ctx.expense.updateMany.mockResolvedValue({ count: 0 });

      const updated = await ctx.repository.update(ownerId, expenseId, {
        amount: 1,
      });

      expect(updated).toBeNull();
      expect(ctx.expense.findFirst).not.toHaveBeenCalled();
    });
  });

  describe('delete', () => {
    it('deletes only the tenant row', async () => {
      const ctx = setup();
      ctx.expense.deleteMany.mockResolvedValue({ count: 1 });

      const deleted = await ctx.repository.delete(ownerId, expenseId);

      expect(deleted).toBe(true);
      expect(ctx.expense.deleteMany).toHaveBeenCalledWith({
        where: { id: expenseId, userId: ownerId },
      });
    });

    it('is false for a foreign or already-gone id', async () => {
      const ctx = setup();
      ctx.expense.deleteMany.mockResolvedValue({ count: 0 });

      const deleted = await ctx.repository.delete(ownerId, expenseId);

      expect(deleted).toBe(false);
    });
  });

  describe('list', () => {
    it('pages the tenant ledger, newest first', async () => {
      const ctx = setup();
      ctx.expense.findMany.mockResolvedValue([expenseRow()]);
      ctx.expense.count.mockResolvedValue(1);

      const result = await ctx.repository.list(ownerId, {
        skip: 20,
        limit: 10,
      });

      expect(result.total).toBe(1);
      expect(ctx.expense.findMany).toHaveBeenCalledWith({
        where: { userId: ownerId },
        orderBy: [{ date: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
        skip: 20,
        take: 10,
      });
      expect(ctx.expense.count).toHaveBeenCalledWith({
        where: { userId: ownerId },
      });
    });

    it('expands a bare date bound to the whole local day, inclusive on both ends', async () => {
      const ctx = setup();

      await ctx.repository.list(ownerId, {
        from: '2026-12-01',
        to: '2026-12-31',
        skip: 0,
        limit: 20,
      });

      const where = firstArg(ctx.expense.findMany).where as {
        date: { gte: Date; lte: Date };
      };
      expect(where.date.gte).toEqual(new Date(2026, 11, 1, 0, 0, 0, 0));
      expect(where.date.lte).toEqual(new Date(2026, 11, 31, 23, 59, 59, 999));
    });

    it('keeps a full instant exact instead of expanding it', async () => {
      const ctx = setup();

      await ctx.repository.list(ownerId, {
        from: '2026-12-01T10:30:00.000Z',
        skip: 0,
        limit: 20,
      });

      const where = firstArg(ctx.expense.findMany).where as {
        date: { gte: Date };
      };
      expect(where.date.gte).toEqual(new Date('2026-12-01T10:30:00.000Z'));
    });

    it('adds the category and a trimmed case-insensitive note search', async () => {
      const ctx = setup();

      await ctx.repository.list(ownerId, {
        category: 'rent',
        search: '  اجاره ',
        skip: 0,
        limit: 20,
      });

      const where = firstArg(ctx.expense.findMany).where as {
        category: string;
        note: unknown;
      };
      expect(where.category).toBe('rent');
      expect(where.note).toEqual({ contains: 'اجاره', mode: 'insensitive' });
    });

    it('returns an empty page for a malformed tenant without querying', async () => {
      const ctx = setup();

      const page = await ctx.repository.list('nope', { skip: 0, limit: 20 });

      expect(page).toEqual({ items: [], total: 0 });
      expect(ctx.expense.findMany).not.toHaveBeenCalled();
    });
  });
});
