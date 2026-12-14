import { randomUUID } from 'crypto';
import { ComplaintRepository } from './complaint.repository';

const ownerId = randomUUID();

function setup() {
  const complaint = {
    create: jest.fn(),
    findFirst: jest.fn(),
    findUnique: jest.fn(),
    findMany: jest.fn(),
    count: jest.fn(),
    updateMany: jest.fn(),
  };
  const order = { findFirst: jest.fn() };
  const prisma = {
    complaint,
    order,
    // Prisma's array form opens one transaction and resolves every operation.
    $transaction: jest.fn((ops: Promise<unknown>[]) => Promise.all(ops)),
  };
  complaint.findMany.mockResolvedValue([]);
  complaint.findFirst.mockResolvedValue(null);
  complaint.findUnique.mockResolvedValue(null);
  complaint.count.mockResolvedValue(0);
  complaint.updateMany.mockResolvedValue({ count: 1 });

  const repository = new ComplaintRepository(prisma as never);
  return { repository, prisma, complaint, order };
}

function newComplaint(overrides: Record<string, unknown> = {}) {
  return {
    userId: ownerId,
    slug: 'lunch-menu',
    type: 'food_quality',
    status: 'new',
    text: 'غذای من سرد بود و قابل خوردن نبود',
    contact: '09123456789',
    reply: '',
    orderId: null,
    lookupTokenHash: 'a'.repeat(64),
    ...overrides,
  } as never;
}

