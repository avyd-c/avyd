import {
  BreakdownLine,
  BreakdownOrder,
  buildDaily,
  buildHourly,
  buildItemBreakdowns,
  localDayKey,
  resolveReportWindow,
  startOfLocalDay,
  summarizeOrders,
} from './reports.breakdowns';

/** A LOCAL wall-clock instant, so every bucket assertion is timezone-proof. */
function at(day: number, month: number, hour = 12, minute = 0): Date {
  return new Date(2026, month - 1, day, hour, minute, 0, 0);
}

/** The same instant as a local ISO date-time string (no offset = local). */
function isoLocal(day: number, month: number, hour = 12): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `2026-${pad(month)}-${pad(day)}T${pad(hour)}:00:00`;
}

function order(overrides: Partial<BreakdownOrder> = {}): BreakdownOrder {
  return {
    createdAt: at(10, 1, 13, 30),
    total: 100,
    discount: 0,
    paymentMethod: 'cash',
    type: 'dine_in',
    status: 'completed',
    ...overrides,
  };
}

function line(overrides: Partial<BreakdownLine> = {}): BreakdownLine {
  return {
    nameSnapshot: 'Burger',
    qty: 1,
    lineTotal: 100,
    menuItemId: 'item-1',
    categoryName: 'Food',
    ...overrides,
  };
}

