import { Injectable } from '@nestjs/common';
import type {
  CustomerDebt,
  DebtPayment,
  OrderPaymentMethod,
  OrderRefund,
  OrderSource,
  OrderStatus,
  OrderTender,
  OrderType,
} from '../../generated/prisma/client';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { toUuidOrNull } from '../../common/utils/uuid';
import { resolveDateBound } from '../../common/utils/date-range';
import { isUniqueViolation } from '../../common/prisma/prisma-errors';

export interface OrderListFilter {
  status?: string;
  /**
   * Multi-status filter. A non-empty list OVERRIDES `status` (never ANDs
   * with it); an empty list is absent and the single status applies.
   */
  statuses?: string[];
  type?: string;
  search?: string;
  /** CRM link filter: orders of one customer, matched by id only. */
  customerId?: string;
  userId?: string;
  cashRegisterId?: string;
  /** Employee scope: only orders on these registers. Empty = no rows. */
  cashRegisterIds?: string[];
  employeeId?: string;
  paymentMethod?: string;
  dateFrom?: string;
  dateTo?: string;
  from?: string;
  to?: string;
  skip?: number;
  limit?: number;
}

/** One tenant the pending-order sweep may process (#215). */
export interface PendingOrderOwner {
  id: string;
  /** Minutes a pending order may wait; the sweep only reads positive ones. */
  pendingOrderTtlMinutes: number;
}

/**
 * One row of the sales-trend read: the only three fields a per-day bucket can
 * possibly need.
 *
 * Mapped here so the widest read in the module never hands a whole document to
 * the service — `items`, `customerPhone` and `cancelToken` are of no use to a
 * chart, and nothing else should be in memory while it is drawn.
 */
export interface OrderTrendRow {
  /** Bucket boundary is decided by the caller, in owner-local time. */
  createdAt: Date;
  status: string;
  /** Stored money, same unit as `Item.price`. Never converted here. */
  total: number;
}

/** One frozen option pick, exactly the old embedded object. */
export interface OrderSelectedOptionInput {
  groupName: string;
  optionName: string;
  priceDelta: number;
}

/** One frozen order line, exactly the old embedded object. */
export interface OrderLineSnapshotInput {
  menuItemId: string;
  nameSnapshot: string;
  unitPriceSnapshot: number;
  qty: number;
  lineTotal: number;
  selectedOptions: OrderSelectedOptionInput[];
}

/**
 * Everything a new order carries. Ids are already UUID strings: the schema has
 * real FKs, so nothing is normalized or cast here.
 */
export interface OrderCreateInput {
  userId: string;
  menuId: string | null;
  orderNumber: string;
  type: OrderType;
  table: string;
  customerName: string;
  customerPhone: string;
  lang: string;
  items: OrderLineSnapshotInput[];
  subtotal: number;
  discount: number;
  /** #309: frozen receipt breakdown, integer Rial. */
  serviceCharge: number;
  tax: number;
  tip: number;
  total: number;
  status: OrderStatus;
  notes: string;
  source: OrderSource;
  cancelReason: string;
  cancelToken: string;
  paymentMethod?: OrderPaymentMethod;
  employeeId?: string;
  cashRegisterId?: string;
  /** #194: the resolved CRM customer, attached in the same write. */
  customerId?: string;
  /** #197: the frozen promo code text echoed on the wire. */
  discountCode?: string;
  /** #197: the code row the use was reserved on, released by a cancellation. */
  discountCodeId?: string;
  /**
   * #290: the client replay key and the fingerprint of the payload that first
   * used it. Written together at creation, never updated; absent means the
   * caller sent no key and today's behaviour is unchanged.
   */
  idempotencyKey?: string;
  idempotencyFingerprint?: string;
}

/** One internally-recorded batch deduction, safe to append to an order. */
export interface OrderStockDebitInput {
  inventoryItemId: string;
  /** Null for an oversell deficit that only deducted `currentStock`. */
  batchId: string | null;
  qtyBase: number;
  unitCost: number;
  saleReferenceId: string;
}

/**
 * One status move plus everything the old single document write covered in the
 * same call. They travel together so the status, its history entry and the
 * stock ledger change in one Prisma write (and therefore one transaction).
 */
export interface OrderStatusChangeInput {
  status: OrderStatus;
  /** The status the caller read; the write only matches while it is unchanged. */
  from: OrderStatus;
  history: {
    from: OrderStatus;
    to: OrderStatus;
    at: Date;
    by: string;
    note: string;
  };
  cancelReason?: string;
  etaMinutes?: number;
  employeeId?: string;
  cashRegisterId?: string;
  /** Debts recorded by the confirmation that produced this status. */
  appendDebits?: OrderStockDebitInput[];
  /** A cancellation that credited every recorded debit clears the list. */
  clearDebits?: boolean;
}

/** The ledger row a credit order opens; exactly one per order. */
export interface CustomerDebtInput {
  userId: string;
  orderId: string;
  customerPhone: string;
  total: number;
  /** #194: set when the order was linked to a CRM customer. */
  customerId?: string;
}

/** A ledger row as Prisma returns it. */
export type CustomerDebtRow = CustomerDebt;

/** One refund row as Prisma returns it. Append-only: never updated. */
export type OrderRefundRow = OrderRefund;

/**
 * The order columns the guarded refund UPDATE returns (#198). `refundedTotal`
 * is the value AFTER this refund, so the caller echoes it and decides stock
 * reversal without a second read.
 */
export interface RefundedOrderRow {
  id: string;
  orderNumber: string;
  total: number;
  refundedTotal: number;
}

/** Everything one refund ledger row carries. */
export interface OrderRefundInput {
  orderId: string;
  /** Tenant dimension, a plain column (no relation). */
  userId: string;
  amount: number;
  reason: string;
  /** Who asked: an owner id or an Employee id (no FK either way). */
  actorId: string;
  actorRole: string;
  idempotencyKey: string;
  /** The order's refunded total right after this row was applied. */
  refundedAfter: number;
  /** True only when this refund gave the order's stock back. */
  stockReversed: boolean;
}

/** One tender row as Prisma returns it. Append-only: never updated. */
export type OrderTenderRow = OrderTender;

/** One debt-payment row as Prisma returns it. Append-only: never updated. */
export type DebtPaymentRow = DebtPayment;

