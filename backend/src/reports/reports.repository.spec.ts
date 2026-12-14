import { randomUUID } from 'crypto';
import { ReportsRepository } from './reports.repository';

const ownerId = randomUUID();

function setup() {
  const order = { findMany: jest.fn() };
  const orderItem = { findMany: jest.fn(), groupBy: jest.fn() };
  const orderRefund = { findMany: jest.fn() };
  const orderStockDebit = { findMany: jest.fn() };
  const expense = { findMany: jest.fn() };
  const inventoryItem = { findMany: jest.fn() };
  const item = { findMany: jest.fn() };
  const recipe = { findMany: jest.fn() };
  const prisma = {
    order,
    orderItem,
    orderRefund,
    orderStockDebit,
    expense,
    inventoryItem,
    item,
    recipe,
  };
  order.findMany.mockResolvedValue([]);
  orderItem.findMany.mockResolvedValue([]);
  orderItem.groupBy.mockResolvedValue([]);
  orderRefund.findMany.mockResolvedValue([]);
  orderStockDebit.findMany.mockResolvedValue([]);
  expense.findMany.mockResolvedValue([]);
  inventoryItem.findMany.mockResolvedValue([]);
  item.findMany.mockResolvedValue([]);
  recipe.findMany.mockResolvedValue([]);

  const repository = new ReportsRepository(prisma as never);
  return {
    repository,
    prisma,
    order,
    orderItem,
    orderRefund,
    orderStockDebit,
    expense,
    inventoryItem,
    item,
    recipe,
  };
}

/** The arguments a mocked delegate was first called with. */
function firstArg(mock: jest.Mock): Record<string, unknown> {
  return (mock.mock.calls[0] as unknown as unknown[])[0] as Record<
    string,
    unknown
  >;
}