describe('reports.breakdowns', () => {
  describe('startOfLocalDay', () => {
    it('snaps to local midnight without losing the calendar day', () => {
      const day = startOfLocalDay(at(10, 1, 23, 45));

      expect([
        day.getFullYear(),
        day.getMonth(),
        day.getDate(),
        day.getHours(),
        day.getMinutes(),
        day.getSeconds(),
        day.getMilliseconds(),
      ]).toEqual([2026, 0, 10, 0, 0, 0, 0]);
    });
  });

  describe('localDayKey', () => {
    it('formats from local getters so a late evening never falls on tomorrow', () => {
      expect(localDayKey(at(5, 1, 23, 59))).toBe('2026-01-05');
      expect(localDayKey(at(31, 12, 0, 1))).toBe('2026-12-31');
    });
  });

  describe('resolveReportWindow', () => {
    const now = at(15, 1);

    it('defaults to the seven local days ending today', () => {
      const window = resolveReportWindow(undefined, undefined, now);

      expect(window.range).toEqual({
        from: null,
        to: null,
        trendDays: 7,
        truncated: false,
      });
      // Seven buckets ending today: the 9th .. the 15th, deadline exclusive.
      expect(window.windowStart.getTime()).toBe(at(9, 1, 0).getTime());
      expect(window.windowEnd.getTime()).toBe(at(15, 1, 0).getTime());
      expect(window.endExclusive.getTime()).toBe(at(16, 1, 0).getTime());
    });

    it('counts both ends of the requested range', () => {
      const from = isoLocal(10, 1);
      const to = isoLocal(15, 1);

      const window = resolveReportWindow(from, to, now);

      expect(window.range).toEqual({
        from,
        to,
        trendDays: 6,
        truncated: false,
      });
      expect(window.windowStart.getTime()).toBe(at(10, 1, 0).getTime());
      expect(window.endExclusive.getTime()).toBe(at(16, 1, 0).getTime());
    });

    it('treats an equal from and to as a single day, never zero', () => {
      const day = isoLocal(15, 1);

      const window = resolveReportWindow(day, day, now);

      expect(window.range.trendDays).toBe(1);
      expect(window.range.truncated).toBe(false);
      expect(window.windowStart.getTime()).toBe(at(15, 1, 0).getTime());
      expect(window.endExclusive.getTime()).toBe(at(16, 1, 0).getTime());
    });

    it('clamps to the last thirty days and reports the truncation', () => {
      const from = isoLocal(1, 1);
      const to = isoLocal(15, 3);

      const window = resolveReportWindow(from, to, now);

      // Jan 1 .. Mar 15 is 74 inclusive days; the last 30 are Feb 14 .. Mar 15.
      expect(window.range).toEqual({
        from,
        to,
        trendDays: 30,
        truncated: true,
      });
      expect(window.windowStart.getTime()).toBe(at(14, 2, 0).getTime());
      expect(window.endExclusive.getTime()).toBe(at(16, 3, 0).getTime());
    });

    it('anchors a to-only range to the seven days ending there', () => {
      const to = isoLocal(15, 1);

      const window = resolveReportWindow(undefined, to, now);

      expect(window.range).toEqual({
        from: null,
        to,
        trendDays: 7,
        truncated: false,
      });
      expect(window.windowStart.getTime()).toBe(at(9, 1, 0).getTime());
    });

    it('ends an open-ended range on today', () => {
      const from = isoLocal(13, 1);

      const window = resolveReportWindow(from, undefined, now);

      expect(window.range).toEqual({
        from,
        to: null,
        trendDays: 3,
        truncated: false,
      });
      expect(window.endExclusive.getTime()).toBe(at(16, 1, 0).getTime());
    });
  });

  describe('buildDaily', () => {
    it('returns exactly the requested number of ascending zero-filled buckets', () => {
      const points = buildDaily([], 3, at(10, 1, 0));

      expect(points).toEqual([
        { date: '2026-01-10', orders: 0, revenue: 0 },
        { date: '2026-01-11', orders: 0, revenue: 0 },
        { date: '2026-01-12', orders: 0, revenue: 0 },
      ]);
    });

    it('sums the non-cancelled orders into their own local day', () => {
      const points = buildDaily(
        [
          order({ createdAt: at(10, 1, 13, 30), total: 100 }),
          // 23:59 still belongs to the 10th for the owner who took it.
          order({ createdAt: at(10, 1, 23, 59), total: 250 }),
          order({ createdAt: at(11, 1, 0, 1), total: 75 }),
        ],
        2,
        at(10, 1, 0),
      );

      expect(points).toEqual([
        { date: '2026-01-10', orders: 2, revenue: 350 },
        { date: '2026-01-11', orders: 1, revenue: 75 },
      ]);
    });

    it('keeps a cancelled order out of the daily series', () => {
      const points = buildDaily(
        [order({ total: 999, status: 'cancelled' })],
        1,
        at(10, 1, 0),
      );

      expect(points).toEqual([{ date: '2026-01-10', orders: 0, revenue: 0 }]);
    });

    it('ignores a row that falls outside the window', () => {
      const points = buildDaily(
        [order({ createdAt: at(20, 1, 12) })],
        2,
        at(10, 1, 0),
      );

      expect(points).toEqual([
        { date: '2026-01-10', orders: 0, revenue: 0 },
        { date: '2026-01-11', orders: 0, revenue: 0 },
      ]);
    });
  });

  describe('buildHourly', () => {
    it('returns all 24 hours in ascending order', () => {
      const points = buildHourly([]);

      expect(points).toHaveLength(24);
      expect(points.map((point) => point.hour)).toEqual(
        Array.from({ length: 24 }, (_, hour) => hour),
      );
      expect(points.every((point) => point.orders === 0)).toBe(true);
      expect(points.every((point) => point.revenue === 0)).toBe(true);
    });

    it('merges every day of the window into the same local hour', () => {
      const points = buildHourly([
        order({ createdAt: at(10, 1, 13, 30), total: 100 }),
        order({ createdAt: at(11, 1, 13, 5), total: 250 }),
        order({ createdAt: at(11, 1, 14, 5), total: 75 }),
      ]);

      expect(points[13]).toEqual({ hour: 13, orders: 2, revenue: 350 });
      expect(points[14]).toEqual({ hour: 14, orders: 1, revenue: 75 });
    });

    it('keeps a cancelled row out of every hour', () => {
      const points = buildHourly([
        order({
          createdAt: at(10, 1, 13, 30),
          total: 999,
          status: 'cancelled',
        }),
      ]);

      expect(points[13]).toEqual({ hour: 13, orders: 0, revenue: 0 });
    });
  });

  describe('summarizeOrders', () => {
    it('returns exactly four payment buckets in cash/card/credit/unknown order', () => {
      const { payments } = summarizeOrders([
        order({ paymentMethod: 'credit', total: 30 }),
        // No payment method recorded reads as `unknown`, never as a fifth key.
        order({ paymentMethod: null, total: 40 }),
        order({ paymentMethod: 'cash', total: 10 }),
        order({ paymentMethod: 'card', total: 20 }),
      ]);

      expect(payments).toEqual([
        { method: 'cash', count: 1, revenue: 10 },
        { method: 'card', count: 1, revenue: 20 },
        { method: 'credit', count: 1, revenue: 30 },
        { method: 'unknown', count: 1, revenue: 40 },
      ]);
    });

    it('returns exactly three order-type buckets in dine_in/takeaway/delivery order', () => {
      const { orderTypes } = summarizeOrders([
        order({ type: 'delivery' }),
        order({ type: 'dine_in' }),
        order({ type: 'dine_in' }),
      ]);

      expect(orderTypes).toEqual([
        { type: 'dine_in', count: 2 },
        { type: 'takeaway', count: 0 },
        { type: 'delivery', count: 1 },
      ]);
    });

    it('discounts paid orders only and keeps cancelled money in totals', () => {
      const { totals } = summarizeOrders([
        order({ discount: 10, total: 100 }),
        order({ discount: 5, total: 250 }),
        order({ status: 'cancelled', discount: 0, total: 999 }),
        order({ status: 'cancelled', discount: 7, total: 500 }),
      ]);

      expect(totals).toEqual({
        discount: 15,
        cancelledOrders: 2,
        cancelledRevenue: 1499,
      });
    });

    it('keeps a cancelled row out of payments and order types', () => {
      const { payments, orderTypes } = summarizeOrders([
        order({
          status: 'cancelled',
          paymentMethod: 'cash',
          type: 'delivery',
          total: 999,
        }),
      ]);

      expect(payments).toEqual([
        { method: 'cash', count: 0, revenue: 0 },
        { method: 'card', count: 0, revenue: 0 },
        { method: 'credit', count: 0, revenue: 0 },
        { method: 'unknown', count: 0, revenue: 0 },
      ]);
      expect(orderTypes).toEqual([
        { type: 'dine_in', count: 0 },
        { type: 'takeaway', count: 0 },
        { type: 'delivery', count: 0 },
      ]);
    });

    it('zero-fills every aggregate for an empty window', () => {
      const { payments, orderTypes, totals } = summarizeOrders([]);

      expect(payments).toHaveLength(4);
      expect(orderTypes).toHaveLength(3);
      expect(totals).toEqual({
        discount: 0,
        cancelledOrders: 0,
        cancelledRevenue: 0,
      });
    });
  });

  describe('buildItemBreakdowns', () => {
    it('groups categories by live name and ranks them by revenue', () => {
      const { categories } = buildItemBreakdowns([
        line({ categoryName: 'Food', qty: 2, lineTotal: 200 }),
        line({
          nameSnapshot: 'Pizza',
          categoryName: 'Food',
          qty: 1,
          lineTotal: 150,
        }),
        line({
          nameSnapshot: 'Soda',
          categoryName: 'Drinks',
          qty: 3,
          lineTotal: 60,
        }),
      ]);

      expect(categories).toEqual([
        { name: 'Food', qty: 3, revenue: 350 },
        { name: 'Drinks', qty: 3, revenue: 60 },
      ]);
    });

    it('caps categories at eight and keeps the highest revenue first', () => {
      const lines = Array.from({ length: 10 }, (_, index) =>
        line({ categoryName: `Category ${index}`, lineTotal: 100 + index }),
      );

      const { categories } = buildItemBreakdowns(lines);

      expect(categories).toHaveLength(8);
      expect(categories.map((category) => category.name)).toEqual([
        'Category 9',
        'Category 8',
        'Category 7',
        'Category 6',
        'Category 5',
        'Category 4',
        'Category 3',
        'Category 2',
      ]);
    });

    it('breaks a category revenue tie by name', () => {
      const { categories } = buildItemBreakdowns([
        line({ categoryName: 'B', lineTotal: 100 }),
        line({ categoryName: 'A', lineTotal: 100 }),
      ]);

      expect(categories.map((category) => category.name)).toEqual(['A', 'B']);
    });

    it('drops a line without a live menu item from categories but keeps its item group', () => {
      const { categories, topItems } = buildItemBreakdowns([
        line({
          nameSnapshot: 'Water',
          menuItemId: null,
          categoryName: null,
          qty: 5,
          lineTotal: 50,
        }),
      ]);

      expect(categories).toEqual([]);
      expect(topItems).toEqual([{ name: 'Water', qty: 5, revenue: 50 }]);
    });

    it('merges repeated snapshots into one item group', () => {
      const { topItems } = buildItemBreakdowns([
        line({ nameSnapshot: 'Burger', qty: 2, lineTotal: 200 }),
        line({ nameSnapshot: 'Burger', qty: 1, lineTotal: 100 }),
      ]);

      expect(topItems).toEqual([{ name: 'Burger', qty: 3, revenue: 300 }]);
    });

    it('ranks top items by qty, then revenue, then name and caps at five', () => {
      const { topItems } = buildItemBreakdowns([
        line({ nameSnapshot: 'A', qty: 1, lineTotal: 100 }),
        line({ nameSnapshot: 'B', qty: 2, lineTotal: 50 }),
        line({ nameSnapshot: 'C', qty: 2, lineTotal: 80 }),
        line({ nameSnapshot: 'D', qty: 3, lineTotal: 10 }),
        line({ nameSnapshot: 'E', qty: 1, lineTotal: 10 }),
        // A zero-qty group is not a sold group and must not reach either list.
        line({ nameSnapshot: 'F', qty: 0, lineTotal: 0 }),
      ]);

      expect(topItems).toEqual([
        { name: 'D', qty: 3, revenue: 10 },
        { name: 'C', qty: 2, revenue: 80 },
        { name: 'B', qty: 2, revenue: 50 },
        { name: 'A', qty: 1, revenue: 100 },
        { name: 'E', qty: 1, revenue: 10 },
      ]);
    });

    it('ranks bottom items by qty, then revenue, then name', () => {
      const { bottomItems } = buildItemBreakdowns([
        line({ nameSnapshot: 'A', qty: 3, lineTotal: 300 }),
        line({ nameSnapshot: 'B', qty: 1, lineTotal: 100 }),
        line({ nameSnapshot: 'C', qty: 1, lineTotal: 40 }),
        line({ nameSnapshot: 'D', qty: 2, lineTotal: 10 }),
      ]);

      expect(bottomItems).toEqual([
        { name: 'C', qty: 1, revenue: 40 },
        { name: 'B', qty: 1, revenue: 100 },
        { name: 'D', qty: 2, revenue: 10 },
        { name: 'A', qty: 3, revenue: 300 },
      ]);
    });

    it('returns empty arrays for an empty window', () => {
      expect(buildItemBreakdowns([])).toEqual({
        categories: [],
        topItems: [],
        bottomItems: [],
      });
    });
  });
});
