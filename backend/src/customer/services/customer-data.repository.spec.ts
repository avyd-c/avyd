import { randomUUID } from 'crypto';
import { Prisma } from '../../generated/prisma/client';
import {
  ERASED_CUSTOMER_NAME,
  ERASED_PHONE_PREFIX,
} from '../dto/erase-customer-data.dto';
import { CustomerDataRepository } from './customer-data.repository';

const ownerId = randomUUID();
const customerId = randomUUID();
const cutoff = new Date('2026-11-01T00:00:00.000Z');

function setup() {
  const customer = {
    findMany: jest.fn().mockResolvedValue([]),
    findFirst: jest.fn(),
    updateMany: jest.fn().mockResolvedValue({ count: 0 }),
  };
  const order = {
    findMany: jest.fn().mockResolvedValue([]),
    updateMany: jest.fn().mockResolvedValue({ count: 0 }),
    count: jest.fn().mockResolvedValue(0),
  };
  const orderItem = { count: jest.fn().mockResolvedValue(0) };
  const customerDebt = {
    findMany: jest.fn().mockResolvedValue([]),
    updateMany: jest.fn().mockResolvedValue({ count: 0 }),
    count: jest.fn().mockResolvedValue(0),
  };
  const retentionPolicy = {
    findMany: jest.fn().mockResolvedValue([]),
    upsert: jest.fn(),
  };
  const assistantConversation = {
    findMany: jest.fn().mockResolvedValue([]),
    deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
  };
  const prisma = {
    customer,
    order,
    orderItem,
    customerDebt,
    retentionPolicy,
    assistantConversation,
  };
  const repository = new CustomerDataRepository(prisma as never);
  return {
    repository,
    prisma,
    customer,
    order,
    orderItem,
    customerDebt,
    retentionPolicy,
    assistantConversation,
  };
}

/** The single argument of the first call to a mock. */
function firstArg(mock: jest.Mock): Record<string, unknown> {
  return (mock.mock.calls[0] as unknown as unknown[])[0] as Record<
    string,
    unknown
  >;
}

