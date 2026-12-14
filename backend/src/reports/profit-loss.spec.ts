import {
  ProfitLossExpenseRow,
  ProfitLossOrderRow,
  ProfitLossRefundRow,
  ProfitLossStockDebitRow,
  resolveProfitLossWindow,
  summarizeProfitLoss,
} from './profit-loss';

function order(
  overrides: Partial<ProfitLossOrderRow> = {},
): ProfitLossOrderRow {
  return { total: 100_000, discount: 0, status: 'completed', ...overrides };
}

function refund(
  overrides: Partial<ProfitLossRefundRow> = {},
): ProfitLossRefundRow {
  return { amount: 10_000, orderStatus: 'completed', ...overrides };
}

function debit(
  overrides: Partial<ProfitLossStockDebitRow> = {},
): ProfitLossStockDebitRow {
  return { qtyBase: 100, unitCost: 1, ...overrides };
}

function expense(
  overrides: Partial<ProfitLossExpenseRow> = {},
): ProfitLossExpenseRow {
  return { amount: 5_000, ...overrides };
}

describe('resolveProfitLossWindow', () => {
  it('resolves both ends to whole local days, inclusive of the last day', () => {
    const window = resolveProfitLossWindow('2026-01-10', '2026-01-12');

    expect(window.start).toEqual(new Date(2026, 0, 10));
    // Half-open upper bound: the read closes at midnight after the 12th.
    expect(window.endExclusive).toEqual(new Date(2026, 0, 13));
    expect(window.fromDay).toBe('2026-01-10');
    expect(window.toDay).toBe('2026-01-12');
    expect(window.days).toBe(3);
  });

  it('treats a noon instant as its whole local day', () => {
    const window = resolveProfitLossWindow(
      '2026-01-10T12:00:00',
      '2026-01-10T18:30:00',
    );

    expect(window.start).toEqual(new Date(2026, 0, 10));
    expect(window.endExclusive).toEqual(new Date(2026, 0, 11));
    expect(window.days).toBe(1);
  });

  it('counts a single-day range as one day, never zero', () => {
    expect(resolveProfitLossWindow('2026-02-01', '2026-02-01').days).toBe(1);
  });

  it('counts both ends across a month boundary', () => {
    // Jan 31, Feb 1: two calendar days.
    expect(resolveProfitLossWindow('2026-01-31', '2026-02-01').days).toBe(2);
  });
});

describe('summarizeProfitLoss', () => {
  it('sums non-cancelled order totals as revenue and keeps the discount inside', () => {
    const summary = summarizeProfitLoss({
      orders: [
        order({ total: 90_000, discount: 10_000 }),
        // A cancelled sale is not revenue and its discount never happened.
        order({ total: 500_000, discount: 50_000, status: 'cancelled' }),
      ],
      refunds: [],
      stockDebits: [],
      expenses: [],
    });

    expect(summary.revenue).toBe(90_000);
    // Informational only: `Order.total` is already `subtotal - discount`, so
    // subtracting `discounts` again would double-count it.
    expect(summary.discounts).toBe(10_000);
    expect(summary.grossProfit).toBe(90_000);
  });

  it('subtracts each refund once and ignores a refund of a cancelled order', () => {
    const summary = summarizeProfitLoss({
      orders: [order({ total: 100_000 })],
      refunds: [
        refund({ amount: 30_000 }),
        // The cancelled order is already excluded from revenue in full;
        // subtracting its refund too would charge the same money twice.
        refund({ amount: 70_000, orderStatus: 'cancelled' }),
      ],
      stockDebits: [],
      expenses: [],
    });

    expect(summary.refunds).toBe(30_000);
    expect(summary.grossProfit).toBe(70_000);
  });

  it('prices COGS from the per-batch stock debits', () => {
    const summary = summarizeProfitLoss({
      orders: [order({ total: 1_000 })],
      refunds: [],
      stockDebits: [
        debit({ qtyBase: 200, unitCost: 0.5 }),
        debit({ qtyBase: 100, unitCost: 2 }),
      ],
      expenses: [],
    });

    // 200 * 0.5 + 100 * 2
    expect(summary.cogs).toBe(300);
    expect(summary.grossProfit).toBe(700);
  });

  it('rounds binary noise off COGS and the profit figures', () => {
    const summary = summarizeProfitLoss({
      orders: [order({ total: 1 })],
      refunds: [],
      stockDebits: [debit({ qtyBase: 3, unitCost: 0.1 })],
      expenses: [],
    });

    // 3 * 0.1 is 0.30000000000000004 in binary.
    expect(summary.cogs).toBe(0.3);
    expect(summary.grossProfit).toBe(0.7);
  });

  it('computes gross profit before expenses and net profit after them', () => {
    const summary = summarizeProfitLoss({
      orders: [order({ total: 1_000 })],
      refunds: [refund({ amount: 100 })],
      stockDebits: [debit({ qtyBase: 150, unitCost: 2 })],
      expenses: [expense({ amount: 50 })],
    });

    expect(summary).toMatchObject({
      revenue: 1_000,
      refunds: 100,
      cogs: 300,
      grossProfit: 600,
      expenses: 50,
      netProfit: 550,
    });
  });

  it('reports a negative net profit when expenses exceed the gross margin', () => {
    const summary = summarizeProfitLoss({
      orders: [order({ total: 100 })],
      refunds: [],
      stockDebits: [],
      expenses: [expense({ amount: 250 })],
    });

    expect(summary.grossProfit).toBe(100);
    expect(summary.netProfit).toBe(-150);
  });

  it('reports cash flow as revenue minus refunds and expenses, without COGS', () => {
    const summary = summarizeProfitLoss({
      orders: [order({ total: 1_000 })],
      refunds: [refund({ amount: 100 })],
      stockDebits: [debit({ qtyBase: 150, unitCost: 2 })],
      expenses: [expense({ amount: 50 })],
    });

    // COGS is a non-cash accrual: the stock was paid for when it was bought.
    expect(summary.cashFlow).toEqual({ inflow: 1_000, outflow: 150, net: 850 });
    expect(summary.cashFlow.net).toBe(summary.netProfit + summary.cogs);
  });

  it('returns an all-zero statement for an empty window', () => {
    const summary = summarizeProfitLoss({
      orders: [],
      refunds: [],
      stockDebits: [],
      expenses: [],
    });

    expect(summary).toEqual({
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
});
