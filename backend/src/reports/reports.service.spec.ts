import { BadRequestException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { GetReportsOverviewDto } from './dto/get-reports-overview.dto';
import { endOfLocalDay, startOfLocalDay } from './reports.breakdowns';
import { ReportsService } from './reports.service';

const ownerId = randomUUID();

/** A LOCAL wall-clock instant, so bucket arithmetic is timezone-proof. */
function at(day: number, month: number, hour = 12, minute = 0): Date {
  return new Date(2026, month - 1, day, hour, minute, 0, 0);
}

/** The same instant as a local ISO date-time string (no offset = local). */
function localIso(day: number, month: number, hour = 12): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `2026-${pad(month)}-${pad(day)}T${pad(hour)}:00:00`;
}

function setup() {
  const orderService = {
    getSummary: jest.fn<Promise<unknown>, [string]>(),
    getTrend: jest.fn<Promise<unknown>, [string, { trendDays: number }]>(),
  };
  const inventoryService = {
    getValuation: jest.fn<Promise<unknown>, [string]>(),
    getLowStock: jest.fn<Promise<unknown>, [string]>(),
    getExpiring: jest.fn<Promise<unknown>, [string, number]>(),
  };
  const shiftService = {
    report: jest.fn<
      Promise<unknown>,
      [string, Record<string, string>, (string | null)?]
    >(),
  };
  const prisma = {
    inventoryTransaction: {
      aggregate: jest.fn<Promise<unknown>, unknown[]>(),
    },
  };
  const ratingsService = {
    listRatings: jest.fn<Promise<unknown>, [string]>(),
    listVisibleForItems: jest.fn<Promise<unknown>, [readonly string[]]>(),
  };
  const menuRepository = {
    findMenusByUserId: jest.fn<Promise<unknown>, [string, unknown]>(),
    findMenuById: jest.fn<Promise<unknown>, [string]>(),
  };
  const reportsRepository = {
    findOrdersInWindow: jest.fn<Promise<unknown>, [string, Date, Date]>(),
    findItemLinesInWindow: jest.fn<Promise<unknown>, [string, Date, Date]>(),
    findInventoryItemNames: jest.fn<
      Promise<unknown>,
      [string, readonly string[]]
    >(),
    findOwnerItems: jest.fn<Promise<unknown>, [string]>(),
    findOwnerItemsWithPrice: jest.fn<Promise<unknown>, [string]>(),
    findSoldItemTotals: jest.fn<Promise<unknown>, [string, Date, Date]>(),
    findActiveRecipeCosts: jest.fn<Promise<unknown>, [string]>(),
    findProfitLossOrders: jest.fn<Promise<unknown>, [string, Date, Date]>(),
    findProfitLossRefunds: jest.fn<Promise<unknown>, [string, Date, Date]>(),
    findProfitLossStockDebits: jest.fn<
      Promise<unknown>,
      [string, Date, Date]
    >(),
    findProfitLossExpenses: jest.fn<Promise<unknown>, [string, Date, Date]>(),
  };
  const planLimits = {
    assertFeatureAllowed: jest.fn<Promise<void>, [string, string]>(),
  };
  ratingsService.listRatings.mockResolvedValue({
    itemId: 'i1',
    average: 0,
    count: 0,
    items: [],
  });
  ratingsService.listVisibleForItems.mockResolvedValue([]);
  menuRepository.findMenusByUserId.mockResolvedValue({ items: [], total: 0 });
  inventoryService.getLowStock.mockResolvedValue([]);
  inventoryService.getExpiring.mockResolvedValue([]);
  reportsRepository.findOrdersInWindow.mockResolvedValue([]);
  reportsRepository.findItemLinesInWindow.mockResolvedValue([]);
  reportsRepository.findInventoryItemNames.mockResolvedValue([]);
  reportsRepository.findOwnerItems.mockResolvedValue([]);
  reportsRepository.findOwnerItemsWithPrice.mockResolvedValue([]);
  reportsRepository.findSoldItemTotals.mockResolvedValue([]);
  reportsRepository.findActiveRecipeCosts.mockResolvedValue(new Map());
  reportsRepository.findProfitLossOrders.mockResolvedValue([]);
  reportsRepository.findProfitLossRefunds.mockResolvedValue([]);
  reportsRepository.findProfitLossStockDebits.mockResolvedValue([]);
  reportsRepository.findProfitLossExpenses.mockResolvedValue([]);
  planLimits.assertFeatureAllowed.mockResolvedValue(undefined);
  const service = new ReportsService(
    orderService as never,
    inventoryService as never,
    shiftService as never,
    prisma as never,
    ratingsService as never,
    menuRepository as never,
    reportsRepository as never,
    planLimits as never,
  );
  return {
    service,
    orderService,
    inventoryService,
    shiftService,
    prisma,
    ratingsService,
    menuRepository,
    reportsRepository,
    planLimits,
  };
}

function overviewQuery(overrides: Partial<GetReportsOverviewDto> = {}) {
  return Object.assign(new GetReportsOverviewDto(), overrides);
}

interface ConsumedWhere {
  userId: string;
  direction: string;
  createdAt?: { gte?: Date; lte?: Date };
}

/** The OUT-ledger filter the service hands to Prisma. */
function aggregateWhere(ctx: ReturnType<typeof setup>): ConsumedWhere {
  const arg = (
    ctx.prisma.inventoryTransaction.aggregate.mock
      .calls[0] as unknown as unknown[]
  )[0] as {
    where: ConsumedWhere;
  };
  return arg.where;
}

/** Every downstream read resolves so the test can focus on its own section. */
function allReadsQuiet(ctx: ReturnType<typeof setup>) {
  ctx.orderService.getSummary.mockResolvedValue({ byStatus: {} });
  ctx.orderService.getTrend.mockResolvedValue({ days: 7, points: [] });
  ctx.inventoryService.getValuation.mockResolvedValue({
    lines: [],
    totalValue: 0,
  });
  ctx.inventoryService.getLowStock.mockResolvedValue([]);
  ctx.inventoryService.getExpiring.mockResolvedValue([]);
  ctx.prisma.inventoryTransaction.aggregate.mockResolvedValue({
    _sum: { totalCost: null },
  });
  ctx.shiftService.report.mockResolvedValue({ items: [], totals: {} });
  ctx.planLimits.assertFeatureAllowed.mockResolvedValue(undefined);
}

/** The owner's one-menu, one-category tree with the given items. */
function mockOwnerMenu(
  ctx: ReturnType<typeof setup>,
  items: Array<{ id: string; name: string }>,
) {
  const menuId = randomUUID();
  ctx.menuRepository.findMenusByUserId.mockResolvedValue({
    items: [{ id: menuId }],
    total: 1,
  });
  ctx.menuRepository.findMenuById.mockResolvedValue({
    id: menuId,
    userId: ownerId,
    categories: [{ id: 'c1', name: 'غذاها', items }],
  });
  return menuId;
}

