import { randomUUID } from 'crypto';
import { OrderRepository } from './order.repository';

/**
 * Typed matcher helpers. `expect.any`/`expect.objectContaining` are typed
 * `any`, and assigning that into an expected object trips the strict
 * `no-unsafe-assignment` rule. The matcher itself is unchanged; only the
 * static type is `unknown`, which is what the comparison actually accepts.
 */
const anyValue = (type: unknown): unknown => expect.any(type);
const objectContaining = (expected: object): unknown =>
  expect.objectContaining(expected);

const ownerId = randomUUID();
const menuId = randomUUID();
const itemId = randomUUID();
const orderId = randomUUID();

function setup() {
  const order = {
    create: jest.fn(),
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    findMany: jest.fn().mockResolvedValue([]),
    count: jest.fn().mockResolvedValue(0),
    groupBy: jest.fn().mockResolvedValue([]),
    aggregate: jest.fn().mockResolvedValue({
      _sum: { total: null, paid: null },
      _count: { _all: 0 },
    }),
    update: jest.fn(),
    updateMany: jest.fn(),
  };
  const orderItem = { groupBy: jest.fn().mockResolvedValue([]) };
  const orderCounter = { upsert: jest.fn() };
  const orderStatusEntry = { create: jest.fn() };
  const orderStockDebit = {
    createMany: jest.fn(),
    deleteMany: jest.fn(),
  };
  const customerDebt = {
    findUnique: jest.fn().mockResolvedValue(null),
    findMany: jest.fn().mockResolvedValue([]),
    count: jest.fn().mockResolvedValue(0),
    aggregate: jest.fn().mockResolvedValue({
      _sum: { total: null, paid: null },
      _count: { _all: 0 },
    }),
    create: jest.fn(),
  };
  const $queryRaw = jest.fn().mockResolvedValue([]);
  // #215: the sweep reads the tenant window from the users table.
  const user = { findMany: jest.fn().mockResolvedValue([]) };
  // #198: the refund ledger.
  const orderRefund = {
    findUnique: jest.fn(),
    create: jest.fn(),
    aggregate: jest.fn().mockResolvedValue({
      _sum: { amount: null },
      _count: { _all: 0 },
    }),
  };
  // #310: the tender ledger.
  const orderTender = {
    findUnique: jest.fn(),
    findMany: jest.fn().mockResolvedValue([]),
    aggregate: jest.fn().mockResolvedValue({ _sum: { amount: null } }),
    groupBy: jest.fn().mockResolvedValue([]),
    create: jest.fn(),
  };
  // The debt-payment ledger.
  const debtPayment = {
    findUnique: jest.fn(),
    findFirst: jest.fn().mockResolvedValue(null),
    findMany: jest.fn().mockResolvedValue([]),
    create: jest.fn(),
  };
  const prisma: Record<string, unknown> = {
    order,
    orderItem,
    orderCounter,
    orderStatusEntry,
    orderStockDebit,
    customerDebt,
    orderRefund,
    orderTender,
    debtPayment,
    user,
    $queryRaw,
  };
  // Prisma's interactive form: run the callback with the same client, so the
  // tx delegates are the same mocks.
  prisma.$transaction = jest.fn((arg: unknown) => {
    if (typeof arg === 'function') {
      return (arg as (tx: unknown) => unknown)(prisma);
    }
    return Promise.all(arg as Promise<unknown>[]);
  });

  const repository = new OrderRepository(prisma as never);
  return {
    repository,
    prisma,
    order,
    orderItem,
    orderCounter,
    orderStatusEntry,
    orderStockDebit,
    customerDebt,
    orderRefund,
    orderTender,
    debtPayment,
    user,
    $queryRaw,
  };
}

/** One stored order row as the include returns it. */
function storedOrder(overrides: Record<string, unknown> = {}) {
  return {
    id: orderId,
    userId: ownerId,
    menuId,
    employeeId: null,
    cashRegisterId: null,
    orderNumber: 'A-1001',
    type: 'dine_in',
    table: '',
    customerName: 'علی',
    customerPhone: '',
    lang: 'fa',
    subtotal: 0,
    discount: 0,
    total: 0,
    status: 'pending',
    notes: '',
    etaMinutes: null,
    source: 'qr',
    paymentMethod: null,
    cancelReason: '',
    cancelToken: 'token',
    createdAt: new Date('2026-01-01T10:00:00.000Z'),
    updatedAt: new Date('2026-01-01T10:00:00.000Z'),
    items: [],
    statusHistory: [],
    stockDebit: [],
    ...overrides,
  };
}

function createInput(overrides: Record<string, unknown> = {}) {
  return {
    userId: ownerId,
    menuId,
    orderNumber: 'A-1001',
    type: 'dine_in',
    table: 'T-4',
    customerName: 'علی',
    customerPhone: '',
    lang: 'fa',
    items: [
      {
        menuItemId: itemId,
        nameSnapshot: 'برگر',
        unitPriceSnapshot: 150000,
        qty: 2,
        lineTotal: 300000,
        selectedOptions: [
          { groupName: 'Size', optionName: 'Large', priceDelta: 50000 },
        ],
      },
    ],
    subtotal: 300000,
    discount: 0,
    // #309: frozen receipt breakdown, integer Rial.
    serviceCharge: 0,
    tax: 0,
    tip: 0,
    total: 300000,
    status: 'pending',
    notes: '',
    source: 'qr',
    cancelReason: '',
    cancelToken: 'token',
    ...overrides,
  } as never;
}

/** One refund ledger row as Prisma returns it (#198). */
function refundRow(overrides: Record<string, unknown> = {}) {
  return {
    id: randomUUID(),
    orderId,
    userId: ownerId,
    amount: 25000,
    reason: '',
    actorId: ownerId,
    actorRole: 'user',
    idempotencyKey: 'refund-1',
    refundedAfter: 25000,
    stockReversed: false,
    createdAt: new Date('2026-01-01T10:00:00.000Z'),
    ...overrides,
  };
}

/** One tender ledger row as Prisma returns it (#310). */
function tenderRow(overrides: Record<string, unknown> = {}) {
  return {
    id: randomUUID(),
    orderId,
    userId: ownerId,
    method: 'cash',
    amount: 25000,
    paidAt: new Date('2026-01-01T10:00:00.000Z'),
    gatewayRef: null,
    idempotencyKey: 'tender-1',
    actorId: ownerId,
    actorRole: 'user',
    createdAt: new Date('2026-01-01T10:00:00.000Z'),
    ...overrides,
  };
}

