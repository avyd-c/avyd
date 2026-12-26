import { BadRequestException, Injectable } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { OrderService } from '../order/services/order.service';
import { InventoryService } from '../inventory/services/inventory.service';
import { ShiftService } from '../employee/services/shift.service';
import { MenuRepository } from '../menu/services/menu.repository';
import { PlanLimitsService } from '../subscription/services/plan-limits.service';
import {
  RatingsAggregateResponse,
  RatingsService,
} from '../ratings/services/ratings.service';
import {
  DEFAULT_REPORT_SECTIONS,
  GetReportsOverviewDto,
  ReportSection,
} from './dto/get-reports-overview.dto';
import { OwnerMenuItem, ReportsRepository } from './reports.repository';
import {
  addLocalDays,
  buildDaily,
  buildHourly,
  buildItemBreakdowns,
  endOfLocalDay,
  localDayKey,
  ReportsBreakdownsSection,
  ReportsRangeBlock,
  resolveReportWindow,
  ResolvedReportWindow,
  startOfLocalDay,
  summarizeOrders,
} from './reports.breakdowns';
import {
  aggregateCustomerInsight,
  CustomerInsightTopRow,
} from './customer-insight';
import {
  analyzeMenuEngineering,
  MenuEngineeringReport,
} from './menu-engineering';
import {
  PROFIT_LOSS_MAX_RANGE_DAYS,
  ProfitLossReport,
  ProfitLossWindow,
  resolveProfitLossWindow,
  summarizeProfitLoss,
} from './profit-loss';
import { buildProfitLossCsv } from './profit-loss-csv';

/** Menus walked by the legacy per-item `ratings` section. */
/** Horizon of the `expiring` alert: batches expiring within 30 days. */
const INVENTORY_EXPIRY_DAYS = 30;
/** Rows shown per inventory alert; the counts always cover the full list. */
const INVENTORY_ALERT_PREVIEW = 5;
/** Recent reviews echoed in `ratingsSummary`. */
const RATINGS_RECENT_LIMIT = 5;
/** Star buckets in `ratingsSummary`, ascending and zero-filled. */
const RATING_STARS = [1, 2, 3, 4, 5] as const;

/** `sales` section: the all-time summary plus the windowed trend. */
export interface ReportsSalesSection {
  summary: Awaited<ReturnType<OrderService['getSummary']>>;
  trend: Awaited<ReturnType<OrderService['getTrend']>>;
}

/** One low-stock row, reduced to the fields the dashboard renders. */
export interface ReportsInventoryLowStock {
  id: string;
  name: string;
  currentStock: number;
  minStock: number;
  baseUnit: string;
}

/**
 * One expiring BATCH row. `id` is the batch UUID (unique even when one item has
 * several batches), `name` is the item it belongs to, and `expiryDate` /
 * `remainingQty` are the batch's.
 */
export interface ReportsInventoryExpiring {
  id: string;
  name: string;
  expiryDate: Date | null;
  remainingQty: number;
}

/** Current-state inventory value plus the two alert lists. */
export interface ReportsInventorySection {
  totalValue: number;
  /** Pantry items valued by `getValuation` — the total, not the alert list. */
  itemCount: number;
  consumedValue: number;
  lowStockCount: number;
  expiringCount: number;
  lowStock: ReportsInventoryLowStock[];
  expiring: ReportsInventoryExpiring[];
}

export interface ReportsRatingsDistribution {
  stars: (typeof RATING_STARS)[number];
  count: number;
}

export interface ReportsRatingsRecent {
  itemName: string;
  stars: number;
  /** `''` when the customer left no text — never null. */
  comment: string;
  /** ISO 8601. */
  createdAt: string;
}

/** The customer card's numbers, in the same shape the dashboard reports use. */
export interface ReportsCustomerInsight {
  /** Resolved window length after the reports clamp (at most 30). */
  days: number;
  /** Local `YYYY-MM-DD` of the first day in the window. */
  from: string;
  /** Local `YYYY-MM-DD` of the last day in the window, inclusive. */
  to: string;
  activeCustomers: number;
  returningCustomers: number;
  revenue: number;
  previousActiveCustomers: number;
  previousRevenue: number;
  topCustomers: CustomerInsightTopRow[];
}