describe('ReportsService', () => {
  describe('getOverview', () => {
    describe('section selection', () => {
      it('returns every default section except legacy ratings when include is absent', async () => {
        const ctx = setup();
        allReadsQuiet(ctx);
        ctx.reportsRepository.findOwnerItems.mockResolvedValue([
          { id: randomUUID(), name: 'برگر' },
        ]);

        const result = await ctx.service.getOverview(ownerId, overviewQuery());

        expect(Object.keys(result).sort()).toEqual(
          [
            'breakdowns',
            'inventory',
            'range',
            'ratingsSummary',
            'sales',
            'shifts',
          ].sort(),
        );
        // No per-item scan and no per-item ratings read on the default path:
        // only the one owner-wide summary read remains.
        expect(ctx.menuRepository.findMenusByUserId).not.toHaveBeenCalled();
        expect(ctx.ratingsService.listRatings).not.toHaveBeenCalled();
        expect(ctx.ratingsService.listVisibleForItems).toHaveBeenCalledTimes(1);
      });

      it('returns only the range for an explicit empty include', async () => {
        const ctx = setup();

        const result = await ctx.service.getOverview(
          ownerId,
          overviewQuery({ include: [] }),
        );

        expect(Object.keys(result)).toEqual(['range']);
        // An explicit empty selection is a valid, read-free request.
        expect(ctx.orderService.getSummary).not.toHaveBeenCalled();
        expect(ctx.orderService.getTrend).not.toHaveBeenCalled();
        expect(ctx.inventoryService.getValuation).not.toHaveBeenCalled();
        expect(ctx.inventoryService.getLowStock).not.toHaveBeenCalled();
        expect(ctx.inventoryService.getExpiring).not.toHaveBeenCalled();
        expect(
          ctx.prisma.inventoryTransaction.aggregate,
        ).not.toHaveBeenCalled();
        expect(ctx.shiftService.report).not.toHaveBeenCalled();
        expect(ctx.menuRepository.findMenusByUserId).not.toHaveBeenCalled();
        expect(ctx.ratingsService.listRatings).not.toHaveBeenCalled();
        expect(ctx.ratingsService.listVisibleForItems).not.toHaveBeenCalled();
        expect(ctx.reportsRepository.findOrdersInWindow).not.toHaveBeenCalled();
        expect(
          ctx.reportsRepository.findItemLinesInWindow,
        ).not.toHaveBeenCalled();
      });

      it('builds only the requested section and reads nothing else', async () => {
        const ctx = setup();

        const result = await ctx.service.getOverview(
          ownerId,
          overviewQuery({ include: ['breakdowns'] }),
        );

        // A non-selected section is absent, never null and never `{}`.
        expect(Object.keys(result).sort()).toEqual(['breakdowns', 'range']);
        expect(result).not.toHaveProperty('sales');
        expect(result).not.toHaveProperty('inventory');
        expect(result).not.toHaveProperty('shifts');
        expect(result).not.toHaveProperty('ratings');
        expect(result).not.toHaveProperty('ratingsSummary');
        expect(ctx.orderService.getSummary).not.toHaveBeenCalled();
        expect(ctx.orderService.getTrend).not.toHaveBeenCalled();
        expect(ctx.inventoryService.getValuation).not.toHaveBeenCalled();
        expect(ctx.inventoryService.getLowStock).not.toHaveBeenCalled();
        expect(ctx.inventoryService.getExpiring).not.toHaveBeenCalled();
        expect(
          ctx.prisma.inventoryTransaction.aggregate,
        ).not.toHaveBeenCalled();
        expect(ctx.shiftService.report).not.toHaveBeenCalled();
        expect(ctx.menuRepository.findMenusByUserId).not.toHaveBeenCalled();
        expect(ctx.ratingsService.listRatings).not.toHaveBeenCalled();
        expect(ctx.ratingsService.listVisibleForItems).not.toHaveBeenCalled();
        // The selected section did read its window exactly once.
        expect(ctx.reportsRepository.findOrdersInWindow).toHaveBeenCalledTimes(
          1,
        );
        expect(
          ctx.reportsRepository.findItemLinesInWindow,
        ).toHaveBeenCalledTimes(1);
      });

      it('tolerates a duplicate include token', async () => {
        const ctx = setup();

        const result = await ctx.service.getOverview(
          ownerId,
          overviewQuery({ include: ['breakdowns', 'breakdowns'] }),
        );

        expect(Object.keys(result).sort()).toEqual(['breakdowns', 'range']);
        expect(ctx.reportsRepository.findOrdersInWindow).toHaveBeenCalledTimes(
          1,
        );
      });
    });

    describe('range', () => {
      it('echoes the requested window and counts both ends inclusive', async () => {
        const ctx = setup();
        const from = localIso(10, 1);
        const to = localIso(15, 1);

        const result = await ctx.service.getOverview(
          ownerId,
          overviewQuery({ include: [], from, to }),
        );

        expect(result.range).toEqual({
          from,
          to,
          trendDays: 6,
          truncated: false,
        });
      });

      it('flags a range longer than thirty days as truncated', async () => {
        const ctx = setup();
        const from = localIso(1, 1);
        const to = localIso(15, 3);

        const result = await ctx.service.getOverview(
          ownerId,
          overviewQuery({ include: [], from, to }),
        );

        // Jan 1 .. Mar 15 is 74 days; the last 30 are the effective window.
        expect(result.range).toEqual({
          from,
          to,
          trendDays: 30,
          truncated: true,
        });
      });

      it('reports a null echo and a seven-day window when the range is open', async () => {
        const ctx = setup();

        const result = await ctx.service.getOverview(
          ownerId,
          overviewQuery({ include: [] }),
        );

        expect(result.range).toEqual({
          from: null,
          to: null,
          trendDays: 7,
          truncated: false,
        });
      });
    });

    it('returns the sales summary verbatim, unfiltered by the range', async () => {
      const ctx = setup();
      allReadsQuiet(ctx);
      const summary = { byStatus: { completed: 3 }, today: 1, active: 2 };
      ctx.orderService.getSummary.mockResolvedValue(summary);
      ctx.orderService.getTrend.mockResolvedValue({ days: 6 });

      const result = await ctx.service.getOverview(
        ownerId,
        overviewQuery({ from: '2026-01-10', to: '2026-01-15' }),
      );

      // The same reference, not a reshaped copy — and the range never reaches
      // the summary read, which is range-less by contract.
      expect(result.sales!.summary).toBe(summary);
      expect(ctx.orderService.getSummary).toHaveBeenCalledWith(ownerId);
      expect(ctx.orderService.getSummary).toHaveBeenCalledTimes(1);
    });

    it('derives the trend window from the inclusive from/to range', async () => {
      const ctx = setup();
      allReadsQuiet(ctx);
      const trend = { days: 6, points: [] };
      ctx.orderService.getTrend.mockResolvedValue(trend);

      const result = await ctx.service.getOverview(
        ownerId,
        overviewQuery({ from: '2026-01-10', to: '2026-01-15' }),
      );

      // Both ends count: 10th..15th is six calendar days.
      expect(ctx.orderService.getTrend).toHaveBeenCalledWith(ownerId, {
        trendDays: 6,
      });
      expect(result.sales!.trend).toBe(trend);
    });

    it('counts a single-day range as a one-day trend', async () => {
      const ctx = setup();
      allReadsQuiet(ctx);

      await ctx.service.getOverview(
        ownerId,
        overviewQuery({ from: '2026-01-15', to: '2026-01-15' }),
      );

      // Equality is allowed and means one day, never zero.
      expect(ctx.orderService.getTrend).toHaveBeenCalledWith(ownerId, {
        trendDays: 1,
      });
    });

    it('clamps a range longer than thirty days to a thirty-day trend', async () => {
      const ctx = setup();
      allReadsQuiet(ctx);

      await ctx.service.getOverview(
        ownerId,
        overviewQuery({ from: '2026-01-01', to: '2026-03-15' }),
      );

      expect(ctx.orderService.getTrend).toHaveBeenCalledWith(ownerId, {
        trendDays: 30,
      });
    });

    it('defaults the trend to seven days when no from is given', async () => {
      const ctx = setup();
      allReadsQuiet(ctx);

      await ctx.service.getOverview(ownerId, overviewQuery());

      expect(ctx.orderService.getTrend).toHaveBeenCalledWith(ownerId, {
        trendDays: 7,
      });
    });

    it('passes a to-only range to shifts and ledger while the trend stays seven days', async () => {
      const ctx = setup();
      allReadsQuiet(ctx);

      await ctx.service.getOverview(
        ownerId,
        overviewQuery({ to: '2026-01-15' }),
      );

      // `to` alone never moves the trend window, but it still bounds the
      // ledger read and the shift report.
      expect(ctx.orderService.getTrend).toHaveBeenCalledWith(ownerId, {
        trendDays: 7,
      });
      expect(ctx.shiftService.report).toHaveBeenCalledWith(
        ownerId,
        { to: endOfLocalDay(new Date('2026-01-15')).toISOString() },
        undefined,
      );
      const where = aggregateWhere(ctx);
      expect(where.createdAt?.gte).toBeUndefined();
      expect(where.createdAt?.lte).toEqual(
        endOfLocalDay(new Date('2026-01-15')),
      );
    });

    it('ends the derived window today when to is absent', async () => {
      jest.useFakeTimers();
      jest.setSystemTime(new Date(2026, 0, 15, 12, 0, 0, 0));
      try {
        const ctx = setup();
        allReadsQuiet(ctx);

        // Local noon, so `from` lands on its own calendar day in any zone.
        await ctx.service.getOverview(
          ownerId,
          overviewQuery({ from: '2026-01-13T12:00:00' }),
        );

        // 13th, 14th, 15th — the open end always closes on today.
        expect(ctx.orderService.getTrend).toHaveBeenCalledWith(ownerId, {
          trendDays: 3,
        });
      } finally {
        jest.useRealTimers();
      }
    });

    it('reads inventory totalValue verbatim and sums consumed OUT value in range', async () => {
      const ctx = setup();
      allReadsQuiet(ctx);
      ctx.inventoryService.getValuation.mockResolvedValue({
        lines: [{}, {}],
        totalValue: 500,
      });
      ctx.prisma.inventoryTransaction.aggregate.mockResolvedValue({
        _sum: { totalCost: 0.30000000000000004 },
      });

      const result = await ctx.service.getOverview(
        ownerId,
        overviewQuery({ from: '2026-01-10', to: '2026-01-15' }),
      );

      expect(result.inventory!.totalValue).toBe(500);
      // The pantry total, not the size of the low-stock alert list.
      expect(result.inventory!.itemCount).toBe(2);
      // 0.1 + 0.2 is 0.30000000000000004 in binary — the wire carries 0.3.
      expect(result.inventory!.consumedValue).toBe(0.3);
      const where = aggregateWhere(ctx);
      expect(where.userId).toBe(ownerId);
      expect(where.direction).toBe('OUT');
      expect(where.createdAt?.gte).toEqual(
        startOfLocalDay(new Date('2026-01-10')),
      );
      expect(where.createdAt?.lte).toEqual(
        endOfLocalDay(new Date('2026-01-15')),
      );
    });

    it('reports zero consumed value when no OUT rows exist', async () => {
      const ctx = setup();
      allReadsQuiet(ctx);

      const result = await ctx.service.getOverview(
        ownerId,
        overviewQuery({ from: '2026-01-10', to: '2026-01-15' }),
      );

      expect(result.inventory!.consumedValue).toBe(0);
    });

    it('bounds the consumption read by from only when to is absent', async () => {
      const ctx = setup();
      allReadsQuiet(ctx);

      await ctx.service.getOverview(
        ownerId,
        overviewQuery({ from: '2026-01-10' }),
      );

      const where = aggregateWhere(ctx);
      expect(where.createdAt?.gte).toEqual(
        startOfLocalDay(new Date('2026-01-10')),
      );
      expect(where.createdAt?.lte).toBeUndefined();
    });

    it('reads every OUT row when the range is fully open', async () => {
      const ctx = setup();
      allReadsQuiet(ctx);

      await ctx.service.getOverview(ownerId, overviewQuery());

      const where = aggregateWhere(ctx);
      expect(where.userId).toBe(ownerId);
      expect(where.direction).toBe('OUT');
      expect(where.createdAt).toBeUndefined();
    });

    it('maps the low-stock and expiring alerts with one owner-scoped name read', async () => {
      const ctx = setup();
      allReadsQuiet(ctx);
      const lowStock = Array.from({ length: 6 }, (_, index) => ({
        id: `low-${index}`,
        _id: `low-${index}`,
        userId: ownerId,
        name: `Low ${index}`,
        currentStock: index,
        minStock: 10,
        baseUnit: 'kg',
      }));
      const expiring = Array.from({ length: 6 }, (_, index) => ({
        id: `batch-${index}`,
        _id: `batch-${index}`,
        userId: ownerId,
        itemId: `item-${index}`,
        remainingQty: index + 1,
        expiryDate: new Date(2026, 1, 1 + index),
      }));
      ctx.inventoryService.getLowStock.mockResolvedValue(lowStock);
      ctx.inventoryService.getExpiring.mockResolvedValue(expiring);
      ctx.reportsRepository.findInventoryItemNames.mockResolvedValue(
        expiring
          .slice(0, 5)
          .map((batch, index) => ({ id: batch.itemId, name: `Item ${index}` })),
      );

      const result = await ctx.service.getOverview(
        ownerId,
        overviewQuery({ include: ['inventory'] }),
      );

      // The counts are the full lists; the arrays are the first five.
      expect(result.inventory?.lowStockCount).toBe(6);
      expect(result.inventory?.lowStock).toHaveLength(5);
      expect(result.inventory?.lowStock?.[0]).toEqual({
        id: 'low-0',
        name: 'Low 0',
        currentStock: 0,
        minStock: 10,
        baseUnit: 'kg',
      });
      expect(result.inventory?.expiringCount).toBe(6);
      expect(result.inventory?.expiring).toHaveLength(5);
      expect(result.inventory?.expiring?.[0]).toEqual({
        id: 'batch-0',
        name: 'Item 0',
        expiryDate: expiring[0].expiryDate,
        remainingQty: 1,
      });
      // Expiring batches carry no name: ONE lookup, scoped to the owner.
      expect(ctx.inventoryService.getExpiring).toHaveBeenCalledWith(
        ownerId,
        30,
      );
      expect(
        ctx.reportsRepository.findInventoryItemNames,
      ).toHaveBeenCalledTimes(1);
      expect(ctx.reportsRepository.findInventoryItemNames).toHaveBeenCalledWith(
        ownerId,
        ['item-0', 'item-1', 'item-2', 'item-3', 'item-4'],
      );
    });

    it('skips the name lookup when nothing is expiring', async () => {
      const ctx = setup();
      allReadsQuiet(ctx);

      const result = await ctx.service.getOverview(
        ownerId,
        overviewQuery({ include: ['inventory'] }),
      );

      expect(result.inventory?.expiring).toEqual([]);
      expect(result.inventory?.expiringCount).toBe(0);
      expect(
        ctx.reportsRepository.findInventoryItemNames,
      ).not.toHaveBeenCalled();
    });

    it('passes from/to to the shift report only when present', async () => {
      const ctx = setup();
      allReadsQuiet(ctx);
      const shifts = { items: [], totals: { sessions: 0 } };
      ctx.shiftService.report.mockResolvedValue(shifts);

      const ranged = await ctx.service.getOverview(
        ownerId,
        overviewQuery({ from: '2026-01-10', to: '2026-01-15' }),
      );

      expect(ctx.shiftService.report).toHaveBeenCalledWith(
        ownerId,
        {
          from: startOfLocalDay(new Date('2026-01-10')).toISOString(),
          to: endOfLocalDay(new Date('2026-01-15')).toISOString(),
        },
        undefined,
      );
      expect(ranged.shifts).toBe(shifts);

      const open = await ctx.service.getOverview(ownerId, overviewQuery());

      // No absent key travels as undefined — the report sees a clean `{}`.
      expect(ctx.shiftService.report).toHaveBeenCalledWith(
        ownerId,
        {},
        undefined,
      );
      expect(open.shifts).toBe(shifts);
    });

    it('forces the shift report to the employee identity when one is supplied', async () => {
      const ctx = setup();
      allReadsQuiet(ctx);
      const employeeId = randomUUID();
      // The controller supplies the third argument only for an employee token.
      const getOverview = ctx.service.getOverview.bind(ctx.service) as (
        ownerId: string,
        query: GetReportsOverviewDto,
        employeeId?: string,
      ) => ReturnType<ReportsService['getOverview']>;

      await getOverview(
        ownerId,
        overviewQuery({ include: ['shifts'] }),
        employeeId,
      );

      expect(ctx.shiftService.report).toHaveBeenCalledWith(
        ownerId,
        {},
        employeeId,
      );
    });

    it('leaves the shift report unforced when no employee identity is supplied', async () => {
      const ctx = setup();
      allReadsQuiet(ctx);

      await ctx.service.getOverview(
        ownerId,
        overviewQuery({ include: ['shifts'] }),
      );

      // An owner still sees every colleague's closed shift.
      expect(ctx.shiftService.report).toHaveBeenCalledWith(
        ownerId,
        {},
        undefined,
      );
    });

    it('rejects from>to with reports.invalid_range and calls nothing downstream', async () => {
      const ctx = setup();
      allReadsQuiet(ctx);

      const failure = ctx.service.getOverview(
        ownerId,
        overviewQuery({ from: '2026-02-01', to: '2026-01-01' }),
      );

      await expect(failure).rejects.toBeInstanceOf(BadRequestException);
      await expect(failure).rejects.toThrow('reports.invalid_range');
      // The range check runs before any read: a bad window costs no database work.
      expect(ctx.orderService.getSummary).not.toHaveBeenCalled();
      expect(ctx.orderService.getTrend).not.toHaveBeenCalled();
      expect(ctx.inventoryService.getValuation).not.toHaveBeenCalled();
      expect(ctx.prisma.inventoryTransaction.aggregate).not.toHaveBeenCalled();
      expect(ctx.shiftService.report).not.toHaveBeenCalled();
      expect(ctx.menuRepository.findMenusByUserId).not.toHaveBeenCalled();
      expect(ctx.ratingsService.listRatings).not.toHaveBeenCalled();
      expect(ctx.ratingsService.listVisibleForItems).not.toHaveBeenCalled();
      expect(ctx.reportsRepository.findOrdersInWindow).not.toHaveBeenCalled();
      expect(
        ctx.reportsRepository.findItemLinesInWindow,
      ).not.toHaveBeenCalled();
      expect(
        ctx.reportsRepository.findInventoryItemNames,
      ).not.toHaveBeenCalled();
    });

    it('rejects an unparsable from or to with reports.invalid_range and reads nothing', async () => {
      const ctx = setup();
      allReadsQuiet(ctx);

      await expect(
        ctx.service.getOverview(ownerId, overviewQuery({ from: 'not-a-date' })),
      ).rejects.toThrow('reports.invalid_range');
      await expect(
        ctx.service.getOverview(
          ownerId,
          overviewQuery({ from: localIso(1, 1), to: 'not-a-date' }),
        ),
      ).rejects.toThrow('reports.invalid_range');
      expect(ctx.orderService.getSummary).not.toHaveBeenCalled();
      expect(ctx.reportsRepository.findOrdersInWindow).not.toHaveBeenCalled();
      expect(ctx.prisma.inventoryTransaction.aggregate).not.toHaveBeenCalled();
    });

    it('rejects a future from when to is absent instead of collapsing to today', async () => {
      jest.useFakeTimers();
      jest.setSystemTime(new Date(2026, 0, 15, 12, 0, 0, 0));
      try {
        const ctx = setup();
        allReadsQuiet(ctx);

        await expect(
          ctx.service.getOverview(
            ownerId,
            overviewQuery({ from: '2026-02-01T12:00:00' }),
          ),
        ).rejects.toThrow('reports.invalid_range');
        expect(ctx.orderService.getSummary).not.toHaveBeenCalled();
        expect(ctx.reportsRepository.findOrdersInWindow).not.toHaveBeenCalled();
      } finally {
        jest.useRealTimers();
      }
    });

    it('allows a same-day from with no to before the noon instant', async () => {
      jest.useFakeTimers();
      jest.setSystemTime(new Date(2026, 0, 15, 9, 0, 0, 0));
      try {
        const ctx = setup();

        // `from` is today at noon, which is *later* than the 09:00 clock but
        // the same local calendar day. The report is day-based, so it is valid.
        const result = await ctx.service.getOverview(
          ownerId,
          overviewQuery({ include: [], from: '2026-01-15T12:00:00' }),
        );

        expect(result.range.trendDays).toBe(1);
        expect(ctx.orderService.getSummary).not.toHaveBeenCalled();
      } finally {
        jest.useRealTimers();
      }
    });

    it('enforces the orders feature on breakdowns before reading orders', async () => {
      const ctx = setup();
      allReadsQuiet(ctx);
      ctx.planLimits.assertFeatureAllowed.mockRejectedValue(
        new Error('orders disabled'),
      );

      await expect(
        ctx.service.getOverview(
          ownerId,
          overviewQuery({ include: ['breakdowns'] }),
        ),
      ).rejects.toThrow('orders disabled');

      expect(ctx.planLimits.assertFeatureAllowed).toHaveBeenCalledWith(
        ownerId,
        'orders',
      );
      expect(ctx.reportsRepository.findOrdersInWindow).not.toHaveBeenCalled();
      expect(
        ctx.reportsRepository.findItemLinesInWindow,
      ).not.toHaveBeenCalled();
    });

    it('scopes every read to the requesting owner', async () => {
      const ctx = setup();
      allReadsQuiet(ctx);

      await ctx.service.getOverview(
        ownerId,
        overviewQuery({
          from: '2026-01-10',
          to: '2026-01-15',
          // `ratings` is opt-in now; spell out the old full set to keep
          // asserting the owner scope of every reader.
          include: [
            'sales',
            'inventory',
            'shifts',
            'ratings',
            'breakdowns',
            'ratingsSummary',
          ],
        }),
      );

      expect(ctx.orderService.getSummary).toHaveBeenCalledWith(ownerId);
      expect(
        (ctx.orderService.getTrend.mock.calls[0] as unknown as unknown[])[0],
      ).toBe(ownerId);
      expect(ctx.inventoryService.getValuation).toHaveBeenCalledWith(ownerId);
      expect(ctx.inventoryService.getLowStock).toHaveBeenCalledWith(ownerId);
      expect(ctx.inventoryService.getExpiring).toHaveBeenCalledWith(
        ownerId,
        30,
      );
      expect(
        (ctx.shiftService.report.mock.calls[0] as unknown as unknown[])[0],
      ).toBe(ownerId);
      expect(aggregateWhere(ctx).userId).toBe(ownerId);
      expect(ctx.menuRepository.findMenusByUserId).toHaveBeenCalledWith(
        ownerId,
        expect.objectContaining({
          limit: expect.any(Number) as unknown as number,
        }),
      );
      expect(ctx.reportsRepository.findOwnerItems).toHaveBeenCalledWith(
        ownerId,
      );
      expect(
        (
          ctx.reportsRepository.findOrdersInWindow.mock
            .calls[0] as unknown as unknown[]
        )[0],
      ).toBe(ownerId);
      expect(
        (
          ctx.reportsRepository.findItemLinesInWindow.mock
            .calls[0] as unknown as unknown[]
        )[0],
      ).toBe(ownerId);
    });

    it('returns the ratings section with the same numbers as GET /ratings in one batch read', async () => {
      const ctx = setup();
      allReadsQuiet(ctx);
      const itemId = randomUUID();
      mockOwnerMenu(ctx, [{ id: itemId, name: 'برگر' }]);
      const first = new Date('2026-01-01T10:00:00Z');
      const second = new Date('2026-01-02T10:00:00Z');
      ctx.ratingsService.listVisibleForItems.mockResolvedValue([
        { itemId, stars: 5, comment: 'عالی', createdAt: first },
        { itemId, stars: 4, comment: '', createdAt: second },
      ]);

      const result = await ctx.service.getOverview(
        ownerId,
        overviewQuery({ include: ['ratings'] }),
      );

      expect(ctx.ratingsService.listVisibleForItems).toHaveBeenCalledTimes(1);
      expect(ctx.ratingsService.listVisibleForItems).toHaveBeenCalledWith([
        itemId,
      ]);
      expect(ctx.ratingsService.listRatings).not.toHaveBeenCalled();
      expect(result.ratings).toEqual([
        {
          itemId,
          average: 4.5,
          count: 2,
          items: [
            { stars: 5, comment: 'عالی', createdAt: first },
            { stars: 4, comment: '', createdAt: second },
          ],
        },
      ]);
    });

    it('reads every owned item in one batch when ratings is opt-in', async () => {
      const ctx = setup();
      allReadsQuiet(ctx);
      const ids = [randomUUID(), randomUUID(), randomUUID()];
      mockOwnerMenu(
        ctx,
        ids.map((id, index) => ({ id, name: `آیتم ${index}` })),
      );
      ctx.ratingsService.listVisibleForItems.mockResolvedValue(
        ids.map((itemId, index) => ({
          itemId,
          stars: index + 3,
          comment: '',
          createdAt: new Date('2026-01-01T10:00:00Z'),
        })),
      );

      const result = await ctx.service.getOverview(
        ownerId,
        overviewQuery({ include: ['ratings'] }),
      );

      // Three items: a per-item loop would call this three times.
      expect(ctx.ratingsService.listVisibleForItems).toHaveBeenCalledTimes(1);
      expect(ctx.ratingsService.listVisibleForItems).toHaveBeenCalledWith(ids);
      expect(ctx.ratingsService.listRatings).not.toHaveBeenCalled();
      expect(result.ratings).toHaveLength(3);
      expect(result.ratings?.map((aggregate) => aggregate.average)).toEqual([
        3, 4, 5,
      ]);
    });

    it('leaves foreign trees out of the ratings section', async () => {
      const ctx = setup();
      allReadsQuiet(ctx);
      const menuId = randomUUID();
      ctx.menuRepository.findMenusByUserId.mockResolvedValue({
        items: [{ id: menuId }],
        total: 1,
      });
      ctx.menuRepository.findMenuById.mockResolvedValue({
        id: menuId,
        userId: randomUUID(),
        categories: [{ id: 'c1', name: 'x', items: [{ id: 'i1' }] }],
      });

      const result = await ctx.service.getOverview(
        ownerId,
        overviewQuery({ include: ['ratings', 'ratingsSummary'] }),
      );

      expect(result.ratings).toEqual([]);
      expect(ctx.ratingsService.listRatings).not.toHaveBeenCalled();
      // The same owner item set feeds `ratingsSummary`; a foreign tree never
      // becomes an id in that read either.
      expect(ctx.ratingsService.listVisibleForItems).not.toHaveBeenCalled();
      expect(result.ratingsSummary?.count).toBe(0);
      expect(result.ratingsSummary?.recent).toEqual([]);
    });

    it('returns an empty ratings section gracefully when nothing is rated', async () => {
      const ctx = setup();
      allReadsQuiet(ctx);
      const itemId = randomUUID();
      mockOwnerMenu(ctx, [{ id: itemId, name: 'برگر' }]);
      ctx.ratingsService.listVisibleForItems.mockResolvedValue([]);

      const result = await ctx.service.getOverview(
        ownerId,
        overviewQuery({ include: ['ratings'] }),
      );

      expect(result.ratings).toEqual([]);
      expect(ctx.ratingsService.listVisibleForItems).toHaveBeenCalledTimes(1);
    });

    it('reads the visible rows once when only ratings is selected', async () => {
      const ctx = setup();
      allReadsQuiet(ctx);
      const itemId = randomUUID();
      mockOwnerMenu(ctx, [{ id: itemId, name: 'برگر' }]);

      await ctx.service.getOverview(
        ownerId,
        overviewQuery({ include: ['ratings'] }),
      );

      expect(ctx.ratingsService.listVisibleForItems).toHaveBeenCalledTimes(1);
      expect(ctx.ratingsService.listVisibleForItems).toHaveBeenCalledWith([
        itemId,
      ]);
      expect(ctx.ratingsService.listRatings).not.toHaveBeenCalled();
    });

    it('summarizes visible ratings across the owner items in one read', async () => {
      const ctx = setup();
      allReadsQuiet(ctx);
      const burger = randomUUID();
      const pizza = randomUUID();
      ctx.reportsRepository.findOwnerItems.mockResolvedValue([
        { id: burger, name: 'برگر' },
        { id: pizza, name: 'پیتزا' },
      ]);
      const burgerOld = new Date('2026-01-01T10:00:00Z');
      const burgerMid = new Date('2026-01-02T10:00:00Z');
      const pizzaOld = new Date('2026-01-03T10:00:00Z');
      const pizzaNew = new Date('2026-01-04T10:00:00Z');
      ctx.ratingsService.listVisibleForItems.mockResolvedValue([
        { itemId: burger, stars: 5, comment: 'عالی', createdAt: burgerOld },
        { itemId: burger, stars: 3, comment: '', createdAt: burgerMid },
        { itemId: pizza, stars: 4, comment: '', createdAt: pizzaOld },
        { itemId: pizza, stars: 5, comment: 'خوب', createdAt: pizzaNew },
      ]);

      const result = await ctx.service.getOverview(
        ownerId,
        overviewQuery({ include: ['ratingsSummary'] }),
      );

      // One read for the whole set, never one per item.
      expect(ctx.ratingsService.listVisibleForItems).toHaveBeenCalledTimes(1);
      expect(ctx.ratingsService.listVisibleForItems).toHaveBeenCalledWith([
        burger,
        pizza,
      ]);
      expect(ctx.ratingsService.listRatings).not.toHaveBeenCalled();
      // 17 / 4 = 4.25, one decimal.
      expect(result.ratingsSummary?.average).toBe(4.3);
      expect(result.ratingsSummary?.count).toBe(4);
      expect(result.ratingsSummary?.distribution).toEqual([
        { stars: 1, count: 0 },
        { stars: 2, count: 0 },
        { stars: 3, count: 1 },
        { stars: 4, count: 1 },
        { stars: 5, count: 2 },
      ]);
      // Newest first, capped at five, live item name attached.
      expect(result.ratingsSummary?.recent).toEqual([
        {
          itemName: 'پیتزا',
          stars: 5,
          comment: 'خوب',
          createdAt: pizzaNew.toISOString(),
        },
        {
          itemName: 'پیتزا',
          stars: 4,
          comment: '',
          createdAt: pizzaOld.toISOString(),
        },
        {
          itemName: 'برگر',
          stars: 3,
          comment: '',
          createdAt: burgerMid.toISOString(),
        },
        {
          itemName: 'برگر',
          stars: 5,
          comment: 'عالی',
          createdAt: burgerOld.toISOString(),
        },
      ]);
    });

    it('caps the recent ratings at five newest', async () => {
      const ctx = setup();
      allReadsQuiet(ctx);
      const itemId = randomUUID();
      ctx.reportsRepository.findOwnerItems.mockResolvedValue([
        { id: itemId, name: 'برگر' },
      ]);
      ctx.ratingsService.listVisibleForItems.mockResolvedValue(
        Array.from({ length: 7 }, (_, index) => ({
          itemId,
          stars: 5,
          comment: '',
          createdAt: new Date(2026, 0, 1 + index, 10),
        })),
      );

      const result = await ctx.service.getOverview(
        ownerId,
        overviewQuery({ include: ['ratingsSummary'] }),
      );

      expect(result.ratingsSummary?.recent).toHaveLength(5);
      expect(result.ratingsSummary?.recent?.[0].createdAt).toBe(
        new Date(2026, 0, 7, 10).toISOString(),
      );
      expect(result.ratingsSummary?.count).toBe(7);
    });

    it('reports a null average and a zero-filled five-star distribution when nothing is visible', async () => {
      const ctx = setup();
      allReadsQuiet(ctx);
      const itemId = randomUUID();
      ctx.reportsRepository.findOwnerItems.mockResolvedValue([
        { id: itemId, name: 'برگر' },
      ]);
      ctx.ratingsService.listVisibleForItems.mockResolvedValue([]);

      const result = await ctx.service.getOverview(
        ownerId,
        overviewQuery({ include: ['ratingsSummary'] }),
      );

      expect(result.ratingsSummary).toEqual({
        average: null,
        count: 0,
        distribution: [
          { stars: 1, count: 0 },
          { stars: 2, count: 0 },
          { stars: 3, count: 0 },
          { stars: 4, count: 0 },
          { stars: 5, count: 0 },
        ],
        recent: [],
      });
    });

    it('scans the owner menus once when both rating sections are selected', async () => {
      const ctx = setup();
      allReadsQuiet(ctx);
      const itemId = randomUUID();
      mockOwnerMenu(ctx, [{ id: itemId, name: 'برگر' }]);
      ctx.reportsRepository.findOwnerItems.mockResolvedValue([
        { id: itemId, name: 'برگر' },
      ]);
      ctx.ratingsService.listVisibleForItems.mockResolvedValue([
        {
          itemId,
          stars: 5,
          comment: '',
          createdAt: new Date('2026-01-01T10:00:00Z'),
        },
      ]);

      const result = await ctx.service.getOverview(
        ownerId,
        overviewQuery({ include: ['ratings', 'ratingsSummary'] }),
      );

      expect(ctx.menuRepository.findMenusByUserId).toHaveBeenCalledTimes(1);
      expect(ctx.menuRepository.findMenuById).toHaveBeenCalledTimes(1);
      expect(ctx.reportsRepository.findOwnerItems).toHaveBeenCalledTimes(1);
      expect(ctx.ratingsService.listRatings).not.toHaveBeenCalled();
      // One batch read per selected section — never one read per item.
      expect(ctx.ratingsService.listVisibleForItems).toHaveBeenCalledTimes(2);
      expect(result.ratings).toHaveLength(1);
      expect(result.ratingsSummary?.count).toBe(1);
    });

    it('builds every breakdown array over the clamped window', async () => {
      const ctx = setup();
      const menuItemId = randomUUID();
      ctx.reportsRepository.findOrdersInWindow.mockResolvedValue([
        {
          createdAt: at(10, 1, 13, 30),
          total: 100,
          discount: 10,
          paymentMethod: 'cash',
          type: 'dine_in',
          status: 'completed',
        },
        {
          createdAt: at(10, 1, 14, 5),
          total: 250,
          discount: 0,
          paymentMethod: 'card',
          type: 'takeaway',
          status: 'completed',
        },
        {
          createdAt: at(10, 1, 14, 45),
          total: 999,
          discount: 0,
          paymentMethod: 'cash',
          type: 'delivery',
          status: 'cancelled',
        },
      ]);
      ctx.reportsRepository.findItemLinesInWindow.mockResolvedValue([
        {
          nameSnapshot: 'برگر',
          qty: 2,
          lineTotal: 200,
          menuItemId,
          categoryName: 'غذا',
        },
        {
          nameSnapshot: 'نوشابه',
          qty: 3,
          lineTotal: 60,
          menuItemId,
          categoryName: 'نوشیدنی',
        },
      ]);

      const result = await ctx.service.getOverview(
        ownerId,
        overviewQuery({
          include: ['breakdowns'],
          from: localIso(10, 1),
          to: localIso(15, 1),
        }),
      );

      const breakdowns = result.breakdowns!;
      // Exactly `trendDays` buckets, ascending, starting at the window start.
      expect(breakdowns.daily).toHaveLength(result.range.trendDays);
      expect(breakdowns.daily[0]).toEqual({
        date: '2026-01-10',
        orders: 2,
        revenue: 350,
      });
      expect(breakdowns.hourly).toHaveLength(24);
      expect(breakdowns.hourly[13]).toEqual({
        hour: 13,
        orders: 1,
        revenue: 100,
      });
      // The cancelled 14:45 row is missing from its hour.
      expect(breakdowns.hourly[14]).toEqual({
        hour: 14,
        orders: 1,
        revenue: 250,
      });
      expect(breakdowns.payments).toEqual([
        { method: 'cash', count: 1, revenue: 100 },
        { method: 'card', count: 1, revenue: 250 },
        { method: 'credit', count: 0, revenue: 0 },
        { method: 'unknown', count: 0, revenue: 0 },
      ]);
      expect(breakdowns.orderTypes).toEqual([
        { type: 'dine_in', count: 1 },
        { type: 'takeaway', count: 1 },
        { type: 'delivery', count: 0 },
      ]);
      expect(breakdowns.categories).toEqual([
        { name: 'غذا', qty: 2, revenue: 200 },
        { name: 'نوشیدنی', qty: 3, revenue: 60 },
      ]);
      expect(breakdowns.topItems).toEqual([
        { name: 'نوشابه', qty: 3, revenue: 60 },
        { name: 'برگر', qty: 2, revenue: 200 },
      ]);
      expect(breakdowns.totals).toEqual({
        discount: 10,
        cancelledOrders: 1,
        cancelledRevenue: 999,
      });
    });

    it('keeps a cancelled order out of everything but the totals row', async () => {
      const ctx = setup();
      ctx.reportsRepository.findOrdersInWindow.mockResolvedValue([
        {
          createdAt: at(10, 1, 13, 30),
          total: 999,
          discount: 50,
          paymentMethod: 'cash',
          type: 'dine_in',
          status: 'cancelled',
        },
      ]);

      const result = await ctx.service.getOverview(
        ownerId,
        overviewQuery({
          include: ['breakdowns'],
          from: localIso(10, 1),
          to: localIso(10, 1),
        }),
      );

      const breakdowns = result.breakdowns!;
      expect(breakdowns.daily).toEqual([
        { date: '2026-01-10', orders: 0, revenue: 0 },
      ]);
      expect(breakdowns.hourly[13]).toEqual({
        hour: 13,
        orders: 0,
        revenue: 0,
      });
      expect(
        breakdowns.payments.every(
          (payment) => payment.count === 0 && payment.revenue === 0,
        ),
      ).toBe(true);
      expect(breakdowns.orderTypes.every((bucket) => bucket.count === 0)).toBe(
        true,
      );
      expect(breakdowns.totals).toEqual({
        discount: 0,
        cancelledOrders: 1,
        cancelledRevenue: 999,
      });
    });

    it('reads both breakdown queries over the same half-open local window', async () => {
      const ctx = setup();

      await ctx.service.getOverview(
        ownerId,
        overviewQuery({
          include: ['breakdowns'],
          from: localIso(1, 1),
          to: localIso(15, 3),
        }),
      );

      // 74 requested days clamp to the last 30: Feb 14 .. Mar 15, with the
      // read closing at Mar 16 local midnight.
      const windowStart = new Date(2026, 1, 14);
      const endExclusive = new Date(2026, 2, 16);
      expect(ctx.reportsRepository.findOrdersInWindow).toHaveBeenCalledWith(
        ownerId,
        windowStart,
        endExclusive,
      );
      expect(ctx.reportsRepository.findItemLinesInWindow).toHaveBeenCalledWith(
        ownerId,
        windowStart,
        endExclusive,
      );
    });
  });

  describe('getCustomerInsight', () => {
    /** An order row as `findOrdersInWindow` now returns it. */
    function insightOrder(
      day: number,
      month: number,
      overrides: Record<string, unknown> = {},
    ) {
      return {
        createdAt: at(day, month),
        total: 100000,
        discount: 0,
        paymentMethod: 'cash',
        type: 'dine_in',
        status: 'completed',
        customerPhone: null as string | null,
        customerName: null as string | null,
        ...overrides,
      };
    }

    it('counts the same customer once, finds the returning one and sums revenue over two adjacent LOCAL-DAY windows', async () => {
      const ctx = setup();
      ctx.reportsRepository.findOrdersInWindow
        .mockResolvedValueOnce([
          insightOrder(10, 1, {
            customerPhone: ' 09120000000 ',
            customerName: 'علی',
            total: 100000,
          }),
          insightOrder(12, 1, {
            customerPhone: '09120000000',
            customerName: 'علی',
            total: 200000,
          }),
          insightOrder(13, 1, {
            customerPhone: null,
            customerName: 'مریم',
            total: 50000,
          }),
          insightOrder(14, 1, {
            customerPhone: '09120000009',
            customerName: 'غریبه',
            status: 'cancelled',
            total: 999999,
          }),
          // A sale without a customer still counts as money, never as a person.
          insightOrder(15, 1, { total: 70000 }),
        ])
        .mockResolvedValueOnce([
          insightOrder(3, 1, {
            customerPhone: '09120000000',
            customerName: 'علی',
            total: 80000,
          }),
          insightOrder(4, 1, {
            customerPhone: '09120000002',
            customerName: 'حسن',
            total: 60000,
          }),
        ]);

      const result = await ctx.service.getCustomerInsight(ownerId, {
        from: localIso(10, 1, 18),
        to: localIso(16, 1, 6),
      });

      expect(result).toEqual({
        days: 7,
        from: '2026-01-10',
        to: '2026-01-16',
        activeCustomers: 2,
        returningCustomers: 1,
        // 100k + 200k + 50k + 70k; the cancelled 999999 is not revenue.
        revenue: 420000,
        previousActiveCustomers: 2,
        previousRevenue: 140000,
        topCustomers: [
          { label: 'علی', value: 300000 },
          { label: 'مریم', value: 50000 },
        ],
      });
      // Seven calendar days despite the 18:00 / 06:00 instants, and the
      // previous window is the seven days immediately before it.
      expect(ctx.reportsRepository.findOrdersInWindow).toHaveBeenNthCalledWith(
        1,
        ownerId,
        new Date(2026, 0, 10),
        new Date(2026, 0, 17),
      );
      expect(ctx.reportsRepository.findOrdersInWindow).toHaveBeenNthCalledWith(
        2,
        ownerId,
        new Date(2026, 0, 3),
        new Date(2026, 0, 10),
      );
    });

    it('caps the top customers at five, sorted by revenue descending', async () => {
      const ctx = setup();
      ctx.reportsRepository.findOrdersInWindow
        .mockResolvedValueOnce(
          [1, 9, 3, 8, 5, 7, 4].map((amount, index) =>
            insightOrder(10 + index, 1, {
              customerPhone: `0912000000${index}`,
              customerName: `مشتری ${index}`,
              total: amount * 10000,
            }),
          ),
        )
        .mockResolvedValueOnce([]);

      const result = await ctx.service.getCustomerInsight(ownerId, {
        from: localIso(10, 1),
        to: localIso(16, 1),
      });

      expect(result.topCustomers).toHaveLength(5);
      expect(result.topCustomers.map((row) => row.value)).toEqual([
        90000, 80000, 70000, 50000, 40000,
      ]);
    });

    it('returns a zeroed card with no rows for an empty window', async () => {
      const ctx = setup();

      const result = await ctx.service.getCustomerInsight(ownerId, {
        from: localIso(10, 1),
        to: localIso(16, 1),
      });

      expect(result).toEqual({
        days: 7,
        from: '2026-01-10',
        to: '2026-01-16',
        activeCustomers: 0,
        returningCustomers: 0,
        revenue: 0,
        previousActiveCustomers: 0,
        previousRevenue: 0,
        topCustomers: [],
      });
    });

    it('scopes both window reads to the requesting owner', async () => {
      const ctx = setup();

      await ctx.service.getCustomerInsight(ownerId, {
        from: localIso(10, 1),
        to: localIso(16, 1),
      });

      for (const call of ctx.reportsRepository.findOrdersInWindow.mock.calls) {
        expect(call[0]).toBe(ownerId);
      }
      expect(ctx.reportsRepository.findOrdersInWindow).toHaveBeenCalledTimes(2);
    });

    it('rejects from>to with reports.invalid_range before reading any order', async () => {
      const ctx = setup();

      await expect(
        ctx.service.getCustomerInsight(ownerId, {
          from: localIso(16, 1),
          to: localIso(10, 1),
        }),
      ).rejects.toThrow('reports.invalid_range');
      expect(ctx.reportsRepository.findOrdersInWindow).not.toHaveBeenCalled();
    });

    it('rejects unparsable dates with reports.invalid_range before reading any order', async () => {
      const ctx = setup();

      await expect(
        ctx.service.getCustomerInsight(ownerId, { from: 'not-a-date' }),
      ).rejects.toThrow('reports.invalid_range');
      await expect(
        ctx.service.getCustomerInsight(ownerId, { to: 'not-a-date' }),
      ).rejects.toThrow('reports.invalid_range');
      expect(ctx.reportsRepository.findOrdersInWindow).not.toHaveBeenCalled();
    });
  });

  describe('getMenuEngineering', () => {
    it('builds the matrix from the owner items, the window sales and the recorded recipe costs', async () => {
      const ctx = setup();
      const burger = randomUUID();
      const tea = randomUUID();
      ctx.reportsRepository.findOwnerItemsWithPrice.mockResolvedValue([
        { id: burger, name: 'برگر', price: 100_000 },
        { id: tea, name: 'چای', price: 20_000 },
      ]);
      ctx.reportsRepository.findSoldItemTotals.mockResolvedValue([
        { menuItemId: burger, unitsSold: 10, revenue: 1_000_000 },
      ]);
      ctx.reportsRepository.findActiveRecipeCosts.mockResolvedValue(
        new Map([[burger, 40_000]]),
      );

      const result = await ctx.service.getMenuEngineering(ownerId, {
        from: localIso(10, 1),
        to: localIso(12, 1),
      });

      expect(result.range).toEqual({
        from: '2026-01-10',
        to: '2026-01-12',
        days: 3,
      });
      const soldRow = result.rows.find((row) => row.menuItemId === burger)!;
      expect(soldRow).toMatchObject({
        name: 'برگر',
        sellingPrice: 100_000,
        unitCost: 40_000,
        costKnown: true,
        margin: 60_000,
        marginPercent: 60,
        unitsSold: 10,
        revenue: 1_000_000,
      });
      // No recipe: zero cost explicitly flagged, never a guessed margin.
      const unknownRow = result.rows.find((row) => row.menuItemId === tea)!;
      expect(unknownRow).toMatchObject({
        sellingPrice: 20_000,
        unitCost: 0,
        costKnown: false,
        margin: 20_000,
        marginPercent: 100,
        unitsSold: 0,
        revenue: 0,
      });
    });

    it('reads every source over the same half-open local-day window, scoped to the owner', async () => {
      const ctx = setup();

      await ctx.service.getMenuEngineering(ownerId, {
        // A noon instant still means the whole local day.
        from: localIso(10, 1, 18),
        to: localIso(10, 1, 6),
      });

      expect(
        ctx.reportsRepository.findOwnerItemsWithPrice,
      ).toHaveBeenCalledWith(ownerId);
      expect(ctx.reportsRepository.findSoldItemTotals).toHaveBeenCalledWith(
        ownerId,
        new Date(2026, 0, 10),
        new Date(2026, 0, 11),
      );
      expect(ctx.reportsRepository.findActiveRecipeCosts).toHaveBeenCalledWith(
        ownerId,
      );
    });

    it('clamps a range longer than thirty days to the last thirty', async () => {
      const ctx = setup();

      const result = await ctx.service.getMenuEngineering(ownerId, {
        from: localIso(1, 1),
        to: localIso(15, 3),
      });

      // Jan 1 .. Mar 15 is 74 requested days; the effective window is the
      // last 30: Feb 14 .. Mar 15, closing at Mar 16 local midnight.
      expect(result.range).toEqual({
        from: '2026-02-14',
        to: '2026-03-15',
        days: 30,
      });
      expect(ctx.reportsRepository.findSoldItemTotals).toHaveBeenCalledWith(
        ownerId,
        new Date(2026, 1, 14),
        new Date(2026, 2, 16),
      );
    });

    it('returns an empty matrix for a tenant with no menu items', async () => {
      const ctx = setup();

      const result = await ctx.service.getMenuEngineering(ownerId, {});

      expect(result.rows).toEqual([]);
      expect(result.totalRows).toBe(0);
      expect(result.truncated).toBe(false);
      expect(result.medianUnitsSold).toBe(0);
      expect(result.medianMargin).toBe(0);
    });

    it('caps the rows at two hundred while totalRows counts the whole menu', async () => {
      const ctx = setup();
      ctx.reportsRepository.findOwnerItemsWithPrice.mockResolvedValue(
        Array.from({ length: 205 }, (_, index) => ({
          id: randomUUID(),
          name: `آیتم ${index}`,
          price: 100,
        })),
      );

      const result = await ctx.service.getMenuEngineering(ownerId, {});

      expect(result.rows).toHaveLength(200);
      expect(result.totalRows).toBe(205);
      expect(result.truncated).toBe(true);
    });

    it('enforces the orders feature before reading anything', async () => {
      const ctx = setup();
      ctx.planLimits.assertFeatureAllowed.mockRejectedValue(
        new Error('orders disabled'),
      );

      await expect(ctx.service.getMenuEngineering(ownerId, {})).rejects.toThrow(
        'orders disabled',
      );

      expect(ctx.planLimits.assertFeatureAllowed).toHaveBeenCalledWith(
        ownerId,
        'orders',
      );
      expect(
        ctx.reportsRepository.findOwnerItemsWithPrice,
      ).not.toHaveBeenCalled();
      expect(ctx.reportsRepository.findSoldItemTotals).not.toHaveBeenCalled();
      expect(
        ctx.reportsRepository.findActiveRecipeCosts,
      ).not.toHaveBeenCalled();
    });

    it('rejects an inverted range with reports.invalid_range and reads nothing', async () => {
      const ctx = setup();

      await expect(
        ctx.service.getMenuEngineering(ownerId, {
          from: '2026-02-01',
          to: '2026-01-01',
        }),
      ).rejects.toThrow('reports.invalid_range');

      expect(
        ctx.reportsRepository.findOwnerItemsWithPrice,
      ).not.toHaveBeenCalled();
      expect(ctx.reportsRepository.findSoldItemTotals).not.toHaveBeenCalled();
      expect(
        ctx.reportsRepository.findActiveRecipeCosts,
      ).not.toHaveBeenCalled();
    });

    it('rejects an unparsable date with reports.invalid_range and reads nothing', async () => {
      const ctx = setup();

      await expect(
        ctx.service.getMenuEngineering(ownerId, { from: 'not-a-date' }),
      ).rejects.toThrow('reports.invalid_range');

      expect(
        ctx.reportsRepository.findOwnerItemsWithPrice,
      ).not.toHaveBeenCalled();
    });
  });

  describe('getProfitLoss', () => {
    it('reduces the four owner-scoped ledgers into the statement', async () => {
      const ctx = setup();
      ctx.reportsRepository.findProfitLossOrders.mockResolvedValue([
        { total: 100_000, discount: 10_000, status: 'completed' },
        // Not revenue: the discount of a cancelled sale never happened either.
        { total: 999, discount: 50, status: 'cancelled' },
      ]);
      ctx.reportsRepository.findProfitLossRefunds.mockResolvedValue([
        { amount: 5_000, orderStatus: 'completed' },
      ]);
      ctx.reportsRepository.findProfitLossStockDebits.mockResolvedValue([
        { qtyBase: 200, unitCost: 0.1 },
      ]);
      ctx.reportsRepository.findProfitLossExpenses.mockResolvedValue([
        { amount: 15_000 },
      ]);

      const result = await ctx.service.getProfitLoss(ownerId, {
        from: localIso(10, 1),
        to: localIso(12, 1),
      });

      expect(result).toEqual({
        range: { from: '2026-01-10', to: '2026-01-12', days: 3 },
        revenue: 100_000,
        discounts: 10_000,
        refunds: 5_000,
        // 200 * 0.1
        cogs: 20,
        // 100000 - 5000 - 20
        grossProfit: 94_980,
        expenses: 15_000,
        // 94980 - 15000
        netProfit: 79_980,
        // COGS is a non-cash accrual, so cash flow leaves it out.
        cashFlow: { inflow: 100_000, outflow: 20_000, net: 80_000 },
      });
    });

    it('reads every ledger over the same inclusive local-day window, scoped to the owner', async () => {
      const ctx = setup();

      const result = await ctx.service.getProfitLoss(ownerId, {
        // A noon instant still means the whole local day.
        from: localIso(10, 1, 18),
        to: localIso(10, 1, 6),
      });

      // Equality is a one-day statement, never an empty range.
      expect(result.range).toEqual({
        from: '2026-01-10',
        to: '2026-01-10',
        days: 1,
      });
      const start = new Date(2026, 0, 10);
      const endExclusive = new Date(2026, 0, 11);
      expect(ctx.reportsRepository.findProfitLossOrders).toHaveBeenCalledWith(
        ownerId,
        start,
        endExclusive,
      );
      expect(ctx.reportsRepository.findProfitLossRefunds).toHaveBeenCalledWith(
        ownerId,
        start,
        endExclusive,
      );
      expect(
        ctx.reportsRepository.findProfitLossStockDebits,
      ).toHaveBeenCalledWith(ownerId, start, endExclusive);
      expect(ctx.reportsRepository.findProfitLossExpenses).toHaveBeenCalledWith(
        ownerId,
        start,
        endExclusive,
      );
    });

    it('returns a zeroed statement for an empty window', async () => {
      const ctx = setup();

      const result = await ctx.service.getProfitLoss(ownerId, {
        from: '2026-01-10',
        to: '2026-01-12',
      });

      // An empty period is a real statement, never a 404.
      expect(result).toEqual({
        range: { from: '2026-01-10', to: '2026-01-12', days: 3 },
        revenue: 0,
        discounts: 0,
        refunds: 0,
        cogs: 0,
        grossProfit: 0,
        expenses: 0,
        netProfit: 0,
        cashFlow: { inflow: 0, outflow: 0, net: 0 },
      });
    });

    it('rejects a missing end with reports.invalid_range and reads nothing', async () => {
      const ctx = setup();

      await expect(
        ctx.service.getProfitLoss(ownerId, { from: '2026-01-10' }),
      ).rejects.toThrow('reports.invalid_range');
      await expect(ctx.service.getProfitLoss(ownerId, {})).rejects.toThrow(
        'reports.invalid_range',
      );
      expect(ctx.reportsRepository.findProfitLossOrders).not.toHaveBeenCalled();
      expect(
        ctx.reportsRepository.findProfitLossRefunds,
      ).not.toHaveBeenCalled();
      expect(
        ctx.reportsRepository.findProfitLossStockDebits,
      ).not.toHaveBeenCalled();
      expect(
        ctx.reportsRepository.findProfitLossExpenses,
      ).not.toHaveBeenCalled();
    });

    it('rejects from>to with reports.invalid_range and reads nothing', async () => {
      const ctx = setup();

      await expect(
        ctx.service.getProfitLoss(ownerId, {
          from: '2026-02-01',
          to: '2026-01-01',
        }),
      ).rejects.toThrow('reports.invalid_range');
      expect(ctx.reportsRepository.findProfitLossOrders).not.toHaveBeenCalled();
      expect(ctx.planLimits.assertFeatureAllowed).not.toHaveBeenCalled();
    });

    it('rejects an unparsable date with reports.invalid_range and reads nothing', async () => {
      const ctx = setup();

      await expect(
        ctx.service.getProfitLoss(ownerId, {
          from: 'not-a-date',
          to: '2026-01-01',
        }),
      ).rejects.toThrow('reports.invalid_range');
      await expect(
        ctx.service.getProfitLoss(ownerId, {
          from: '2026-01-01',
          to: 'not-a-date',
        }),
      ).rejects.toThrow('reports.invalid_range');
      expect(ctx.reportsRepository.findProfitLossOrders).not.toHaveBeenCalled();
    });

    it('rejects a range longer than 366 days with reports.range_too_long', async () => {
      const ctx = setup();

      // 2025 is not a leap year: Jan 1 2025 .. Jan 2 2026 is 367 days.
      await expect(
        ctx.service.getProfitLoss(ownerId, {
          from: '2025-01-01',
          to: '2026-01-02',
        }),
      ).rejects.toThrow('reports.range_too_long');
      expect(ctx.reportsRepository.findProfitLossOrders).not.toHaveBeenCalled();
    });

    it('allows exactly 366 days', async () => {
      const ctx = setup();

      // 2024 is a leap year: Jan 1 .. Dec 31 is exactly 366 days.
      const result = await ctx.service.getProfitLoss(ownerId, {
        from: '2024-01-01',
        to: '2024-12-31',
      });

      expect(result.range.days).toBe(366);
      expect(ctx.reportsRepository.findProfitLossOrders).toHaveBeenCalledTimes(
        1,
      );
    });

    it('enforces the orders feature before reading any ledger', async () => {
      const ctx = setup();
      ctx.planLimits.assertFeatureAllowed.mockRejectedValue(
        new Error('orders disabled'),
      );

      await expect(
        ctx.service.getProfitLoss(ownerId, {
          from: '2026-01-10',
          to: '2026-01-12',
        }),
      ).rejects.toThrow('orders disabled');

      expect(ctx.planLimits.assertFeatureAllowed).toHaveBeenCalledWith(
        ownerId,
        'orders',
      );
      expect(ctx.reportsRepository.findProfitLossOrders).not.toHaveBeenCalled();
    });
  });

  describe('exportProfitLossCsv', () => {
    it('returns the statement as CSV under a day-keyed filename', async () => {
      const ctx = setup();
      ctx.reportsRepository.findProfitLossOrders.mockResolvedValue([
        { total: 1_000, discount: 0, status: 'completed' },
      ]);

      const { csv, filename } = await ctx.service.exportProfitLossCsv(ownerId, {
        // Instants, not bare dates: the filename must still be day-keyed.
        from: localIso(10, 1, 12),
        to: localIso(12, 1, 9),
      });

      expect(filename).toBe('profit-loss-2026-01-10_2026-01-12.csv');
      expect(csv.startsWith('\uFEFFsection,metric,value\n')).toBe(true);
      expect(csv).toContain('range,from,2026-01-10');
      expect(csv).toContain('profit_loss,revenue,1000');
    });

    it('rejects an inverted range without building a file', async () => {
      const ctx = setup();

      await expect(
        ctx.service.exportProfitLossCsv(ownerId, {
          from: '2026-02-01',
          to: '2026-01-01',
        }),
      ).rejects.toThrow('reports.invalid_range');
      expect(ctx.reportsRepository.findProfitLossOrders).not.toHaveBeenCalled();
    });
  });
});