describe('OrderRepository', () => {
  describe('nextOrderNumber', () => {
    it('allocates the per-owner sequence with one atomic increment', async () => {
      const ctx = setup();
      ctx.orderCounter.upsert.mockResolvedValue({ seq: 1 });

      const number = await ctx.repository.nextOrderNumber(ownerId);

      expect(number).toBe('A-1001');
      expect(ctx.prisma.$transaction).toHaveBeenCalledTimes(1);
      // The upsert is the concurrency guarantee: insert-once, increment after,
      // in one statement PostgreSQL serializes on the counter row.
      expect(ctx.orderCounter.upsert).toHaveBeenCalledWith({
        where: { userId: ownerId },
        create: { userId: ownerId, seq: 1 },
        update: { seq: { increment: 1 } },
        select: { seq: true },
      });
    });

    it('never mints the same number for two concurrent creations', async () => {
      const ctx = setup();
      ctx.orderCounter.upsert
        .mockResolvedValueOnce({ seq: 1 })
        .mockResolvedValueOnce({ seq: 2 });

      const first = await ctx.repository.nextOrderNumber(ownerId);
      const second = await ctx.repository.nextOrderNumber(ownerId);

      expect([first, second]).toEqual(['A-1001', 'A-1002']);
      // Each allocation is an increment, never a read-then-write: there is no
      // other delegate the number could have been derived from.
      expect(ctx.orderCounter.upsert).toHaveBeenCalledTimes(2);
      expect(ctx.prisma.$transaction).toHaveBeenCalledTimes(2);
    });
  });

  describe('create', () => {
    it('writes the order, its lines and their option snapshots in one nested create', async () => {
      const ctx = setup();
      const created = storedOrder();
      ctx.order.create.mockResolvedValue(created);

      const result = await ctx.repository.create(createInput());

      expect(result).toBe(created);
      const args = (
        ctx.order.create.mock.calls[0] as unknown as unknown[]
      )[0] as {
        data: Record<string, unknown> & {
          items: {
            create: {
              sortOrder: number;
              selectedOptions: {
                create: { groupName: string; priceDelta: number }[];
              };
            }[];
          };
        };
        include: Record<string, unknown>;
      };
      expect(args.data).toMatchObject({
        userId: ownerId,
        menuId,
        orderNumber: 'A-1001',
        type: 'dine_in',
        status: 'pending',
        source: 'qr',
        cancelToken: 'token',
        subtotal: 300000,
        total: 300000,
      });
      // Child tables carry an explicit order — array position is not a thing
      // in PostgreSQL.
      expect(args.data.items.create).toHaveLength(1);
      expect(args.data.items.create[0]).toMatchObject({
        menuItemId: itemId,
        nameSnapshot: 'برگر',
        unitPriceSnapshot: 150000,
        qty: 2,
        lineTotal: 300000,
        sortOrder: 0,
      });
      expect(args.data.items.create[0].selectedOptions.create).toEqual([
        { groupName: 'Size', optionName: 'Large', priceDelta: 50000 },
      ]);
      // The order is born pending with no history: nothing is invented.
      expect(args.data).not.toHaveProperty('statusHistory');
      // Reads keep the frozen line order.
      expect(args.include).toMatchObject({
        items: { orderBy: { sortOrder: 'asc' } },
      });
    });

    it('omits an absent cashier binding instead of writing nulls explicitly', async () => {
      const ctx = setup();
      ctx.order.create.mockResolvedValue(storedOrder());

      await ctx.repository.create(createInput());

      const data = (
        (ctx.order.create.mock.calls[0] as unknown as unknown[])[0] as {
          data: Record<string, unknown>;
        }
      ).data;
      expect(data).not.toHaveProperty('employeeId');
      expect(data).not.toHaveProperty('cashRegisterId');
      expect(data).not.toHaveProperty('paymentMethod');
      expect(data).not.toHaveProperty('customerId');
      expect(data).not.toHaveProperty('discountCode');
      expect(data).not.toHaveProperty('discountCodeId');
    });

    it('writes the promo snapshot and its reservation link', async () => {
      const ctx = setup();
      ctx.order.create.mockResolvedValue(storedOrder());
      const discountCodeId = randomUUID();

      await ctx.repository.create(
        createInput({ discountCode: 'WELCOME10', discountCodeId }),
      );

      const data = (
        (ctx.order.create.mock.calls[0] as unknown as unknown[])[0] as {
          data: Record<string, unknown>;
        }
      ).data;
      expect(data.discountCode).toBe('WELCOME10');
      expect(data.discountCodeId).toBe(discountCodeId);
    });

    it('attaches a resolved customerId to the order write', async () => {
      const ctx = setup();
      ctx.order.create.mockResolvedValue(storedOrder());
      const customerId = randomUUID();

      await ctx.repository.create(createInput({ customerId }));

      const data = (
        (ctx.order.create.mock.calls[0] as unknown as unknown[])[0] as {
          data: Record<string, unknown>;
        }
      ).data;
      expect(data.customerId).toBe(customerId);
    });

    it('freezes the receipt breakdown on the order', async () => {
      const ctx = setup();
      ctx.order.create.mockResolvedValue(storedOrder());
      const breakdown = {
        subtotal: 200000,
        discount: 0,
        serviceCharge: 20000,
        tax: 20000,
        tip: 5000,
        total: 245000,
      };

      await ctx.repository.create(createInput(breakdown));

      const data = (
        (ctx.order.create.mock.calls[0] as unknown as unknown[])[0] as {
          data: Record<string, unknown>;
        }
      ).data;
      // The three columns are part of the order row, not recomputed on read:
      // a later rate change must never rewrite an old receipt.
      expect(data).toMatchObject(breakdown);
    });
  });

  describe('findById', () => {
    it('treats a malformed id as absent without querying', async () => {
      const ctx = setup();

      await expect(ctx.repository.findById('nope')).resolves.toBeNull();
      expect(ctx.order.findUnique).not.toHaveBeenCalled();
    });

    it('reads the order with its child tables in their stored order', async () => {
      const ctx = setup();
      const row = storedOrder();
      ctx.order.findUnique.mockResolvedValue(row);

      const result = await ctx.repository.findById(orderId);

      expect(result).toBe(row);
      const args = (
        ctx.order.findUnique.mock.calls[0] as unknown as unknown[]
      )[0] as {
        where: Record<string, unknown>;
        include: Record<string, unknown>;
      };
      expect(args.where).toEqual({ id: orderId });
      expect(args.include).toMatchObject({
        items: {
          orderBy: { sortOrder: 'asc' },
          include: { selectedOptions: { orderBy: anyValue(Array) } },
        },
        statusHistory: { orderBy: anyValue(Array) },
        stockDebit: { orderBy: { id: 'asc' } },
      });
    });

    it('returns null for a well-formed unknown id', async () => {
      const ctx = setup();
      ctx.order.findUnique.mockResolvedValue(null);

      await expect(ctx.repository.findById(randomUUID())).resolves.toBeNull();
    });
  });

  describe('findOwnedById', () => {
    it('puts the tenant filter in the where clause', async () => {
      const ctx = setup();
      ctx.order.findFirst.mockResolvedValue(storedOrder());

      await ctx.repository.findOwnedById(ownerId, orderId);

      const args = (
        ctx.order.findFirst.mock.calls[0] as unknown as unknown[]
      )[0] as {
        where: Record<string, unknown>;
      };
      // A foreign order is absent: ownership is never a read-then-compare.
      expect(args.where).toEqual({ id: orderId, userId: ownerId });
    });

    it('does not query at all when either id is malformed', async () => {
      const ctx = setup();

      await expect(
        ctx.repository.findOwnedById('nope', orderId),
      ).resolves.toBeNull();
      await expect(
        ctx.repository.findOwnedById(ownerId, 'nope'),
      ).resolves.toBeNull();
      expect(ctx.order.findFirst).not.toHaveBeenCalled();
    });
  });

  describe('customer debt ledger (#152)', () => {
    it('returns null for a malformed order id without touching the ledger', async () => {
      const ctx = setup();

      await expect(
        ctx.repository.findDebtByOrderId('nope'),
      ).resolves.toBeNull();
      expect(ctx.customerDebt.findUnique).not.toHaveBeenCalled();
    });

    it('reads the single row by its unique order id', async () => {
      const ctx = setup();
      ctx.customerDebt.findUnique.mockResolvedValue(null);

      await ctx.repository.findDebtByOrderId(orderId);

      expect(ctx.customerDebt.findUnique).toHaveBeenCalledWith({
        where: { orderId },
      });
    });

    it('opens exactly one row per credit order', async () => {
      const ctx = setup();
      ctx.customerDebt.create.mockResolvedValue({
        id: randomUUID(),
        userId: ownerId,
        orderId,
        customerPhone: '09123456789',
        total: 360000,
        paid: 0,
      });

      await ctx.repository.createDebt({
        userId: ownerId,
        orderId,
        customerPhone: '09123456789',
        total: 360000,
      });

      expect(ctx.customerDebt.create).toHaveBeenCalledWith({
        data: {
          userId: ownerId,
          orderId,
          customerPhone: '09123456789',
          total: 360000,
        },
      });
    });

    it('carries the CRM customerId onto the ledger row when one was resolved', async () => {
      const ctx = setup();
      ctx.customerDebt.create.mockResolvedValue({
        id: randomUUID(),
        userId: ownerId,
        orderId,
        customerPhone: '09123456789',
        total: 360000,
        paid: 0,
      });
      const customerId = randomUUID();

      await ctx.repository.createDebt({
        userId: ownerId,
        orderId,
        customerPhone: '09123456789',
        total: 360000,
        customerId,
      });

      expect(ctx.customerDebt.create).toHaveBeenCalledWith({
        data: {
          userId: ownerId,
          orderId,
          customerPhone: '09123456789',
          total: 360000,
          customerId,
        },
      });
    });

    it('returns the existing row when a raced hook loses the unique constraint', async () => {
      const ctx = setup();
      const existing = {
        id: randomUUID(),
        userId: ownerId,
        orderId,
        customerPhone: '09123456789',
        total: 360000,
        paid: 0,
      };
      ctx.customerDebt.create.mockRejectedValue({ code: 'P2002' });
      ctx.customerDebt.findUnique.mockResolvedValue(existing);

      const result = await ctx.repository.createDebt({
        userId: ownerId,
        orderId,
        customerPhone: '09123456789',
        total: 360000,
      });

      expect(result).toBe(existing);
      // The loser never inserts a second row: it reads the winner's row.
      expect(ctx.customerDebt.create).toHaveBeenCalledTimes(1);
      expect(ctx.customerDebt.findUnique).toHaveBeenCalledWith({
        where: { orderId },
      });
    });

    it('scopes the debt list to the owner, newest first, with pagination + join', async () => {
      const ctx = setup();

      await ctx.repository.listDebts(ownerId);

      expect(ctx.customerDebt.findMany).toHaveBeenCalledWith({
        where: {
          userId: ownerId,
          // A cancelled order's row is void: it must not consume the window.
          order: { status: { not: 'cancelled' } },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: 0,
        take: 20,
        include: {
          order: {
            select: {
              customerName: true,
              orderNumber: true,
              status: true,
              createdAt: true,
            },
          },
        },
      });
    });

    it('narrows the ledger to one customer by id only, never by phone', async () => {
      const ctx = setup();
      const customerId = randomUUID();

      await ctx.repository.listDebts(ownerId, {
        customerId,
      });

      const args = (
        ctx.customerDebt.findMany.mock.calls[0] as unknown as unknown[]
      )[0] as { where: { AND: unknown[]; userId: string } };
      expect(args.where.userId).toBe(ownerId);
      expect(args.where.AND).toEqual([{ customerId }]);
    });

    it('scopes the totals aggregate to the one customer when an id is given', async () => {
      const ctx = setup();
      const customerId = randomUUID();

      await ctx.repository.listDebts(ownerId, { customerId });

      const aggregateArgs = (
        ctx.customerDebt.aggregate.mock.calls[0] as unknown as unknown[]
      )[0] as { where: Record<string, unknown> };
      // Totals follow the customer scope: the profile balance is this
      // customer's ledger, not the owner's whole book.
      expect(aggregateArgs.where).toMatchObject({ customerId });
      const totalsCall = ctx.$queryRaw.mock.calls[0] as unknown[];
      // The customer scope rides in as a nested Prisma fragment, so flatten
      // the Sql values the mock received instead of only the outer strings.
      const fragments = (totalsCall.slice(1) as { sql?: unknown }[])
        .filter((value) => typeof value?.sql === 'string')
        .map((value) => value.sql as string)
        .join(' ');
      expect(fragments).toContain('"customerId" =');
      expect(JSON.stringify(totalsCall.slice(1))).toContain(customerId);
    });

    it('pages open debts through the paid<total raw read, then loads those rows', async () => {
      const ctx = setup();
      const debtId = randomUUID();
      ctx.$queryRaw
        .mockResolvedValueOnce([{ id: debtId }]) // status page ids
        .mockResolvedValueOnce([{ c: 1 }]) // status count
        .mockResolvedValueOnce([
          {
            openCount: 3,
            debtorsCount: 2,
            unlinkedOpenCount: 1,
            unlinkedDebtorsCount: 1,
          },
        ]); // totals

      const result = await ctx.repository.listDebts(ownerId, {
        status: 'open',
        page: 1,
        limit: 20,
      });

      expect(result.total).toBe(1);
      expect(result.totals.openCount).toBe(3);
      // Distinct linked customers, not phones: two phones of one customer
      // are one debtor, and an unlinked row never inflates this count.
      expect(result.totals.debtorsCount).toBe(2);
      expect(result.totals.unlinkedOpenCount).toBe(1);
      expect(result.totals.unlinkedDebtorsCount).toBe(1);
      const totalsCall = ctx.$queryRaw.mock.calls[2] as unknown[];
      const sql = (totalsCall[0] as string[]).join('?');
      expect(sql).toContain('COUNT(DISTINCT d."customerId")');
      expect(sql).toContain('d."customerId" IS NULL');
      expect(sql).toContain('COUNT(DISTINCT d."customerPhone")');
      const args = (
        ctx.customerDebt.findMany.mock.calls[0] as unknown as unknown[]
      )[0] as { where: { id: { in: string[] } }; skip?: number };
      expect(args.where.id.in).toEqual([debtId]);
      expect(args.skip).toBeUndefined();
      expect(ctx.customerDebt.count).not.toHaveBeenCalled();
    });

    it('narrows the ledger, its count and its totals to the employee registers', async () => {
      const ctx = setup();
      const registerId = randomUUID();

      await ctx.repository.listDebts(ownerId, {
        cashRegisterIds: [registerId],
      });

      const scopedOrder = {
        status: { not: 'cancelled' },
        cashRegisterId: { in: [registerId] },
      };
      const findManyArgs = (
        ctx.customerDebt.findMany.mock.calls[0] as unknown as unknown[]
      )[0] as { where: { order: unknown } };
      const countArgs = (
        ctx.customerDebt.count.mock.calls[0] as unknown as unknown[]
      )[0] as { where: { order: unknown } };
      const aggregateArgs = (
        ctx.customerDebt.aggregate.mock.calls[0] as unknown as unknown[]
      )[0] as { where: { order: unknown } };
      // The page, the count and the independent totals all share the scope;
      // otherwise the balance would leak the whole tenant.
      expect(findManyArgs.where.order).toEqual(scopedOrder);
      expect(countArgs.where.order).toEqual(scopedOrder);
      expect(aggregateArgs.where.order).toEqual(scopedOrder);
    });

    it('keeps the employee scope when the ledger is searched', async () => {
      const ctx = setup();
      const registerId = randomUUID();

      await ctx.repository.listDebts(ownerId, {
        search: '0912',
        cashRegisterIds: [registerId],
      });

      // The search OR branches sit next to the order relation filter; the
      // scope must survive the merge on the page, the count AND the totals.
      const findManyArgs = (
        ctx.customerDebt.findMany.mock.calls[0] as unknown as unknown[]
      )[0] as { where: { order: { cashRegisterId: { in: string[] } } } };
      const countArgs = (
        ctx.customerDebt.count.mock.calls[0] as unknown as unknown[]
      )[0] as { where: { order: { cashRegisterId: { in: string[] } } } };
      const aggregateArgs = (
        ctx.customerDebt.aggregate.mock.calls[0] as unknown as unknown[]
      )[0] as { where: { order: { cashRegisterId: { in: string[] } } } };
      expect(findManyArgs.where.order.cashRegisterId).toEqual({
        in: [registerId],
      });
      expect(countArgs.where.order.cashRegisterId).toEqual({
        in: [registerId],
      });
      expect(aggregateArgs.where.order.cashRegisterId).toEqual({
        in: [registerId],
      });
    });

    it('matches no debt when the employee has no register', async () => {
      const ctx = setup();

      await ctx.repository.listDebts(ownerId, { cashRegisterIds: [] });

      const findManyArgs = (
        ctx.customerDebt.findMany.mock.calls[0] as unknown as unknown[]
      )[0] as { where: { order: { cashRegisterId: { in: string[] } } } };
      // An empty scope must stay `in: []` (matches nothing), never be dropped.
      expect(findManyArgs.where.order.cashRegisterId).toEqual({ in: [] });
    });

    it('increments paid with one guarded, parameterized statement', async () => {
      const ctx = setup();
      const updated = {
        id: randomUUID(),
        userId: ownerId,
        orderId,
        customerPhone: '09123456789',
        total: 360000,
        paid: 150000,
      };
      ctx.$queryRaw.mockResolvedValue([updated]);

      const result = await ctx.repository.incrementDebtPaid(
        orderId,
        ownerId,
        50000,
      );

      expect(result).toBe(updated);
      expect(ctx.$queryRaw).toHaveBeenCalledTimes(1);
      const call = ctx.$queryRaw.mock.calls[0] as unknown[];
      // Tagged-template parameters: the amount and both ids are bind values,
      // never interpolated into the statement.
      expect(call.slice(1)).toEqual([50000, orderId, ownerId, 50000]);
      // The guard also refuses to record a payment for a cancelled order.
      const sql = (call[0] as string[]).join('?');
      expect(sql).toContain('EXISTS');
      expect(sql).toContain("o.status <> 'cancelled'");
      // The returned row carries the CRM link the payment ledger copies.
      expect(sql).toContain('"customerId"');
    });

    it('refuses to run an unguarded increment for a malformed id or amount', async () => {
      const ctx = setup();

      await expect(
        ctx.repository.incrementDebtPaid('nope', ownerId, 1000),
      ).resolves.toBeNull();
      await expect(
        ctx.repository.incrementDebtPaid(orderId, 'nope', 1000),
      ).resolves.toBeNull();
      await expect(
        ctx.repository.incrementDebtPaid(orderId, ownerId, 0),
      ).resolves.toBeNull();
      await expect(
        ctx.repository.incrementDebtPaid(orderId, ownerId, 10.5),
      ).resolves.toBeNull();
      expect(ctx.$queryRaw).not.toHaveBeenCalled();
    });

    it('returns null when the guarded update matches no row', async () => {
      const ctx = setup();
      ctx.$queryRaw.mockResolvedValue([]);

      await expect(
        ctx.repository.incrementDebtPaid(orderId, ownerId, 50000),
      ).resolves.toBeNull();
    });

    it('runs the guarded increment on the caller transaction when one is given', async () => {
      const ctx = setup();
      const txQueryRaw = jest.fn().mockResolvedValue([]);
      const tx = { $queryRaw: txQueryRaw } as never;

      await ctx.repository.incrementDebtPaid(orderId, ownerId, 50000, tx);

      // The settlement joins the transaction so its audit row can commit with it.
      expect(txQueryRaw).toHaveBeenCalledTimes(1);
      expect(ctx.$queryRaw).not.toHaveBeenCalled();
    });
  });

  describe('debt payment ledger', () => {
    /** One payment row as Prisma returns it. */
    function paymentRow(overrides: Record<string, unknown> = {}) {
      return {
        id: randomUUID(),
        userId: ownerId,
        debtId: randomUUID(),
        orderId,
        customerId: null,
        amount: 50000,
        method: 'cash',
        idempotencyKey: 'settle-1',
        actorId: ownerId,
        paidAfter: 150000,
        balanceAfter: 210000,
        createdAt: new Date('2026-01-01T10:00:00.000Z'),
        ...overrides,
      };
    }

    it('reads the winner row by the (orderId, key) pair scoped to the tenant', async () => {
      const ctx = setup();
      const row = paymentRow();
      ctx.debtPayment.findFirst.mockResolvedValue(row);

      const result = await ctx.repository.findDebtPaymentByKey(
        ownerId,
        orderId,
        'settle-1',
      );

      expect(result).toBe(row);
      // Tenant scope is in the where: another business's key is invisible
      // here, never a replay (or a 409) across tenants.
      expect(ctx.debtPayment.findFirst).toHaveBeenCalledWith({
        where: { orderId, idempotencyKey: 'settle-1', userId: ownerId },
      });
      expect(ctx.debtPayment.findUnique).not.toHaveBeenCalled();
    });

    it('returns null for another tenant\u2019s key — the userId predicate excludes it', async () => {
      const ctx = setup();
      const foreignOwnerId = randomUUID();
      ctx.debtPayment.findFirst.mockResolvedValue(null);

      const result = await ctx.repository.findDebtPaymentByKey(
        foreignOwnerId,
        orderId,
        'settle-1',
      );

      expect(result).toBeNull();
      expect(ctx.debtPayment.findFirst).toHaveBeenCalledWith({
        where: {
          orderId,
          idempotencyKey: 'settle-1',
          userId: foreignOwnerId,
        },
      });
    });

    it('never queries for a malformed tenant/order id or an empty key', async () => {
      const ctx = setup();

      await expect(
        ctx.repository.findDebtPaymentByKey('nope', orderId, 'settle-1'),
      ).resolves.toBeNull();
      await expect(
        ctx.repository.findDebtPaymentByKey(ownerId, 'nope', 'settle-1'),
      ).resolves.toBeNull();
      await expect(
        ctx.repository.findDebtPaymentByKey(ownerId, orderId, ''),
      ).resolves.toBeNull();
      expect(ctx.debtPayment.findFirst).not.toHaveBeenCalled();
      expect(ctx.debtPayment.findUnique).not.toHaveBeenCalled();
    });

    it('appends one payment with its frozen after-balances on the caller transaction', async () => {
      const ctx = setup();
      const debtId = randomUUID();
      const customerId = randomUUID();
      const row = paymentRow({ debtId, customerId });
      ctx.debtPayment.create.mockResolvedValue(row);
      const tx = { debtPayment: ctx.debtPayment } as never;

      const result = await ctx.repository.createDebtPayment(
        {
          userId: ownerId,
          debtId,
          orderId,
          customerId,
          amount: 50000,
          method: 'cash',
          idempotencyKey: 'settle-1',
          actorId: ownerId,
          paidAfter: 150000,
          balanceAfter: 210000,
        },
        tx,
      );

      expect(result).toBe(row);
      expect(ctx.debtPayment.create).toHaveBeenCalledWith({
        data: {
          userId: ownerId,
          debtId,
          orderId,
          customerId,
          amount: 50000,
          method: 'cash',
          idempotencyKey: 'settle-1',
          actorId: ownerId,
          paidAfter: 150000,
          balanceAfter: 210000,
        },
      });
    });

    it('stores SQL NULLs for a legacy/mobile settle without method or key', async () => {
      const ctx = setup();
      ctx.debtPayment.create.mockResolvedValue(paymentRow({ method: null }));

      await ctx.repository.createDebtPayment({
        userId: ownerId,
        debtId: randomUUID(),
        orderId,
        amount: 50000,
        paidAfter: 150000,
        balanceAfter: 210000,
      });

      const args = (
        ctx.debtPayment.create.mock.calls[0] as unknown as unknown[]
      )[0] as { data: Record<string, unknown> };
      expect(args.data.method).toBeNull();
      expect(args.data.idempotencyKey).toBeNull();
      expect(args.data.customerId).toBeNull();
      expect(args.data.actorId).toBeNull();
    });

    it('lists one debt payments oldest first, scoped to the tenant', async () => {
      const ctx = setup();
      const debtId = randomUUID();
      const rows = [paymentRow({ debtId }), paymentRow({ debtId })];
      ctx.debtPayment.findMany.mockResolvedValue(rows);

      const result = await ctx.repository.listDebtPayments(ownerId, debtId);

      expect(result).toBe(rows);
      expect(ctx.debtPayment.findMany).toHaveBeenCalledWith({
        where: { debtId, userId: ownerId },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
    });

    it('lists nothing for a malformed tenant or debt id without querying', async () => {
      const ctx = setup();

      await expect(
        ctx.repository.listDebtPayments(ownerId, 'nope'),
      ).resolves.toEqual([]);
      await expect(
        ctx.repository.listDebtPayments('nope', randomUUID()),
      ).resolves.toEqual([]);
      expect(ctx.debtPayment.findMany).not.toHaveBeenCalled();
    });
  });

  describe('applyStatusChange', () => {
    it('guards the status write with the read status, then writes history and debits', async () => {
      const ctx = setup();
      ctx.order.updateMany.mockResolvedValue({ count: 1 });
      ctx.order.findUnique.mockResolvedValue(
        storedOrder({ status: 'confirmed' }),
      );

      const result = await ctx.repository.applyStatusChange(orderId, ownerId, {
        status: 'confirmed',
        from: 'pending',
        history: {
          from: 'pending',
          to: 'confirmed',
          at: new Date('2026-01-01T10:00:00.000Z'),
          by: ownerId,
          note: 'ok',
        },
        appendDebits: [
          {
            inventoryItemId: randomUUID(),
            batchId: randomUUID(),
            qtyBase: 200,
            unitCost: 0.1,
            saleReferenceId: 'sale-1',
          },
        ],
      });

      const args = (
        ctx.order.updateMany.mock.calls[0] as unknown as unknown[]
      )[0] as {
        where: Record<string, unknown>;
        data: Record<string, unknown>;
      };
      // Ownership and the status the caller read are both in the write: a
      // concurrent move matches nothing.
      expect(args.where).toEqual({
        id: orderId,
        userId: ownerId,
        status: 'pending',
      });
      expect(args.data.status).toBe('confirmed');
      expect(ctx.orderStatusEntry.create).toHaveBeenCalledWith({
        data: {
          orderId,
          from: 'pending',
          to: 'confirmed',
          at: new Date('2026-01-01T10:00:00.000Z'),
          by: ownerId,
          note: 'ok',
        },
      });
      const debits = (
        ctx.orderStockDebit.createMany.mock.calls[0] as unknown as unknown[]
      )[0] as { data: Record<string, unknown>[] };
      expect(debits.data).toHaveLength(1);
      expect(debits.data[0]).toMatchObject({
        orderId,
        qtyBase: 200,
        unitCost: 0.1,
        saleReferenceId: 'sale-1',
      });
      expect(ctx.order.update).not.toHaveBeenCalled();
      expect(result?.status).toBe('confirmed');
    });

    it('clears every recorded debit only after a matched cancellation', async () => {
      const ctx = setup();
      ctx.order.updateMany.mockResolvedValue({ count: 1 });
      ctx.order.findUnique.mockResolvedValue(
        storedOrder({ status: 'cancelled' }),
      );

      await ctx.repository.applyStatusChange(orderId, ownerId, {
        status: 'cancelled',
        from: 'confirmed',
        history: {
          from: 'confirmed',
          to: 'cancelled',
          at: new Date(),
          by: 'customer',
          note: '',
        },
        cancelReason: 'wrong order',
        clearDebits: true,
      });

      const args = (
        ctx.order.updateMany.mock.calls[0] as unknown as unknown[]
      )[0] as { data: Record<string, unknown> };
      expect(args.data).toMatchObject({
        status: 'cancelled',
        cancelReason: 'wrong order',
      });
      expect(args.data).not.toHaveProperty('stockDebit');
      expect(ctx.orderStockDebit.deleteMany).toHaveBeenCalledWith({
        where: { orderId },
      });
      expect(ctx.orderStockDebit.createMany).not.toHaveBeenCalled();
    });

    it('returns null and writes nothing when the status already moved', async () => {
      const ctx = setup();
      ctx.order.updateMany.mockResolvedValue({ count: 0 });

      await expect(
        ctx.repository.applyStatusChange(orderId, ownerId, {
          status: 'confirmed',
          from: 'pending',
          history: {
            from: 'pending',
            to: 'confirmed',
            at: new Date(),
            by: ownerId,
            note: '',
          },
          appendDebits: [
            {
              inventoryItemId: randomUUID(),
              batchId: randomUUID(),
              qtyBase: 200,
              unitCost: 0.1,
              saleReferenceId: 'sale-1',
            },
          ],
        }),
      ).resolves.toBeNull();
      // The loser must not record history, debits, or a read-back.
      expect(ctx.orderStatusEntry.create).not.toHaveBeenCalled();
      expect(ctx.orderStockDebit.createMany).not.toHaveBeenCalled();
      expect(ctx.orderStockDebit.deleteMany).not.toHaveBeenCalled();
      expect(ctx.order.findUnique).not.toHaveBeenCalled();
    });

    it('does not query for a malformed id', async () => {
      const ctx = setup();

      await expect(
        ctx.repository.applyStatusChange('nope', ownerId, {
          status: 'confirmed',
          from: 'pending',
          history: {
            from: 'pending',
            to: 'confirmed',
            at: new Date(),
            by: ownerId,
            note: '',
          },
        }),
      ).resolves.toBeNull();
      expect(ctx.order.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('findByUser', () => {
    it('matches a search term literally on the four wire fields', async () => {
      const ctx = setup();

      // An unbalanced `(` used to throw inside `new RegExp` -> 500. With a
      // parameterized `contains` it is just a character to match.
      const result = await ctx.repository.findByUser(ownerId, {
        search: '(',
      });

      expect(result).toEqual({ orders: [], total: 0 });
      const args = (
        ctx.order.findMany.mock.calls[0] as unknown as unknown[]
      )[0] as {
        where: { OR: Record<string, unknown>[] };
      };
      expect(args.where.OR).toEqual([
        { orderNumber: { contains: '(', mode: 'insensitive' } },
        { customerName: { contains: '(', mode: 'insensitive' } },
        { customerPhone: { contains: '(', mode: 'insensitive' } },
        { table: { contains: '(', mode: 'insensitive' } },
      ]);
      // No user-supplied string can become a pattern.
      expect(JSON.stringify(args.where)).not.toContain('RegExp');
    });

    it('leaves the query untouched when no search term is given', async () => {
      const ctx = setup();

      await ctx.repository.findByUser(ownerId, { status: 'pending' });

      const where = (
        (ctx.order.findMany.mock.calls[0] as unknown as unknown[])[0] as {
          where: Record<string, unknown>;
        }
      ).where;
      expect(where.OR).toBeUndefined();
      expect(where.status).toBe('pending');
      expect(where.userId).toBe(ownerId);
      // The count must use the same filter, or the page metadata lies.
      expect(ctx.order.count).toHaveBeenCalledWith({ where });
    });

    it('filters by several statuses with one `in` list on page and count alike', async () => {
      const ctx = setup();

      await ctx.repository.findByUser(ownerId, {
        statuses: ['pending', 'confirmed'],
      });

      const where = (
        (ctx.order.findMany.mock.calls[0] as unknown as unknown[])[0] as {
          where: Record<string, unknown>;
        }
      ).where;
      expect(where.status).toEqual({ in: ['pending', 'confirmed'] });
      expect(where.userId).toBe(ownerId);
      // The count must use the same filter, or the page metadata lies.
      expect(ctx.order.count).toHaveBeenCalledWith({ where });
    });

    it('lets a non-empty statuses list override the single status', async () => {
      const ctx = setup();

      // POS scope presets send exactly one of the two; when both arrive the
      // multi-status list wins instead of silently AND-ing into a narrower set.
      await ctx.repository.findByUser(ownerId, {
        status: 'completed',
        statuses: ['pending', 'confirmed'],
      });

      const where = (
        (ctx.order.findMany.mock.calls[0] as unknown as unknown[])[0] as {
          where: Record<string, unknown>;
        }
      ).where;
      expect(where.status).toEqual({ in: ['pending', 'confirmed'] });
      expect(ctx.order.count).toHaveBeenCalledWith({ where });
    });

    it('keeps the single-status equality when statuses is absent or empty', async () => {
      const ctx = setup();

      await ctx.repository.findByUser(ownerId, {
        status: 'pending',
        statuses: [],
      });

      const where = (
        (ctx.order.findMany.mock.calls[0] as unknown as unknown[])[0] as {
          where: Record<string, unknown>;
        }
      ).where;
      expect(where.status).toBe('pending');
      expect(ctx.order.count).toHaveBeenCalledWith({ where });
    });

    it('narrows to one customer by id only, ANDed with the search OR', async () => {
      const ctx = setup();
      const customerId = randomUUID();

      await ctx.repository.findByUser(ownerId, {
        search: 'A-10',
        customerId,
      });

      const where = (
        (ctx.order.findMany.mock.calls[0] as unknown as unknown[])[0] as {
          where: { AND: unknown[]; OR: unknown[] };
        }
      ).where;
      expect(where.AND).toEqual([{ customerId }]);
      // Orders sharing only the phone are not this customer's orders.
      expect(JSON.stringify(where.AND)).not.toContain('customerPhone');
      // The search OR survives next to the customer AND.
      expect(where.OR).toHaveLength(4);
    });

    it('filters by cash register, employee and payment method', async () => {
      const ctx = setup();
      const cashRegisterId = randomUUID();
      const employeeId = randomUUID();

      await ctx.repository.findByUser(ownerId, {
        cashRegisterId,
        employeeId,
        paymentMethod: 'card',
      });

      const where = (
        (ctx.order.findMany.mock.calls[0] as unknown as unknown[])[0] as {
          where: Record<string, unknown>;
        }
      ).where;
      expect(where).toMatchObject({
        userId: ownerId,
        cashRegisterId,
        employeeId,
        paymentMethod: 'card',
      });
    });

    it('bounds the window with from/to, closing a bare date at local end of day', async () => {
      const ctx = setup();

      await ctx.repository.findByUser(ownerId, {
        from: '2026-09-01',
        to: '2026-09-30',
      });

      const where = (
        (ctx.order.findMany.mock.calls[0] as unknown as unknown[])[0] as {
          where: { createdAt: { gte: Date; lte: Date } };
        }
      ).where;
      // Bare dates are LOCAL days, never UTC midnights.
      expect(where.createdAt.gte).toEqual(new Date(2026, 8, 1, 0, 0, 0, 0));
      expect(where.createdAt.lte).toEqual(
        new Date(2026, 8, 30, 23, 59, 59, 999),
      );
    });

    it('covers the whole local day when from and to are the same bare date', async () => {
      const ctx = setup();

      await ctx.repository.findByUser(ownerId, {
        from: '2026-09-01',
        to: '2026-09-01',
      });

      const { createdAt } = (
        (ctx.order.findMany.mock.calls[0] as unknown as unknown[])[0] as {
          where: { createdAt: { gte: Date; lte: Date } };
        }
      ).where;
      // The reported loss: an order placed at 00:30 local is inside the day.
      expect(createdAt.gte.getTime()).toBeLessThanOrEqual(
        new Date(2026, 8, 1, 0, 30).getTime(),
      );
      expect(createdAt.lte.getTime()).toBeGreaterThanOrEqual(
        new Date(2026, 8, 1, 23, 30).getTime(),
      );
    });

    it('keeps a full date-time bound as the exact instant', async () => {
      const ctx = setup();

      await ctx.repository.findByUser(ownerId, {
        from: '2026-09-01T10:00:00.000Z',
        to: '2026-09-01T12:00:00.000Z',
      });

      const where = (
        (ctx.order.findMany.mock.calls[0] as unknown as unknown[])[0] as {
          where: { createdAt: { gte: Date; lte: Date } };
        }
      ).where;
      expect(where.createdAt.gte).toEqual(new Date('2026-09-01T10:00:00.000Z'));
      expect(where.createdAt.lte).toEqual(new Date('2026-09-01T12:00:00.000Z'));
    });

    it('pages newest-first and never queries for a malformed owner', async () => {
      const ctx = setup();

      await ctx.repository.findByUser(ownerId, { skip: 10, limit: 5 });

      expect(ctx.order.findMany).toHaveBeenCalledWith(
        objectContaining({
          orderBy: { createdAt: 'desc' },
          skip: 10,
          take: 5,
        }),
      );
      await expect(ctx.repository.findByUser('nope', {})).resolves.toEqual({
        orders: [],
        total: 0,
      });
      expect(ctx.order.findMany).toHaveBeenCalledTimes(1);
    });
  });

  describe('findAll', () => {
    it('applies the optional owner filter only when it is a UUID', async () => {
      const ctx = setup();

      await ctx.repository.findAll({ userId: ownerId });

      const where = (
        (ctx.order.findMany.mock.calls[0] as unknown as unknown[])[0] as {
          where: Record<string, unknown>;
        }
      ).where;
      expect(where.userId).toBe(ownerId);
    });

    it('never widens to every tenant when the owner filter is malformed', async () => {
      const ctx = setup();

      const result = await ctx.repository.findAll({ userId: 'nope' });

      expect(result).toEqual({ orders: [], total: 0 });
      expect(ctx.order.findMany).not.toHaveBeenCalled();
      expect(ctx.order.count).not.toHaveBeenCalled();
    });
  });

  describe('findUpdatedSince', () => {
    it('reads the owner delta newest-first with the id tie-breaker', async () => {
      const ctx = setup();
      const since = new Date('2026-01-01T00:00:00.000Z');

      await ctx.repository.findUpdatedSince(ownerId, since, 20);

      expect(ctx.order.findMany).toHaveBeenCalledWith({
        where: {
          userId: ownerId,
          // Inclusive: an order written during the previous read is not lost.
          updatedAt: { gte: since },
        },
        // The id tie-breaker keeps two same-millisecond rows in a stable order,
        // so a cursor client cannot walk past one of them forever.
        orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
        // one probe row tells the caller there is more
        take: 21,
        // Only the nine scalars the feed serializes: the child tables are not
        // read on a poll that throws the payload away (#251).
        select: {
          id: true,
          orderNumber: true,
          type: true,
          table: true,
          customerName: true,
          status: true,
          total: true,
          createdAt: true,
          updatedAt: true,
        },
      });
    });

    it('asks for everything when there is no cursor yet', async () => {
      const ctx = setup();

      await ctx.repository.findUpdatedSince(ownerId, undefined, 5);

      const args = (
        ctx.order.findMany.mock.calls[0] as unknown as unknown[]
      )[0] as {
        where: Record<string, unknown>;
        take: number;
      };
      expect(args.where).toEqual({ userId: ownerId });
      expect(args.take).toBe(6);
    });

    it('continues strictly below the cursor pair while since stays the floor', async () => {
      const ctx = setup();
      const since = new Date('2026-01-01T00:00:00.000Z');
      const cursorUpdatedAt = new Date('2026-01-02T00:00:00.000Z');
      const cursorId = randomUUID();

      await ctx.repository.findUpdatedSince(ownerId, since, 20, undefined, {
        updatedAt: cursorUpdatedAt,
        id: cursorId,
      });

      const args = (
        ctx.order.findMany.mock.calls[0] as unknown as unknown[]
      )[0] as { where: Record<string, unknown>; take: number };
      expect(args.where).toEqual({
        userId: ownerId,
        // The walk never widens past the first page's floor.
        updatedAt: { gte: since },
        // Strictly below the last served row: a plain `<` on updatedAt would
        // skip every row sharing its millisecond.
        OR: [
          { updatedAt: { lt: cursorUpdatedAt } },
          { updatedAt: cursorUpdatedAt, id: { lt: cursorId } },
        ],
      });
      expect(args.take).toBe(21);
    });

    it('keeps the employee register scope on a cursor page', async () => {
      const ctx = setup();
      const registerId = randomUUID();
      const cursorUpdatedAt = new Date('2026-01-02T00:00:00.000Z');
      const cursorId = randomUUID();

      await ctx.repository.findUpdatedSince(
        ownerId,
        undefined,
        10,
        [registerId],
        { updatedAt: cursorUpdatedAt, id: cursorId },
      );

      const where = (
        (ctx.order.findMany.mock.calls[0] as unknown as unknown[])[0] as {
          where: Record<string, unknown>;
        }
      ).where;
      // The employee scope survives a walk: a cursor is not an ownership check.
      expect(where.cashRegisterId).toEqual({ in: [registerId] });
      expect(where.OR).toEqual([
        { updatedAt: { lt: cursorUpdatedAt } },
        { updatedAt: cursorUpdatedAt, id: { lt: cursorId } },
      ]);
      // No since on this page: the cursor is the only lower bound.
      expect(where.updatedAt).toBeUndefined();
    });
  });

  describe('countByStatus', () => {
    it('maps the groupBy rows and counts today/active with local boundaries', async () => {
      const ctx = setup();
      ctx.order.groupBy.mockResolvedValue([
        { status: 'pending', _count: { _all: 3 } },
        { status: 'completed', _count: { _all: 7 } },
      ]);
      ctx.order.count.mockResolvedValueOnce(2).mockResolvedValueOnce(4);

      const result = await ctx.repository.countByStatus(ownerId);

      expect(result).toEqual({
        byStatus: [
          { _id: 'pending', count: 3 },
          { _id: 'completed', count: 7 },
        ],
        today: 2,
        active: 4,
      });
      expect(ctx.order.groupBy).toHaveBeenCalledWith({
        by: ['status'],
        where: { userId: ownerId },
        _count: { _all: true },
      });
      const todayWhere = (
        (ctx.order.count.mock.calls[0] as unknown as unknown[])[0] as {
          where: { userId: string; createdAt: { gte: Date } };
        }
      ).where;
      // Owner-local midnight, exactly as the old aggregation built it.
      expect(todayWhere.createdAt.gte.getHours()).toBe(0);
      const activeStatuses = (
        (ctx.order.count.mock.calls[1] as unknown as unknown[])[0] as {
          where: { status: { in: string[] } };
        }
      ).where.status.in;
      expect(activeStatuses).toEqual([
        'pending',
        'confirmed',
        'preparing',
        'ready',
        'served',
      ]);
    });
  });

  describe('revenueSummary', () => {
    it('sums the three revenue slices with the same cancellation rule', async () => {
      const ctx = setup();
      ctx.order.aggregate
        .mockResolvedValueOnce({ _sum: { total: 1000 } })
        .mockResolvedValueOnce({ _sum: { total: 200 } })
        .mockResolvedValueOnce({ _sum: { total: 300 } });

      const result = await ctx.repository.revenueSummary(ownerId);

      expect(result).toEqual({ total: 1000, today: 200, active: 300 });
      const totalWhere = (
        (ctx.order.aggregate.mock.calls[0] as unknown as unknown[])[0] as {
          where: Record<string, unknown>;
        }
      ).where;
      // A cancelled order is revenue that never happened.
      expect(totalWhere).toEqual({
        userId: ownerId,
        status: { not: 'cancelled' },
      });
      const activeWhere = (
        (ctx.order.aggregate.mock.calls[2] as unknown as unknown[])[0] as {
          where: Record<string, unknown>;
        }
      ).where;
      expect(activeWhere).toMatchObject({
        userId: ownerId,
        status: {
          in: ['pending', 'confirmed', 'preparing', 'ready', 'served'],
        },
      });
    });

    it('reads zero when no row matches', async () => {
      const ctx = setup();
      ctx.order.aggregate.mockResolvedValue({ _sum: { total: null } });

      await expect(ctx.repository.revenueSummary(ownerId)).resolves.toEqual({
        total: 0,
        today: 0,
        active: 0,
      });
    });
  });

  describe('topItems', () => {
    it('groups non-cancelled order lines by the frozen name snapshot', async () => {
      const ctx = setup();
      ctx.orderItem.groupBy.mockResolvedValue([
        { nameSnapshot: 'برگر', _sum: { qty: 4, lineTotal: 600000 } },
      ]);

      const result = await ctx.repository.topItems(ownerId, 5);

      expect(result).toEqual([{ name: 'برگر', qty: 4, revenue: 600000 }]);
      expect(ctx.orderItem.groupBy).toHaveBeenCalledWith({
        by: ['nameSnapshot'],
        where: {
          order: { userId: ownerId, status: { not: 'cancelled' } },
        },
        _sum: { qty: true, lineTotal: true },
        orderBy: { _sum: { qty: 'desc' } },
        take: 5,
      });
    });
  });

  describe('findTrendRows', () => {
    it('reads only the caller own non-cancelled orders', async () => {
      const ctx = setup();
      const from = new Date(2026, 0, 2, 0, 0, 0, 0);
      const to = new Date(2026, 0, 16, 0, 0, 0, 0);

      await ctx.repository.findTrendRows(ownerId, from, to);

      const args = (
        ctx.order.findMany.mock.calls[0] as unknown as unknown[]
      )[0] as {
        where: Record<string, unknown>;
      };
      // Tenant scope is in the filter, never applied afterwards: no other
      // restaurant's order can reach a chart point.
      expect(args.where).toEqual({
        userId: ownerId,
        // Byte-identical to `revenueSummary`: a cancelled order is revenue that
        // never happened, so it must not be charted either.
        status: { not: 'cancelled' },
        // Half-open, in local midnights.
        createdAt: { gte: from, lt: to },
      });
    });

    it('projects only the three fields a day bucket needs', async () => {
      const ctx = setup();
      const createdAt = new Date(2026, 0, 12, 20, 15, 0, 0);
      ctx.order.findMany.mockResolvedValue([
        { createdAt, status: 'completed', total: 360000 },
      ]);

      const rows = await ctx.repository.findTrendRows(
        ownerId,
        new Date(2026, 0, 2),
        new Date(2026, 0, 16),
      );

      // This read is the widest in the module and runs on every dashboard
      // mount: `items`, `customerPhone` and `cancelToken` are never fetched.
      expect(
        (
          (ctx.order.findMany.mock.calls[0] as unknown as unknown[])[0] as {
            select: unknown;
          }
        ).select,
      ).toEqual({ createdAt: true, status: true, total: true });
      expect(rows).toEqual([{ createdAt, status: 'completed', total: 360000 }]);
      expect(rows[0]).not.toHaveProperty('items');
      expect(rows[0]).not.toHaveProperty('cancelToken');
    });
  });

  describe('pending-order expiry (#215)', () => {
    it('selects only tenants with a positive window and a pending order', async () => {
      const ctx = setup();
      ctx.user.findMany.mockResolvedValue([
        { id: ownerId, pendingOrderTtlMinutes: 60 },
      ]);

      const owners = await ctx.repository.findPendingOrderOwners();

      expect(owners).toEqual([{ id: ownerId, pendingOrderTtlMinutes: 60 }]);
      // Zero is the off switch, applied in SQL: a disabled tenant is never
      // read, and a tenant with nothing pending is not swept either.
      expect(ctx.user.findMany).toHaveBeenCalledWith({
        where: {
          pendingOrderTtlMinutes: { gt: 0 },
          orders: { some: { status: 'pending' } },
        },
        select: { id: true, pendingOrderTtlMinutes: true },
      });
    });

    it("reads one tenant's stale pending orders oldest-first, bounded", async () => {
      const ctx = setup();
      const cutoff = new Date('2026-12-13T11:00:00.000Z');
      ctx.order.findMany.mockResolvedValue([{ id: orderId, userId: ownerId }]);

      const rows = await ctx.repository.findExpiredPendingOrders(
        ownerId,
        cutoff,
        100,
      );

      expect(rows).toEqual([{ id: orderId, userId: ownerId }]);
      expect(ctx.order.findMany).toHaveBeenCalledWith({
        // `status: 'pending'` is in the filter: a confirmed order can never be
        // selected for expiry, whatever its age.
        where: {
          userId: ownerId,
          status: 'pending',
          createdAt: { lt: cutoff },
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: 100,
        select: { id: true, userId: true },
      });
    });

    it('never queries for a malformed owner', async () => {
      const ctx = setup();

      await expect(
        ctx.repository.findExpiredPendingOrders('nope', new Date(), 10),
      ).resolves.toEqual([]);
      expect(ctx.order.findMany).not.toHaveBeenCalled();
    });
  });

  describe('refund ledger (#198)', () => {
    it('locks the order row with the id as a bind value', async () => {
      const ctx = setup();
      ctx.$queryRaw.mockResolvedValue([{ id: orderId }]);

      await expect(ctx.repository.lockOrder(orderId)).resolves.toBe(true);

      const call = ctx.$queryRaw.mock.calls[0] as unknown[];
      const sql = (call[0] as string[]).join('?');
      // The lock is what serialises refund vs cancellation on one order.
      expect(sql).toContain('FOR UPDATE');
      expect(call.slice(1)).toEqual([orderId]);
    });

    it('locks nothing for a malformed id', async () => {
      const ctx = setup();

      await expect(ctx.repository.lockOrder('nope')).resolves.toBe(false);
      expect(ctx.$queryRaw).not.toHaveBeenCalled();
    });

    it('reports a missing row as unlocked', async () => {
      const ctx = setup();
      ctx.$queryRaw.mockResolvedValue([]);

      await expect(ctx.repository.lockOrder(orderId)).resolves.toBe(false);
    });

    it('raises refundedTotal under the paid-base cap in one guarded statement', async () => {
      const ctx = setup();
      const updated = {
        id: orderId,
        orderNumber: 'A-1001',
        total: 100000,
        refundedTotal: 60000,
      };
      ctx.$queryRaw.mockResolvedValue([updated]);

      await expect(
        ctx.repository.incrementRefundedTotal(orderId, ownerId, 60000, 100000),
      ).resolves.toBe(updated);

      const call = ctx.$queryRaw.mock.calls[0] as unknown[];
      // amount, order id, tenant id, amount again, cap: every value is a bind.
      expect(call.slice(1)).toEqual([60000, orderId, ownerId, 60000, 100000]);
      const sql = (call[0] as string[]).join('?');
      expect(sql).toContain('UPDATE orders');
      expect(sql).toContain('"refundedTotal" +');
      // Prisma's @updatedAt is client-side: the raw UPDATE must stamp it or
      // the order feed (keyset on updatedAt) never sees the refund.
      expect(sql).toContain('"updatedAt" = now()');
      // The cap and the tenant are inside the statement, never re-checked in JS.
      expect(sql).toContain('<= ');
      expect(sql).toContain('RETURNING');
    });

    it('returns null when the guard matches no row', async () => {
      const ctx = setup();
      ctx.$queryRaw.mockResolvedValue([]);

      await expect(
        ctx.repository.incrementRefundedTotal(orderId, ownerId, 1000, 500),
      ).resolves.toBeNull();
    });

    it('refuses an unguarded increment for a malformed id, bad amount or negative base', async () => {
      const ctx = setup();

      await expect(
        ctx.repository.incrementRefundedTotal('nope', ownerId, 1000, 1000),
      ).resolves.toBeNull();
      await expect(
        ctx.repository.incrementRefundedTotal(orderId, 'nope', 1000, 1000),
      ).resolves.toBeNull();
      await expect(
        ctx.repository.incrementRefundedTotal(orderId, ownerId, 0, 1000),
      ).resolves.toBeNull();
      await expect(
        ctx.repository.incrementRefundedTotal(orderId, ownerId, 10.5, 1000),
      ).resolves.toBeNull();
      await expect(
        ctx.repository.incrementRefundedTotal(orderId, ownerId, 1000, -1),
      ).resolves.toBeNull();
      expect(ctx.$queryRaw).not.toHaveBeenCalled();
    });

    it('reads a refund by the unique (order, key) pair', async () => {
      const ctx = setup();
      const row = refundRow();
      ctx.orderRefund.findUnique.mockResolvedValue(row);

      await expect(
        ctx.repository.findRefundByKey(orderId, 'refund-1'),
      ).resolves.toBe(row);

      expect(ctx.orderRefund.findUnique).toHaveBeenCalledWith({
        where: {
          orderId_idempotencyKey: { orderId, idempotencyKey: 'refund-1' },
        },
      });
    });

    it('never queries for a malformed order or an empty key', async () => {
      const ctx = setup();

      await expect(
        ctx.repository.findRefundByKey('nope', 'k'),
      ).resolves.toBeNull();
      await expect(
        ctx.repository.findRefundByKey(orderId, ''),
      ).resolves.toBeNull();
      expect(ctx.orderRefund.findUnique).not.toHaveBeenCalled();
    });

    it('appends the ledger row with its actor, replay key and post-refund total', async () => {
      const ctx = setup();
      const row = refundRow();
      ctx.orderRefund.create.mockResolvedValue(row);
      const input = {
        orderId,
        userId: ownerId,
        amount: 25000,
        reason: 'مشتری پشیمان شد',
        actorId: randomUUID(),
        actorRole: 'employee',
        idempotencyKey: 'refund-7',
        refundedAfter: 25000,
        stockReversed: true,
      };

      await expect(ctx.repository.createRefund(input)).resolves.toBe(row);

      expect(ctx.orderRefund.create).toHaveBeenCalledWith({ data: input });
    });

    it('deletes the order stock debits only for a well-formed order', async () => {
      const ctx = setup();
      ctx.orderStockDebit.deleteMany.mockResolvedValue({ count: 2 });

      await expect(ctx.repository.deleteStockDebits(orderId)).resolves.toBe(2);
      expect(ctx.orderStockDebit.deleteMany).toHaveBeenCalledWith({
        where: { orderId },
      });

      await expect(ctx.repository.deleteStockDebits('nope')).resolves.toBe(0);
      expect(ctx.orderStockDebit.deleteMany).toHaveBeenCalledTimes(1);
    });

    it('sums one order refunds and counts them', async () => {
      const ctx = setup();
      ctx.orderRefund.aggregate.mockResolvedValue({
        _sum: { amount: 70000 },
        _count: { _all: 3 },
      });

      const totals = await ctx.repository.listRefundTotals(orderId);

      expect(totals).toEqual({ refunded: 70000, count: 3 });
      expect(ctx.orderRefund.aggregate).toHaveBeenCalledWith({
        where: { orderId },
        _sum: { amount: true },
        _count: { _all: true },
      });
    });

    it('reads zero totals for a malformed order without querying', async () => {
      const ctx = setup();

      const totals = await ctx.repository.listRefundTotals('nope');

      expect(totals).toEqual({ refunded: 0, count: 0 });
      expect(ctx.orderRefund.aggregate).not.toHaveBeenCalled();
    });
  });

  describe('order idempotency (#290)', () => {
    it('reads the prior order by tenant AND key', async () => {
      const ctx = setup();
      const row = storedOrder({
        idempotencyKey: 'k-1',
        idempotencyFingerprint: 'f'.repeat(64),
      });
      ctx.order.findFirst.mockResolvedValue(row);

      await expect(
        ctx.repository.findByIdempotencyKey(ownerId, 'k-1'),
      ).resolves.toBe(row);

      const args = (
        ctx.order.findFirst.mock.calls[0] as unknown as unknown[]
      )[0] as {
        where: Record<string, unknown>;
        include: Record<string, unknown>;
      };
      // The tenant is part of the filter: another business's key is invisible,
      // never read-then-compared.
      expect(args.where).toEqual({ userId: ownerId, idempotencyKey: 'k-1' });
      // The replay answers with the full aggregate, the same shape a create
      // returns, so one response mapper serves both.
      expect(args.include).toMatchObject({
        items: { orderBy: { sortOrder: 'asc' } },
        statusHistory: { orderBy: anyValue(Array) },
        stockDebit: { orderBy: { id: 'asc' } },
      });
    });

    it('never queries for a malformed owner or an empty key', async () => {
      const ctx = setup();

      await expect(
        ctx.repository.findByIdempotencyKey('nope', 'k-1'),
      ).resolves.toBeNull();
      await expect(
        ctx.repository.findByIdempotencyKey(ownerId, ''),
      ).resolves.toBeNull();
      expect(ctx.order.findFirst).not.toHaveBeenCalled();
    });

    it('writes key and fingerprint together on create', async () => {
      const ctx = setup();
      ctx.order.create.mockResolvedValue(storedOrder());
      const fingerprint = 'a'.repeat(64);

      await ctx.repository.create(
        createInput({
          idempotencyKey: 'k-1',
          idempotencyFingerprint: fingerprint,
        }),
      );

      const data = (
        (ctx.order.create.mock.calls[0] as unknown as unknown[])[0] as {
          data: Record<string, unknown>;
        }
      ).data;
      expect(data.idempotencyKey).toBe('k-1');
      expect(data.idempotencyFingerprint).toBe(fingerprint);
    });

    it('leaves both columns out of a keyless create', async () => {
      const ctx = setup();
      ctx.order.create.mockResolvedValue(storedOrder());

      await ctx.repository.create(createInput());

      const data = (
        (ctx.order.create.mock.calls[0] as unknown as unknown[])[0] as {
          data: Record<string, unknown>;
        }
      ).data;
      // NULLS DISTINCT: unlimited keyless orders per owner, so no key is
      // ever invented for a caller that sent none.
      expect(data).not.toHaveProperty('idempotencyKey');
      expect(data).not.toHaveProperty('idempotencyFingerprint');
    });
  });

  describe('tender ledger (#310)', () => {
    it('reads a tender by the unique (order, key) pair', async () => {
      const ctx = setup();
      const row = tenderRow();
      ctx.orderTender.findUnique.mockResolvedValue(row);

      await expect(
        ctx.repository.findTenderByKey(orderId, 'tender-1'),
      ).resolves.toBe(row);

      expect(ctx.orderTender.findUnique).toHaveBeenCalledWith({
        where: {
          orderId_idempotencyKey: { orderId, idempotencyKey: 'tender-1' },
        },
      });
    });

    it('never queries for a malformed order or an empty key', async () => {
      const ctx = setup();

      await expect(
        ctx.repository.findTenderByKey('nope', 'k'),
      ).resolves.toBeNull();
      await expect(
        ctx.repository.findTenderByKey(orderId, ''),
      ).resolves.toBeNull();
      expect(ctx.orderTender.findUnique).not.toHaveBeenCalled();
    });

    it('locks the order debt row with FOR UPDATE and returns it', async () => {
      const ctx = setup();
      const row = {
        id: randomUUID(),
        userId: ownerId,
        orderId,
        customerId: null,
        customerPhone: '09123456789',
        total: 100000,
        paid: 0,
        createdAt: new Date('2026-01-01T10:00:00.000Z'),
        updatedAt: new Date('2026-01-01T10:00:00.000Z'),
      };
      ctx.$queryRaw.mockResolvedValue([row]);

      const locked = await ctx.repository.lockDebtByOrderId(orderId);

      expect(locked).toBe(row);

      const call = ctx.$queryRaw.mock.calls[0] as unknown[];
      const sql = (call[0] as string[]).join('?');
      // The lock is what serialises the credit cap with a settlement.
      expect(sql).toContain('FROM customer_debts');
      expect(sql).toContain('FOR UPDATE');
      expect(call.slice(1)).toEqual([orderId]);
    });

    it('locks nothing for a malformed order and reports a missing row', async () => {
      const ctx = setup();

      await expect(
        ctx.repository.lockDebtByOrderId('nope'),
      ).resolves.toBeNull();
      expect(ctx.$queryRaw).not.toHaveBeenCalled();

      ctx.$queryRaw.mockResolvedValue([]);
      await expect(
        ctx.repository.lockDebtByOrderId(orderId),
      ).resolves.toBeNull();
    });

    it('sums one order tenders as the gross paid amount', async () => {
      const ctx = setup();
      ctx.orderTender.aggregate.mockResolvedValue({
        _sum: { amount: 120000 },
      });

      await expect(ctx.repository.sumTenderAmount(orderId)).resolves.toBe(
        120000,
      );

      expect(ctx.orderTender.aggregate).toHaveBeenCalledWith({
        where: { orderId },
        _sum: { amount: true },
      });
    });

    it('reads a no-tender order as zero and skips a malformed id', async () => {
      const ctx = setup();

      await expect(ctx.repository.sumTenderAmount(orderId)).resolves.toBe(0);
      await expect(ctx.repository.sumTenderAmount('nope')).resolves.toBe(0);
      expect(ctx.orderTender.aggregate).toHaveBeenCalledTimes(1);
    });

    it('sums many orders tenders in one groupBy keyed by orderId', async () => {
      const ctx = setup();
      const otherOrderId = randomUUID();
      ctx.orderTender.groupBy.mockResolvedValue([
        { orderId, _sum: { amount: 120000 } },
        { orderId: otherOrderId, _sum: { amount: null } },
      ]);

      await expect(
        ctx.repository.sumTenderAmounts([orderId, 'nope', otherOrderId]),
      ).resolves.toEqual(
        new Map([
          [orderId, 120000],
          [otherOrderId, 0],
        ]),
      );

      expect(ctx.orderTender.groupBy).toHaveBeenCalledTimes(1);
      expect(ctx.orderTender.groupBy).toHaveBeenCalledWith({
        by: ['orderId'],
        where: { orderId: { in: [orderId, otherOrderId] } },
        _sum: { amount: true },
      });
    });

    it('returns an empty map without querying for empty or all-invalid ids', async () => {
      const ctx = setup();

      await expect(ctx.repository.sumTenderAmounts([])).resolves.toEqual(
        new Map(),
      );
      await expect(
        ctx.repository.sumTenderAmounts(['nope', 'also-not-a-uuid']),
      ).resolves.toEqual(new Map());
      expect(ctx.orderTender.groupBy).not.toHaveBeenCalled();
    });

    it('lists one order tenders oldest first for the receipt', async () => {
      const ctx = setup();
      const rows = [tenderRow(), tenderRow({ method: 'card' })];
      ctx.orderTender.findMany.mockResolvedValue(rows);

      await expect(ctx.repository.listTenders(orderId)).resolves.toBe(rows);

      expect(ctx.orderTender.findMany).toHaveBeenCalledWith({
        where: { orderId },
        // paidAt is the payment order; the id breaks same-millisecond ties.
        orderBy: [{ paidAt: 'asc' }, { id: 'asc' }],
      });
    });

    it('lists nothing for a malformed order without querying', async () => {
      const ctx = setup();

      await expect(ctx.repository.listTenders('nope')).resolves.toEqual([]);
      expect(ctx.orderTender.findMany).not.toHaveBeenCalled();
    });

    it('appends the ledger row with its actor, replay key and tenant', async () => {
      const ctx = setup();
      const row = tenderRow();
      ctx.orderTender.create.mockResolvedValue(row);
      const input = {
        orderId,
        userId: ownerId,
        method: 'card' as const,
        amount: 25000,
        gatewayRef: 'ZP-123',
        idempotencyKey: 'tender-7',
        actorId: randomUUID(),
        actorRole: 'employee',
      };

      await expect(ctx.repository.createTender(input)).resolves.toBe(row);

      expect(ctx.orderTender.create).toHaveBeenCalledWith({
        data: {
          orderId,
          userId: ownerId,
          method: 'card',
          amount: 25000,
          gatewayRef: 'ZP-123',
          idempotencyKey: 'tender-7',
          actorId: input.actorId,
          actorRole: 'employee',
        },
      });
    });

    it('omits the gateway reference when none was given', async () => {
      const ctx = setup();
      ctx.orderTender.create.mockResolvedValue(tenderRow());

      await ctx.repository.createTender({
        orderId,
        userId: ownerId,
        method: 'cash',
        amount: 1000,
        idempotencyKey: 'tender-8',
        actorId: ownerId,
        actorRole: 'user',
      });

      const data = (
        (ctx.orderTender.create.mock.calls[0] as unknown as unknown[])[0] as {
          data: Record<string, unknown>;
        }
      ).data;
      expect(data).not.toHaveProperty('gatewayRef');
    });
  });
});