/** Owner-wide rating figure; `average` is null when nothing is visible. */
export interface ReportsRatingsSummarySection {
  average: number | null;
  count: number;
  distribution: ReportsRatingsDistribution[];
  recent: ReportsRatingsRecent[];
}

/**
 * The overview envelope. A non-selected section is ABSENT, never `null` and
 * never `{}` — `range` is the only unconditional key.
 */
export interface ReportsOverviewResponse {
  range: ReportsRangeBlock;
  sales?: ReportsSalesSection;
  inventory?: ReportsInventorySection;
  shifts?: Awaited<ReturnType<ShiftService['report']>>;
  ratings?: RatingsAggregateResponse[];
  breakdowns?: ReportsBreakdownsSection;
  ratingsSummary?: ReportsRatingsSummarySection;
}

/**
 * Read-only aggregator over the owner's existing sections.
 *
 * No table of its own: `sales`, `inventory` and `shifts` are verbatim
 * downstream reads, `breakdowns` is one repository read per query plus pure
 * arithmetic, the legacy `ratings` section walks the bounded menu scan, and
 * `ratingsSummary` reads every owner item in one query. The `include` list
 * decides which of them run; a section that was not selected is never read and
 * never appears in the result.
 */
@Injectable()
export class ReportsService {
  constructor(
    private readonly orderService: OrderService,
    private readonly inventoryService: InventoryService,
    private readonly shiftService: ShiftService,
    private readonly prisma: PrismaService,
    private readonly ratingsService: RatingsService,
    private readonly menuRepository: MenuRepository,
    private readonly reportsRepository: ReportsRepository,
    private readonly planLimits: PlanLimitsService,
  ) {}

  async getOverview(
    ownerId: string,
    query: GetReportsOverviewDto,
    employeeId?: string | null,
  ): Promise<ReportsOverviewResponse> {
    const { from, to } = query;
    this.assertValidRange(from, to);

    // The range runs first and every read derives its window from it, so an
    // empty or truncated selection can never disagree with `range`.
    const window = resolveReportWindow(from, to);
    const sections = new Set<ReportSection>(
      query.include ?? DEFAULT_REPORT_SECTIONS,
    );
    const needRatings = sections.has('ratings');
    const needRatingsSummary = sections.has('ratingsSummary');
    // Both rating sections read visible rows in one batch. The legacy
    // `ratings` section keeps its bounded menu scan for owner scoping; the
    // owner-wide summary uses the repository's item set instead.
    const legacyRatingItems = needRatings ? this.getOwnerItems(ownerId) : null;
    const summaryItems = needRatingsSummary
      ? this.reportsRepository.findOwnerItems(ownerId)
      : null;
    // Raw-bound readers (`consumedValue`, shifts) take whole local days even
    // when the query carries a noon instant. `ShiftService.report` narrows to
    // `employeeId` when supplied — the controller supplies it for employee
    // tokens so colleagues' cash/discrepancy never leak.
    const ledgerFrom = from ? startOfLocalDay(new Date(from)) : undefined;
    const ledgerTo = to ? endOfLocalDay(new Date(to)) : undefined;

    const [sales, inventory, shifts, ratings, ratingsSummary, breakdowns] =
      await Promise.all([
        sections.has('sales')
          ? this.buildSales(ownerId, window.range.trendDays)
          : null,
        sections.has('inventory')
          ? this.buildInventory(ownerId, ledgerFrom, ledgerTo)
          : null,
        sections.has('shifts')
          ? this.shiftService.report(
              ownerId,
              this.shiftRange(ledgerFrom, ledgerTo),
              employeeId,
            )
          : null,
        needRatings
          ? legacyRatingItems!.then((items) => this.getRatings(items))
          : null,
        needRatingsSummary
          ? summaryItems!.then((items) => this.getRatingsSummary(items))
          : null,
        sections.has('breakdowns')
          ? this.buildBreakdowns(ownerId, window)
          : null,
      ]);

    const payload: ReportsOverviewResponse = { range: window.range };
    if (sales) payload.sales = sales;
    if (inventory) payload.inventory = inventory;
    if (shifts) payload.shifts = shifts;
    if (ratings) payload.ratings = ratings;
    if (breakdowns) payload.breakdowns = breakdowns;
    if (ratingsSummary) payload.ratingsSummary = ratingsSummary;
    return payload;
  }

