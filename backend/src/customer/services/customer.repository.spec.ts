import { randomUUID } from 'crypto';
import { Prisma } from '../../generated/prisma/client';
import { CustomerRepository } from './customer.repository';

const ownerId = randomUUID();
const customerId = randomUUID();

function setup() {
  const customer = {
    create: jest.fn(),
    findFirst: jest.fn(),
    findUnique: jest.fn(),
    findMany: jest.fn().mockResolvedValue([]),
    count: jest.fn().mockResolvedValue(0),
    updateMany: jest.fn(),
    upsert: jest.fn(),
  };
  const customerDebt = { updateMany: jest.fn() };
  const $queryRaw = jest.fn().mockResolvedValue([]);
  const prisma = { customer, customerDebt, $queryRaw };
  const repository = new CustomerRepository(prisma as never);
  return { repository, prisma, customer, customerDebt, $queryRaw };
}

/** One stored customer row. */
function customerRow(overrides: Record<string, unknown> = {}) {
  return {
    id: customerId,
    userId: ownerId,
    name: 'علی',
    phone: '09123456789',
    notes: '',
    preferences: null,
    deletedAt: null,
    createdAt: new Date('2026-01-01T10:00:00.000Z'),
    updatedAt: new Date('2026-01-01T10:00:00.000Z'),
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

describe('CustomerRepository', () => {
  describe('create', () => {
    it('writes the row under the tenant and leaves absent preferences NULL', async () => {
      const ctx = setup();
      ctx.customer.create.mockResolvedValue(customerRow());

      await ctx.repository.create({
        userId: ownerId,
        name: 'علی',
        phone: '09123456789',
        notes: '',
      });

      const args = firstArg(ctx.customer.create);
      expect(args.data).toEqual({
        userId: ownerId,
        name: 'علی',
        phone: '09123456789',
        notes: '',
      });
    });

    it('stores preferences as JSON when provided', async () => {
      const ctx = setup();
      ctx.customer.create.mockResolvedValue(customerRow());

      await ctx.repository.create({
        userId: ownerId,
        name: 'علی',
        phone: '09123456789',
        notes: '',
        preferences: { tags: ['vip'] },
      });

      const args = firstArg(ctx.customer.create) as {
        data: Record<string, unknown>;
      };
      expect(args.data.preferences).toEqual({ tags: ['vip'] });
    });

    it('stores a null preference as SQL NULL, exactly like an update clear', async () => {
      const ctx = setup();
      ctx.customer.create.mockResolvedValue(customerRow());

      await ctx.repository.create({
        userId: ownerId,
        name: 'علی',
        phone: '09123456789',
        notes: '',
        preferences: null,
      });

      const args = firstArg(ctx.customer.create) as {
        data: Record<string, unknown>;
      };
      // A plain JS null would be cast to InputJsonValue and stored as JSON
      // null; create must use the same DbNull sentinel as update.
      expect(args.data.preferences).toEqual(Prisma.DbNull);
    });
  });

  describe('findOwnedById', () => {
    it('puts the tenant and the live-row filter in the where', async () => {
      const ctx = setup();
      ctx.customer.findFirst.mockResolvedValue(customerRow());

      await ctx.repository.findOwnedById(ownerId, customerId);

      expect(ctx.customer.findFirst).toHaveBeenCalledWith({
        where: { id: customerId, userId: ownerId, deletedAt: null },
      });
    });

    it('does not query at all for a malformed id', async () => {
      const ctx = setup();

      await expect(
        ctx.repository.findOwnedById(ownerId, 'nope'),
      ).resolves.toBeNull();
      expect(ctx.customer.findFirst).not.toHaveBeenCalled();
    });
  });

  describe('findByPhone', () => {
    it('reads the [tenant, phone] pair without hiding soft-deleted rows', async () => {
      const ctx = setup();
      ctx.customer.findUnique.mockResolvedValue(
        customerRow({ deletedAt: new Date() }),
      );

      await ctx.repository.findByPhone(ownerId, '09123456789');

      // Deleted rows still own the unique pair: resolution must see them.
      expect(ctx.customer.findUnique).toHaveBeenCalledWith({
        where: { userId_phone: { userId: ownerId, phone: '09123456789' } },
      });
    });

    it('does not query for an empty phone', async () => {
      const ctx = setup();

      await expect(ctx.repository.findByPhone(ownerId, '')).resolves.toBeNull();
      expect(ctx.customer.findUnique).not.toHaveBeenCalled();
    });
  });

  describe('upsertByPhone', () => {
    it('inserts when absent and only clears the soft delete when present', async () => {
      const ctx = setup();
      ctx.customer.upsert.mockResolvedValue(customerRow());

      await ctx.repository.upsertByPhone({
        userId: ownerId,
        phone: '09123456789',
        name: 'علی',
      });

      expect(ctx.customer.upsert).toHaveBeenCalledWith({
        where: { userId_phone: { userId: ownerId, phone: '09123456789' } },
        create: { userId: ownerId, phone: '09123456789', name: 'علی' },
        // The stored CRM name is never overwritten by an order.
        update: { deletedAt: null },
      });
    });
  });

  describe('list', () => {
    it('pages the live rows of the tenant, newest first', async () => {
      const ctx = setup();
      ctx.customer.findMany.mockResolvedValue([customerRow()]);
      ctx.customer.count.mockResolvedValue(1);

      const result = await ctx.repository.list(ownerId, {
        skip: 20,
        limit: 10,
      });

      expect(result.total).toBe(1);
      expect(ctx.customer.findMany).toHaveBeenCalledWith({
        where: { userId: ownerId, deletedAt: null },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: 20,
        take: 10,
      });
      expect(ctx.customer.count).toHaveBeenCalledWith({
        where: { userId: ownerId, deletedAt: null },
      });
    });

    it('narrows by phone OR name, still tenant-scoped', async () => {
      const ctx = setup();

      await ctx.repository.list(ownerId, {
        search: '0912',
        skip: 0,
        limit: 20,
      });

      const where = firstArg(ctx.customer.findMany).where as {
        userId: string;
        deletedAt: null;
        OR: unknown[];
      };
      expect(where.userId).toBe(ownerId);
      expect(where.deletedAt).toBeNull();
      expect(where.OR).toEqual([
        { phone: { contains: '0912', mode: 'insensitive' } },
        { name: { contains: '0912', mode: 'insensitive' } },
      ]);
    });

    it('returns an empty page for a malformed tenant without querying', async () => {
      const ctx = setup();

      await expect(
        ctx.repository.list('nope', { skip: 0, limit: 20 }),
      ).resolves.toEqual({ items: [], total: 0 });
      expect(ctx.customer.findMany).not.toHaveBeenCalled();
    });

    it('lists only archived (soft-deleted) rows when archived is set', async () => {
      const ctx = setup();
      ctx.customer.findMany.mockResolvedValue([
        customerRow({ deletedAt: new Date() }),
      ]);
      ctx.customer.count.mockResolvedValue(1);

      await ctx.repository.list(ownerId, {
        archived: true,
        skip: 0,
        limit: 20,
      });

      const where = firstArg(ctx.customer.findMany).where as {
        deletedAt: unknown;
      };
      expect(where.deletedAt).toEqual({ not: null });
      expect(ctx.customer.count).toHaveBeenCalledWith({
        where: { userId: ownerId, deletedAt: { not: null } },
      });
    });

    it('attaches aggregated stats matched by customer id only, never by phone', async () => {
      const ctx = setup();
      const otherId = randomUUID();
      ctx.customer.findMany.mockResolvedValue([
        customerRow(),
        customerRow({ id: otherId, phone: '09120000002', name: 'سارا' }),
      ]);
      ctx.customer.count.mockResolvedValue(2);
      // Orders read first, debts second (Promise.all preserves the order).
      ctx.$queryRaw
        .mockResolvedValueOnce([
          {
            customerId,
            customerPhone: '09123456789',
            ordersCount: 3,
            totalSpent: 900000,
            lastOrderAt: new Date('2026-02-01T00:00:00.000Z'),
          },
          // An order sharing only the phone (no CRM link) is NOT this
          // customer's: stats match by id, so the phone group is excluded.
          {
            customerId: null,
            customerPhone: '09123456789',
            ordersCount: 1,
            totalSpent: 100000,
            lastOrderAt: new Date('2026-01-01T00:00:00.000Z'),
          },
        ])
        .mockResolvedValueOnce([
          {
            customerId,
            customerPhone: '09123456789',
            debtBalance: 250000,
            openDebtsCount: 2,
          },
        ]);

      const result = await ctx.repository.list(ownerId, {
        skip: 0,
        limit: 20,
      });

      expect(result.items[0].stats).toEqual({
        ordersCount: 3,
        totalSpent: 900000,
        debtBalance: 250000,
        openDebtsCount: 2,
        lastOrderAt: new Date('2026-02-01T00:00:00.000Z'),
      });
      expect(result.items[1].stats).toEqual({
        ordersCount: 0,
        totalSpent: 0,
        debtBalance: 0,
        openDebtsCount: 0,
        lastOrderAt: null,
      });
    });

    it('keeps only debtors when hasDebt is set, composing with search', async () => {
      const ctx = setup();
      ctx.customer.findMany.mockResolvedValue([customerRow()]);
      ctx.customer.count.mockResolvedValue(1);
      // 1st raw read: debtor ids/phones. 2nd/3rd: the stats aggregates.
      ctx.$queryRaw
        .mockResolvedValueOnce([{ customerId, customerPhone: '09123456789' }])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([]);

      await ctx.repository.list(ownerId, {
        search: '0912',
        hasDebt: true,
        skip: 0,
        limit: 20,
      });

      const where = firstArg(ctx.customer.findMany).where as {
        AND: unknown[];
      };
      expect(where.AND).toEqual([
        {
          OR: [
            { phone: { contains: '0912', mode: 'insensitive' } },
            { name: { contains: '0912', mode: 'insensitive' } },
          ],
        },
        // hasDebt matches by CRM id only: a phone-only open debt belongs to
        // no customer yet and must not pull this row into the debtor list.
        { id: { in: [customerId] } },
      ]);
    });

    it('returns an empty page without querying customers when nobody owes', async () => {
      const ctx = setup();
      ctx.$queryRaw.mockResolvedValueOnce([]);

      const result = await ctx.repository.list(ownerId, {
        hasDebt: true,
        skip: 0,
        limit: 20,
      });

      expect(result).toEqual({ items: [], total: 0 });
      expect(ctx.customer.findMany).not.toHaveBeenCalled();
    });
  });

  describe('update', () => {
    it('keeps ownership in the same statement as the write', async () => {
      const ctx = setup();
      ctx.customer.updateMany.mockResolvedValue({ count: 1 });
      ctx.customer.findUnique.mockResolvedValue(customerRow({ name: 'رضا' }));

      const result = await ctx.repository.update(ownerId, customerId, {
        name: 'رضا',
      });

      expect(result).toMatchObject({ name: 'رضا' });
      expect(ctx.customer.updateMany).toHaveBeenCalledWith({
        where: { id: customerId, userId: ownerId, deletedAt: null },
        data: { name: 'رضا' },
      });
    });

    it('reports a foreign or deleted id as absent without reading it back', async () => {
      const ctx = setup();
      ctx.customer.updateMany.mockResolvedValue({ count: 0 });

      await expect(
        ctx.repository.update(ownerId, customerId, { name: 'رضا' }),
      ).resolves.toBeNull();
      expect(ctx.customer.findUnique).not.toHaveBeenCalled();
    });

    it('clears preferences with SQL NULL, not a JSON null literal', async () => {
      const ctx = setup();
      ctx.customer.updateMany.mockResolvedValue({ count: 1 });
      ctx.customer.findUnique.mockResolvedValue(customerRow());

      await ctx.repository.update(ownerId, customerId, {
        preferences: null,
      });

      const data = firstArg(ctx.customer.updateMany).data as {
        preferences: unknown;
      };
      expect(data.preferences).toEqual(Prisma.DbNull);
    });
  });

  describe('restore', () => {
    it('clears deletedAt and applies the submitted fields', async () => {
      const ctx = setup();
      ctx.customer.updateMany.mockResolvedValue({ count: 1 });
      ctx.customer.findUnique.mockResolvedValue(customerRow());

      await ctx.repository.restore(ownerId, customerId, { name: 'رضا' });

      expect(ctx.customer.updateMany).toHaveBeenCalledWith({
        where: { id: customerId, userId: ownerId },
        data: { deletedAt: null, name: 'رضا' },
      });
    });

    it('returns null when the row is not this tenant’s', async () => {
      const ctx = setup();
      ctx.customer.updateMany.mockResolvedValue({ count: 0 });

      await expect(
        ctx.repository.restore(ownerId, customerId),
      ).resolves.toBeNull();
      expect(ctx.customer.findUnique).not.toHaveBeenCalled();
    });
  });

  describe('softDelete', () => {
    it('stamps deletedAt in one statement that itself refuses an open debt', async () => {
      const ctx = setup();
      ctx.$queryRaw.mockResolvedValue([{ id: customerId }]);

      await expect(
        ctx.repository.softDelete(ownerId, customerId),
      ).resolves.toBe(true);

      // One UPDATE, never a check-then-delete pair: the open-debt predicate
      // is folded into the statement, so a debt created between a separate
      // probe and the delete can never slip an archived debtor through.
      expect(ctx.$queryRaw).toHaveBeenCalledTimes(1);
      const call = ctx.$queryRaw.mock.calls[0] as unknown[];
      const sql = (call[0] as string[]).join('?');
      expect(sql).toContain('UPDATE customers');
      expect(sql).toContain('"deletedAt" = now()');
      expect(sql).toContain('NOT EXISTS');
      expect(sql).toContain('d.paid < d.total');
      expect(sql).toContain("o.status <> 'cancelled'");
      expect(call.slice(1)).toContain(customerId);
      expect(call.slice(1)).toContain(ownerId);
      // The old two-step client update is gone: no row is touched when the
      // predicate matches (see the false case below).
      expect(ctx.customer.updateMany).not.toHaveBeenCalled();
    });

    it('matches no row (false) when an open debt blocks it, or the id is foreign/deleted', async () => {
      const ctx = setup();
      ctx.$queryRaw.mockResolvedValue([]);

      await expect(
        ctx.repository.softDelete(ownerId, customerId),
      ).resolves.toBe(false);
      expect(ctx.customer.updateMany).not.toHaveBeenCalled();
    });

    it('does not query for a malformed id', async () => {
      const ctx = setup();

      await expect(ctx.repository.softDelete(ownerId, 'nope')).resolves.toBe(
        false,
      );
      expect(ctx.$queryRaw).not.toHaveBeenCalled();
      expect(ctx.customer.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('linkDebtsByPhone', () => {
    it('relinks only this tenant’s unlinked rows of that phone', async () => {
      const ctx = setup();
      ctx.customer.findFirst.mockResolvedValue({ id: customerId });
      ctx.customerDebt.updateMany.mockResolvedValue({ count: 2 });

      await expect(
        ctx.repository.linkDebtsByPhone(ownerId, '09123456789', customerId),
      ).resolves.toBe(2);

      expect(ctx.customer.findFirst).toHaveBeenCalledWith({
        where: { id: customerId, userId: ownerId },
        select: { id: true },
      });
      expect(ctx.customerDebt.updateMany).toHaveBeenCalledWith({
        where: {
          userId: ownerId,
          customerPhone: '09123456789',
          customerId: null,
        },
        data: { customerId },
      });
    });

    it('links zero rows for a customer of another tenant', async () => {
      const ctx = setup();
      // The [id, tenant] guard finds nothing: the id belongs elsewhere.
      ctx.customer.findFirst.mockResolvedValue(null);

      await expect(
        ctx.repository.linkDebtsByPhone(ownerId, '09123456789', customerId),
      ).resolves.toBe(0);
      expect(ctx.customerDebt.updateMany).not.toHaveBeenCalled();
    });

    it('touches nothing without a usable customer id', async () => {
      const ctx = setup();

      await expect(
        ctx.repository.linkDebtsByPhone(ownerId, '09123456789', 'nope'),
      ).resolves.toBe(0);
      expect(ctx.customer.findFirst).not.toHaveBeenCalled();
      expect(ctx.customerDebt.updateMany).not.toHaveBeenCalled();
    });
  });
});
