import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { toUuidOrNull } from '../common/utils/uuid';
import type { BreakdownLine, BreakdownOrder } from './reports.breakdowns';
import type {
  ProfitLossExpenseRow,
  ProfitLossOrderRow,
  ProfitLossRefundRow,
  ProfitLossStockDebitRow,
} from './profit-loss';

/** One `{ id, name }` pair for an inventory item referenced by an expiring batch. */
export interface InventoryItemName {
  id: string;
  name: string;
}

/** One owner menu item, reduced to the fields the rating sections need. */
export interface OwnerMenuItem {
  id: string;
  name: string;
}

/**
 * An order row that also carries the customer identity the pure insight
 * aggregator keys on. Declared here so `BreakdownOrder` stays owned by the
 * dashboard helper and the extra select is visible at its only read site.
 */
export type BreakdownOrderWithCustomer = BreakdownOrder & {
  customerPhone: string | null;
  customerName: string | null;
};

/**
 * Prisma reads behind `GET /reports/overview`'s `breakdowns` and inventory
 * alert extras.
 *
 * Every read scopes by `userId` in the `where` — ownership is a query
 * predicate, never a read-then-compare — and every window is half-open
 * (`gte start, lt endExclusive`) so two adjacent windows can never count the
 * same row twice.
 */
@Injectable()
export class ReportsRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Orders created in the window, cancelled ones included.
   *
   * The status is deliberately NOT filtered: `totals.cancelled*` is built from
   * these same rows, and the pure helpers keep cancelled money out of every
   * other bucket.
   */
  async findOrdersInWindow(
    ownerId: string,
    start: Date,
    endExclusive: Date,
  ): Promise<BreakdownOrderWithCustomer[]> {
    return this.prisma.order.findMany({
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
        // The insight card keys customers by phone then name — the same rule
        // the assistant used before its reads moved into this module.
        customerPhone: true,
        customerName: true,
      },
    });
  }

  /**
   * Sold lines of the owner's non-cancelled orders in the window, with the
   * live category name flattened in — one query, no per-line follow-up.
   *
   * `menuItem` is nullable because deleting an item sets `menuItemId` to null
   * and leaves the sale's snapshot behind; such a line has no category.
   */
  async findItemLinesInWindow(
    ownerId: string,
    start: Date,
    endExclusive: Date,
  ): Promise<BreakdownLine[]> {
    const rows = await this.prisma.orderItem.findMany({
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

    return rows.map((row) => ({
      nameSnapshot: row.nameSnapshot,
      qty: row.qty,
      lineTotal: row.lineTotal,
      menuItemId: row.menuItemId,
      categoryName: row.menuItem?.category?.name ?? null,
    }));
  }

  /**
   * Every item under the owner's menus, with no page cap.
   *
   * `ratingsSummary` is documented as owner-wide, so it must not inherit the
   * legacy 25-menu scan used by the per-item `ratings` section. The ownership
   * filter is the relation chain (Item → Category → Menu → User); a foreign
   * item can never match.
   */
  async findOwnerItems(ownerId: string): Promise<OwnerMenuItem[]> {
    return this.prisma.item.findMany({
      where: { category: { menu: { userId: ownerId } } },
      select: { id: true, name: true },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
  }

  /**
   * The item names behind a set of expiring batches.
   *
   * `InventoryService.getExpiring` returns batch rows only, so the dashboard's
   * expiring list needs this single lookup to render a name. Ids are deduped
   * (several batches of one item cost one row) and malformed ids are dropped
   * before they can make PostgreSQL raise `22P02`.
   */
  async findInventoryItemNames(
    ownerId: string,
    itemIds: readonly string[],
  ): Promise<InventoryItemName[]> {
    const ids = [
      ...new Set(
        itemIds
          .map((id) => toUuidOrNull(id))
          .filter((id): id is string => id !== null),
      ),
    ];
    if (ids.length === 0) return [];

    return this.prisma.inventoryItem.findMany({
      // A soft-deleted item must not be named in the expiring list either.
      where: { id: { in: ids }, userId: ownerId, isDeleted: false },
      select: { id: true, name: true },
    });
  }

  /**
   * Orders created in the window, cancelled rows included.
   *
   * The status is deliberately not filtered here: `summarizeProfitLoss` owns
   * the revenue rule (a cancelled row contributes nothing), so the rule is
   * unit-tested once instead of being split between SQL and TypeScript.
   */
  async findProfitLossOrders(
    ownerId: string,
    start: Date,
    endExclusive: Date,
  ): Promise<ProfitLossOrderRow[]> {
    return this.prisma.order.findMany({
      where: { userId: ownerId, createdAt: { gte: start, lt: endExclusive } },
      select: { total: true, discount: true, status: true },
    });
  }

  /**
   * Refund ledger rows of the tenant in the window, each with its order's
   * status so the pure reducer can keep a cancelled order's refund out of the
   * statement (that order is already excluded from revenue in full).
   */
  async findProfitLossRefunds(
    ownerId: string,
    start: Date,
    endExclusive: Date,
  ): Promise<ProfitLossRefundRow[]> {
    const rows = await this.prisma.orderRefund.findMany({
      where: { userId: ownerId, createdAt: { gte: start, lt: endExclusive } },
      select: { amount: true, order: { select: { status: true } } },
    });
    return rows.map((row) => ({
      amount: row.amount,
      orderStatus: row.order.status,
    }));
  }

  /**
   * Stock debits of the owner's non-cancelled orders in the window.
   *
   * `OrderStockDebit` carries the FIFO-priced `qtyBase`/`unitCost` of every
   * consumed batch, so COGS is their product summed per row (Prisma cannot
   * multiply two columns in an aggregate). The order join supplies both the
   * tenant and the window; a cancelled order's debits are already deleted by
   * the cancellation path, and the status filter is the second line of
   * defence.
   */
  async findProfitLossStockDebits(
    ownerId: string,
    start: Date,
    endExclusive: Date,
  ): Promise<ProfitLossStockDebitRow[]> {
    return this.prisma.orderStockDebit.findMany({
      where: {
        order: {
          userId: ownerId,
          status: { not: 'cancelled' },
          createdAt: { gte: start, lt: endExclusive },
        },
      },
      select: { qtyBase: true, unitCost: true },
    });
  }

  /**
   * Expenses of the tenant whose business date falls in the window.
   *
   * `Expense.date` is the ledger's own column, bounded like the expense list
   * bounds it (`resolveDateBound` local days). The half-open window is
   * equivalent to `lte` the last millisecond at PostgreSQL's millisecond
   * precision.
   */
  async findProfitLossExpenses(
    ownerId: string,
    start: Date,
    endExclusive: Date,
  ): Promise<ProfitLossExpenseRow[]> {
    return this.prisma.expense.findMany({
      where: { userId: ownerId, date: { gte: start, lt: endExclusive } },
      select: { amount: true },
    });
  }
}