  /**
   * The customer card, from the same owner-scoped order window the dashboard
   * reads. Two adjacent local-day windows are read in one call and reduced by a
   * pure helper, so the assistant cannot compute a different customer count
   * than the reports module.
   */
  async getCustomerInsight(
    ownerId: string,
    query: { from?: string; to?: string },
  ): Promise<ReportsCustomerInsight> {
    this.assertValidRange(query.from, query.to);
    const window = resolveReportWindow(query.from, query.to);
    const previousStart = addLocalDays(
      window.windowStart,
      -window.range.trendDays,
    );

    const [recent, previous] = await Promise.all([
      this.reportsRepository.findOrdersInWindow(
        ownerId,
        window.windowStart,
        window.endExclusive,
      ),
      this.reportsRepository.findOrdersInWindow(
        ownerId,
        previousStart,
        window.windowStart,
      ),
    ]);

    return {
      days: window.range.trendDays,
      from: localDayKey(window.windowStart),
      to: localDayKey(window.windowEnd),
      ...aggregateCustomerInsight(recent, previous),
    };
  }

  /**
   * Menu-engineering matrix for one window (#283, slice A of #213).
   *
   * Every figure is per menu item: the current price against the recorded
   * recipe cost (a missing recipe is `costKnown: false`, never a guessed
   * cost), the window's units sold and revenue, and the classic four-way
   * class against the median popularity and the median known-cost margin. The
   * window is the same clamped local-day window as the overview, and the row
   * list is capped - `truncated`/`totalRows` say so explicitly instead of
   * silently dropping rows.
   *
   * The read is owner-scoped end to end (the repository filters by tenant),
   * and the result is aggregate item data only - no order, customer or
   * employee field ever leaves this method.
   */
  async getMenuEngineering(
    ownerId: string,
    query: { from?: string; to?: string },
  ): Promise<MenuEngineeringReport> {
    this.assertValidRange(query.from, query.to);
    const window = resolveReportWindow(query.from, query.to);
    // The matrix is built from sales: a plan without the orders feature has
    // nothing to classify, and this direct window read must enforce the same
    // gate as `breakdowns`.
    await this.planLimits.assertFeatureAllowed(ownerId, 'orders');

    const [items, sold, costs] = await Promise.all([
      this.reportsRepository.findOwnerItemsWithPrice(ownerId),
      this.reportsRepository.findSoldItemTotals(
        ownerId,
        window.windowStart,
        window.endExclusive,
      ),
      this.reportsRepository.findActiveRecipeCosts(ownerId),
    ]);

    const analysis = analyzeMenuEngineering(
      items.map((item) => ({
        id: item.id,
        name: item.name,
        price: item.price,
        unitCost: costs.get(item.id) ?? null,
      })),
      sold,
    );

    return {
      range: {
        from: localDayKey(window.windowStart),
        to: localDayKey(window.windowEnd),
        days: window.range.trendDays,
      },
      ...analysis,
    };
  }

  /**
   * The profit-and-loss statement for one window (#272).
   *
   * Reads the four owner-scoped ledgers in parallel and reduces them in one
   * pure pass. A tenant with no rows gets zeroed figures, never a 404: an
   * empty period is a real statement. Ownership is a query predicate in the
   * repository, so another business's rows can never reach this arithmetic.
   */
  async getProfitLoss(
    ownerId: string,
    query: { from?: string; to?: string },
  ): Promise<ProfitLossReport> {
    const window = this.parseProfitLossRange(query.from, query.to);
    // The same feature gate as `breakdowns`: the statement reads orders
    // directly, so it must not be a side door around a plan without them.
    await this.planLimits.assertFeatureAllowed(ownerId, 'orders');

    const [orders, refunds, stockDebits, expenses] = await Promise.all([
      this.reportsRepository.findProfitLossOrders(
        ownerId,
        window.start,
        window.endExclusive,
      ),
      this.reportsRepository.findProfitLossRefunds(
        ownerId,
        window.start,
        window.endExclusive,
      ),
      this.reportsRepository.findProfitLossStockDebits(
        ownerId,
        window.start,
        window.endExclusive,
      ),
      this.reportsRepository.findProfitLossExpenses(
        ownerId,
        window.start,
        window.endExclusive,
      ),
    ]);

    return {
      range: { from: window.fromDay, to: window.toDay, days: window.days },
      ...summarizeProfitLoss({ orders, refunds, stockDebits, expenses }),
    };
  }

