import { randomUUID } from 'crypto';
import { MessageRepository } from './message.repository';

const ownerId = randomUUID();

function setup() {
  const message = {
    create: jest.fn(),
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    findMany: jest.fn(),
    count: jest.fn(),
    updateMany: jest.fn(),
    deleteMany: jest.fn(),
  };
  message.findMany.mockResolvedValue([]);
  message.findFirst.mockResolvedValue(null);
  message.count.mockResolvedValue(0);
  message.updateMany.mockResolvedValue({ count: 1 });
  message.deleteMany.mockResolvedValue({ count: 0 });

  const prisma = {
    message,
    // Prisma's array form opens one transaction and resolves every operation.
    $transaction: jest.fn((ops: Promise<unknown>[]) => Promise.all(ops)),
  };

  const repository = new MessageRepository(prisma as never);
  return { repository, prisma, message };
}

describe('MessageRepository', () => {
  describe('create', () => {
    it('writes a message owned by the caller with the requested kind', async () => {
      const ctx = setup();
      const created = { id: randomUUID() };
      ctx.message.create.mockResolvedValue(created);

      const result = await ctx.repository.create({
        userId: ownerId,
        title: 'ساعت کاری',
        body: 'امروز باز هستیم.',
        kind: 'info',
      });

      expect(result).toBe(created);
      expect(ctx.message.create).toHaveBeenCalledWith({
        data: {
          userId: ownerId,
          title: 'ساعت کاری',
          body: 'امروز باز هستیم.',
          kind: 'info',
        },
      });
    });

    it('defaults the kind to info and lets the column default isRead', async () => {
      const ctx = setup();
      ctx.message.create.mockResolvedValue({ id: randomUUID() });

      await ctx.repository.create({
        userId: ownerId,
        title: 'x',
        body: 'y',
      });

      const args = (
        ctx.message.create.mock.calls[0] as unknown as unknown[]
      )[0] as {
        data: Record<string, unknown>;
      };
      expect(args.data.kind).toBe('info');
      expect(args.data.isRead).toBeUndefined();
    });
  });

  describe('findById', () => {
    it('reads one message by UUID', async () => {
      const ctx = setup();
      const row = { id: ownerId };
      ctx.message.findUnique.mockResolvedValue(row);

      const result = await ctx.repository.findById(ownerId);

      expect(ctx.message.findUnique).toHaveBeenCalledWith({
        where: { id: ownerId },
      });
      expect(result).toBe(row);
    });

    it('returns null for a malformed id without querying', async () => {
      const ctx = setup();

      const result = await ctx.repository.findById('not-a-uuid');

      expect(result).toBeNull();
      expect(ctx.message.findUnique).not.toHaveBeenCalled();
    });
  });

  describe('findByUser', () => {
    it('lists the owner page newest-first with filters', async () => {
      const ctx = setup();
      const rows = [{ id: randomUUID() }];
      ctx.message.findMany.mockResolvedValue(rows);
      ctx.message.count.mockResolvedValue(1);

      const result = await ctx.repository.findByUser(ownerId, {
        kind: 'warning',
        isRead: true,
        search: 'ساعت',
        skip: 10,
        limit: 10,
      });

      const query = (
        ctx.message.findMany.mock.calls[0] as unknown as unknown[]
      )[0] as {
        where: Record<string, unknown>;
        orderBy: unknown;
        skip: number;
        take: number;
      };
      expect(query.where).toMatchObject({
        userId: ownerId,
        kind: 'warning',
        isRead: true,
      });
      expect(query.where.OR).toEqual([
        { title: { contains: 'ساعت', mode: 'insensitive' } },
        { body: { contains: 'ساعت', mode: 'insensitive' } },
      ]);
      expect(query.orderBy).toEqual({ createdAt: 'desc' });
      expect(query.skip).toBe(10);
      expect(query.take).toBe(10);
      // The count must run over the same filter, or pagination metadata lies.
      expect(ctx.message.count).toHaveBeenCalledWith({ where: query.where });
      expect(result).toEqual({ messages: rows, total: 1 });
    });

    it('matches the search term literally — no regex is ever built', async () => {
      const ctx = setup();

      await ctx.repository.findByUser(ownerId, { search: 'تخفیف (ویژه' });

      const query = (
        ctx.message.findMany.mock.calls[0] as unknown as unknown[]
      )[0] as {
        where: { OR: { title: unknown }[] };
      };
      // Prisma's `contains` has no metacharacter syntax, so `(` is data, not a
      // pattern and cannot throw the way `new RegExp('(')` would.
      expect(query.where.OR[0].title).toEqual({
        contains: 'تخفیف (ویژه',
        mode: 'insensitive',
      });
      expect(query.where.OR[0].title).not.toBeInstanceOf(RegExp);
    });

    it('omits unset filters from the query', async () => {
      const ctx = setup();

      await ctx.repository.findByUser(ownerId, {});

      const query = (
        ctx.message.findMany.mock.calls[0] as unknown as unknown[]
      )[0] as {
        where: Record<string, unknown>;
      };
      expect(query.where).toEqual({ userId: ownerId });
    });

    it('hides rows whose title starts with the excluded prefix', async () => {
      const ctx = setup();

      await ctx.repository.findByUser(ownerId, {
        excludeTitlePrefix: 'order status changed to',
      });

      const query = (
        ctx.message.findMany.mock.calls[0] as unknown as unknown[]
      )[0] as {
        where: Record<string, unknown>;
      };
      // The count shares this filter, so hidden rows never inflate the unread
      // badge either.
      expect(query.where).toEqual({
        userId: ownerId,
        NOT: {
          title: {
            startsWith: 'order status changed to',
            mode: 'insensitive',
          },
        },
      });
      expect(ctx.message.count).toHaveBeenCalledWith({ where: query.where });
    });

    it('defaults to the first twenty rows', async () => {
      const ctx = setup();

      await ctx.repository.findByUser(ownerId);

      expect(ctx.message.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ skip: 0, take: 20 }),
      );
    });
  });

  describe('updateById', () => {
    it('applies the patch scoped to the owner and returns the stored row', async () => {
      const ctx = setup();
      const id = randomUUID();
      const row = { id, title: 'جدید' };
      ctx.message.findFirst.mockResolvedValue(row);

      const result = await ctx.repository.updateById(ownerId, id, {
        title: 'جدید',
        isRead: true,
      });

      expect(ctx.message.updateMany).toHaveBeenCalledWith({
        where: { id, userId: ownerId },
        data: { title: 'جدید', isRead: true },
      });
      expect(ctx.message.findFirst).toHaveBeenCalledWith({
        where: { id, userId: ownerId },
      });
      expect(result).toBe(row);
    });

    it('returns null when the owner-scoped update matched nothing', async () => {
      const ctx = setup();
      ctx.message.updateMany.mockResolvedValue({ count: 0 });

      const result = await ctx.repository.updateById(ownerId, randomUUID(), {
        isRead: true,
      });

      expect(result).toBeNull();
      expect(ctx.message.findFirst).not.toHaveBeenCalled();
    });

    it('returns null for a malformed id without writing', async () => {
      const ctx = setup();

      const result = await ctx.repository.updateById(ownerId, 'not-a-uuid', {
        isRead: true,
      });

      expect(result).toBeNull();
      expect(ctx.message.updateMany).not.toHaveBeenCalled();
    });

    it('reads the owner row back instead of writing an empty patch', async () => {
      const ctx = setup();
      const id = randomUUID();
      const row = { id };
      ctx.message.findFirst.mockResolvedValue(row);

      const result = await ctx.repository.updateById(ownerId, id, {});

      expect(ctx.message.updateMany).not.toHaveBeenCalled();
      expect(ctx.message.findFirst).toHaveBeenCalledWith({
        where: { id, userId: ownerId },
      });
      expect(result).toBe(row);
    });
  });

  describe('deleteById', () => {
    it('deletes the owner-scoped row and reports the deleted count', async () => {
      const ctx = setup();
      const id = randomUUID();
      ctx.message.deleteMany.mockResolvedValue({ count: 1 });

      const result = await ctx.repository.deleteById(ownerId, id);

      expect(ctx.message.deleteMany).toHaveBeenCalledWith({
        where: { id, userId: ownerId },
      });
      expect(result).toEqual({ deletedCount: 1 });
    });

    it('reports zero without a query for a malformed id', async () => {
      const ctx = setup();

      const result = await ctx.repository.deleteById(ownerId, 'not-a-uuid');

      expect(result).toEqual({ deletedCount: 0 });
      expect(ctx.message.deleteMany).not.toHaveBeenCalled();
    });
  });
});