/** Everything one debt-payment ledger row carries. */
export interface DebtPaymentInput {
  /** Tenant dimension (the debt's owner), also the row's `userId` FK. */
  userId: string;
  debtId: string;
  orderId: string;
  /** The debt's CRM customer at settle time; null for an unlinked debt. */
  customerId?: string | null;
  amount: number;
  /** `cash|card`; null for a settle recorded without a method. */
  method?: string | null;
  /** Null for a keyless settle: PostgreSQL keeps NULL keys unlimited. */
  idempotencyKey?: string | null;
  /** Who took the payment: an owner id or an Employee id (no FK). */
  actorId?: string | null;
  /** The debt's paid total right after this payment. */
  paidAfter: number;
  /** The debt's outstanding balance right after this payment. */
  balanceAfter: number;
}

/** Everything one tender ledger row carries (#310). */
export interface OrderTenderInput {
  orderId: string;
  /** Tenant dimension, a plain column (no relation). */
  userId: string;
  /** Same literal union as `ORDER_TENDER_METHODS` in the DTO. */
  method: OrderTender['method'];
  /** Whole Rial, already capped by the service at the order's remaining. */
  amount: number;
  gatewayRef?: string;
  idempotencyKey: string;
  /** Who registered it: an owner id or an Employee id (no FK either way). */
  actorId: string;
  actorRole: string;
}

/** Order fields the debt ledger actually renders (#212). */
const DEBT_ORDER_SELECT = {
  customerName: true,
  orderNumber: true,
  status: true,
  createdAt: true,
} satisfies Prisma.OrderSelect;

/** A debt row with the joined order fields the ledger renders. */
export type CustomerDebtWithOrderRow = Prisma.CustomerDebtGetPayload<{
  include: { order: { select: typeof DEBT_ORDER_SELECT } };
}>;

/**
 * Everything one order response needs in a single read.
 *
 * Child tables carry no inherent order, so lines keep the `sortOrder` they were
 * written with and each line's picks are read back in the canonical
 * group-then-option order the service froze them in (the old embedded array
 * preserved insertion order; `OrderItemOption` has no `sortOrder` column, and
 * the service writes the picks already sorted, so this reproduces it exactly).
 * Status history is append-only, ordered by its own timestamp with the id as
 * the deterministic tie-breaker.
 */
const ORDER_INCLUDE = {
  items: {
    orderBy: { sortOrder: 'asc' },
    include: {
      selectedOptions: {
        orderBy: [{ groupName: 'asc' }, { optionName: 'asc' }],
      },
    },
  },
  statusHistory: { orderBy: [{ at: 'asc' }, { id: 'asc' }] },
  stockDebit: { orderBy: { id: 'asc' } },
} satisfies Prisma.OrderInclude;

/** An order with exactly the child tables every response serializer reads. */
export type OrderRow = Prisma.OrderGetPayload<{
  include: typeof ORDER_INCLUDE;
}>;

/**
 * Exactly the nine scalars `GET /orders/feed` serializes.
 *
 * The feed is polled every 20–30s and its child tables are never sent, so it
 * must not pay for them (#251). A `select` (not `include`) keeps the poll's
 * query to the order row alone.
 */