  /**
   * The same statement as a CSV download (#272).
   *
   * The filename is day-keyed from the EFFECTIVE window, never the raw query
   * strings: a noon instant carries `:` characters a header value cannot.
   */
  async exportProfitLossCsv(
    ownerId: string,
    query: { from?: string; to?: string },
  ): Promise<{ csv: string; filename: string }> {
    const report = await this.getProfitLoss(ownerId, query);
    return {
      csv: buildProfitLossCsv(report),
      filename: `profit-loss-${report.range.from}_${report.range.to}.csv`,
    };
  }

  /**
   * Range validation shared by every report reader.
   *
   * The assistant calls these methods directly, so the DTO's `@IsDateString`
   * never runs: unparsable strings must fail here with the same key as an
   * inverted range. Both ends are compared as LOCAL calendar days — a noon
   * `from` on the same day as `to` is not an inverted range.
   */
  private assertValidRange(from?: string, to?: string): void {
    if (
      (from !== undefined && Number.isNaN(new Date(from).getTime())) ||
      (to !== undefined && Number.isNaN(new Date(to).getTime()))
    ) {
      throw new BadRequestException('reports.invalid_range');
    }
    if (from) {
      const fromDay = startOfLocalDay(new Date(from));
      const toDay = startOfLocalDay(to ? new Date(to) : new Date());
      if (fromDay.getTime() > toDay.getTime()) {
        throw new BadRequestException('reports.invalid_range');
      }
    }
  }

  /**
   * Validates and resolves a P&L range before any read.
   *
   * Both ends are required, must parse, must not be inverted and must span at
   * most `PROFIT_LOSS_MAX_RANGE_DAYS`. Days are compared as LOCAL calendar
   * days, exactly like `assertValidRange`, so a noon `from` on the same day as
   * `to` is a one-day statement rather than an inverted range. The assistant
   * calls the service directly, so this check cannot live in the DTO alone.
   */
  private parseProfitLossRange(from?: string, to?: string): ProfitLossWindow {
    if (!from || !to) {
      throw new BadRequestException('reports.invalid_range');
    }
    if (
      Number.isNaN(new Date(from).getTime()) ||
      Number.isNaN(new Date(to).getTime())
    ) {
      throw new BadRequestException('reports.invalid_range');
    }
    const window = resolveProfitLossWindow(from, to);
    // A day count below one means `from` is after `to`: the window is empty.
    if (window.days < 1) {
      throw new BadRequestException('reports.invalid_range');
    }
    if (window.days > PROFIT_LOSS_MAX_RANGE_DAYS) {
      throw new BadRequestException('reports.range_too_long');
    }
    return window;
  }

  /** `sales`: the range-less summary plus the day-per-point trend. */
  private async buildSales(
    ownerId: string,
    trendDays: number,
  ): Promise<ReportsSalesSection> {
    const [summary, trend] = await Promise.all([
      this.orderService.getSummary(ownerId),
      this.orderService.getTrend(ownerId, { trendDays }),
    ]);
    return { summary, trend };
  }