describe('ComplaintRepository', () => {
  describe('create', () => {
    it('writes the complaint owned by the menu owner', async () => {
      const ctx = setup();
      const created = { id: randomUUID() };
      ctx.complaint.create.mockResolvedValue(created);

      const result = await ctx.repository.create(newComplaint());

      expect(result).toBe(created);
      expect(ctx.complaint.create).toHaveBeenCalledWith({
        data: {
          userId: ownerId,
          slug: 'lunch-menu',
          type: 'food_quality',
          status: 'new',
          text: 'غذای من سرد بود و قابل خوردن نبود',
          contact: '09123456789',
          reply: '',
          lookupTokenHash: 'a'.repeat(64),
        },
      });
    });

    it('defaults contact and reply and leaves a null order reference out', async () => {
      const ctx = setup();
      ctx.complaint.create.mockResolvedValue({ id: randomUUID() });

      await ctx.repository.create(
        newComplaint({ contact: undefined, reply: undefined }),
      );

      const args = (
        ctx.complaint.create.mock.calls[0] as unknown as unknown[]
      )[0] as {
        data: Record<string, unknown>;
      };
      expect(args.data.contact).toBe('');
      expect(args.data.reply).toBe('');
      // The column is nullable: an absent reference is no key at all, never a
      // stringified `null` the FK would reject.
      expect(args.data.orderId).toBeUndefined();
    });

    it('stores the order reference when the customer named one', async () => {
      const ctx = setup();
      const orderId = randomUUID();
      ctx.complaint.create.mockResolvedValue({ id: randomUUID() });

      await ctx.repository.create(newComplaint({ orderId }));

      const args = (
        ctx.complaint.create.mock.calls[0] as unknown as unknown[]
      )[0] as {
        data: Record<string, unknown>;
      };
      expect(args.data.orderId).toBe(orderId);
    });
  });

  describe('findOwnedById', () => {
    it('reads one complaint scoped to its owner', async () => {
      const ctx = setup();
      const id = randomUUID();
      const row = { id };
      ctx.complaint.findFirst.mockResolvedValue(row);

      const result = await ctx.repository.findOwnedById(ownerId, id);

      expect(ctx.complaint.findFirst).toHaveBeenCalledWith({
        where: { id, userId: ownerId },
      });
      expect(result).toBe(row);
    });

    it('returns null for a malformed id without querying', async () => {
      const ctx = setup();

      const result = await ctx.repository.findOwnedById(ownerId, 'not-a-uuid');

      expect(result).toBeNull();
      expect(ctx.complaint.findFirst).not.toHaveBeenCalled();
    });

    it('reports another owner complaint as absent', async () => {
      const ctx = setup();
      ctx.complaint.findFirst.mockResolvedValue(null);

      const result = await ctx.repository.findOwnedById(
        randomUUID(),
        randomUUID(),
      );

      expect(result).toBeNull();
    });
  });

  describe('findByLookupTokenHash', () => {
    it('reads the unique row by the hashed token', async () => {
      const ctx = setup();
      const row = { id: randomUUID() };
      ctx.complaint.findUnique.mockResolvedValue(row);
      const hash = 'c'.repeat(64);

      const result = await ctx.repository.findByLookupTokenHash(hash);

      expect(ctx.complaint.findUnique).toHaveBeenCalledWith({
        where: { lookupTokenHash: hash },
        select: { status: true, reply: true, repliedAt: true, createdAt: true },
      });
      expect(result).toBe(row);
    });

    it('returns null for an empty hash without querying', async () => {
      const ctx = setup();

      const result = await ctx.repository.findByLookupTokenHash('');

      expect(result).toBeNull();
      expect(ctx.complaint.findUnique).not.toHaveBeenCalled();
    });

    it('returns null for an unknown token hash', async () => {
      const ctx = setup();
      ctx.complaint.findUnique.mockResolvedValue(null);

      const result = await ctx.repository.findByLookupTokenHash('d'.repeat(64));

      expect(result).toBeNull();
    });
  });

  describe('findByUser', () => {
    it('lists the owner page newest-first with filters', async () => {
      const ctx = setup();
      const rows = [{ id: randomUUID() }];
      ctx.complaint.findMany.mockResolvedValue(rows);
      ctx.complaint.count.mockResolvedValue(1);

      const result = await ctx.repository.findByUser(ownerId, {
        status: 'in_review',
        type: 'service',
        search: 'سرد',
        skip: 10,
        limit: 10,
      });

      const query = (
        ctx.complaint.findMany.mock.calls[0] as unknown as unknown[]
      )[0] as {
        where: Record<string, unknown>;
        orderBy: unknown;
        skip: number;
        take: number;
      };
      expect(query.where).toMatchObject({
        userId: ownerId,
        status: 'in_review',
        type: 'service',
      });
      expect(query.where.OR).toEqual([
        { text: { contains: 'سرد', mode: 'insensitive' } },
        { contact: { contains: 'سرد', mode: 'insensitive' } },
        { slug: { contains: 'سرد', mode: 'insensitive' } },
      ]);
      expect(query.orderBy).toEqual({ createdAt: 'desc' });
      expect(query.skip).toBe(10);
      expect(query.take).toBe(10);
      // The count must run over the same filter, or pagination metadata lies.
      expect(ctx.complaint.count).toHaveBeenCalledWith({ where: query.where });
      expect(result).toEqual({ complaints: rows, total: 1 });
    });

    it('matches the search term literally — no regex is ever built', async () => {
      const ctx = setup();

      await ctx.repository.findByUser(ownerId, { search: 'شکایت (فوری' });

      const query = (
        ctx.complaint.findMany.mock.calls[0] as unknown as unknown[]
      )[0] as {
        where: { OR: { text: unknown }[] };
      };
      // Prisma's `contains` has no metacharacter syntax, so `(` is data, not a
      // pattern and cannot throw the way `new RegExp('(')` would.
      expect(query.where.OR[0].text).toEqual({
        contains: 'شکایت (فوری',
        mode: 'insensitive',
      });
      expect(query.where.OR[0].text).not.toBeInstanceOf(RegExp);
    });

    it('omits unset filters from the query', async () => {
      const ctx = setup();

      await ctx.repository.findByUser(ownerId, {});

      const query = (
        ctx.complaint.findMany.mock.calls[0] as unknown as unknown[]
      )[0] as {
        where: Record<string, unknown>;
      };
      expect(query.where).toEqual({ userId: ownerId });
    });

    it('defaults to the first twenty rows', async () => {
      const ctx = setup();

      await ctx.repository.findByUser(ownerId);

      expect(ctx.complaint.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ skip: 0, take: 20 }),
      );
    });
  });

  describe('updateOwned', () => {
    it('applies the status and reply scoped to the owner', async () => {
      const ctx = setup();
      const id = randomUUID();
      const row = { id };
      ctx.complaint.findFirst.mockResolvedValue(row);

      const result = await ctx.repository.updateOwned(ownerId, id, {
        status: 'in_review',
        reply: 'در حال بررسی است',
      });

      expect(ctx.complaint.updateMany).toHaveBeenCalledWith({
        where: { id, userId: ownerId },
        data: { status: 'in_review', reply: 'در حال بررسی است' },
      });
      expect(ctx.complaint.findFirst).toHaveBeenCalledWith({
        where: { id, userId: ownerId },
      });
      expect(result).toBe(row);
    });

    it('writes the reply alone when the status did not move', async () => {
      const ctx = setup();
      const id = randomUUID();
      const repliedAt = new Date('2026-02-01T08:30:00.000Z');

      await ctx.repository.updateOwned(ownerId, id, {
        reply: 'ثبت شد',
        repliedAt,
      });

      const args = (
        ctx.complaint.updateMany.mock.calls[0] as unknown as unknown[]
      )[0] as {
        data: Record<string, unknown>;
      };
      expect(args.data).toEqual({ reply: 'ثبت شد', repliedAt });
    });

    it('leaves repliedAt untouched on a status-only write', async () => {
      const ctx = setup();
      const id = randomUUID();

      await ctx.repository.updateOwned(ownerId, id, { status: 'in_review' });

      const args = (
        ctx.complaint.updateMany.mock.calls[0] as unknown as unknown[]
      )[0] as {
        data: Record<string, unknown>;
      };
      expect(args.data).toEqual({ status: 'in_review' });
      expect(args.data).not.toHaveProperty('repliedAt');
    });

    it('returns null when the owner-scoped update matched nothing', async () => {
      const ctx = setup();
      ctx.complaint.updateMany.mockResolvedValue({ count: 0 });

      const result = await ctx.repository.updateOwned(
        randomUUID(),
        randomUUID(),
        { reply: 'تلاش نفوذ' },
      );

      expect(result).toBeNull();
      expect(ctx.complaint.findFirst).not.toHaveBeenCalled();
    });

    it('reads the owner row back instead of writing an empty patch', async () => {
      const ctx = setup();
      const id = randomUUID();
      const row = { id };
      ctx.complaint.findFirst.mockResolvedValue(row);

      const result = await ctx.repository.updateOwned(ownerId, id, {});

      expect(ctx.complaint.updateMany).not.toHaveBeenCalled();
      expect(ctx.complaint.findFirst).toHaveBeenCalledWith({
        where: { id, userId: ownerId },
      });
      expect(result).toBe(row);
    });

    it('returns null for a malformed id without writing', async () => {
      const ctx = setup();

      const result = await ctx.repository.updateOwned(ownerId, 'not-a-uuid', {
        reply: 'x',
      });

      expect(result).toBeNull();
      expect(ctx.complaint.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('findOwnedOrderId', () => {
    it('returns the referenced order when the menu owner owns it', async () => {
      const ctx = setup();
      const orderId = randomUUID();
      ctx.order.findFirst.mockResolvedValue({ id: orderId });

      const result = await ctx.repository.findOwnedOrderId(ownerId, orderId);

      expect(ctx.order.findFirst).toHaveBeenCalledWith({
        where: { id: orderId, userId: ownerId },
        select: { id: true },
      });
      expect(result).toBe(orderId);
    });

    it('returns null for a missing or foreign order without creating a dangling reference', async () => {
      const ctx = setup();
      ctx.order.findFirst.mockResolvedValue(null);

      const result = await ctx.repository.findOwnedOrderId(
        ownerId,
        randomUUID(),
      );

      expect(result).toBeNull();
    });

    it('returns null for a malformed order id without querying', async () => {
      const ctx = setup();

      const result = await ctx.repository.findOwnedOrderId(
        ownerId,
        'not-a-uuid',
      );

      expect(result).toBeNull();
      expect(ctx.order.findFirst).not.toHaveBeenCalled();
    });
  });
});