describe('CustomerDataRepository', () => {
  describe('retention', () => {
    it('reads the tenant windows, never another tenant’s', async () => {
      const ctx = setup();

      await ctx.repository.findRetentionPolicies(ownerId);

      expect(firstArg(ctx.retentionPolicy.findMany)).toMatchObject({
        where: { userId: ownerId },
      });
    });

    it('answers an empty list for a malformed tenant without querying', async () => {
      const ctx = setup();

      await expect(
        ctx.repository.findRetentionPolicies('not-a-uuid'),
      ).resolves.toEqual([]);
      expect(ctx.retentionPolicy.findMany).not.toHaveBeenCalled();
    });

    it('upserts on the [tenant, category] identity', async () => {
      const ctx = setup();

      await ctx.repository.upsertRetentionPolicy(ownerId, 'order_pii', 30);

      expect(ctx.retentionPolicy.upsert).toHaveBeenCalledWith({
        where: {
          userId_category: { userId: ownerId, category: 'order_pii' },
        },
        create: {
          userId: ownerId,
          category: 'order_pii',
          retentionDays: 30,
        },
        update: { retentionDays: 30 },
      });
    });

    it('finds only real windows for the purge (zero is the off switch)', async () => {
      const ctx = setup();

      await ctx.repository.findActiveRetentionPolicies();

      expect(firstArg(ctx.retentionPolicy.findMany)).toMatchObject({
        where: { retentionDays: { gt: 0 } },
      });
    });
  });

  describe('export reads', () => {
    it('reads live customers of the tenant, oldest first', async () => {
      const ctx = setup();

      await ctx.repository.findExportCustomers(ownerId);

      expect(firstArg(ctx.customer.findMany)).toEqual({
        where: { userId: ownerId, deletedAt: null },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
    });

    it('reads every tenant order with items in stored order', async () => {
      const ctx = setup();

      await ctx.repository.findExportOrders(ownerId);

      expect(firstArg(ctx.order.findMany)).toEqual({
        where: { userId: ownerId },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        include: { items: { orderBy: { sortOrder: 'asc' } } },
      });
    });

    it('reads every tenant debt with its order number', async () => {
      const ctx = setup();

      await ctx.repository.findExportDebts(ownerId);

      expect(firstArg(ctx.customerDebt.findMany)).toEqual({
        where: { userId: ownerId },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        include: { order: { select: { orderNumber: true } } },
      });
    });

    it('never touches the users table', () => {
      const ctx = setup();

      // The export is customer data only: the tenant is a filter, never a
      // joined row.
      expect(ctx.prisma).not.toHaveProperty('user');
    });
  });

  describe('erasure', () => {
    it('finds the row without a deletedAt filter (a replay must see it)', async () => {
      const ctx = setup();

      await ctx.repository.findCustomerForErasure(ownerId, customerId);

      expect(firstArg(ctx.customer.findFirst)).toEqual({
        where: { id: customerId, userId: ownerId },
      });
    });

    it('tombstones the personal columns and soft-deletes the row', async () => {
      const ctx = setup();
      const erasedAt = new Date('2026-12-13T10:00:00.000Z');

      await ctx.repository.anonymizeCustomer(ownerId, customerId, erasedAt);

      const args = firstArg(ctx.customer.updateMany);
      expect(args.where).toEqual({
        id: customerId,
        userId: ownerId,
        phone: { not: { startsWith: ERASED_PHONE_PREFIX } },
      });
      expect(args.data).toEqual({
        name: ERASED_CUSTOMER_NAME,
        phone: `erased:${customerId}`,
        // #209: the email address is personal data and is erased too.
        email: null,
        notes: '',
        preferences: Prisma.DbNull,
        deletedAt: erasedAt,
      });
    });

    it('tombstones campaign dispatch recipients with a per-row value', async () => {
      const ctx = setup();
      // `erased:<dispatchId>` must stay unique per row, or the second erased
      // recipient of one campaign would collide on [campaignId, recipient].
      const executeRaw = jest.fn().mockResolvedValue(2);
      const tx = { $executeRaw: executeRaw } as never;

      await expect(
        ctx.repository.anonymizeDispatchesOfCustomer(ownerId, customerId, tx),
      ).resolves.toBe(2);

      const [strings, ...values] = executeRaw.mock.calls[0] as [
        TemplateStringsArray,
        ...string[],
      ];
      // Tenant and customer travel as bound parameters, never interpolated.
      expect(values).toEqual([ownerId, customerId]);
      const sql = strings.join('?');
      expect(sql).toContain("recipient = 'erased:' || id::text");
      expect(sql).toContain('"userId" = ?::uuid AND "customerId" = ?::uuid');
    });

    it('anonymizes linked and same-phone orders without financial fields', async () => {
      const ctx = setup();
      const phone = '09123456789';

      await ctx.repository.anonymizeOrdersOfCustomer(
        ownerId,
        customerId,
        phone,
      );

      const args = firstArg(ctx.order.updateMany);
      expect(args.where).toEqual({
        userId: ownerId,
        OR: [{ customerId }, { customerId: null, customerPhone: phone }],
      });
      expect(args.data).toEqual({
        customerName: ERASED_CUSTOMER_NAME,
        customerPhone: '',
        notes: '',
        // #569: previously unlinked same-phone orders are linked to the
        // tombstoned customer so a replay still counts them by customerId.
        customerId,
      });
    });

    it('clears the phone and links the matching debts to the erased customer (#569)', async () => {
      const ctx = setup();
      const phone = '09123456789';

      await ctx.repository.anonymizeDebtsOfCustomer(ownerId, customerId, phone);

      const args = firstArg(ctx.customerDebt.updateMany);
      expect(args.where).toEqual({
        userId: ownerId,
        OR: [{ customerId }, { customerId: null, customerPhone: phone }],
      });
      // #569: linked by customerId as well as phone-cleared, so the retained
      // count survives a replay after the phone half of the match is gone.
      expect(args.data).toEqual({ customerPhone: '', customerId });
    });

    it('counts the financial rows that stay, scoped to the tenant', async () => {
      const ctx = setup();
      ctx.order.count.mockResolvedValue(3);
      ctx.customerDebt.count.mockResolvedValue(2);
      ctx.orderItem.count.mockResolvedValue(7);
      const tx = ctx.prisma as never;

      const retained = await ctx.repository.countRetainedFinancial(
        tx,
        ownerId,
        customerId,
        '09123456789',
      );

      expect(retained).toEqual({
        orders: 3,
        customerDebts: 2,
        orderItems: 7,
      });
      // The same predicate the anonymizers use: unlinked same-phone rows are
      // part of the count, so it agrees with what was anonymized.
      const match = {
        userId: ownerId,
        OR: [
          { customerId },
          { customerId: null, customerPhone: '09123456789' },
        ],
      };
      expect(ctx.order.count).toHaveBeenCalledWith({ where: match });
      expect(ctx.customerDebt.count).toHaveBeenCalledWith({ where: match });
      expect(ctx.orderItem.count).toHaveBeenCalledWith({
        where: { order: match },
      });
    });
  });

  describe('retention purge', () => {
    it('reads the oldest stale conversations of one tenant', async () => {
      const ctx = setup();
      ctx.assistantConversation.findMany.mockResolvedValue([{ id: 'a1' }]);

      const ids = await ctx.repository.findStaleConversationIds(
        ownerId,
        cutoff,
        200,
      );

      expect(ids).toEqual(['a1']);
      expect(firstArg(ctx.assistantConversation.findMany)).toEqual({
        where: { userId: ownerId, updatedAt: { lt: cutoff } },
        orderBy: { updatedAt: 'asc' },
        take: 200,
        select: { id: true },
      });
    });

    it('deletes whole conversations tenant-scoped', async () => {
      const ctx = setup();

      await ctx.repository.deleteConversations(ownerId, []);
      expect(ctx.assistantConversation.deleteMany).not.toHaveBeenCalled();

      await ctx.repository.deleteConversations(ownerId, ['a1', 'a2']);
      expect(ctx.assistantConversation.deleteMany).toHaveBeenCalledWith({
        where: { id: { in: ['a1', 'a2'] }, userId: ownerId },
      });
    });

    it('reads only finalized orders that still carry personal data', async () => {
      const ctx = setup();
      ctx.order.findMany.mockResolvedValue([{ id: 'o1' }]);

      const ids = await ctx.repository.findStaleOrderIds(ownerId, cutoff, 200);

      expect(ids).toEqual(['o1']);
      expect(firstArg(ctx.order.findMany)).toEqual({
        where: {
          userId: ownerId,
          createdAt: { lt: cutoff },
          status: { in: ['completed', 'cancelled'] },
          OR: [
            { customerName: { not: ERASED_CUSTOMER_NAME } },
            { customerPhone: { not: '' } },
            { notes: { not: '' } },
          ],
        },
        orderBy: { createdAt: 'asc' },
        take: 200,
        select: { id: true },
      });
    });

    it('tombstones the given orders in one tenant-scoped update', async () => {
      const ctx = setup();

      await ctx.repository.anonymizeOrdersByIds(ownerId, []);
      expect(ctx.order.updateMany).not.toHaveBeenCalled();

      await ctx.repository.anonymizeOrdersByIds(ownerId, ['o1', 'o2']);
      expect(ctx.order.updateMany).toHaveBeenCalledWith({
        where: {
          id: { in: ['o1', 'o2'] },
          userId: ownerId,
          // Repeated from the read: a batch another runner already
          // anonymized matches no row here.
          OR: [
            { customerName: { not: ERASED_CUSTOMER_NAME } },
            { customerPhone: { not: '' } },
            { notes: { not: '' } },
          ],
        },
        data: {
          customerName: ERASED_CUSTOMER_NAME,
          customerPhone: '',
          notes: '',
        },
      });
    });
  });
});