  /**
   * `inventory`: current valuation and consumption plus the two alerts.
   *
   * `consumedValue` keeps its no-default/no-clamp semantics, but both present
   * sides are normalized to whole LOCAL days before the read (a noon `to`
   * would otherwise drop the final afternoon). The alerts are current state,
   * not windowed; the downstream services already order them (name asc for low
   * stock, expiry asc for batches), so only the preview slice is taken here.
   */
  private async buildInventory(
    ownerId: string,
    from?: Date,
    to?: Date,
  ): Promise<ReportsInventorySection> {
    const [valuation, consumedValue, lowStock, expiring] = await Promise.all([
      this.inventoryService.getValuation(ownerId),
      this.getConsumedValue(ownerId, from, to),
      this.inventoryService.getLowStock(ownerId),
      this.inventoryService.getExpiring(ownerId, INVENTORY_EXPIRY_DAYS),
    ]);

    const expiringPreview = expiring.slice(0, INVENTORY_ALERT_PREVIEW);
    const itemIds = [...new Set(expiringPreview.map((batch) => batch.itemId))];
    // Expiring batches carry no name. ONE owner-scoped lookup for the rows
    // that are actually shown — never a query per batch.
    const names = new Map<string, string>();
    if (itemIds.length > 0) {
      for (const row of await this.reportsRepository.findInventoryItemNames(
        ownerId,
        itemIds,
      )) {
        names.set(row.id, row.name);
      }
    }

    return {
      totalValue: valuation.totalValue,
      itemCount: valuation.lines.length,
      consumedValue,
      lowStockCount: lowStock.length,
      expiringCount: expiring.length,
      lowStock: lowStock.slice(0, INVENTORY_ALERT_PREVIEW).map((item) => ({
        id: item.id,
        name: item.name,
        currentStock: item.currentStock,
        minStock: item.minStock,
        baseUnit: item.baseUnit,
      })),
      expiring: expiringPreview.map((batch) => ({
        id: batch.id,
        name: names.get(batch.itemId) ?? '',
        expiryDate: batch.expiryDate,
        remainingQty: batch.remainingQty,
      })),
    };
  }

  /**
   * `breakdowns`: two owner-scoped reads over the clamped half-open window,
   * then pure aggregation. Cancelled orders are present in the order read so
   * `totals.cancelled*` can be built, but the helpers keep them out of every
   * other bucket.
   */
  private async buildBreakdowns(
    ownerId: string,
    window: ResolvedReportWindow,
  ): Promise<ReportsBreakdownsSection> {
    // `sales` reaches the same gate through OrderService; the direct window
    // reads below must enforce it themselves, or `include=breakdowns` would be
    // a side door around a plan without the orders feature.
    await this.planLimits.assertFeatureAllowed(ownerId, 'orders');

    const [orders, lines] = await Promise.all([
      this.reportsRepository.findOrdersInWindow(
        ownerId,
        window.windowStart,
        window.endExclusive,
      ),
      this.reportsRepository.findItemLinesInWindow(
        ownerId,
        window.windowStart,
        window.endExclusive,
      ),
    ]);

    const { payments, orderTypes, totals } = summarizeOrders(orders);
    const { categories, topItems, bottomItems } = buildItemBreakdowns(lines);

    return {
      hourly: buildHourly(orders),
      // Exactly `trendDays` buckets, ending on the requested `to` day.
      daily: buildDaily(orders, window.range.trendDays, window.windowStart),
      categories,
      topItems,
      bottomItems,
      payments,
      orderTypes,
      totals,
    };
  }

  /**
   * The owner's own menu items, bounded to the newest 25 menus.
   *
   * A tree whose `userId` does not match is skipped, so a foreign tree can
   * never leak another owner's items into the legacy per-item `ratings`
   * section. `ratingsSummary` uses `ReportsRepository.findOwnerItems` instead,
   * because it is documented as owner-wide.
   */
  private async getOwnerItems(ownerId: string): Promise<OwnerMenuItem[]> {
    // Cover every owner item, not just the 25 newest menus (#568): page
    // through the owner's menus without a small cap.
    const { items: menus } = await this.menuRepository.findMenusByUserId(
      ownerId,
      { limit: 100000 },
    );
    const items: OwnerMenuItem[] = [];
    for (const menu of menus ?? []) {
      const tree = await this.menuRepository.findMenuById(menu.id);
      if (!tree || tree.userId !== ownerId) continue;
      for (const category of tree.categories ?? []) {
        for (const item of category.items ?? []) {
          items.push({ id: item.id, name: item.name });
        }
      }
    }
    return items;
  }