describe('ReportsRepository', () => {
  describe('findOrdersInWindow', () => {
    it('reads the owner orders in the half-open window', async () => {
      const ctx = setup();
      const start = new Date('2026-01-10T00:00:00Z');
      const endExclusive = new Date('2026-01-16T00:00:00Z');
      const rows = [
        {
          createdAt: new Date('2026-01-10T10:00:00Z'),
          total: 100,
          discount: 10,
          paymentMethod: 'cash',
          type: 'dine_in',
          status: 'completed',
          customerPhone: '09120000000',
          customerName: 'علی',
        },
      ];
      ctx.order.findMany.mockResolvedValue(rows);

      const result = await ctx.repository.findOrdersInWindow(
        ownerId,
        start,
        endExclusive,
      );

      expect(ctx.order.findMany).toHaveBeenCalledWith({
        where: {
          userId: ownerId,
          createdAt: { gte: start, lt: endExclusive },
        },
        select: {
          createdAt: true,
          total: true,
          discount: true,
          paymentMethod: true,
          type: true,
          status: true,
          customerPhone: true,
          customerName: true,
        },
      });
      expect(result).toBe(rows);
    });

    it('does not filter by status — cancelled rows are needed for the totals', async () => {
      const ctx = setup();

      await ctx.repository.findOrdersInWindow(
        ownerId,
        new Date('2026-01-10T00:00:00Z'),
        new Date('2026-01-16T00:00:00Z'),
      );

      expect(firstArg(ctx.order.findMany)).not.toHaveProperty('where.status');
    });

    it('returns an empty list for a window with no orders', async () => {
      const ctx = setup();

      const result = await ctx.repository.findOrdersInWindow(
        ownerId,
        new Date('2026-01-10T00:00:00Z'),
        new Date('2026-01-11T00:00:00Z'),
      );

      expect(result).toEqual([]);
    });

    it('carries the customer identity through so the pure insight aggregator can key orders', async () => {
      const ctx = setup();
      const rows = [
        {
          createdAt: new Date('2026-01-10T10:00:00Z'),
          total: 100,
          discount: 0,
          paymentMethod: 'cash',
          type: 'dine_in',
          status: 'completed',
          customerPhone: ' 09120000000 ',
          customerName: 'علی',
        },
        {
          createdAt: new Date('2026-01-11T10:00:00Z'),
          total: 200,
          discount: 0,
          paymentMethod: 'card',
          type: 'takeaway',
          status: 'completed',
          customerPhone: null,
          customerName: null,
        },
      ];
      ctx.order.findMany.mockResolvedValue(rows);

      const result = await ctx.repository.findOrdersInWindow(
        ownerId,
        new Date('2026-01-10T00:00:00Z'),
        new Date('2026-01-12T00:00:00Z'),
      );

      expect(result).toBe(rows);
      expect(result[0].customerPhone).toBe(' 09120000000 ');
      expect(result[1].customerName).toBeNull();
      expect(firstArg(ctx.order.findMany).select).toEqual(
        expect.objectContaining({
          customerPhone: true,
          customerName: true,
        }),
      );
    });
  });

  describe('findItemLinesInWindow', () => {
    it('reads only non-cancelled lines through the order relation', async () => {
      const ctx = setup();
      const start = new Date('2026-01-10T00:00:00Z');
      const endExclusive = new Date('2026-01-16T00:00:00Z');

      await ctx.repository.findItemLinesInWindow(ownerId, start, endExclusive);

      expect(ctx.orderItem.findMany).toHaveBeenCalledWith({
        where: {
          order: {
            userId: ownerId,
            status: { not: 'cancelled' },
            createdAt: { gte: start, lt: endExclusive },
          },
        },
        select: {
          nameSnapshot: true,
          qty: true,
          lineTotal: true,
          menuItemId: true,
          menuItem: { select: { category: { select: { name: true } } } },
        },
      });
    });

    it('flattens the live category name and tolerates a detached item', async () => {
      const ctx = setup();
      const menuItemId = randomUUID();
      ctx.orderItem.findMany.mockResolvedValue([
        {
          nameSnapshot: 'Burger',
          qty: 2,
          lineTotal: 200,
          menuItemId,
          menuItem: { category: { name: 'Food' } },
        },
        {
          // `onDelete: SetNull` leaves the sale behind when the item is gone.
          nameSnapshot: 'Water',
          qty: 1,
          lineTotal: 10,
          menuItemId: null,
          menuItem: null,
        },
      ]);

      const result = await ctx.repository.findItemLinesInWindow(
        ownerId,
        new Date('2026-01-10T00:00:00Z'),
        new Date('2026-01-16T00:00:00Z'),
      );

      expect(result).toEqual([
        {
          nameSnapshot: 'Burger',
          qty: 2,
          lineTotal: 200,
          menuItemId,
          categoryName: 'Food',
        },
        {
          nameSnapshot: 'Water',
          qty: 1,
          lineTotal: 10,
          menuItemId: null,
          categoryName: null,
        },
      ]);
    });

    it('returns an empty list for a window with no sold lines', async () => {
      const ctx = setup();

      const result = await ctx.repository.findItemLinesInWindow(
        ownerId,
        new Date('2026-01-10T00:00:00Z'),
        new Date('2026-01-11T00:00:00Z'),
      );

      expect(result).toEqual([]);
    });
  });

  describe('findOwnerItems', () => {
    it('reads every item under the owner menus, with no page cap', async () => {
      const ctx = setup();
      const rows = [
        { id: randomUUID(), name: 'برگر' },
        { id: randomUUID(), name: 'پیتزا' },
      ];
      ctx.item.findMany.mockResolvedValue(rows);

      const result = await ctx.repository.findOwnerItems(ownerId);

      expect(ctx.item.findMany).toHaveBeenCalledWith({
        where: { category: { menu: { userId: ownerId } } },
        select: { id: true, name: true },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
      });
      expect(result).toBe(rows);
    });

    it('returns an empty list for an owner with no items', async () => {
      const ctx = setup();

      expect(await ctx.repository.findOwnerItems(ownerId)).toEqual([]);
    });
  });

  describe('findInventoryItemNames', () => {
    it('reads the names of the given owner items in one query', async () => {
      const ctx = setup();
      const ids = [randomUUID(), randomUUID()];
      const rows = ids.map((id, index) => ({ id, name: `Item ${index}` }));
      ctx.inventoryItem.findMany.mockResolvedValue(rows);

      const result = await ctx.repository.findInventoryItemNames(ownerId, ids);

      expect(ctx.inventoryItem.findMany).toHaveBeenCalledWith({
        // A soft-deleted item must not be named in the expiring list (#24).
        where: { id: { in: ids }, userId: ownerId, isDeleted: false },
        select: { id: true, name: true },
      });
      expect(result).toBe(rows);
    });

    it('dedupes ids so two batches of one item cost one lookup', async () => {
      const ctx = setup();
      const id = randomUUID();

      await ctx.repository.findInventoryItemNames(ownerId, [id, id]);

      expect(ctx.inventoryItem.findMany).toHaveBeenCalledWith({
        where: { id: { in: [id] }, userId: ownerId, isDeleted: false },
        select: { id: true, name: true },
      });
    });

    it('skips the query when no id is a stored uuid', async () => {
      const ctx = setup();

      const result = await ctx.repository.findInventoryItemNames(ownerId, [
        'not-a-uuid',
        '',
      ]);

      expect(result).toEqual([]);
      expect(ctx.inventoryItem.findMany).not.toHaveBeenCalled();
    });
  });

  describe('findOwnerItemsWithPrice', () => {
    it('reads every owner item with its live price', async () => {
      const ctx = setup();
      const rows = [{ id: randomUUID(), name: 'برگر', price: 120_000 }];
      ctx.item.findMany.mockResolvedValue(rows);

      const result = await ctx.repository.findOwnerItemsWithPrice(ownerId);

      expect(ctx.item.findMany).toHaveBeenCalledWith({
        // Ownership is the relation chain, never a read-then-compare.
        where: { category: { menu: { userId: ownerId } } },
        select: { id: true, name: true, price: true },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
      });
      expect(result).toBe(rows);
    });

    it('returns an empty list for an owner with no items', async () => {
      const ctx = setup();

      const result = await ctx.repository.findOwnerItemsWithPrice(ownerId);

      expect(result).toEqual([]);
    });
  });

  describe('findSoldItemTotals', () => {
    it('groups the owner non-cancelled sold lines in the half-open window', async () => {
      const ctx = setup();
      const start = new Date('2026-01-10T00:00:00Z');
      const endExclusive = new Date('2026-01-16T00:00:00Z');
      const menuItemId = randomUUID();
      ctx.orderItem.groupBy.mockResolvedValue([
        { menuItemId, _sum: { qty: 7, lineTotal: 700 } },
      ]);

      const result = await ctx.repository.findSoldItemTotals(
        ownerId,
        start,
        endExclusive,
      );

      expect(ctx.orderItem.groupBy).toHaveBeenCalledWith({
        by: ['menuItemId'],
        where: {
          menuItemId: { not: null },
          // Tenant and window come through the order relation; a cancelled
          // line is not a sale.
          order: {
            userId: ownerId,
            status: { not: 'cancelled' },
            createdAt: { gte: start, lt: endExclusive },
          },
        },
        _sum: { qty: true, lineTotal: true },
      });
      expect(result).toEqual([{ menuItemId, unitsSold: 7, revenue: 700 }]);
    });

    it('drops a deleted item line and defaults a null sum to zero', async () => {
      const ctx = setup();
      const menuItemId = randomUUID();
      ctx.orderItem.groupBy.mockResolvedValue([
        // `onDelete: SetNull` leaves the sale behind with no menu row.
        { menuItemId: null, _sum: { qty: 2, lineTotal: 20 } },
        { menuItemId, _sum: { qty: null, lineTotal: null } },
      ]);

      const result = await ctx.repository.findSoldItemTotals(
        ownerId,
        new Date('2026-01-10T00:00:00Z'),
        new Date('2026-01-11T00:00:00Z'),
      );

      expect(result).toEqual([{ menuItemId, unitsSold: 0, revenue: 0 }]);
    });

    it('returns an empty list for a window with no sold lines', async () => {
      const ctx = setup();

      expect(
        await ctx.repository.findSoldItemTotals(
          ownerId,
          new Date('2026-01-10T00:00:00Z'),
          new Date('2026-01-11T00:00:00Z'),
        ),
      ).toEqual([]);
    });
  });

  describe('findActiveRecipeCosts', () => {
    it('reads the active recipes and maps the current version cost', async () => {
      const ctx = setup();
      const burger = randomUUID();
      const tea = randomUUID();
      const versionless = randomUUID();
      ctx.recipe.findMany.mockResolvedValue([
        { menuItemId: burger, versions: [{ totalCostAtSave: 45_000 }] },
        // A real zero cost stays zero - it is known, not missing.
        { menuItemId: tea, versions: [{ totalCostAtSave: 0 }] },
        { menuItemId: versionless, versions: [] },
      ]);

      const costs = await ctx.repository.findActiveRecipeCosts(ownerId);

      expect(ctx.recipe.findMany).toHaveBeenCalledWith({
        where: { userId: ownerId, isActive: true },
        select: {
          menuItemId: true,
          versions: {
            // The immutable current snapshot, never a rewritten old one.
            where: { superseded: false },
            orderBy: { version: 'desc' },
            take: 1,
            select: { totalCostAtSave: true },
          },
        },
      });
      expect(costs.get(burger)).toBe(45_000);
      expect(costs.get(tea)).toBe(0);
      expect(costs.has(versionless)).toBe(false);
      expect(costs.size).toBe(2);
    });

    it('returns an empty map for an owner with no active recipe', async () => {
      const ctx = setup();

      const costs = await ctx.repository.findActiveRecipeCosts(ownerId);

      expect(costs.size).toBe(0);
    });
  });

  describe('findProfitLossOrders', () => {
    it('reads the owner orders in the half-open window, cancelled rows included', async () => {
      const ctx = setup();
      const start = new Date('2026-01-10T00:00:00Z');
      const endExclusive = new Date('2026-01-16T00:00:00Z');
      const rows = [{ total: 100, discount: 10, status: 'completed' }];
      ctx.order.findMany.mockResolvedValue(rows);

      const result = await ctx.repository.findProfitLossOrders(
        ownerId,
        start,
        endExclusive,
      );

      expect(ctx.order.findMany).toHaveBeenCalledWith({
        where: {
          userId: ownerId,
          createdAt: { gte: start, lt: endExclusive },
        },
        select: { total: true, discount: true, status: true },
      });
      // The pure reducer owns the cancelled rule; the query must not hide
      // rows from it (and must not read another tenant's).
      expect(firstArg(ctx.order.findMany)).not.toHaveProperty('where.status');
      expect(result).toBe(rows);
    });

    it('returns an empty list for a window with no orders', async () => {
      const ctx = setup();

      const result = await ctx.repository.findProfitLossOrders(
        ownerId,
        new Date('2026-01-10T00:00:00Z'),
        new Date('2026-01-11T00:00:00Z'),
      );

      expect(result).toEqual([]);
    });
  });

  describe('findProfitLossRefunds', () => {
    it('reads the tenant refunds in the window with their order status', async () => {
      const ctx = setup();
      const start = new Date('2026-01-10T00:00:00Z');
      const endExclusive = new Date('2026-01-16T00:00:00Z');
      ctx.orderRefund.findMany.mockResolvedValue([
        { amount: 100, order: { status: 'completed' } },
        { amount: 50, order: { status: 'cancelled' } },
      ]);

      const result = await ctx.repository.findProfitLossRefunds(
        ownerId,
        start,
        endExclusive,
      );

      expect(ctx.orderRefund.findMany).toHaveBeenCalledWith({
        where: {
          userId: ownerId,
          createdAt: { gte: start, lt: endExclusive },
        },
        select: { amount: true, order: { select: { status: true } } },
      });
      // Flattened so the pure reducer never walks a relation.
      expect(result).toEqual([
        { amount: 100, orderStatus: 'completed' },
        { amount: 50, orderStatus: 'cancelled' },
      ]);
    });

    it('returns an empty list for a window with no refunds', async () => {
      const ctx = setup();

      const result = await ctx.repository.findProfitLossRefunds(
        ownerId,
        new Date('2026-01-10T00:00:00Z'),
        new Date('2026-01-11T00:00:00Z'),
      );

      expect(result).toEqual([]);
    });
  });

  describe('findProfitLossStockDebits', () => {
    it('reads the debits of the owner non-cancelled orders in the window', async () => {
      const ctx = setup();
      const start = new Date('2026-01-10T00:00:00Z');
      const endExclusive = new Date('2026-01-16T00:00:00Z');
      const rows = [{ qtyBase: 200, unitCost: 0.1 }];
      ctx.orderStockDebit.findMany.mockResolvedValue(rows);

      const result = await ctx.repository.findProfitLossStockDebits(
        ownerId,
        start,
        endExclusive,
      );

      expect(ctx.orderStockDebit.findMany).toHaveBeenCalledWith({
        // Tenant and window both come through the order relation; a
        // cancelled order's debits are already gone, the status filter is
        // the second line of defence.
        where: {
          order: {
            userId: ownerId,
            status: { not: 'cancelled' },
            createdAt: { gte: start, lt: endExclusive },
          },
        },
        select: { qtyBase: true, unitCost: true },
      });
      expect(result).toBe(rows);
    });
  });

  describe('findProfitLossExpenses', () => {
    it('reads the tenant expenses by business date in the window', async () => {
      const ctx = setup();
      const start = new Date('2026-01-10T00:00:00Z');
      const endExclusive = new Date('2026-01-16T00:00:00Z');
      const rows = [{ amount: 5000 }];
      ctx.expense.findMany.mockResolvedValue(rows);

      const result = await ctx.repository.findProfitLossExpenses(
        ownerId,
        start,
        endExclusive,
      );

      expect(ctx.expense.findMany).toHaveBeenCalledWith({
        where: { userId: ownerId, date: { gte: start, lt: endExclusive } },
        select: { amount: true },
      });
      expect(result).toBe(rows);
    });

    it('returns an empty list for a window with no expenses', async () => {
      const ctx = setup();

      const result = await ctx.repository.findProfitLossExpenses(
        ownerId,
        new Date('2026-01-10T00:00:00Z'),
        new Date('2026-01-11T00:00:00Z'),
      );

      expect(result).toEqual([]);
    });
  });
});
