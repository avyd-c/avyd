/**
 * Pure arithmetic behind `GET /reports/profit-loss` (#272).
 *
 * Nothing here touches Nest or Prisma: the repository supplies plain rows for
 * one tenant window and this module reduces them to a profit-and-loss
 * statement plus its operating cash flow. Every window boundary is a LOCAL
 * midnight, the same calendar day the expense ledger (`resolveDateBound`) and
 * the overview's breakdowns use: a UTC boundary would file every
 * after-midnight order under the previous day.
 */
import { resolveDateBound } from '../common/utils/date-range';
import {
  addLocalDays,
  inclusiveLocalDays,
  localDayKey,
  startOfLocalDay,
} from './reports.breakdowns';

/**
 * Longest statement the endpoint builds: one leap year, both ends counted.
 *
 * A P&L is read whole into memory, so an unbounded range would be an
 * unbounded scan; a year covers every fiscal comparison the dashboard needs.
 */
export const PROFIT_LOSS_MAX_RANGE_DAYS = 366;

/** One order row read for the window, cancelled rows included. */
export interface ProfitLossOrderRow {
  total: number;
  discount: number;
  status: string;
}

/** One refund ledger row plus the status of the order it returns money for. */
export interface ProfitLossRefundRow {
  amount: number;
  orderStatus: string;
}

/** One stock debit of a non-cancelled order: its cost is `qtyBase * unitCost`. */
export interface ProfitLossStockDebitRow {
  qtyBase: number;
  unitCost: number;
}

/** One expense ledger row in the window. */
export interface ProfitLossExpenseRow {
  amount: number;
}

/** The resolved half-open read window and its inclusive day count. */
export interface ProfitLossWindow {
  /** Local midnight of the first day (inclusive). */
  start: Date;
  /** Local midnight after the last day (exclusive) — the query's `lt`. */
  endExclusive: Date;
  /** Local `YYYY-MM-DD` of the first day. */
  fromDay: string;
  /** Local `YYYY-MM-DD` of the last day, inclusive. */
  toDay: string;
  /** Calendar days, both ends counted. */
  days: number;
}

/**
 * Operating cash movement in the window.
 *
 * The app records no per-payment timestamps (a credit sale is a receivable,
 * not a dated receipt), so `inflow` is the window's sale total and the block
 * differs from `netProfit` only by COGS: stock is paid for when it is bought,
 * not when it is sold, so consuming it is a non-cash accrual. `outflow` is the
 * money the ledgers actually record leaving: refunds and expenses.
 */
export interface ProfitLossCashFlow {
  inflow: number;
  outflow: number;
  net: number;
}

export interface ProfitLossFigures {
  /**
   * Σ `Order.total` of non-cancelled orders. `Order.total` is already
   * `subtotal - discount` (order.service.ts: `const total = subtotal -
   * discount`), so the discount is inside this number and must never be
   * subtracted again.
   */
  revenue: number;
  /** Σ `Order.discount` — informational only; `revenue` already has it net. */
  discounts: number;
  /** Σ `OrderRefund.amount`, excluding refunds of cancelled orders. */
  refunds: number;
  /** Σ `qtyBase * unitCost` over the window's stock debits. */
  cogs: number;
  /** `revenue - refunds - cogs`. */
  grossProfit: number;
  /** Σ `Expense.amount`. */
  expenses: number;
  /** `grossProfit - expenses`. */
  netProfit: number;
}

export interface ProfitLossSummary extends ProfitLossFigures {
  cashFlow: ProfitLossCashFlow;
}

export interface ProfitLossReport extends ProfitLossSummary {
  /**
   * The EFFECTIVE window: both ends are local `YYYY-MM-DD` day keys, so a
   * bare date and a noon instant of the same day echo identically. `days`
   * counts both ends (a single day is 1).
   */
  range: { from: string; to: string; days: number };
}

/**
 * Money is Toman (`Int`), but base-unit costs are floats: a 2-decimal round
 * is the same one `ReportsService.getConsumedValue` applies, and it keeps
 * binary noise (0.1 + 0.2) off the wire.
 */
export function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * The effective window of a `from`/`to` pair.
 *
 * Bare `YYYY-MM-DD` values expand to the LOCAL day with the same
 * `resolveDateBound` helper the expense ledger uses; a full instant is the
 * day it falls on locally. Callers validate first (parsable, `from <= to`,
 * within the max span): this function is pure arithmetic and assumes both are
 * real dates.
 */
export function resolveProfitLossWindow(
  from: string,
  to: string,
): ProfitLossWindow {
  const startDay = startOfLocalDay(resolveDateBound(from, 'from'));
  const endDay = startOfLocalDay(resolveDateBound(to, 'to'));
  return {
    start: startDay,
    endExclusive: addLocalDays(endDay, 1),
    fromDay: localDayKey(startDay),
    toDay: localDayKey(endDay),
    days: inclusiveLocalDays(startDay, endDay),
  };
}

/**
 * Reduce one window's rows to the statement.
 *
 * The rules, in one place:
 * - a cancelled order is not revenue, and its `discount` is not counted
 *   either (the discount belongs to a sale that never happened);
 * - a refund is money returned ONCE. A cancelled order is already excluded
 *   from revenue in full, so subtracting its refund too would charge the same
 *   money twice;
 * - COGS comes from the recorded stock debits (`qtyBase * unitCost`), which
 *   the inventory FIFO already prices per consumed batch. A refund that
 *   reverses stock deletes those debits, so returned goods leave COGS;
 * - expenses reduce `netProfit` only: they are not part of gross margin.
 */
export function summarizeProfitLoss(input: {
  orders: readonly ProfitLossOrderRow[];
  refunds: readonly ProfitLossRefundRow[];
  stockDebits: readonly ProfitLossStockDebitRow[];
  expenses: readonly ProfitLossExpenseRow[];
}): ProfitLossSummary {
  let revenue = 0;
  let discounts = 0;
  for (const order of input.orders) {
    if (order.status === 'cancelled') continue;
    revenue += order.total;
    discounts += order.discount;
  }

  let refunds = 0;
  for (const refund of input.refunds) {
    if (refund.orderStatus === 'cancelled') continue;
    refunds += refund.amount;
  }

  let cogs = 0;
  for (const debit of input.stockDebits) {
    cogs += debit.qtyBase * debit.unitCost;
  }
  cogs = roundMoney(cogs);

  let expenses = 0;
  for (const expense of input.expenses) {
    expenses += expense.amount;
  }

  const grossProfit = roundMoney(revenue - refunds - cogs);
  const netProfit = roundMoney(grossProfit - expenses);

  return {
    revenue,
    discounts,
    refunds,
    cogs,
    grossProfit,
    expenses,
    netProfit,
    cashFlow: {
      inflow: revenue,
      outflow: roundMoney(refunds + expenses),
      net: roundMoney(revenue - refunds - expenses),
    },
  };
}