  /**
   * Per-item visible ratings, in the exact `GET /ratings` aggregate shape.
   *
   * The owner's item ids are read in ONE batch and grouped in memory by itemId
   * instead of one `listRatings` call per item. Items with no visible rating
   * are left out and an owner with none gets `[]` — graceful absence, never a
   * 404. Grouping by the item list keeps the legacy section's wire order.
   */
  private async getRatings(
    items: readonly OwnerMenuItem[],
  ): Promise<RatingsAggregateResponse[]> {
    if (items.length === 0) return [];
    const visible = await this.ratingsService.listVisibleForItems(
      items.map((item) => item.id),
    );
    const rowsByItem = new Map<string, RatingsAggregateResponse['items']>();
    for (const rating of visible) {
      const rows = rowsByItem.get(rating.itemId) ?? [];
      rows.push({
        stars: rating.stars,
        comment: rating.comment ?? '',
        createdAt: rating.createdAt,
      });
      rowsByItem.set(rating.itemId, rows);
    }

    const aggregates: RatingsAggregateResponse[] = [];
    for (const item of items) {
      const rows = rowsByItem.get(item.id);
      if (!rows?.length) continue;
      const total = rows.reduce((sum, row) => sum + row.stars, 0);
      aggregates.push({
        itemId: item.id,
        average: Math.round((total / rows.length) * 10) / 10,
        count: rows.length,
        items: rows,
      });
    }
    return aggregates;
  }

  /**
   * `ratingsSummary`: owner-wide average, count, star distribution and the
   * five newest reviews — in ONE visible-ratings read for every owner item.
   *
   * Unlike `ratings`, an item with no review contributes nothing but does not
   * hide the others; `average` stays `null` until at least one review exists.
   */
  private async getRatingsSummary(
    items: readonly OwnerMenuItem[],
  ): Promise<ReportsRatingsSummarySection> {
    const distribution: ReportsRatingsDistribution[] = RATING_STARS.map(
      (stars) => ({ stars, count: 0 }),
    );
    if (items.length === 0) {
      return { average: null, count: 0, distribution, recent: [] };
    }

    const ratings = await this.ratingsService.listVisibleForItems(
      items.map((item) => item.id),
    );
    const names = new Map(items.map((item) => [item.id, item.name]));
    let total = 0;
    for (const rating of ratings) {
      total += rating.stars;
      const bucket = distribution.find((entry) => entry.stars === rating.stars);
      if (bucket) bucket.count += 1;
    }

    const count = ratings.length;
    const average = count === 0 ? null : Math.round((total / count) * 10) / 10;
    const recent = [...ratings]
      .sort(
        (left, right) => right.createdAt.getTime() - left.createdAt.getTime(),
      )
      .slice(0, RATINGS_RECENT_LIMIT)
      .map((rating) => ({
        itemName: names.get(rating.itemId) ?? '',
        stars: rating.stars,
        comment: rating.comment ?? '',
        createdAt: rating.createdAt.toISOString(),
      }));

    return { average, count, distribution, recent };
  }

  /**
   * `from`/`to` travel to the shift report only when present, normalized to
   * whole local days: the shift reader takes an inclusive upper bound, so a
   * noon `to` would drop the last afternoon from a window the rest of the
   * response calls a whole day.
   */
  private shiftRange(from?: Date, to?: Date): { from?: string; to?: string } {
    const range: { from?: string; to?: string } = {};
    if (from) range.from = from.toISOString();
    if (to) range.to = to.toISOString();
    return range;
  }

  /**
   * Consumed stock value in the window: the `totalCost` of the owner's OUT
   * ledger rows, bounded by `createdAt` on each present side. The ledger is
   * append-only, so a sum is the whole story — no snapshot to reconcile.
   *
   * The only Prisma read left in this service: it is a ledger aggregate, not a
   * report query. It keeps the caller's no-default/no-clamp semantics; the
   * caller passes whole local days, so a noon instant cannot truncate the day.
   */
  private async getConsumedValue(
    ownerId: string,
    from?: Date,
    to?: Date,
  ): Promise<number> {
    const where: Prisma.InventoryTransactionWhereInput = {
      userId: ownerId,
      direction: 'OUT',
    };
    if (from || to) {
      where.createdAt = {
        ...(from ? { gte: from } : {}),
        ...(to ? { lte: to } : {}),
      };
    }
    const { _sum } = await this.prisma.inventoryTransaction.aggregate({
      where,
      _sum: { totalCost: true },
    });
    return Math.round((_sum.totalCost ?? 0) * 100) / 100;
  }
}