const ORDER_FEED_SELECT = {
  id: true,
  orderNumber: true,
  type: true,
  table: true,
  customerName: true,
  status: true,
  total: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.OrderSelect;

export type OrderFeedRow = Prisma.OrderGetPayload<{
  select: typeof ORDER_FEED_SELECT;
}>;

@Injectable()
export class OrderRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Atomically allocates the next per-owner sequence and formats it as a
   * short readable number (`A-1001`, `A-1002`, …).
   *
   * The upsert is a single `INSERT ... ON CONFLICT DO UPDATE` with
   * `seq = seq + 1`, run in one transaction, so two concurrent creations can
   * never mint the same number: PostgreSQL serializes them on the counter row
   * and each update sees the previous value.
   */
  async nextOrderNumber(userId: string): Promise<string> {
    const counter = await this.prisma.$transaction((tx) =>
      tx.orderCounter.upsert({
        where: { userId },
        create: { userId, seq: 1 },
        update: { seq: { increment: 1 } },
        select: { seq: true },
      }),
    );
    return `A-${1000 + counter.seq}`;
  }

  /**
   * Persists the order, its lines and their option snapshots in one nested
   * write (Prisma wraps it in a transaction) and returns the aggregate with
   * every child table included, so the caller receives exactly the shape every
   * later read returns.
   */
  async create(
    input: OrderCreateInput,
    tx?: Prisma.TransactionClient,
  ): Promise<OrderRow> {
    const data: Prisma.OrderUncheckedCreateInput = {
      userId: input.userId,
      menuId: input.menuId,
      orderNumber: input.orderNumber,
      type: input.type,
      table: input.table,
      customerName: input.customerName,
      customerPhone: input.customerPhone,
      lang: input.lang,
      subtotal: input.subtotal,
      discount: input.discount,
      serviceCharge: input.serviceCharge,
      tax: input.tax,
      tip: input.tip,
      total: input.total,
      status: input.status,
      notes: input.notes,
      source: input.source,
      cancelReason: input.cancelReason,
      cancelToken: input.cancelToken,
      ...(input.paymentMethod ? { paymentMethod: input.paymentMethod } : {}),
      ...(input.employeeId ? { employeeId: input.employeeId } : {}),
      ...(input.cashRegisterId ? { cashRegisterId: input.cashRegisterId } : {}),
      ...(input.customerId ? { customerId: input.customerId } : {}),
      ...(input.discountCode ? { discountCode: input.discountCode } : {}),
      ...(input.discountCodeId ? { discountCodeId: input.discountCodeId } : {}),
      // #290: both columns or neither. A keyless caller writes no key, so the
      // nullable compound unique keeps every order distinct.
      ...(input.idempotencyKey
        ? {
            idempotencyKey: input.idempotencyKey,
            idempotencyFingerprint: input.idempotencyFingerprint ?? null,
          }
        : {}),
      items: {
        create: input.items.map((line, sortOrder) => ({
          menuItemId: line.menuItemId || null,
          nameSnapshot: line.nameSnapshot,
          unitPriceSnapshot: line.unitPriceSnapshot,
          qty: line.qty,
          lineTotal: line.lineTotal,
          sortOrder,
          selectedOptions: {
            create: line.selectedOptions.map((option) => ({
              groupName: option.groupName,
              optionName: option.optionName,
              priceDelta: option.priceDelta,
            })),
          },
        })),
      },
    };
    const db = tx ?? this.prisma;
    return db.order.create({
      data,
      include: ORDER_INCLUDE,
    });
  }

  /**
   * One order by id, with every child table its response needs. A malformed
   * id is absent rather than a PostgreSQL `22P02`.
   */
  async findById(
    id: string,
    tx?: Prisma.TransactionClient,
  ): Promise<OrderRow | null> {
    const oid = toUuidOrNull(id);
    if (!oid) return null;
    const db = tx ?? this.prisma;
    return db.order.findUnique({
      where: { id: oid },
      include: ORDER_INCLUDE,
    });
  }

  /**
   * Owner-scoped read: ownership is part of the `where`, so another tenant's
   * order is indistinguishable from a missing one (404, never 403).
   */
  async findOwnedById(
    userId: string,
    id: string,
    tx?: Prisma.TransactionClient,
  ): Promise<OrderRow | null> {
    const uid = toUuidOrNull(userId);
    const oid = toUuidOrNull(id);
    if (!uid || !oid) return null;
    const db = tx ?? this.prisma;
    return db.order.findFirst({
      where: { id: oid, userId: uid },
      include: ORDER_INCLUDE,
    });
  }

  /**
   * #290: the order a client-generated replay key already created for this
   * owner, if any.
   *
   * `findFirst`, not `findUnique`: the compound unique is nullable in
   * PostgreSQL, so a keyless row is not addressable by it. The tenant is part
   * of the filter, so another business's key is invisible (never a 409 and
   * never a read across tenants).
   */
  async findByIdempotencyKey(
    userId: string,
    idempotencyKey: string,
    tx?: Prisma.TransactionClient,
  ): Promise<OrderRow | null> {
    const uid = toUuidOrNull(userId);
    if (!uid || !idempotencyKey) return null;
    const db = tx ?? this.prisma;
    return db.order.findFirst({
      where: { userId: uid, idempotencyKey },
      include: ORDER_INCLUDE,
    });
  }

  /**
   * The ledger row tracking one credit order (#152), if any. No row exists
   * for non-credit orders — absence is the normal case, not an error.
   *
   * Deliberately not owner-scoped: the service has to tell a missing row
   * (`debt_not_found`) from another business's row (`order_not_found`), and
   * every write that follows is scoped by `userId`.
   */
  async findDebtByOrderId(
    orderId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<CustomerDebtRow | null> {
    const oid = toUuidOrNull(orderId);
    if (!oid) return null;
    const db = tx ?? this.prisma;
    return db.customerDebt.findUnique({ where: { orderId: oid } });
  }

  /**
   * Opens the ledger row for a fresh credit order. `orderId` is unique, so
   * even a raced double-hook can never mint two rows for one order — the
   * loser reads back the winner's row instead of double-booking the debt.
   */
  async createDebt(
    input: CustomerDebtInput,
    tx?: Prisma.TransactionClient,
  ): Promise<CustomerDebtRow> {
    const db = tx ?? this.prisma;
    try {
      return await db.customerDebt.create({
        data: {
          userId: input.userId,
          orderId: input.orderId,
          customerPhone: input.customerPhone,
          total: input.total,
          ...(input.customerId ? { customerId: input.customerId } : {}),
        },
      });
    } catch (err) {
      if (isUniqueViolation(err)) {
        const existing = await db.customerDebt.findUnique({
          where: { orderId: input.orderId },
        });
        if (existing) return existing;
      }
      throw err;
    }
  }

  /**
   * Ledger read (#153, #212): paginated debt rows for one owner, newest first.
   *
   * The order's `customerName`/`orderNumber`/`status` are joined in the same
   * query (no per-row `findById`), and `search` is applied in SQL against the
   * ledger's `customerPhone` or the joined order's name/number. A cancelled
   * order's row is excluded so the page is spent on live rows (#198).
   *
   * `totals` is an independent aggregate over *all* live debts in scope (no
   * search/page/status): the owner's whole ledger, or only the employee's
   * assigned registers when a scope is given, so the balance reflects
   * reality regardless of filters. The one exception is `customerId`: when
   * given, the totals are that customer's ledger (id-only) instead. An
   * employee register scope narrows the totals either way.
   */
  async listDebts(
    userId: string,
    opts?: {
      search?: string;
      page?: number;
      limit?: number;
      skip?: number;
      take?: number;
      /** Employee scope: only debts whose order is on these registers. Empty = no rows. */
      cashRegisterIds?: string[];
      /** One CRM customer's debts, matched by id only. */
      customerId?: string;
      /** `open` keeps `paid < total`, `settled` keeps fully-paid rows. */
      status?: 'open' | 'settled' | 'all';
    },
  ): Promise<{
    debts: CustomerDebtWithOrderRow[];
    total: number;
    totals: {
      count: number;
      total: number;
      paid: number;
      balance: number;
      /** Rows still collectable (`paid < total`) in scope. */
      openCount: number;
      /** Distinct linked customers (`customerId`) with an open balance. */
      debtorsCount: number;
      /** Open rows in scope with no CRM customer linked (`customerId` null). */
      unlinkedOpenCount: number;
      /** Distinct phones among those unlinked open rows. */
      unlinkedDebtorsCount: number;
    };
  }> {
    const uid = toUuidOrNull(userId);
    const empty = {
      debts: [] as CustomerDebtWithOrderRow[],
      total: 0,
      totals: {
        count: 0,
        total: 0,
        paid: 0,
        balance: 0,
        openCount: 0,
        debtorsCount: 0,
        unlinkedOpenCount: 0,
        unlinkedDebtorsCount: 0,
      },
    };
    if (!uid) return empty;

    const limit = opts?.take ?? opts?.limit ?? 20;
    const skip =
      opts?.skip ?? ((opts?.page ?? 1) - 1) * (opts?.take ?? opts?.limit ?? 20);
    const search = opts?.search?.trim();
    const customerUuid = opts?.customerId
      ? toUuidOrNull(opts.customerId)
      : null;

    const baseWhere: Prisma.CustomerDebtWhereInput = {
      userId: uid,
      order: {
        status: { not: 'cancelled' },
        // Employee scope (#201). `in: []` matches nothing on purpose: an
        // unassigned employee must never widen to the whole tenant.
        ...(opts?.cashRegisterIds
          ? { cashRegisterId: { in: opts.cashRegisterIds } }
          : {}),
      },
    };
    const andConditions: Prisma.CustomerDebtWhereInput[] = [];
    if (search) {
      andConditions.push({
        OR: [
          {
            customerPhone: { contains: search, mode: 'insensitive' as const },
          },
          {
            order: {
              customerName: {
                contains: search,
                mode: 'insensitive' as const,
              },
            },
          },
          {
            order: {
              orderNumber: { contains: search, mode: 'insensitive' as const },
            },
          },
        ],
      });
    }
    if (customerUuid) {
      // Id-only: a debt that merely shares the customer's phone is not
      // proven to be theirs (it predates the CRM link), so it stays out of
      // this customer's ledger and totals.
      andConditions.push({ customerId: customerUuid });
    }
    const filteredWhere: Prisma.CustomerDebtWhereInput =
      andConditions.length > 0
        ? {
            ...baseWhere,
            // A lone search keeps the established top-level OR shape when it
            // is the historically asserted one; combined filters AND together.
            ...(andConditions.length === 1 && search && !customerUuid
              ? { OR: andConditions[0].OR as Prisma.CustomerDebtWhereInput[] }
              : { AND: andConditions }),
          }
        : baseWhere;
    // The totals scope: owner-wide (register scope included) unless one
    // customer was named, in which case only their debts sum up.
    const totalsWhere: Prisma.CustomerDebtWhereInput = customerUuid
      ? { ...baseWhere, customerId: customerUuid }
      : baseWhere;

    // The register scope as a raw fragment, shared by the status page read
    // and the open-count aggregate. `undefined` is unscoped; an empty list
    // is `FALSE` on purpose (an unassigned employee reads nothing).
    const registerFragment =
      opts?.cashRegisterIds === undefined
        ? Prisma.empty
        : opts.cashRegisterIds.length === 0
          ? Prisma.sql`AND FALSE`
          : Prisma.sql`AND o."cashRegisterId" IN (${Prisma.join(opts.cashRegisterIds.map((id) => Prisma.sql`${id}`))})`;

    // `open`/`settled` compare `paid` with `total` — two columns, which the
    // typed where cannot express. The page's ids (and the filtered count)
    // come from one raw read mirroring every other filter; the rows
    // themselves still load through the typed join below.
    let statusPageIds: string[] | null = null;
    let statusTotal: number | null = null;
    if (opts?.status === 'open' || opts?.status === 'settled') {
      const statusFragment =
        opts.status === 'open'
          ? Prisma.sql`d.paid < d.total`
          : Prisma.sql`d.paid >= d.total`;
      const searchFragment = search
        ? Prisma.sql`AND (d."customerPhone" ILIKE ${`%${search}%`}
            OR o."customerName" ILIKE ${`%${search}%`}
            OR o."orderNumber" ILIKE ${`%${search}%`})`
        : Prisma.empty;
      const customerFragment = customerUuid
        ? Prisma.sql`AND d."customerId" = ${customerUuid}`
        : Prisma.empty;
      const fromWhere = Prisma.sql`FROM customer_debts d
        JOIN orders o ON o.id = d."orderId"
        WHERE d."userId" = ${uid} AND o.status <> 'cancelled'
          ${registerFragment} ${searchFragment} ${customerFragment}
          AND ${statusFragment}`;
      const [idRows, countRows] = await Promise.all([
        this.prisma.$queryRaw<{ id: string }[]>`
          SELECT d.id AS id ${fromWhere}
          ORDER BY d."createdAt" DESC, d.id DESC
          LIMIT ${limit} OFFSET ${skip}`,
        this.prisma.$queryRaw<{ c: number | string }[]>`
          SELECT COUNT(*)::int AS c ${fromWhere}`,
      ]);
      statusPageIds = idRows.map((row) => row.id);
      const rawCount = Number(countRows[0]?.c ?? 0);
      statusTotal = Number.isFinite(rawCount) ? rawCount : 0;
    }

    const pageWhere: Prisma.CustomerDebtWhereInput =
      statusPageIds !== null
        ? { ...filteredWhere, id: { in: statusPageIds } }
        : filteredWhere;

    const [debts, total, agg, openAgg] = await Promise.all([
      this.prisma.customerDebt.findMany({
        where: pageWhere,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        ...(statusPageIds !== null ? {} : { skip, take: limit }),
        include: { order: { select: DEBT_ORDER_SELECT } },
      }),
      statusTotal !== null
        ? Promise.resolve(statusTotal)
        : this.prisma.customerDebt.count({ where: filteredWhere }),
      this.prisma.customerDebt.aggregate({
        where: totalsWhere,
        _sum: { total: true, paid: true },
        _count: { _all: true },
      }),
      this.prisma.$queryRaw<
        {
          openCount: number | string;
          debtorsCount: number | string;
          unlinkedOpenCount: number | string;
          unlinkedDebtorsCount: number | string;
        }[]
      >`
        SELECT COUNT(*) FILTER (WHERE d.paid < d.total)::int AS "openCount",
               COUNT(DISTINCT d."customerId") FILTER (WHERE d.paid < d.total)::int AS "debtorsCount",
               COUNT(*) FILTER (WHERE d.paid < d.total AND d."customerId" IS NULL)::int AS "unlinkedOpenCount",
               COUNT(DISTINCT d."customerPhone") FILTER (WHERE d.paid < d.total AND d."customerId" IS NULL)::int AS "unlinkedDebtorsCount"
        FROM customer_debts d
        JOIN orders o ON o.id = d."orderId"
        WHERE d."userId" = ${uid} AND o.status <> 'cancelled' ${registerFragment} ${
          customerUuid
            ? Prisma.sql`AND d."customerId" = ${customerUuid}`
            : Prisma.empty
        }`,
    ]);

    const totalSum = agg._sum?.total ?? 0;
    const paidSum = agg._sum?.paid ?? 0;
    const count =
      typeof agg._count === 'object' && agg._count !== null
        ? ((agg._count as { _all?: number })._all ?? 0)
        : 0;
    const openRaw = openAgg[0];
    const openCount = Number(openRaw?.openCount ?? 0);
    const debtorsCount = Number(openRaw?.debtorsCount ?? 0);
    const unlinkedOpenCount = Number(openRaw?.unlinkedOpenCount ?? 0);
    const unlinkedDebtorsCount = Number(openRaw?.unlinkedDebtorsCount ?? 0);
    return {
      debts: debts as CustomerDebtWithOrderRow[],
      total,
      totals: {
        count,
        total: totalSum,
        paid: paidSum,
        balance: totalSum - paidSum,
        openCount: Number.isFinite(openCount) ? openCount : 0,
        debtorsCount: Number.isFinite(debtorsCount) ? debtorsCount : 0,
        unlinkedOpenCount: Number.isFinite(unlinkedOpenCount)
          ? unlinkedOpenCount
          : 0,
        unlinkedDebtorsCount: Number.isFinite(unlinkedDebtorsCount)
          ? unlinkedDebtorsCount
          : 0,
      },
    };
  }

  /**
   * Adds one payment to a credit order's ledger row, atomically.
   *
   * The guard and the increment are the same statement: `paid` only moves when
   * `paid + amount <= total`, so a concurrent settlement can never push the
   * debt past its frozen total. Returns the updated row, or `null` when the
   * guard matched nothing (row gone, foreign owner, or the balance shrank
   * between the service's read and this write).
   */
  async incrementDebtPaid(
    orderId: string,
    userId: string,
    amount: number,
    tx?: Prisma.TransactionClient,
  ): Promise<CustomerDebtRow | null> {
    const oid = toUuidOrNull(orderId);
    const uid = toUuidOrNull(userId);
    if (!oid || !uid) return null;
    if (!Number.isInteger(amount) || amount <= 0) return null;
    // Runs on the caller's transaction when one is given (#201), so the
    // settlement and its audit row commit or roll back together.
    const db: Pick<Prisma.TransactionClient, '$queryRaw'> = tx ?? this.prisma;
    const rows = await db.$queryRaw<CustomerDebtRow[]>`
      UPDATE customer_debts
      SET "paid" = "paid" + ${amount}::int, "updatedAt" = now()
      WHERE "orderId" = ${oid}::uuid
        AND "userId" = ${uid}::uuid
        AND "paid" + ${amount}::int <= "total"
        AND EXISTS (
          SELECT 1 FROM orders o
          WHERE o.id = customer_debts."orderId" AND o.status <> 'cancelled'
        )
      RETURNING id, "userId", "orderId", "customerId", "customerPhone", "total",
                "paid", "createdAt", "updatedAt"
    `;
    return rows[0] ?? null;
  }

  // ------------------------------------------------------ debt payments

  /**
   * The payment recorded for one `(orderId, idempotencyKey)` pair, if any.
   *
   * This unique pair is the replay authority: a retried settle reads the
   * winner's row here, and a concurrent loser of the insert reads it back
   * after its transaction rolled back. The lookup is tenant-scoped in the
   * `where` (`findFirst` on the pair plus `userId`), so another business's
   * payment under the same order id and key is invisible — never a replay
   * and never a 409 across tenants. The service has also already proven the
   * order belongs to this tenant before it asks.
   */
  async findDebtPaymentByKey(
    userId: string,
    orderId: string,
    idempotencyKey: string,
    tx?: Prisma.TransactionClient,
  ): Promise<DebtPaymentRow | null> {
    const uid = toUuidOrNull(userId);
    const oid = toUuidOrNull(orderId);
    if (!uid || !oid || !idempotencyKey) return null;
    const db = tx ?? this.prisma;
    return db.debtPayment.findFirst({
      where: { orderId: oid, idempotencyKey, userId: uid },
    });
  }

  /** Appends one payment ledger row. The unique pair is the replay guard. */
  async createDebtPayment(
    input: DebtPaymentInput,
    tx?: Prisma.TransactionClient,
  ): Promise<DebtPaymentRow> {
    const db = tx ?? this.prisma;
    return db.debtPayment.create({
      data: {
        userId: input.userId,
        debtId: input.debtId,
        orderId: input.orderId,
        customerId: input.customerId ?? null,
        amount: input.amount,
        method: input.method ?? null,
        idempotencyKey: input.idempotencyKey ?? null,
        actorId: input.actorId ?? null,
        paidAfter: input.paidAfter,
        balanceAfter: input.balanceAfter,
      },
    });
  }

  /**
   * One debt's payments, oldest first: the settlement history. Tenant-scoped
   * in the `where`, so a debt id named under the wrong owner reads empty.
   */
  async listDebtPayments(
    userId: string,
    debtId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<DebtPaymentRow[]> {
    const uid = toUuidOrNull(userId);
    const did = toUuidOrNull(debtId);
    if (!uid || !did) return [];
    const db = tx ?? this.prisma;
    return db.debtPayment.findMany({
      where: { debtId: did, userId: uid },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
  }

  // ------------------------------------------------------ refunds (#198)

  /**
   * Row lock on one order for the rest of the transaction.
   *
   * Every transaction that can give stock back (a refund, a public
   * cancellation, a status change to `cancelled`) takes this as its FIRST
   * statement and re-reads the order afterwards. They then serialize on the
   * order row, so the stock debits are reversed at most once no matter which
   * of them commits first. A malformed id locks nothing and the caller's
   * re-read answers 404.
   */
  async lockOrder(
    orderId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<boolean> {
    const oid = toUuidOrNull(orderId);
    if (!oid) return false;
    const db: Pick<Prisma.TransactionClient, '$queryRaw'> = tx ?? this.prisma;
    const rows = await db.$queryRaw<{ id: string }[]>`
      SELECT id FROM orders WHERE id = ${oid}::uuid FOR UPDATE
    `;
    return rows.length > 0;
  }

  /**
   * The refund recorded for one `(orderId, idempotencyKey)` pair, if any.
   *
   * This unique pair is the replay authority: a retried request reads the
   * winner's row here, and a concurrent loser of the insert reads it back.
   */
  async findRefundByKey(
    orderId: string,
    idempotencyKey: string,
    tx?: Prisma.TransactionClient,
  ): Promise<OrderRefundRow | null> {
    const oid = toUuidOrNull(orderId);
    if (!oid || !idempotencyKey) return null;
    const db = tx ?? this.prisma;
    return db.orderRefund.findUnique({
      where: { orderId_idempotencyKey: { orderId: oid, idempotencyKey } },
    });
  }

  /**
   * The one write that can raise an order's refunded total.
   *
   * Guard and increment are the same statement: it only matches while
   * `refundedTotal + amount <= paidBase`, so two concurrent refunds can never
   * pass the cap together even when both read the same balance. Returns the
   * updated columns, or `null` when the guard matched nothing (row gone,
   * foreign owner, or the refundable balance shrank since the caller's read).
   */
  async incrementRefundedTotal(
    orderId: string,
    userId: string,
    amount: number,
    paidBase: number,
    tx?: Prisma.TransactionClient,
  ): Promise<RefundedOrderRow | null> {
    const oid = toUuidOrNull(orderId);
    const uid = toUuidOrNull(userId);
    if (!oid || !uid) return null;
    if (!Number.isInteger(amount) || amount <= 0) return null;
    if (!Number.isInteger(paidBase) || paidBase < 0) return null;
    const db: Pick<Prisma.TransactionClient, '$queryRaw'> = tx ?? this.prisma;
    const rows = await db.$queryRaw<RefundedOrderRow[]>`
      UPDATE orders
      SET "refundedTotal" = "refundedTotal" + ${amount}::int,
          "updatedAt" = now()
      WHERE id = ${oid}::uuid
        AND "userId" = ${uid}::uuid
        AND "refundedTotal" + ${amount}::int <= ${paidBase}::int
      RETURNING id, "orderNumber", total, "refundedTotal"
    `;
    return rows[0] ?? null;
  }

  /** Appends one refund ledger row. The unique pair is the replay guard. */
  async createRefund(
    input: OrderRefundInput,
    tx?: Prisma.TransactionClient,
  ): Promise<OrderRefundRow> {
    const db = tx ?? this.prisma;
    return db.orderRefund.create({
      data: {
        orderId: input.orderId,
        userId: input.userId,
        amount: input.amount,
        reason: input.reason,
        actorId: input.actorId,
        actorRole: input.actorRole,
        idempotencyKey: input.idempotencyKey,
        refundedAfter: input.refundedAfter,
        stockReversed: input.stockReversed,
      },
    });
  }

  /**
   * Removes an order's recorded stock debits after they were credited back.
   * The same delete the cancellation path runs via `clearDebits`; a refund
   * runs it explicitly so the ledger and the refund row commit together.
   */
  async deleteStockDebits(
    orderId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<number> {
    const oid = toUuidOrNull(orderId);
    if (!oid) return 0;
    const db = tx ?? this.prisma;
    const { count } = await db.orderStockDebit.deleteMany({
      where: { orderId: oid },
    });
    return count;
  }

  /**
   * Ledger totals for one order: the sum of its refund rows and how many
   * there are. The detail read exposes the sum as `refunded`; the guarded
   * `refundedTotal` column is what serialises the writes.
   */
  async listRefundTotals(
    orderId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<{ refunded: number; count: number }> {
    const oid = toUuidOrNull(orderId);
    if (!oid) return { refunded: 0, count: 0 };
    const db = tx ?? this.prisma;
    const agg = await db.orderRefund.aggregate({
      where: { orderId: oid },
      _sum: { amount: true },
      _count: { _all: true },
    });
    return { refunded: agg._sum?.amount ?? 0, count: agg._count._all };
  }

  // ------------------------------------------------------ tenders (#310)

  /**
   * The tender recorded for one `(orderId, idempotencyKey)` pair, if any.
   *
   * This unique pair is the replay authority: a retried request reads the
   * winner's row here, and a concurrent loser of the insert reads it back.
   */
  async findTenderByKey(
    orderId: string,
    idempotencyKey: string,
    tx?: Prisma.TransactionClient,
  ): Promise<OrderTenderRow | null> {
    const oid = toUuidOrNull(orderId);
    if (!oid || !idempotencyKey) return null;
    const db = tx ?? this.prisma;
    return db.orderTender.findUnique({
      where: { orderId_idempotencyKey: { orderId: oid, idempotencyKey } },
    });
  }

  /**
   * Sum of one order's tenders: its gross paid amount. Refunds and debt
   * settlements deliberately do not enter it.
   */
  async sumTenderAmount(
    orderId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<number> {
    const oid = toUuidOrNull(orderId);
    if (!oid) return 0;
    const db = tx ?? this.prisma;
    const agg = await db.orderTender.aggregate({
      where: { orderId: oid },
      _sum: { amount: true },
    });
    return agg._sum?.amount ?? 0;
  }

  /**
   * Gross tender sums for many orders in one `groupBy`, keyed by orderId:
   * the list-page batch form of `sumTenderAmount`, with the same semantics
   * (refunds and debt settlements deliberately do not enter it).
   */
  async sumTenderAmounts(orderIds: string[]): Promise<Map<string, number>> {
    const validIds = orderIds
      .map((orderId) => toUuidOrNull(orderId))
      .filter((oid): oid is string => oid !== null);
    if (validIds.length === 0) return new Map();
    const rows = await this.prisma.orderTender.groupBy({
      by: ['orderId'],
      where: { orderId: { in: validIds } },
      _sum: { amount: true },
    });
    return new Map(rows.map((row) => [row.orderId, row._sum?.amount ?? 0]));
  }

  /**
   * Row lock on one order's debt row for the rest of the transaction (#310).
   *
   * A credit tender caps itself at the debt's outstanding balance, while a
   * settlement raises `paid` without ever taking the order lock. Locking the
   * debt row here makes the cap read and the settlement's guarded UPDATE
   * serialize on the same row, so the cap can never be computed from a
   * balance a concurrent settlement already spent.
   *
   * Returns the locked row (the cap's authority), or `null` when the order has
   * no debt row or the id is malformed.
   */
  async lockDebtByOrderId(
    orderId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<CustomerDebtRow | null> {
    const oid = toUuidOrNull(orderId);
    if (!oid) return null;
    const db: Pick<Prisma.TransactionClient, '$queryRaw'> = tx ?? this.prisma;
    const rows = await db.$queryRaw<CustomerDebtRow[]>`
      SELECT id, "userId", "orderId", "customerId", "customerPhone", "total",
             "paid", "createdAt", "updatedAt"
      FROM customer_debts
      WHERE "orderId" = ${oid}::uuid
      FOR UPDATE
    `;
    return rows[0] ?? null;
  }

  /** One order's tenders, oldest first: the receipt breakdown. */
  async listTenders(
    orderId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<OrderTenderRow[]> {
    const oid = toUuidOrNull(orderId);
    if (!oid) return [];
    const db = tx ?? this.prisma;
    return db.orderTender.findMany({
      where: { orderId: oid },
      orderBy: [{ paidAt: 'asc' }, { id: 'asc' }],
    });
  }

  /** Appends one tender ledger row. The unique pair is the replay guard. */
  async createTender(
    input: OrderTenderInput,
    tx?: Prisma.TransactionClient,
  ): Promise<OrderTenderRow> {
    const db = tx ?? this.prisma;
    return db.orderTender.create({
      data: {
        orderId: input.orderId,
        userId: input.userId,
        method: input.method,
        amount: input.amount,
        ...(input.gatewayRef ? { gatewayRef: input.gatewayRef } : {}),
        idempotencyKey: input.idempotencyKey,
        actorId: input.actorId,
        actorRole: input.actorRole,
      },
    });
  }

  /**
   * Records one status move. The status write is a compare-and-set: it only
   * matches while the row is still in the status the caller read. The history
   * entry and — on a confirmation or a cancellation — the stock ledger change
   * follow in the same transaction, and only after the CAS matched.
   *
   * Ownership is part of the `where`: a foreign, vanished or already-moved row
   * yields `null` (the service decides the error key), never P2025 as a 500.
   */
  async applyStatusChange(
    orderId: string,
    userId: string,
    input: OrderStatusChangeInput,
    tx?: Prisma.TransactionClient,
  ): Promise<OrderRow | null> {
    const oid = toUuidOrNull(orderId);
    const uid = toUuidOrNull(userId);
    if (!oid || !uid) return null;

    const db = tx ?? this.prisma;
    const data: Prisma.OrderUpdateManyMutationInput = {
      status: input.status,
      ...(input.cancelReason !== undefined
        ? { cancelReason: input.cancelReason }
        : {}),
      ...(input.etaMinutes !== undefined
        ? { etaMinutes: input.etaMinutes }
        : {}),
      ...(input.employeeId ? { employeeId: input.employeeId } : {}),
      ...(input.cashRegisterId ? { cashRegisterId: input.cashRegisterId } : {}),
    };

    const { count } = await db.order.updateMany({
      where: { id: oid, userId: uid, status: input.from },
      data,
    });
    if (count === 0) return null;

    await db.orderStatusEntry.create({
      data: {
        orderId: oid,
        from: input.history.from,
        to: input.history.to,
        at: input.history.at,
        by: input.history.by,
        note: input.history.note,
      },
    });

    if (input.clearDebits) {
      await db.orderStockDebit.deleteMany({ where: { orderId: oid } });
    } else if (input.appendDebits && input.appendDebits.length > 0) {
      await db.orderStockDebit.createMany({
        data: input.appendDebits.map((debit) => ({
          orderId: oid,
          inventoryItemId: debit.inventoryItemId,
          batchId: debit.batchId,
          qtyBase: debit.qtyBase,
          unitCost: debit.unitCost,
          saleReferenceId: debit.saleReferenceId,
        })),
      });
    }

    return db.order.findUnique({ where: { id: oid }, include: ORDER_INCLUDE });
  }

  async findByUser(
    userId: string,
    filter: OrderListFilter = {},
  ): Promise<{ orders: OrderRow[]; total: number }> {
    const uid = toUuidOrNull(userId);
    if (!uid) return { orders: [], total: 0 };
    const where = this.listWhere(filter, uid);
    return this.page(where, filter);
  }

  /**
   * #215: tenants the pending-order sweep may touch: a positive expiry window
   * and at least one pending order. The relation filter keeps it one query, and
   * a tenant with nothing pending is never swept. Zero is the documented off
   * switch, so it is excluded in SQL rather than after the read.
   */
  async findPendingOrderOwners(): Promise<PendingOrderOwner[]> {
    return this.prisma.user.findMany({
      where: {
        pendingOrderTtlMinutes: { gt: 0 },
        orders: { some: { status: 'pending' } },
      },
      select: { id: true, pendingOrderTtlMinutes: true },
    });
  }

  /**
   * #215: one tenant's pending orders older than `cutoff`, oldest first and
   * bounded, so a backlog drains across sweep ticks instead of one long run.
   * `status: 'pending'` is part of the filter: a confirmed order can never be
   * selected for expiry.
   */
  async findExpiredPendingOrders(
    userId: string,
    cutoff: Date,
    take: number,
  ): Promise<{ id: string; userId: string }[]> {
    const uid = toUuidOrNull(userId);
    if (!uid) return [];
    return this.prisma.order.findMany({
      where: { userId: uid, status: 'pending', createdAt: { lt: cutoff } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take,
      select: { id: true, userId: true },
    });
  }

  async findAll(
    filter: OrderListFilter = {},
  ): Promise<{ orders: OrderRow[]; total: number }> {
    const ownerId = filter.userId ? toUuidOrNull(filter.userId) : null;
    // A malformed owner filter matches nothing: an admin listing must never
    // silently widen to every tenant's orders.
    if (filter.userId && !ownerId) return { orders: [], total: 0 };
    const where = this.listWhere(filter, ownerId ?? undefined);
    return this.page(where, filter);
  }

  /** Shared filter builder for the owner and admin listings. */
  private listWhere(
    filter: OrderListFilter,
    userId?: string,
  ): Prisma.OrderWhereInput {
    const where: Prisma.OrderWhereInput = {};
    if (userId) where.userId = userId;
    // A non-empty `statuses` overrides the single `status` (the POS presets
    // send exactly one of them); this one builder feeds both the page query
    // and the count query in `page`, so both readings always agree.
    if (filter.statuses && filter.statuses.length > 0) {
      where.status = { in: filter.statuses as OrderStatus[] };
    } else if (filter.status) {
      where.status = filter.status as OrderStatus;
    }
    if (filter.type) where.type = filter.type as OrderType;
    if (filter.paymentMethod) {
      where.paymentMethod = filter.paymentMethod as OrderPaymentMethod;
    }
    if (filter.cashRegisterId) {
      const id = toUuidOrNull(filter.cashRegisterId);
      if (id) where.cashRegisterId = id;
    }
    if (filter.cashRegisterIds) {
      // Employee scope. An empty list stays `in: []` on purpose: it matches
      // no row, so an unassigned employee can never widen to the whole tenant.
      where.cashRegisterId = { in: filter.cashRegisterIds };
    }
    if (filter.employeeId) {
      const id = toUuidOrNull(filter.employeeId);
      if (id) where.employeeId = id;
    }
    if (filter.search) {
      const term = filter.search.trim();
      // `contains` is parameterized by Prisma: no user term can compile into a
      // pattern, and an unbalanced `(` is just four characters to match.
      where.OR = [
        { orderNumber: { contains: term, mode: 'insensitive' } },
        { customerName: { contains: term, mode: 'insensitive' } },
        { customerPhone: { contains: term, mode: 'insensitive' } },
        { table: { contains: term, mode: 'insensitive' } },
      ];
    }
    if (filter.customerId) {
      // One customer's orders, matched by CRM id only: an order that merely
      // shares the phone predates (or never got) the link, so it is not
      // proven to be theirs. Composed via AND so it narrows the search OR
      // instead of replacing it.
      const customerId = toUuidOrNull(filter.customerId);
      if (customerId) {
        where.AND = [
          ...(where.AND ? (where.AND as Prisma.OrderWhereInput[]) : []),
          { customerId },
        ];
      }
    }
    const dateFrom = filter.dateFrom ?? filter.from;
    const dateTo = filter.dateTo ?? filter.to;
    const createdAt: Prisma.DateTimeFilter<'Order'> = {};
    if (dateFrom) {
      const d = resolveDateBound(dateFrom, 'from');
      if (!Number.isNaN(d.getTime())) createdAt.gte = d;
    }
    if (dateTo) {
      const d = resolveDateBound(dateTo, 'to');
      if (!Number.isNaN(d.getTime())) createdAt.lte = d;
    }
    if (createdAt.gte || createdAt.lte) where.createdAt = createdAt;
    return where;
  }

  /** One bounded page, newest first, with the count for the same filter. */
  private async page(
    where: Prisma.OrderWhereInput,
    filter: OrderListFilter,
  ): Promise<{ orders: OrderRow[]; total: number }> {
    const skip = filter.skip ?? 0;
    const limit = filter.limit ?? 20;
    const [orders, total] = await Promise.all([
      this.prisma.order.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        include: ORDER_INCLUDE,
      }),
      this.prisma.order.count({ where }),
    ]);
    return { orders, total };
  }

  /**
   * Owner-scoped delta read for the live feed: everything touched at or after
   * `since`, newest first, optionally continuing strictly below a keyset
   * cursor.
   *
   * `since` is INCLUSIVE on purpose. The client feeds back the previous
   * response's `serverTime`, which was stamped before that read ran, so an
   * order written during the read window is still on or after it — an
   * exclusive bound would drop that row and it would never be sent. It stays
   * the floor on every page of a walk.
   *
   * `id` breaks ties on `updatedAt`: two rows saved inside the same
   * millisecond would otherwise come back in an unstable order, and a cursor
   * client could walk past one of them forever. The cursor is the
   * `(updatedAt, id)` pair of the last served row, compared exactly like the
   * ordering: strictly older, or the same instant with a smaller id. A plain
   * `updatedAt < cursor` would skip every row sharing that millisecond.
   *
   * One row beyond `limit` is fetched so the caller can tell "this page is the
   * whole delta" from "there is more" without a second count query.
   */
  async findUpdatedSince(
    userId: string,
    since: Date | undefined,
    limit: number,
    cashRegisterIds?: string[],
    cursor?: { updatedAt: Date; id: string },
  ): Promise<OrderFeedRow[]> {
    const uid = toUuidOrNull(userId);
    if (!uid) return [];
    return this.prisma.order.findMany({
      where: {
        userId: uid,
        ...(since ? { updatedAt: { gte: since } } : {}),
        // Employee scope: same rule as the list — `in: []` reads nothing.
        ...(cashRegisterIds ? { cashRegisterId: { in: cashRegisterIds } } : {}),
        ...(cursor
          ? {
              OR: [
                { updatedAt: { lt: cursor.updatedAt } },
                {
                  updatedAt: cursor.updatedAt,
                  id: { lt: cursor.id },
                },
              ],
            }
          : {}),
      },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      select: ORDER_FEED_SELECT,
    });
  }

  /** Per-status counts for the owner board, plus today/active aggregates. */
  async countByStatus(userId: string): Promise<{
    byStatus: { _id: string; count: number }[];
    today: number;
    active: number;
  }> {
    const uid = toUuidOrNull(userId);
    if (!uid) return { byStatus: [], today: 0, active: 0 };
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    const [rows, today, active] = await Promise.all([
      this.prisma.order.groupBy({
        by: ['status'],
        where: { userId: uid },
        _count: { _all: true },
      }),
      this.prisma.order.count({
        where: { userId: uid, createdAt: { gte: startOfDay } },
      }),
      this.prisma.order.count({
        where: {
          userId: uid,
          status: {
            in: ['pending', 'confirmed', 'preparing', 'ready', 'served'],
          },
        },
      }),
    ]);
    const byStatus = rows.map((row) => ({
      _id: row.status as string,
      count: row._count._all,
    }));
    return { byStatus, today, active };
  }

  /** Revenue aggregates for one owner across their own orders. */
  async revenueSummary(
    userId: string,
  ): Promise<{ total: number; today: number; active: number }> {
    const uid = toUuidOrNull(userId);
    if (!uid) return { total: 0, today: 0, active: 0 };
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    const nonCancelled: Prisma.OrderWhereInput = {
      userId: uid,
      status: { not: 'cancelled' },
    };
    const active: Prisma.OrderWhereInput = {
      userId: uid,
      status: { in: ['pending', 'confirmed', 'preparing', 'ready', 'served'] },
    };
    const [totalAgg, todayAgg, activeAgg] = await Promise.all([
      this.prisma.order.aggregate({
        where: nonCancelled,
        _sum: { total: true },
      }),
      this.prisma.order.aggregate({
        where: { ...nonCancelled, createdAt: { gte: startOfDay } },
        _sum: { total: true },
      }),
      this.prisma.order.aggregate({ where: active, _sum: { total: true } }),
    ]);
    return {
      total: totalAgg._sum.total ?? 0,
      today: todayAgg._sum.total ?? 0,
      active: activeAgg._sum.total ?? 0,
    };
  }

  /** Top-selling items by quantity for one owner. */
  async topItems(
    userId: string,
    limit: number,
  ): Promise<{ name: string; qty: number; revenue: number }[]> {
    const uid = toUuidOrNull(userId);
    if (!uid) return [];
    const rows = await this.prisma.orderItem.groupBy({
      by: ['nameSnapshot'],
      where: {
        order: { userId: uid, status: { not: 'cancelled' } },
      },
      _sum: { qty: true, lineTotal: true },
      orderBy: { _sum: { qty: 'desc' } },
      take: limit,
    });
    return rows.map((row) => ({
      name: row.nameSnapshot,
      qty: row._sum.qty ?? 0,
      revenue: row._sum.lineTotal ?? 0,
    }));
  }

  /**
   * Owner-scoped rows for the sales-trend chart, over the half-open range
   * `[from, to)`.
   *
   * ONE read serves both the window the owner is looking at and the
   * equal-length `previous` window in front of it: the service splits them in
   * memory, so a period comparison costs no second query. Both bounds are LOCAL
   * midnights, built the way `countByStatus` builds its own — the exclusive
   * upper bound closes today's bucket at midnight tonight instead of reading
   * into a day that has not happened.
   *
   * `status: { not: 'cancelled' }` is deliberately byte-identical to
   * `revenueSummary`: a cancelled order is revenue that never happened, so it
   * must reach neither a point, nor a total, nor the comparison window.
   *
   * The projection is the point of the method — this is the widest read in the
   * module and it runs on every dashboard mount.
   */
  async findTrendRows(
    userId: string,
    from: Date,
    to: Date,
  ): Promise<OrderTrendRow[]> {
    const uid = toUuidOrNull(userId);
    if (!uid) return [];
    return this.prisma.order.findMany({
      where: {
        userId: uid,
        status: { not: 'cancelled' },
        createdAt: { gte: from, lt: to },
      },
      select: { createdAt: true, status: true, total: true },
    });
  }
}
