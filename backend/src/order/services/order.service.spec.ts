import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import * as crypto from 'crypto';
import { randomUUID } from 'crypto';
import { TrendOrdersDto } from '../dto/trend-orders.dto';
import { orderIdempotencyFingerprint } from '../order-idempotency';
import { OrderTrendRow } from './order.repository';
import { OrderService } from './order.service';

// Node's `crypto` registry entry is what the service's named import resolves
// through, so `jest.spyOn` on this file's star-import copy cannot reach the
// binding the service closed over. Swap the entry itself with `jest.mock`:
// replace just the one export with a pass-through spy and keep every other
// export (`randomBytes`, …) real.
jest.mock('crypto', () => {
  const actual = jest.requireActual<typeof import('crypto')>('crypto');
  return { ...actual, timingSafeEqual: jest.fn(actual.timingSafeEqual) };
});

const timingSafeEqual = crypto.timingSafeEqual as unknown as jest.Mock;

const ownerId = randomUUID();
const menuId = randomUUID();
const itemA = randomUUID();
const itemB = randomUUID();
const itemC = randomUUID();
const batchOne = randomUUID();
const batchTwo = randomUUID();
const invFlour = randomUUID();

/** One plain Prisma order row with the child tables the service reads. */
function orderRow(overrides: Record<string, unknown> = {}) {
  return {
    id: randomUUID(),
    userId: ownerId,
    menuId,
    orderNumber: 'A-1001',
    type: 'dine_in',
    table: '',
    customerName: 'علی',
    customerPhone: '',
    lang: 'fa',
    items: [] as Record<string, unknown>[],
    subtotal: 0,
    discount: 0,
    total: 0,
    refundedTotal: 0,
    status: 'pending',
    statusHistory: [] as Record<string, unknown>[],
    stockDebit: [] as Record<string, unknown>[],
    notes: '',
    source: 'qr',
    cancelReason: '',
    cancelToken: 'token-abc',
    createdAt: new Date('2026-01-01T10:00:00.000Z'),
    updatedAt: new Date('2026-01-01T10:00:00.000Z'),
    ...overrides,
  };
}

/** A stored discount code row (#197). */
function discountRow(overrides: Record<string, unknown> = {}) {
  return {
    id: randomUUID(),
    code: 'WELCOME10',
    type: 'percent',
    value: 10,
    maxUses: null,
    usedCount: 0,
    expiresAt: null,
    applicablePlans: [],
    applicableToOrders: true,
    isActive: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

/** A plain Prisma debt row. `balance = total - paid`. */
function debtRow(overrides: Record<string, unknown> = {}) {
  const total = (overrides.total as number) ?? 360000;
  const paid = (overrides.paid as number) ?? 0;
  return {
    id: randomUUID(),
    userId: ownerId,
    orderId: randomUUID(),
    customerPhone: '09123456789',
    total,
    paid,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

/** One refund ledger row as Prisma returns it (#198). */
function refundRow(overrides: Record<string, unknown> = {}) {
  return {
    id: randomUUID(),
    orderId: randomUUID(),
    userId: ownerId,
    amount: 50000,
    reason: '',
    actorId: ownerId,
    actorRole: 'user',
    idempotencyKey: 'refund-1',
    refundedAfter: 50000,
    stockReversed: false,
    createdAt: new Date('2026-01-01T10:00:00.000Z'),
    ...overrides,
  };
}

/** A refund request body for one order (#198). */
function refundDto(orderId: string, overrides: Record<string, unknown> = {}) {
  return {
    orderId,
    amount: 50000,
    idempotencyKey: 'refund-1',
    ...overrides,
  } as never;
}

/** One tender ledger row as Prisma returns it (#310). */
function tenderRow(overrides: Record<string, unknown> = {}) {
  return {
    id: randomUUID(),
    orderId: randomUUID(),
    userId: ownerId,
    method: 'cash',
    amount: 50000,
    paidAt: new Date('2026-01-01T10:00:00.000Z'),
    gatewayRef: null,
    idempotencyKey: 'tender-1',
    actorId: ownerId,
    actorRole: 'user',
    createdAt: new Date('2026-01-01T10:00:00.000Z'),
    ...overrides,
  };
}

/** A tender request body for one order (#310). */
function tenderDto(orderId: string, overrides: Record<string, unknown> = {}) {
  return {
    orderId,
    method: 'cash',
    amount: 50000,
    idempotencyKey: 'tender-1',
    ...overrides,
  } as never;
}

function setup(cache?: unknown, env: Record<string, string | undefined> = {}) {
  const orderRepository = {
    create: jest.fn(),
    findById: jest.fn(),
    findOwnedById: jest.fn(),
    findDebtByOrderId: jest.fn(),
    createDebt: jest.fn(),
    incrementDebtPaid: jest.fn(),
    listDebts: jest.fn(),
    applyStatusChange: jest.fn(),
    findByUser: jest.fn(),
    findAll: jest.fn(),
    findUpdatedSince: jest.fn(),
    findTrendRows: jest
      .fn<Promise<OrderTrendRow[]>, [string, Date, Date]>()
      .mockResolvedValue([]),
    countByStatus: jest
      .fn()
      .mockResolvedValue({ byStatus: [], today: 0, active: 0 }),
    revenueSummary: jest
      .fn()
      .mockResolvedValue({ total: 0, today: 0, active: 0 }),
    topItems: jest.fn().mockResolvedValue([]),
    nextOrderNumber: jest.fn().mockResolvedValue('A-1001'),
    // #290: the (owner, key) replay read. Null is the first submission.
    findByIdempotencyKey: jest.fn().mockResolvedValue(null),
    // #198: the refund ledger. Defaults describe a first refund on an order
    // with nothing refunded yet; each test overrides what it is about.
    lockOrder: jest.fn().mockResolvedValue(true),
    findRefundByKey: jest.fn().mockResolvedValue(null),
    incrementRefundedTotal: jest.fn(),
    createRefund: jest.fn(),
    deleteStockDebits: jest.fn().mockResolvedValue(0),
    listRefundTotals: jest.fn().mockResolvedValue({ refunded: 0, count: 0 }),
    // #310: the tender ledger. Defaults describe a first payment on an
    // unpaid order; each test overrides what it is about.
    findTenderByKey: jest.fn().mockResolvedValue(null),
    sumTenderAmount: jest.fn().mockResolvedValue(0),
    listTenders: jest.fn().mockResolvedValue([]),
    createTender: jest.fn(),
    lockDebtByOrderId: jest.fn().mockResolvedValue(null),
    // #311: online payment intents. Defaults describe a first initiate with a
    // healthy gateway and an unclaimed callback; each test overrides what it
    // is about.
    findPaymentIntentByTrackId: jest.fn().mockResolvedValue(null),
    findLatestPendingPaymentIntent: jest.fn().mockResolvedValue(null),
    createPaymentIntent: jest.fn(),
    failPaymentIntent: jest.fn().mockResolvedValue(1),
    attachPaymentIntentTrackId: jest.fn().mockResolvedValue(1),
    storePaymentIntentRef: jest.fn().mockResolvedValue(1),
    verifyPaymentIntent: jest.fn().mockResolvedValue(1),
  };
  // A create copies the submitted snapshot back, giving it the UUID the
  // database would mint, so the response mapper sees a real aggregate.
  orderRepository.create.mockImplementation((doc: Record<string, unknown>) =>
    Promise.resolve(orderRow({ ...doc, id: randomUUID() })),
  );
  // The status write returns the row it would have produced: status, the new
  // history entry and the stock ledger move together.
  orderRepository.applyStatusChange.mockImplementation(
    (
      id: string,
      userId: string,
      update: Record<string, unknown> & {
        status: string;
        history: Record<string, unknown>;
        etaMinutes?: number;
        employeeId?: string;
        cashRegisterId?: string;
        clearDebits?: boolean;
        appendDebits?: Record<string, unknown>[];
      },
    ) =>
      Promise.resolve(
        orderRow({
          id,
          userId,
          status: update.status,
          ...(update.cancelReason !== undefined
            ? { cancelReason: update.cancelReason }
            : {}),
          ...(update.etaMinutes !== undefined
            ? { etaMinutes: update.etaMinutes }
            : {}),
          ...(update.employeeId ? { employeeId: update.employeeId } : {}),
          ...(update.cashRegisterId
            ? { cashRegisterId: update.cashRegisterId }
            : {}),
          statusHistory: [update.history],
          ...(update.clearDebits ? { stockDebit: [] } : {}),
          ...(update.appendDebits ? { stockDebit: update.appendDebits } : {}),
        }),
      ),
  );
  orderRepository.findDebtByOrderId.mockResolvedValue(null);
  orderRepository.createDebt.mockImplementation(
    (doc: Record<string, unknown>) =>
      Promise.resolve(debtRow({ ...doc, id: randomUUID() })),
  );
  orderRepository.incrementDebtPaid.mockImplementation(
    (orderId: string, userId: string, amount: number) =>
      Promise.resolve(
        debtRow({ orderId, userId, total: 360000, paid: amount }),
      ),
  );

  const menuRepository = {
    findMenuBySlug: jest.fn(),
    findMenuById: jest.fn(),
    findMenusByUserId: jest.fn().mockResolvedValue({ items: [], total: 0 }),
  };
  const itemRepository = {
    findOwnedItemById: jest.fn(),
  };
  const recipeService = {
    getRecipeCost: jest.fn(),
    consumeSale: jest.fn(),
  };
  const inventoryService = {
    returnAllocations: jest.fn(),
    flushLowStockInbox: jest.fn(),
  };
  const userService = {
    findById: jest.fn(),
  };
  const messaging = {
    send: jest.fn(),
  };
  const pushService = {
    notifyOrderCreated: jest.fn().mockResolvedValue(undefined),
    // #223: status pushes are fire-and-forget, so the mock must return a
    // promise the service can attach its catch to.
    notifyOrderStatusChanged: jest.fn().mockResolvedValue(undefined),
  };
  // A stub, not a real plan lookup: the plan itself is another service's
  // contract, and every test here states what the gate answers.
  const planLimits = {
    assertFeatureAllowed: jest.fn(),
    consumeAiQuota: jest.fn(),
  };
  const shiftService = {
    getOpenShift: jest.fn().mockResolvedValue({ shift: null }),
  };
  // #194: the CRM boundary. A phone resolves to a fresh id by default so
  // the order flow always gets a usable link; tests that assert the exact id
  // override it.
  const customerService = {
    requireOwned: jest.fn(),
    resolveOrCreateByPhone: jest.fn().mockResolvedValue(randomUUID()),
    linkDebtsByPhone: jest.fn().mockResolvedValue(0),
  };
  // #201: the settlement audit trail. A resolved id keeps the transaction
  // callback shape identical to production.
  const auditService = {
    record: jest.fn().mockResolvedValue({ id: randomUUID() }),
  };
  // #277: dining-room validation is the table module's own contract. These
  // tests are not about it, so the default passes the submitted value through;
  // the cases that care override it.
  const tableService = {
    resolveOrderTable: jest.fn((...args: [string, string?]) => {
      const raw = args[1];
      return Promise.resolve(typeof raw === 'string' ? raw.trim() : '');
    }),
  };
  // #311: the gateway guard's env, per test. Nothing set means a laptop on
  // the test merchant: the guard only refuses under DEPLOY_PROFILE=server-production.
  const config = {
    get: jest.fn((key: string) => env[key]),
  };
  const zibal = {
    startPayUrl: 'https://gateway.zibal.ir/start/',
    requestPayment: jest.fn(),
    verifyPayment: jest.fn(),
  };
  // #322: the loyalty boundary. These tests are about the order flow, so the
  // default credits nothing; the completion cases assert the exact call.
  const loyaltyService = {
    earnForCompletedOrder: jest.fn().mockResolvedValue(undefined),
    // #323: the redemption boundary. The default quote is null (redeems
    // nothing); every redemption case overrides it and asserts the exact call.
    quoteRedemption: jest.fn().mockResolvedValue(null),
    recordRedemption: jest.fn().mockResolvedValue(undefined),
  };
  const prisma = {
    $transaction: jest.fn(),
    // #205: the owner's business settings. Null is the unconfigured owner,
    // which every gate treats as permissive.
    user: { findUnique: jest.fn().mockResolvedValue(null) },
    cashRegister: { findFirst: jest.fn().mockResolvedValue(null) },
    shift: { findFirst: jest.fn().mockResolvedValue(null) },
    employeeCashRegister: {
      findMany: jest.fn().mockResolvedValue([]),
    },
    // #197: promo reads outside the order transaction and the guarded
    // reserve/release counter inside it. The default reservation wins.
    discountCode: {
      findUnique: jest.fn(),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
  };
  // Prisma's interactive transaction hands its callback the transaction
  // client: the same delegate mocks serve reads inside and outside it.
  prisma.$transaction.mockImplementation((fn: (tx: unknown) => unknown) =>
    fn(prisma),
  );
  const service = new OrderService(
    orderRepository as never,
    menuRepository as never,
    itemRepository as never,
    recipeService as never,
    inventoryService as never,
    userService as never,
    messaging as never,
    pushService as never,
    planLimits as never,
    shiftService as never,
    prisma as never,
    customerService as never,
    auditService as never,
    tableService as never,
    config as never,
    zibal as never,
    loyaltyService as never,
    cache as never,
  );
  return {
    service,
    orderRepository,
    menuRepository,
    itemRepository,
    recipeService,
    inventoryService,
    userService,
    messaging,
    prisma,
    pushService,
    planLimits,
    shiftService,
    customerService,
    auditService,
    tableService,
    config,
    zibal,
    loyaltyService,
  };
}

function publicMenu() {
  return {
    id: menuId,
    userId: ownerId,
    languages: ['fa'],
    defaultLanguage: 'fa',
    categories: [
      {
        id: randomUUID(),
        name: 'غذاها',
        items: [
          { id: itemA, name: 'برگر', price: 150000, available: true },
          { id: itemB, name: 'سیب‌زمینی', price: 60000, available: true },
        ],
      },
    ],
  };
}

/** A one-item menu at `price`, for the receipt arithmetic (#309). */
function pricedMenu(price: number) {
  return {
    id: menuId,
    userId: ownerId,
    languages: ['fa'],
    defaultLanguage: 'fa',
    categories: [
      {
        id: randomUUID(),
        name: 'غذاها',
        items: [{ id: itemA, name: 'غذا', price, available: true }],
      },
    ],
  };
}

/** What `consumeSale` reports: the batches it actually took. */
function saleResult(
  allocations: { batchId: string | null; qtyBase: number; unitCost: number }[],
  inventoryItemId = randomUUID(),
) {
  return {
    referenceId: 'recipe-1:v2:sale-9',
    lines: [
      {
        inventoryItemId,
        qtyBase: allocations.reduce((s, a) => s + a.qtyBase, 0),
        totalCost: 0,
        allocations,
      },
    ],
  };
}

/** One recorded batch deduction, exactly as the confirmation writes it. */
function debitRow(overrides: Record<string, unknown> = {}) {
  return {
    inventoryItemId: invFlour,
    batchId: batchOne,
    qtyBase: 10000,
    unitCost: 0.1,
    saleReferenceId: 'recipe-1:v2:sale-9',
    ...overrides,
  };
}

/** A confirmed order that still owes one recorded batch deduction. */
function debitOrder(overrides: Record<string, unknown> = {}) {
  return orderRow({
    status: 'confirmed',
    stockDebit: [debitRow()],
    ...overrides,
  });
}

function createDto(overrides: Record<string, unknown> = {}) {
  return {
    type: 'dine_in',
    table: 'T-4',
    customerName: 'علی',
    lang: 'fa',
    items: [
      { menuItemId: itemA, qty: 2 },
      { menuItemId: itemB, qty: 1 },
    ],
    ...overrides,
  } as never;
}

/** The third argument of the first status write. */
function statusUpdate(ctx: ReturnType<typeof setup>) {
  return (
    ctx.orderRepository.applyStatusChange.mock.calls[0] as unknown as unknown[]
  )[2] as Record<string, unknown> & {
    history: Record<string, unknown>;
    appendDebits?: Record<string, unknown>[];
    etaMinutes?: number;
  };
}

/** An in-memory stand-in for the Redis cache: the same get/set/del surface. */
function memoryCache() {
  const store = new Map<string, unknown>();
  return {
    get: jest.fn((key: string) => Promise.resolve(store.get(key))),
    set: jest.fn((key: string, value: unknown) => {
      store.set(key, value);
      return Promise.resolve();
    }),
    del: jest.fn((key: string) => {
      store.delete(key);
      return Promise.resolve();
    }),
    _store: store,
  };
}

/**
 * Holds the next `$transaction` open after its callback has run.
 *
 * The default mock executes the callback and commits in one step, so a side
 * effect moved *inside* the transaction would still be observed by a test
 * that only looks afterwards. Here the callback runs, `ran` resolves, and the
 * transaction promise stays pending until `commit()`: asserting "not called"
 * between the two proves the effect happens after the commit, not merely
 * after the request.
 */
interface DeferredTransaction {
  /** Resolves once the transaction callback has finished. */
  ran: Promise<void>;
  /** Commits: settles the transaction promise. */
  commit: () => void;
}

function deferNextTransaction(prisma: {
  $transaction: jest.Mock;
}): DeferredTransaction {
  let release: (() => void) | undefined;
  let callbackDone: (() => void) | undefined;
  const gate = new Promise<void>((resolve) => {
    release = () => resolve();
  });
  const ran = new Promise<void>((resolve) => {
    callbackDone = () => resolve();
  });
  prisma.$transaction.mockImplementationOnce(
    async (fn: (tx: unknown) => Promise<unknown>) => {
      // `finally` signals the callback is over even on a throw, so a failing
      // test rejects instead of hanging on `ran`.
      const result = await fn(prisma).finally(() => callbackDone?.());
      await gate;
      // The real transaction resolves with the callback's value; the service
      // continues with it (the moved order row).
      return result;
    },
  );
  return { ran, commit: () => release?.() };
}

describe('OrderService', () => {
  describe('createPublicOrder', () => {
    it('snapshots prices/names and computes cart totals', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuBySlug.mockResolvedValue(publicMenu());
      ctx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });

      const result = await ctx.service.createPublicOrder(
        'my-menu',
        createDto(),
      );

      // 2x150000 + 1x60000 = 360000
      expect(result.subtotal).toBe(360000);
      expect(result.total).toBe(360000);
      expect(result.items).toHaveLength(2);
      expect(result.items[0]).toMatchObject({
        menuItemId: itemA,
        nameSnapshot: 'برگر',
        unitPriceSnapshot: 150000,
        qty: 2,
        lineTotal: 300000,
      });
      expect(result.status).toBe('pending');
      expect(result.orderNumber).toBe('A-1001');
      // Cancel token is issued once, at creation time.
      expect(typeof result.cancelToken).toBe('string');
      expect(result.cancelToken.length).toBeGreaterThan(16);
      expect(ctx.orderRepository.nextOrderNumber).toHaveBeenCalledWith(ownerId);
      // The order and its lines are persisted in one nested write.
      const written = (
        ctx.orderRepository.create.mock.calls[0] as unknown as unknown[]
      )[0] as {
        userId: string;
        menuId: string;
        items: unknown[];
      };
      expect(written.userId).toBe(ownerId);
      expect(written.menuId).toBe(menuId);
      expect(written.items).toHaveLength(2);
    });

    it('returns the created order even when the owner push throws', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuBySlug.mockResolvedValue(publicMenu());
      ctx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });
      ctx.pushService.notifyOrderCreated.mockRejectedValue(
        new Error('push down'),
      );

      const result = await ctx.service.createPublicOrder(
        'my-menu',
        createDto(),
      );

      // Best effort: the order is committed; a push outage is logged and
      // swallowed, never surfaced to the customer as a failed order.
      expect(result.orderNumber).toBe('A-1001');
      expect(ctx.orderRepository.create).toHaveBeenCalledTimes(1);
    });

    it('attributes a QR order to the earliest open shift register', async () => {
      const ctx = setup();
      const registerId = randomUUID();
      ctx.menuRepository.findMenuBySlug.mockResolvedValue(publicMenu());
      ctx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });
      ctx.prisma.shift.findFirst.mockResolvedValue({
        cashRegisterId: registerId,
      });

      const result = await ctx.service.createPublicOrder(
        'my-menu',
        createDto(),
      );

      expect(ctx.prisma.shift.findFirst).toHaveBeenCalledWith({
        where: { ownerId, status: 'open', cashRegisterId: { not: null } },
        orderBy: [{ clockInAt: 'asc' }, { id: 'asc' }],
        select: { cashRegisterId: true },
      });
      expect(result.cashRegisterId).toBe(registerId);
    });

    it('falls back to the oldest active register when no shift is open', async () => {
      const ctx = setup();
      const registerId = randomUUID();
      ctx.menuRepository.findMenuBySlug.mockResolvedValue(publicMenu());
      ctx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });
      ctx.prisma.cashRegister.findFirst.mockResolvedValue({ id: registerId });

      const result = await ctx.service.createPublicOrder(
        'my-menu',
        createDto(),
      );

      expect(ctx.prisma.cashRegister.findFirst).toHaveBeenCalledWith({
        where: { ownerId, isActive: true },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: { id: true },
      });
      expect(result.cashRegisterId).toBe(registerId);
    });

    it('keeps the legacy unlinked order when the business has no register', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuBySlug.mockResolvedValue(publicMenu());
      ctx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });

      const result = await ctx.service.createPublicOrder(
        'my-menu',
        createDto(),
      );

      expect(result).not.toHaveProperty('cashRegisterId');
    });

    it('ignores client-supplied prices and freezes catalog snapshots', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuBySlug.mockResolvedValue(publicMenu());
      ctx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });

      // A tampered client cannot send prices at all (the DTO only carries
      // menuItemId/qty and the ValidationPipe forbids unknown fields), but
      // even if forged price fields reached the service they must be ignored.
      const result = await ctx.service.createPublicOrder(
        'my-menu',
        createDto({
          items: [
            {
              menuItemId: itemA,
              qty: 2,
              unitPrice: 1,
              unitPriceSnapshot: 1,
              lineTotal: 2,
              nameSnapshot: 'جعلی',
            },
          ],
        }),
      );

      expect(result.items).toHaveLength(1);
      expect(result.items[0]).toMatchObject({
        menuItemId: itemA,
        nameSnapshot: 'برگر',
        unitPriceSnapshot: 150000,
        qty: 2,
        lineTotal: 300000,
      });
      expect(result.subtotal).toBe(300000);
      expect(result.total).toBe(300000);
    });

    it('rejects unknown menu slugs', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuBySlug.mockResolvedValue(null);
      await expect(
        ctx.service.createPublicOrder('ghost', createDto()),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(ctx.orderRepository.create).not.toHaveBeenCalled();
    });

    it('rejects items that do not belong to the menu', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuBySlug.mockResolvedValue(publicMenu());
      await expect(
        ctx.service.createPublicOrder(
          'my-menu',
          createDto({
            items: [{ menuItemId: randomUUID(), qty: 1 }],
          }),
        ),
      ).rejects.toMatchObject({
        message: 'order.item_not_found',
      });
      expect(ctx.orderRepository.create).not.toHaveBeenCalled();
    });

    it('rejects unavailable items', async () => {
      const ctx = setup();
      const menu = publicMenu();
      menu.categories[0].items[0].available = false;
      ctx.menuRepository.findMenuBySlug.mockResolvedValue(menu);
      await expect(
        ctx.service.createPublicOrder(
          'my-menu',
          createDto({ items: [{ menuItemId: itemA, qty: 1 }] }),
        ),
      ).rejects.toMatchObject({
        message: 'order.item_unavailable',
      });
      expect(ctx.orderRepository.create).not.toHaveBeenCalled();
    });

    it('rejects the whole order when stock is infeasible (no partial order)', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuBySlug.mockResolvedValue(publicMenu());
      ctx.itemRepository.findOwnedItemById.mockResolvedValue({ id: itemA });
      ctx.recipeService.getRecipeCost.mockResolvedValue({
        lines: [{ feasible: false, availableQty: 0 }],
      });
      await expect(
        ctx.service.createPublicOrder('my-menu', createDto()),
      ).rejects.toMatchObject({
        message: 'order.insufficient_stock',
      });
      expect(ctx.orderRepository.create).not.toHaveBeenCalled();
    });

    it('rejects dine_in orders without a table (400 order.table_required)', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuBySlug.mockResolvedValue(publicMenu());
      for (const table of [undefined, '', '   ']) {
        await expect(
          ctx.service.createPublicOrder('my-menu', createDto({ table })),
        ).rejects.toMatchObject({
          message: 'order.table_required',
        });
      }
      expect(ctx.orderRepository.create).not.toHaveBeenCalled();
    });

    it('stores the canonical table label the table service resolved', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuBySlug.mockResolvedValue(publicMenu());
      ctx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });
      ctx.tableService.resolveOrderTable.mockResolvedValue('T-4');

      await ctx.service.createPublicOrder(
        'my-menu',
        createDto({ table: ' t4 ' }),
      );

      expect(ctx.tableService.resolveOrderTable).toHaveBeenCalledWith(
        ownerId,
        ' t4 ',
      );
      expect(ctx.orderRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ table: 'T-4' }),
        expect.anything(),
      );
    });

    it('rejects an unknown table once the tenant has tables (no order written)', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuBySlug.mockResolvedValue(publicMenu());
      ctx.tableService.resolveOrderTable.mockRejectedValue(
        new BadRequestException('table.table_not_available'),
      );

      await expect(
        ctx.service.createPublicOrder('my-menu', createDto()),
      ).rejects.toMatchObject({ message: 'table.table_not_available' });
      expect(ctx.orderRepository.create).not.toHaveBeenCalled();
    });

    it('allows non-dine_in orders without a table', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuBySlug.mockResolvedValue(publicMenu());
      ctx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });

      const result = await ctx.service.createPublicOrder(
        'my-menu',
        createDto({ type: 'takeaway', table: undefined }),
      );
      expect(result.type).toBe('takeaway');
      expect(ctx.orderRepository.create).toHaveBeenCalled();
    });

    it('allows items without a recipe (no inventory control)', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuBySlug.mockResolvedValue(publicMenu());
      const recipeMissing = new NotFoundException('inventory.recipe_not_found');
      ctx.recipeService.getRecipeCost.mockRejectedValue(recipeMissing);
      ctx.itemRepository.findOwnedItemById.mockResolvedValue({ id: itemA });

      const result = await ctx.service.createPublicOrder(
        'my-menu',
        createDto(),
      );
      expect(result.subtotal).toBe(360000);
      expect(ctx.orderRepository.create).toHaveBeenCalled();
    });

    it('merges repeated lines for the same item into one snapshot row', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuBySlug.mockResolvedValue(publicMenu());
      ctx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });

      const result = await ctx.service.createPublicOrder(
        'my-menu',
        createDto({
          items: [
            { menuItemId: itemA, qty: 1 },
            { menuItemId: itemA, qty: 2 },
          ],
        }),
      );

      expect(result.items).toHaveLength(1);
      expect(result.items[0]).toMatchObject({ qty: 3, lineTotal: 450000 });
      expect(result.total).toBe(450000);
      // Cost feasibility is checked for the merged quantity, not per line.
      expect(ctx.recipeService.getRecipeCost).toHaveBeenCalledTimes(1);
      expect(ctx.recipeService.getRecipeCost).toHaveBeenCalledWith(
        ownerId,
        itemA,
        3,
      );
    });

    it('retries orderNumber generation on a unique collision', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuBySlug.mockResolvedValue(publicMenu());
      ctx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });
      ctx.orderRepository.nextOrderNumber
        .mockResolvedValueOnce('A-1001')
        .mockResolvedValueOnce('A-1002');
      const collision = Object.assign(new Error('unique'), {
        code: 'P2002',
        // #290: only the order-number sequence retries; a key collision
        // replays instead.
        meta: { target: ['userId', 'orderNumber'] },
      });
      ctx.orderRepository.create
        .mockRejectedValueOnce(collision)
        .mockImplementation((doc: Record<string, unknown>) =>
          Promise.resolve(orderRow({ ...doc, id: randomUUID() })),
        );

      const result = await ctx.service.createPublicOrder(
        'my-menu',
        createDto(),
      );
      expect(result.orderNumber).toBe('A-1002');
      expect(ctx.orderRepository.nextOrderNumber).toHaveBeenCalledTimes(2);
      // The loser of the race must not have persisted a second order under
      // the colliding number: only the retry's row exists.
      expect(ctx.orderRepository.create).toHaveBeenCalledTimes(2);
    });

    it('applies a percent promo to the subtotal and echoes the code', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuBySlug.mockResolvedValue(publicMenu());
      ctx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });
      const promo = discountRow({ type: 'percent', value: 10 });
      ctx.prisma.discountCode.findUnique.mockResolvedValue(promo);

      const result = await ctx.service.createPublicOrder(
        'my-menu',
        createDto({ discountCode: 'WELCOME10' }),
      );

      expect(ctx.prisma.discountCode.findUnique).toHaveBeenCalledWith({
        where: { code: 'WELCOME10' },
      });
      // 2x150000 + 1x60000 = 360000; 10% = 36000 off.
      expect(result.subtotal).toBe(360000);
      expect(result.discount).toBe(36000);
      expect(result.total).toBe(324000);
      expect(result.discountCode).toBe('WELCOME10');
      const written = (
        ctx.orderRepository.create.mock.calls[0] as unknown as unknown[]
      )[0] as Record<string, unknown>;
      expect(written).toMatchObject({
        subtotal: 360000,
        discount: 36000,
        total: 324000,
        discountCode: 'WELCOME10',
        discountCodeId: promo.id,
      });
      // One guarded increment: the reservation commits with the order.
      expect(ctx.prisma.discountCode.updateMany).toHaveBeenCalledWith({
        where: { code: 'WELCOME10', isActive: true, applicableToOrders: true },
        data: { usedCount: { increment: 1 } },
      });
    });

    it('clamps an amount promo to the subtotal so the total never goes negative', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuBySlug.mockResolvedValue(publicMenu());
      ctx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });
      ctx.prisma.discountCode.findUnique.mockResolvedValue(
        discountRow({ type: 'amount', value: 500000 }),
      );

      const result = await ctx.service.createPublicOrder(
        'my-menu',
        createDto({ discountCode: 'WELCOME10' }),
      );

      expect(result.discount).toBe(360000);
      expect(result.total).toBe(0);
    });

    it('clamps a negative promo value to a zero discount', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuBySlug.mockResolvedValue(publicMenu());
      ctx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });
      ctx.prisma.discountCode.findUnique.mockResolvedValue(
        discountRow({ type: 'amount', value: -50000 }),
      );

      const result = await ctx.service.createPublicOrder(
        'my-menu',
        createDto({ discountCode: 'WELCOME10' }),
      );

      expect(result.discount).toBe(0);
      expect(result.total).toBe(360000);
    });

    it('reads no promo when the body carries no code', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuBySlug.mockResolvedValue(publicMenu());
      ctx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });

      const result = await ctx.service.createPublicOrder(
        'my-menu',
        createDto(),
      );

      expect(result).not.toHaveProperty('discountCode');
      expect(ctx.prisma.discountCode.findUnique).not.toHaveBeenCalled();
      expect(ctx.prisma.discountCode.updateMany).not.toHaveBeenCalled();
    });

    it('rejects a present but blank promo code instead of ignoring it', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuBySlug.mockResolvedValue(publicMenu());
      ctx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });
      ctx.prisma.discountCode.findUnique.mockResolvedValue(null);

      const failure = ctx.service.createPublicOrder(
        'my-menu',
        createDto({ discountCode: '' }),
      );

      await expect(failure).rejects.toThrow('order.discount_invalid');
      expect(ctx.prisma.discountCode.findUnique).toHaveBeenCalledWith({
        where: { code: '' },
      });
      expect(ctx.orderRepository.create).not.toHaveBeenCalled();
      expect(ctx.prisma.discountCode.updateMany).not.toHaveBeenCalled();
    });

    it('rejects an unknown promo before writing anything', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuBySlug.mockResolvedValue(publicMenu());
      ctx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });
      ctx.prisma.discountCode.findUnique.mockResolvedValue(null);

      const failure = ctx.service.createPublicOrder(
        'my-menu',
        createDto({ discountCode: 'NOPE' }),
      );

      await expect(failure).rejects.toThrow('order.discount_invalid');
      expect(ctx.orderRepository.create).not.toHaveBeenCalled();
      expect(ctx.prisma.discountCode.updateMany).not.toHaveBeenCalled();
    });

    it('rejects an inactive promo', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuBySlug.mockResolvedValue(publicMenu());
      ctx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });
      ctx.prisma.discountCode.findUnique.mockResolvedValue(
        discountRow({ isActive: false }),
      );

      const failure = ctx.service.createPublicOrder(
        'my-menu',
        createDto({ discountCode: 'WELCOME10' }),
      );

      await expect(failure).rejects.toThrow('order.discount_invalid');
      expect(ctx.orderRepository.create).not.toHaveBeenCalled();
      expect(ctx.prisma.discountCode.updateMany).not.toHaveBeenCalled();
    });

    it('rejects an expired promo', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuBySlug.mockResolvedValue(publicMenu());
      ctx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });
      ctx.prisma.discountCode.findUnique.mockResolvedValue(
        discountRow({ expiresAt: new Date(Date.now() - 1000) }),
      );

      const failure = ctx.service.createPublicOrder(
        'my-menu',
        createDto({ discountCode: 'WELCOME10' }),
      );

      await expect(failure).rejects.toThrow('order.discount_expired');
      expect(ctx.orderRepository.create).not.toHaveBeenCalled();
      expect(ctx.prisma.discountCode.updateMany).not.toHaveBeenCalled();
    });

    it('rejects a used-up promo', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuBySlug.mockResolvedValue(publicMenu());
      ctx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });
      ctx.prisma.discountCode.findUnique.mockResolvedValue(
        discountRow({ maxUses: 1, usedCount: 1 }),
      );

      const failure = ctx.service.createPublicOrder(
        'my-menu',
        createDto({ discountCode: 'WELCOME10' }),
      );

      await expect(failure).rejects.toThrow('order.discount_used_up');
      expect(ctx.orderRepository.create).not.toHaveBeenCalled();
      expect(ctx.prisma.discountCode.updateMany).not.toHaveBeenCalled();
    });

    it('rejects a subscription-only promo on the order path', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuBySlug.mockResolvedValue(publicMenu());
      ctx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });
      ctx.prisma.discountCode.findUnique.mockResolvedValue(
        discountRow({ applicableToOrders: false }),
      );

      const failure = ctx.service.createPublicOrder(
        'my-menu',
        createDto({ discountCode: 'WELCOME10' }),
      );

      await expect(failure).rejects.toThrow('order.discount_not_applicable');
      expect(ctx.orderRepository.create).not.toHaveBeenCalled();
      expect(ctx.prisma.discountCode.updateMany).not.toHaveBeenCalled();
    });

    it('ignores the subscription plan scope when the code applies to orders', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuBySlug.mockResolvedValue(publicMenu());
      ctx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });
      // `applicablePlans` is subscription-only: on the order path the scope
      // flag decides, so a code restricted to the 'pro' plan still applies.
      ctx.prisma.discountCode.findUnique.mockResolvedValue(
        discountRow({ applicablePlans: ['pro'] }),
      );

      const result = await ctx.service.createPublicOrder(
        'my-menu',
        createDto({ discountCode: 'WELCOME10' }),
      );

      expect(result.discount).toBe(36000);
      expect(result.total).toBe(324000);
      expect(result.discountCode).toBe('WELCOME10');
      expect(ctx.orderRepository.create).toHaveBeenCalledTimes(1);
      expect(ctx.prisma.discountCode.updateMany).toHaveBeenCalledTimes(1);
    });

    it('reports the first promo failure in contract order', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuBySlug.mockResolvedValue(publicMenu());
      ctx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });
      // Everything wrong at once: only the first check may answer.
      ctx.prisma.discountCode.findUnique.mockResolvedValue(
        discountRow({
          isActive: false,
          expiresAt: new Date(Date.now() - 1000),
          maxUses: 1,
          usedCount: 1,
          applicableToOrders: false,
        }),
      );

      await expect(
        ctx.service.createPublicOrder(
          'my-menu',
          createDto({ discountCode: 'WELCOME10' }),
        ),
      ).rejects.toThrow('order.discount_invalid');

      // Inactive cleared: expiry wins over used-up and scope.
      ctx.prisma.discountCode.findUnique.mockResolvedValue(
        discountRow({
          expiresAt: new Date(Date.now() - 1000),
          maxUses: 1,
          usedCount: 1,
          applicableToOrders: false,
        }),
      );

      await expect(
        ctx.service.createPublicOrder(
          'my-menu',
          createDto({ discountCode: 'WELCOME10' }),
        ),
      ).rejects.toThrow('order.discount_expired');
      expect(ctx.orderRepository.create).not.toHaveBeenCalled();
    });

    it('rejects the losing submit when the last use is taken between read and reserve', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuBySlug.mockResolvedValue(publicMenu());
      ctx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });
      ctx.prisma.discountCode.findUnique.mockResolvedValue(
        discountRow({ maxUses: 1, usedCount: 0 }),
      );
      // Another submit claimed the last use after this one's read.
      ctx.prisma.discountCode.updateMany.mockResolvedValue({ count: 0 });

      const failure = ctx.service.createPublicOrder(
        'my-menu',
        createDto({ discountCode: 'WELCOME10' }),
      );

      await expect(failure).rejects.toThrow('order.discount_used_up');
      // The ceiling is part of the same guarded statement, never a read-then-write.
      expect(ctx.prisma.discountCode.updateMany).toHaveBeenCalledWith({
        where: {
          code: 'WELCOME10',
          isActive: true,
          applicableToOrders: true,
          usedCount: { lt: 1 },
        },
        data: { usedCount: { increment: 1 } },
      });
      expect(ctx.orderRepository.create).not.toHaveBeenCalled();
    });

    it('does not reserve a promo use when the stock gate rejects the order', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuBySlug.mockResolvedValue(publicMenu());
      ctx.recipeService.getRecipeCost.mockResolvedValue({
        lines: [{ feasible: false }],
      });
      ctx.prisma.discountCode.findUnique.mockResolvedValue(discountRow());

      const failure = ctx.service.createPublicOrder(
        'my-menu',
        createDto({ discountCode: 'WELCOME10' }),
      );

      await expect(failure).rejects.toThrow('order.insufficient_stock');
      expect(ctx.prisma.discountCode.updateMany).not.toHaveBeenCalled();
      expect(ctx.orderRepository.create).not.toHaveBeenCalled();
    });

    it('reserves exactly one use across an orderNumber retry', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuBySlug.mockResolvedValue(publicMenu());
      ctx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });
      ctx.prisma.discountCode.findUnique.mockResolvedValue(discountRow());
      ctx.orderRepository.nextOrderNumber
        .mockResolvedValueOnce('A-1001')
        .mockResolvedValueOnce('A-1002');
      const collision = Object.assign(new Error('unique'), {
        code: 'P2002',
        // #290: only the order-number sequence retries; a key collision
        // replays instead.
        meta: { target: ['userId', 'orderNumber'] },
      });
      ctx.orderRepository.create
        .mockRejectedValueOnce(collision)
        .mockImplementation((doc: Record<string, unknown>) =>
          Promise.resolve(orderRow({ ...doc, id: randomUUID() })),
        );

      // The transaction mock behaves like PostgreSQL: a throw rolls the
      // counter increment back, so the retry cannot double-count the code.
      let usedCount = 0;
      ctx.prisma.$transaction.mockImplementation(
        async (fn: (tx: unknown) => unknown) => {
          const before = usedCount;
          try {
            return await fn(ctx.prisma);
          } catch (err) {
            usedCount = before;
            throw err;
          }
        },
      );
      ctx.prisma.discountCode.updateMany.mockImplementation(
        (args: { data: { usedCount: { increment?: number } } }) => {
          if (args.data.usedCount.increment) usedCount += 1;
          return Promise.resolve({ count: 1 });
        },
      );

      const result = await ctx.service.createPublicOrder(
        'my-menu',
        createDto({ discountCode: 'WELCOME10' }),
      );

      expect(result.orderNumber).toBe('A-1002');
      expect(usedCount).toBe(1);
      // Once per attempt, but the loser's increment was rolled back.
      expect(ctx.prisma.discountCode.updateMany).toHaveBeenCalledTimes(2);
      expect(ctx.orderRepository.create).toHaveBeenCalledTimes(2);
    });

    it('refuses a disabled order type, writing nothing', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuBySlug.mockResolvedValue(publicMenu());
      ctx.prisma.user.findUnique.mockResolvedValue({
        ordering_methods: ['takeaway'],
        payment_methods: [],
      });

      const dto = createDto({ type: 'dine_in' });

      await expect(
        ctx.service.createPublicOrder('my-menu', dto),
      ).rejects.toMatchObject({ message: 'order.ordering_method_disabled' });

      // The settings belong to the menu owner, never to the anonymous caller.
      expect(ctx.prisma.user.findUnique).toHaveBeenCalledWith({
        where: { id: ownerId },
        select: { ordering_methods: true, payment_methods: true },
      });
      expect(ctx.orderRepository.create).not.toHaveBeenCalled();
    });

    it('accepts an order type the business configured', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuBySlug.mockResolvedValue(publicMenu());
      ctx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });
      ctx.prisma.user.findUnique.mockResolvedValue({
        ordering_methods: ['dine_in'],
        payment_methods: [],
      });

      await ctx.service.createPublicOrder(
        'my-menu',
        createDto({ type: 'dine_in' }),
      );

      expect(ctx.orderRepository.create).toHaveBeenCalledTimes(1);
    });

    it('keeps taking orders when settings cannot be read', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuBySlug.mockResolvedValue(publicMenu());
      ctx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });
      ctx.prisma.user.findUnique.mockRejectedValue(new Error('db down'));

      await ctx.service.createPublicOrder(
        'my-menu',
        createDto({ type: 'delivery' }),
      );

      expect(ctx.orderRepository.create).toHaveBeenCalledTimes(1);
    });
  });

  describe('resolveOrderDiscount (#197)', () => {
    it('rounds a fractional percent to the nearest toman', async () => {
      const ctx = setup();
      ctx.prisma.discountCode.findUnique.mockResolvedValue(
        discountRow({ type: 'percent', value: 12.5 }),
      );

      const applied = await ctx.service.resolveOrderDiscount(
        ownerId,
        'WELCOME10',
        999,
      );

      // round(999 * 12.5 / 100) = round(124.875) = 125.
      expect(applied.amount).toBe(125);
      expect(applied.code).toBe('WELCOME10');
    });
  });

  describe('receipt breakdown (#309)', () => {
    it('prices net + serviceCharge + tax + tip', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuBySlug.mockResolvedValue(pricedMenu(200000));
      ctx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });
      // 1000 basis points = 10%.
      ctx.prisma.user.findUnique.mockResolvedValue({
        serviceChargeRate: 1000,
        taxRate: 1000,
      });

      const result = await ctx.service.createPublicOrder(
        'my-menu',
        createDto({ items: [{ menuItemId: itemA, qty: 1 }], tip: 5000 }),
      );

      // 200000 + 20000 + 20000 + 5000: the contract's worked example.
      expect(result).toMatchObject({
        subtotal: 200000,
        discount: 0,
        serviceCharge: 20000,
        tax: 20000,
        tip: 5000,
        total: 245000,
      });
    });

    it('freezes the breakdown on the order write', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuBySlug.mockResolvedValue(pricedMenu(200000));
      ctx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });
      ctx.prisma.user.findUnique.mockResolvedValue({
        serviceChargeRate: 1000,
        taxRate: 1000,
      });

      await ctx.service.createPublicOrder(
        'my-menu',
        createDto({ items: [{ menuItemId: itemA, qty: 1 }], tip: 5000 }),
      );

      expect(ctx.orderRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({
          subtotal: 200000,
          serviceCharge: 20000,
          tax: 20000,
          tip: 5000,
          total: 245000,
        }),
        expect.anything(),
      );
    });

    it('reads the rates from the tenant row', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuBySlug.mockResolvedValue(pricedMenu(200000));
      ctx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });

      await ctx.service.createPublicOrder(
        'my-menu',
        createDto({ items: [{ menuItemId: itemA, qty: 1 }] }),
      );

      expect(ctx.prisma.user.findUnique).toHaveBeenCalledWith({
        where: { id: ownerId },
        select: { serviceChargeRate: true, taxRate: true },
      });
    });

    it('applies the discount before the rates', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuBySlug.mockResolvedValue(pricedMenu(200000));
      ctx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });
      ctx.prisma.discountCode.findUnique.mockResolvedValue(
        discountRow({ type: 'amount', value: 50000 }),
      );
      ctx.prisma.user.findUnique.mockResolvedValue({
        serviceChargeRate: 1000,
        taxRate: 1000,
      });

      const result = await ctx.service.createPublicOrder(
        'my-menu',
        createDto({
          items: [{ menuItemId: itemA, qty: 1 }],
          discountCode: 'WELCOME10',
        }),
      );

      // net = 150000, not 200000: both rates see the discounted base.
      expect(result.serviceCharge).toBe(15000);
      expect(result.tax).toBe(15000);
      expect(result.total).toBe(180000);
    });

    it('computes tax on the net, not on the service charge', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuBySlug.mockResolvedValue(pricedMenu(200000));
      ctx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });
      ctx.prisma.user.findUnique.mockResolvedValue({
        serviceChargeRate: 1000,
        taxRate: 1000,
      });

      const result = await ctx.service.createPublicOrder(
        'my-menu',
        createDto({ items: [{ menuItemId: itemA, qty: 1 }] }),
      );

      // 10% of 200000, not 10% of the 220000 that already includes the
      // service charge.
      expect(result.tax).toBe(20000);
      expect(result.tax).not.toBe(22000);
    });

    it('rounds each rate line half-up to whole Rial', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuBySlug.mockResolvedValue(pricedMenu(100));
      ctx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });
      // 100 * 50 / 10000 = 0.5 -> 1; 100 * 40 / 10000 = 0.4 -> 0.
      ctx.prisma.user.findUnique.mockResolvedValue({
        serviceChargeRate: 50,
        taxRate: 40,
      });

      const result = await ctx.service.createPublicOrder(
        'my-menu',
        createDto({ items: [{ menuItemId: itemA, qty: 1 }] }),
      );

      expect(result.serviceCharge).toBe(1);
      expect(result.tax).toBe(0);
      expect(result.total).toBe(101);
    });

    it('keeps the pre-#309 total with no rates and no tip', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuBySlug.mockResolvedValue(publicMenu());
      ctx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });

      const result = await ctx.service.createPublicOrder(
        'my-menu',
        createDto(),
      );

      expect(result).toMatchObject({
        subtotal: 360000,
        serviceCharge: 0,
        tax: 0,
        tip: 0,
        total: 360000,
      });
    });

    it('charges zero when the tenant rates are unreadable', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuBySlug.mockResolvedValue(publicMenu());
      ctx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });
      ctx.prisma.user.findUnique.mockRejectedValue(new Error('db down'));

      const result = await ctx.service.createPublicOrder(
        'my-menu',
        createDto(),
      );

      // Fail-open like the order settings: an unreadable row can only
      // undercharge, never close a business that is still taking orders.
      expect(result.serviceCharge).toBe(0);
      expect(result.tax).toBe(0);
      expect(result.total).toBe(360000);
      expect(ctx.orderRepository.create).toHaveBeenCalledTimes(1);
    });

    it('carries the tip into a credit order debt row', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuById.mockResolvedValue(publicMenu());
      ctx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });

      await ctx.service.createManualOrder(
        ownerId,
        createDto({
          menuId,
          paymentMethod: 'credit',
          customerPhone: '09123456789',
          tip: 5000,
        }),
      );

      // The customer owes the tip too: 360000 + 5000.
      expect(ctx.orderRepository.createDebt).toHaveBeenCalledWith(
        expect.objectContaining({ total: 365000 }),
        expect.anything(),
      );
    });

    it('rejects a receipt total over Int4 and writes nothing', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuBySlug.mockResolvedValue(
        pricedMenu(2_000_000_000),
      );
      ctx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });
      ctx.prisma.user.findUnique.mockResolvedValue({
        serviceChargeRate: 10000,
        taxRate: 10000,
      });

      await expect(
        ctx.service.createPublicOrder(
          'my-menu',
          createDto({
            items: [{ menuItemId: itemA, qty: 1 }],
            tip: 1_000_000_000,
          }),
        ),
      ).rejects.toMatchObject({ message: 'order.total_too_large' });

      // 2e9 + 2e9 + 2e9 + 1e9 overflows the money columns: no number, no
      // reservation and no order may be written.
      expect(ctx.orderRepository.nextOrderNumber).not.toHaveBeenCalled();
      expect(ctx.orderRepository.create).not.toHaveBeenCalled();
      expect(ctx.prisma.discountCode.updateMany).not.toHaveBeenCalled();
    });

    it('echoes the stored breakdown on the detail read', async () => {
      const ctx = setup();
      const base = orderRow({
        serviceCharge: 20000,
        tax: 20000,
        tip: 5000,
        total: 245000,
      });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);

      const detail = await ctx.service.getOrderDetail(ownerId, base.id);

      expect(detail.serviceCharge).toBe(20000);
      expect(detail.tax).toBe(20000);
      expect(detail.tip).toBe(5000);
      expect(detail.total).toBe(245000);
    });

    it('reports a legacy order as three zeros', async () => {
      const ctx = setup();
      const base = orderRow();
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);

      const detail = await ctx.service.getOrderDetail(ownerId, base.id);

      // Pre-migration rows (and old fixtures) have no breakdown: the wire
      // stays additive with zeros, never undefined.
      expect(detail.serviceCharge).toBe(0);
      expect(detail.tax).toBe(0);
      expect(detail.tip).toBe(0);
    });
  });

  describe('changeStatus', () => {
    it('consumes inventory exactly once when confirming', async () => {
      const ctx = setup();
      const base = orderRow({
        items: [
          { menuItemId: itemA, qty: 2 },
          { menuItemId: itemB, qty: 1 },
        ],
      });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.recipeService.getRecipeCost.mockResolvedValue({
        lines: [{ feasible: true }],
      });
      ctx.recipeService.consumeSale.mockResolvedValue(
        saleResult([{ batchId: batchOne, qtyBase: 200, unitCost: 0.1 }]),
      );

      const res = await ctx.service.changeStatus(ownerId, base.id, 'confirmed');

      expect(ctx.recipeService.consumeSale).toHaveBeenCalledTimes(2);
      expect(ctx.recipeService.consumeSale).toHaveBeenCalledWith(
        ownerId,
        { menuItemId: itemA, quantity: 2 },
        expect.anything(),
      );
      // Feasibility is re-checked at confirmation time, before deducting.
      expect(ctx.recipeService.getRecipeCost).toHaveBeenCalled();
      // The exact batches taken are recorded on the order in the same write.
      const update = statusUpdate(ctx);
      expect(update.appendDebits).toHaveLength(2);
      expect(ctx.orderRepository.applyStatusChange).toHaveBeenCalledWith(
        base.id,
        ownerId,
        expect.objectContaining({ status: 'confirmed', from: 'pending' }),
        expect.anything(),
      );
      expect(res.status).toBe('confirmed');
    });

    it('releases low-stock notices only after the commit', async () => {
      const ctx = setup();
      const base = orderRow();
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      const tx = deferNextTransaction(ctx.prisma);

      const pending = ctx.service.changeStatus(ownerId, base.id, 'confirmed');
      // The callback has finished and the transaction is still open: a flush
      // moved inside it would already be visible here.
      await tx.ran;
      expect(ctx.prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(ctx.inventoryService.flushLowStockInbox).not.toHaveBeenCalled();

      tx.commit();
      await pending;

      expect(ctx.inventoryService.flushLowStockInbox).toHaveBeenCalledTimes(1);
      expect(ctx.inventoryService.flushLowStockInbox).toHaveBeenCalledWith(
        expect.anything(),
      );
    });

    it('drops low-stock notices when the transaction rolls back', async () => {
      const ctx = setup();
      const base = orderRow();
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.orderRepository.applyStatusChange.mockRejectedValue(
        new Error('write failed'),
      );

      await expect(
        ctx.service.changeStatus(ownerId, base.id, 'confirmed'),
      ).rejects.toThrow('write failed');

      // The transaction never committed: a queued «low stock» message would be
      // a lie, so nothing may be flushed (#24).
      expect(ctx.inventoryService.flushLowStockInbox).not.toHaveBeenCalled();
    });

    it('pushes the status change only after the transaction commits', async () => {
      const ctx = setup();
      const base = orderRow({ status: 'preparing' });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      const tx = deferNextTransaction(ctx.prisma);

      const pending = ctx.service.changeStatus(ownerId, base.id, 'ready');
      // The callback has finished and the transaction is still open: a push
      // moved inside it would already be visible here.
      await tx.ran;
      expect(ctx.pushService.notifyOrderStatusChanged).not.toHaveBeenCalled();

      tx.commit();
      await pending;

      expect(ctx.pushService.notifyOrderStatusChanged).toHaveBeenCalledWith(
        ownerId,
        { id: base.id, orderNumber: base.orderNumber, status: 'ready' },
      );
    });

    it('does not push when the status machine rejects the move', async () => {
      const ctx = setup();
      const base = orderRow(); // pending
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);

      await expect(
        ctx.service.changeStatus(ownerId, base.id, 'ready'),
      ).rejects.toThrow(BadRequestException);

      expect(ctx.orderRepository.applyStatusChange).not.toHaveBeenCalled();
      expect(ctx.pushService.notifyOrderStatusChanged).not.toHaveBeenCalled();
    });

    it('does not push when the compare-and-set lost the race', async () => {
      const ctx = setup();
      const base = orderRow();
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.orderRepository.applyStatusChange.mockResolvedValue(null);

      await expect(
        ctx.service.changeStatus(ownerId, base.id, 'confirmed'),
      ).rejects.toThrow('order.invalid_status_transition');

      expect(ctx.pushService.notifyOrderStatusChanged).not.toHaveBeenCalled();
    });

    it('pushes once per transition; a retry is rejected and pushes nothing', async () => {
      const ctx = setup();
      const base = orderRow({ status: 'preparing' });
      ctx.orderRepository.findOwnedById
        .mockResolvedValueOnce(base)
        .mockResolvedValueOnce(orderRow({ id: base.id, status: 'ready' }));

      await ctx.service.changeStatus(ownerId, base.id, 'ready');
      await expect(
        ctx.service.changeStatus(ownerId, base.id, 'ready'),
      ).rejects.toThrow(BadRequestException);

      expect(ctx.pushService.notifyOrderStatusChanged).toHaveBeenCalledTimes(1);
    });

    it('still returns the moved order when the status push fails', async () => {
      const ctx = setup();
      const base = orderRow();
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.pushService.notifyOrderStatusChanged.mockRejectedValue(
        new Error('push down'),
      );

      const res = await ctx.service.changeStatus(ownerId, base.id, 'confirmed');

      // Best effort: the status write already committed, so a push failure
      // must not surface as a failed request.
      expect(res.status).toBe('confirmed');
    });

    it('confirms lines without a recipe (no inventory control)', async () => {
      const ctx = setup();
      const base = orderRow({ items: [{ menuItemId: itemA, qty: 1 }] });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      const recipeMissing = new NotFoundException('inventory.recipe_not_found');
      ctx.recipeService.getRecipeCost.mockRejectedValue(recipeMissing);
      ctx.itemRepository.findOwnedItemById.mockResolvedValue({ id: itemA });
      ctx.recipeService.consumeSale.mockRejectedValue(recipeMissing);

      const res = await ctx.service.changeStatus(ownerId, base.id, 'confirmed');

      expect(res.status).toBe('confirmed');
      const update = statusUpdate(ctx);
      expect(update.appendDebits).toBeUndefined();
      expect(ctx.inventoryService.returnAllocations).not.toHaveBeenCalled();
      expect(ctx.orderRepository.applyStatusChange).toHaveBeenCalledTimes(1);
    });

    it('confirms a pending order whose only line was deleted (#14)', async () => {
      const ctx = setup();
      const base = orderRow({ items: [{ menuItemId: null, qty: 1 }] });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      // The real recipe service 404s for the empty id `idStr(null)` produces,
      // and an owner-scoped lookup cannot find a deleted catalogue item.
      ctx.recipeService.getRecipeCost.mockRejectedValue(
        new NotFoundException('inventory.recipe_not_found'),
      );
      ctx.itemRepository.findOwnedItemById.mockResolvedValue(null);
      ctx.recipeService.consumeSale.mockRejectedValue(
        new NotFoundException('inventory.recipe_not_found'),
      );

      const res = await ctx.service.changeStatus(ownerId, base.id, 'confirmed');

      expect(res.status).toBe('confirmed');
      expect(ctx.recipeService.getRecipeCost).not.toHaveBeenCalled();
      expect(ctx.recipeService.consumeSale).not.toHaveBeenCalled();
      expect(ctx.itemRepository.findOwnedItemById).not.toHaveBeenCalled();
      expect(statusUpdate(ctx).appendDebits).toBeUndefined();
      expect(ctx.orderRepository.applyStatusChange).toHaveBeenCalledTimes(1);
    });

    it('skips a deleted line but consumes the remaining lines (#14)', async () => {
      const ctx = setup();
      const base = orderRow({
        items: [
          { menuItemId: null, qty: 3 },
          { menuItemId: itemA, qty: 2 },
        ],
      });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.itemRepository.findOwnedItemById.mockResolvedValue(null);
      ctx.recipeService.getRecipeCost.mockImplementation(
        (_owner: string, id: string) =>
          id === ''
            ? Promise.reject(
                new NotFoundException('inventory.recipe_not_found'),
              )
            : Promise.resolve({ lines: [{ feasible: true }] }),
      );
      ctx.recipeService.consumeSale.mockImplementation(
        (_owner: string, input: { menuItemId: string }) =>
          input.menuItemId === ''
            ? Promise.reject(
                new NotFoundException('inventory.recipe_not_found'),
              )
            : Promise.resolve(
                saleResult([
                  { batchId: batchOne, qtyBase: 200, unitCost: 0.1 },
                ]),
              ),
      );

      const res = await ctx.service.changeStatus(ownerId, base.id, 'confirmed');

      expect(res.status).toBe('confirmed');
      expect(ctx.recipeService.getRecipeCost).toHaveBeenCalledTimes(1);
      expect(ctx.recipeService.getRecipeCost).toHaveBeenCalledWith(
        ownerId,
        itemA,
        2,
      );
      expect(ctx.recipeService.consumeSale).toHaveBeenCalledTimes(1);
      expect(ctx.recipeService.consumeSale).toHaveBeenCalledWith(
        ownerId,
        { menuItemId: itemA, quantity: 2 },
        expect.anything(),
      );
      expect(ctx.itemRepository.findOwnedItemById).not.toHaveBeenCalled();
      expect(statusUpdate(ctx).appendDebits).toHaveLength(1);
    });

    it('still rejects a missing but non-null item at confirmation (#14)', async () => {
      const ctx = setup();
      const base = orderRow({ items: [{ menuItemId: itemB, qty: 1 }] });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      const recipeMissing = new NotFoundException('inventory.recipe_not_found');
      ctx.recipeService.getRecipeCost.mockRejectedValue(recipeMissing);
      ctx.itemRepository.findOwnedItemById.mockResolvedValue(null);
      ctx.recipeService.consumeSale.mockRejectedValue(recipeMissing);

      await expect(
        ctx.service.changeStatus(ownerId, base.id, 'confirmed'),
      ).rejects.toMatchObject({ message: 'order.item_not_found' });
      expect(ctx.recipeService.consumeSale).not.toHaveBeenCalled();
      expect(ctx.orderRepository.applyStatusChange).not.toHaveBeenCalled();
    });

    it('does not touch inventory before confirmation', async () => {
      const ctx = setup();
      const base = orderRow({ status: 'confirmed' });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);

      await ctx.service.changeStatus(ownerId, base.id, 'preparing');

      expect(ctx.recipeService.consumeSale).not.toHaveBeenCalled();
      expect(ctx.recipeService.getRecipeCost).not.toHaveBeenCalled();
      expect(ctx.inventoryService.returnAllocations).not.toHaveBeenCalled();
      expect(statusUpdate(ctx).status).toBe('preparing');
    });

    it('records each transition in statusHistory with actor and note', async () => {
      const ctx = setup();
      const base = orderRow({ items: [] });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);

      await ctx.service.changeStatus(
        ownerId,
        base.id,
        'confirmed',
        'تماس گرفته شد',
      );

      expect(statusUpdate(ctx).history).toMatchObject({
        from: 'pending',
        to: 'confirmed',
        by: ownerId,
        note: 'تماس گرفته شد',
      });
    });

    it('audits a status change with actor, tenant and before/after', async () => {
      const ctx = setup();
      const base = orderRow({ items: [] });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);

      await ctx.service.changeStatus(
        ownerId,
        base.id,
        'confirmed',
        'تماس گرفته شد',
        undefined,
        undefined,
        undefined,
        'req-2',
      );

      expect(ctx.auditService.record).toHaveBeenCalledTimes(1);
      const entry = (
        ctx.auditService.record.mock.calls[0] as unknown as unknown[]
      )[0] as {
        actorId: string;
        ownerId: string;
        action: string;
        targetType: string;
        targetId: string;
        requestId?: string;
        details: Record<string, unknown>;
      };
      expect(entry).toMatchObject({
        actorId: ownerId,
        ownerId,
        action: 'order.status_changed',
        targetType: 'order',
        targetId: base.id,
        requestId: 'req-2',
      });
      expect(entry.details).toMatchObject({
        from: 'pending',
        to: 'confirmed',
        note: 'تماس گرفته شد',
      });
      // The audit row joins the status transaction, never the base client.
      const auditArgs = ctx.auditService.record.mock.calls[0] as unknown[];
      expect(auditArgs[1]).toBe(ctx.prisma);
    });

    it('audits a cancellation with the cancellation code', async () => {
      const ctx = setup();
      const base = orderRow({ status: 'pending', items: [] });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);

      await ctx.service.changeStatus(
        ownerId,
        base.id,
        'cancelled',
        'مشتری منصرف شد',
      );

      const entry = (
        ctx.auditService.record.mock.calls[0] as unknown as unknown[]
      )[0] as {
        action: string;
        ownerId: string;
        details: Record<string, unknown>;
      };
      expect(entry).toMatchObject({
        action: 'order.order_cancelled',
        ownerId,
      });
      expect(entry.details).toMatchObject({ to: 'cancelled' });
    });

    it('writes no audit row when the transition is rejected', async () => {
      const ctx = setup();
      const base = orderRow({ status: 'pending', items: [] });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);

      await expect(
        ctx.service.changeStatus(ownerId, base.id, 'completed'),
      ).rejects.toBeInstanceOf(BadRequestException);

      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });

    it('stores the prep estimate when the restaurant sends one (#122)', async () => {
      const ctx = setup();
      const base = orderRow({ items: [] });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);

      const res = await ctx.service.changeStatus(
        ownerId,
        base.id,
        'confirmed',
        undefined,
        undefined,
        undefined,
        25,
      );

      expect(statusUpdate(ctx).etaMinutes).toBe(25);
      expect(res.etaMinutes).toBe(25);
    });

    it('leaves a previous estimate alone when none is sent (#122)', async () => {
      const ctx = setup();
      const base = orderRow({
        items: [],
        status: 'confirmed',
        etaMinutes: 20,
      });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      // The write does not touch the estimate, so the row keeps its value.
      ctx.orderRepository.applyStatusChange.mockResolvedValue({
        ...base,
        status: 'preparing',
      });

      const res = await ctx.service.changeStatus(ownerId, base.id, 'preparing');

      // The key is absent, so Prisma's update never clears the stored value.
      expect(statusUpdate(ctx)).not.toHaveProperty('etaMinutes');
      expect(res.etaMinutes).toBe(20);
    });

    it('omits the estimate on legacy orders that never set one (#122)', async () => {
      const ctx = setup();
      const base = orderRow({ items: [], status: 'confirmed' });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);

      const res = await ctx.service.changeStatus(ownerId, base.id, 'preparing');

      expect('etaMinutes' in res).toBe(false);
    });

    it('rejects confirmation when stock runs out and keeps pending', async () => {
      const ctx = setup();
      const base = orderRow({ items: [{ menuItemId: itemA, qty: 1 }] });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.itemRepository.findOwnedItemById.mockResolvedValue({ id: itemA });
      ctx.recipeService.getRecipeCost.mockResolvedValue({
        lines: [{ feasible: false }],
      });

      await expect(
        ctx.service.changeStatus(ownerId, base.id, 'confirmed'),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(ctx.recipeService.consumeSale).not.toHaveBeenCalled();
      // Nothing was written: the status and its history are one nested write.
      expect(ctx.orderRepository.applyStatusChange).not.toHaveBeenCalled();
    });

    it('relies on the enclosing transaction to roll back lines already deducted', async () => {
      const ctx = setup();
      const base = orderRow({
        items: [
          { menuItemId: itemA, qty: 1 },
          { menuItemId: itemB, qty: 1 },
          { menuItemId: itemC, qty: 1 },
        ],
      });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      // The feasibility gate passed a moment ago; the FIFO deduction of line
      // 2 then hits an empty batch (concurrent sale).
      ctx.recipeService.getRecipeCost.mockResolvedValue({
        lines: [{ feasible: true }],
      });
      ctx.recipeService.consumeSale
        .mockResolvedValueOnce(
          saleResult([{ batchId: batchOne, qtyBase: 200, unitCost: 0.1 }]),
        )
        .mockRejectedValueOnce(
          new BadRequestException('inventory.insufficient_stock'),
        );

      const failure = ctx.service.changeStatus(ownerId, base.id, 'confirmed');

      // The caller still sees the actionable error. The whole Prisma
      // transaction rolls back, so line 1 is not credited a second time by
      // application code and the status write is never reached.
      await expect(failure).rejects.toBeInstanceOf(BadRequestException);
      await expect(failure).rejects.toThrow('order.insufficient_stock');
      const consumedItems = ctx.recipeService.consumeSale.mock.calls.map(
        ([, dto]) => (dto as { menuItemId: string }).menuItemId,
      );
      expect(consumedItems).toEqual([itemA, itemB]);
      expect(consumedItems.filter((id) => id === itemA)).toHaveLength(1);
      expect(ctx.recipeService.consumeSale).toHaveBeenCalledWith(
        ownerId,
        { menuItemId: itemA, quantity: 1 },
        expect.anything(),
      );
      expect(ctx.inventoryService.returnAllocations).not.toHaveBeenCalled();
      expect(ctx.orderRepository.applyStatusChange).not.toHaveBeenCalled();
      expect(ctx.prisma.$transaction).toHaveBeenCalledTimes(1);
    });

    it('survives a failing rollback without masking the shortage', async () => {
      const ctx = setup();
      const base = orderRow({
        items: [
          { menuItemId: itemA, qty: 1 },
          { menuItemId: itemB, qty: 1 },
        ],
      });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.recipeService.getRecipeCost.mockResolvedValue({
        lines: [{ feasible: true }],
      });
      ctx.recipeService.consumeSale
        .mockResolvedValueOnce(
          saleResult([{ batchId: batchOne, qtyBase: 200, unitCost: 0.1 }]),
        )
        .mockRejectedValueOnce(
          new BadRequestException('inventory.insufficient_stock'),
        );
      ctx.inventoryService.returnAllocations.mockRejectedValue(
        new Error('inventory down'),
      );

      await expect(
        ctx.service.changeStatus(ownerId, base.id, 'confirmed'),
      ).rejects.toThrow('order.insufficient_stock');
      expect(ctx.orderRepository.applyStatusChange).not.toHaveBeenCalled();
    });

    it('cancelling a confirmed order returns the consumed stock exactly once, before persisting', async () => {
      const ctx = setup();
      const base = debitOrder();
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.inventoryService.returnAllocations.mockResolvedValue({});

      await ctx.service.changeStatus(ownerId, base.id, 'cancelled');

      // The recorded batch is credited back at the price it was charged, and
      // the RETURN row points at the SALE reference it reverses.
      expect(ctx.inventoryService.returnAllocations).toHaveBeenCalledTimes(1);
      expect(ctx.inventoryService.returnAllocations).toHaveBeenCalledWith(
        ownerId,
        expect.objectContaining({
          itemId: invFlour,
          allocations: [{ batchId: batchOne, qtyBase: 10000, unitCost: 0.1 }],
          referenceType: 'ORDER_CANCEL',
          referenceId: 'recipe-1:v2:sale-9',
        }),
        expect.anything(),
      );
      // Stock is back BEFORE the status write: the order can never be
      // cancelled with its ingredients still deducted.
      expect(
        ctx.inventoryService.returnAllocations.mock.invocationCallOrder[0],
      ).toBeLessThan(
        ctx.orderRepository.applyStatusChange.mock.invocationCallOrder[0],
      );
      expect(ctx.orderRepository.applyStatusChange).toHaveBeenCalledWith(
        base.id,
        ownerId,
        expect.objectContaining({
          status: 'cancelled',
          from: 'confirmed',
          clearDebits: true,
        }),
        expect.anything(),
      );
      // A cancellation never consumes again.
      expect(ctx.recipeService.consumeSale).not.toHaveBeenCalled();
    });

    it('returns stock cancelled from any post-confirmation status', async () => {
      for (const status of ['confirmed', 'preparing', 'ready', 'served']) {
        const ctx = setup();
        const base = debitOrder({ status });
        ctx.orderRepository.findOwnedById.mockResolvedValue(base);
        ctx.inventoryService.returnAllocations.mockResolvedValue({});

        await ctx.service.changeStatus(ownerId, base.id, 'cancelled');

        expect(ctx.inventoryService.returnAllocations).toHaveBeenCalledTimes(1);
        expect(statusUpdate(ctx).clearDebits).toBe(true);
      }
    });

    it('leaves the order uncancelled when the stock return fails', async () => {
      const ctx = setup();
      const base = debitOrder();
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.inventoryService.returnAllocations.mockRejectedValue(
        new Error('batch is not reachable'),
      );

      const failure = ctx.service.changeStatus(ownerId, base.id, 'cancelled');

      await expect(failure).rejects.toBeInstanceOf(BadRequestException);
      await expect(failure).rejects.toThrow('order.stock_restock_failed');
      // Nothing written: the debt is still recorded, the status untouched.
      expect(ctx.orderRepository.applyStatusChange).not.toHaveBeenCalled();
    });

    it('cancelling a pending order returns no stock (nothing was consumed)', async () => {
      const ctx = setup();
      const base = orderRow({
        status: 'pending',
        items: [{ menuItemId: itemA, qty: 1 }],
      });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);

      await ctx.service.changeStatus(ownerId, base.id, 'cancelled');

      expect(ctx.inventoryService.returnAllocations).not.toHaveBeenCalled();
      expect(statusUpdate(ctx).status).toBe('cancelled');
      expect(statusUpdate(ctx)).not.toHaveProperty('clearDebits');
    });

    it('records the exact batches taken so a later cancel can reverse them', async () => {
      const ctx = setup();
      const base = orderRow({ items: [{ menuItemId: itemA, qty: 2 }] });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.recipeService.getRecipeCost.mockResolvedValue({
        lines: [{ feasible: true }],
      });
      // Two batches drained by one sale — a reversal must be able to name both.
      ctx.recipeService.consumeSale.mockResolvedValue(
        saleResult([
          { batchId: batchOne, qtyBase: 600, unitCost: 0.1 },
          { batchId: batchTwo, qtyBase: 400, unitCost: 0.2 },
        ]),
      );

      await ctx.service.changeStatus(ownerId, base.id, 'confirmed');

      const debits = statusUpdate(ctx).appendDebits ?? [];
      expect(debits).toHaveLength(2);
      // Both batches of the split are recorded, each at its charged price.
      expect(debits.map((d) => [d.batchId, d.qtyBase, d.unitCost])).toEqual([
        [batchOne, 600, 0.1],
        [batchTwo, 400, 0.2],
      ]);
      expect(
        debits.every((d) => d.saleReferenceId === 'recipe-1:v2:sale-9'),
      ).toBe(true);
      expect(typeof debits[0].inventoryItemId).toBe('string');
    });

    it('records nothing for a line whose recipe is absent (it consumed nothing)', async () => {
      const ctx = setup();
      const base = orderRow({ items: [{ menuItemId: itemA, qty: 1 }] });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.recipeService.getRecipeCost.mockRejectedValue(
        new NotFoundException('inventory.recipe_not_found'),
      );
      // No recipe means `consumeSale` itself finds nothing to consume.
      ctx.recipeService.consumeSale.mockRejectedValue(
        new NotFoundException('inventory.recipe_not_found'),
      );
      ctx.itemRepository.findOwnedItemById.mockResolvedValue({ id: itemA });

      await ctx.service.changeStatus(ownerId, base.id, 'confirmed');

      expect(ctx.inventoryService.returnAllocations).not.toHaveBeenCalled();
      // A recipe-less item carries no inventory control, so nothing is owed and
      // a later cancel will not try to return anything for it.
      expect(statusUpdate(ctx).appendDebits).toBeUndefined();
      expect(statusUpdate(ctx).status).toBe('confirmed');
    });

    it('records an oversell deficit with no batch so cancel can restore currentStock', async () => {
      const ctx = setup();
      const base = orderRow({ items: [{ menuItemId: itemA, qty: 1 }] });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.recipeService.getRecipeCost.mockResolvedValue({
        lines: [{ feasible: true }],
      });
      ctx.recipeService.consumeSale.mockResolvedValue({
        referenceId: 'recipe-1:v2:sale-9',
        lines: [
          {
            inventoryItemId: invFlour,
            qtyBase: 50,
            totalCost: 0,
            // Oversell deficit: priced at the last batch but never deducted
            // from a batch, so it is stored with no batch id.
            allocations: [{ batchId: null, qtyBase: 50, unitCost: 0.1 }],
          },
        ],
      });

      await ctx.service.changeStatus(ownerId, base.id, 'confirmed');

      expect(statusUpdate(ctx).appendDebits).toEqual([
        {
          inventoryItemId: invFlour,
          batchId: null,
          qtyBase: 50,
          unitCost: 0.1,
          saleReferenceId: 'recipe-1:v2:sale-9',
        },
      ]);
    });

    it('cancelling an oversell returns the batchless deficit to currentStock', async () => {
      const ctx = setup();
      const base = debitOrder({
        stockDebit: [debitRow({ batchId: null, qtyBase: 5000 })],
      });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.inventoryService.returnAllocations.mockResolvedValue({});

      await ctx.service.changeStatus(ownerId, base.id, 'cancelled');

      expect(ctx.inventoryService.returnAllocations).toHaveBeenCalledTimes(1);
      expect(ctx.inventoryService.returnAllocations).toHaveBeenCalledWith(
        ownerId,
        expect.objectContaining({
          itemId: invFlour,
          allocations: [{ batchId: null, qtyBase: 5000, unitCost: 0.1 }],
        }),
        expect.anything(),
      );
      expect(statusUpdate(ctx).status).toBe('cancelled');
      expect(statusUpdate(ctx).clearDebits).toBe(true);
    });

    it('cancelling a split oversell forwards both the real batch and the deficit', async () => {
      const ctx = setup();
      const base = debitOrder({
        stockDebit: [
          debitRow({ batchId: batchOne, qtyBase: 5000 }),
          debitRow({ batchId: null, qtyBase: 5000 }),
        ],
      });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.inventoryService.returnAllocations.mockResolvedValue({});

      await ctx.service.changeStatus(ownerId, base.id, 'cancelled');

      expect(ctx.inventoryService.returnAllocations).toHaveBeenCalledWith(
        ownerId,
        expect.objectContaining({
          allocations: [
            { batchId: batchOne, qtyBase: 5000, unitCost: 0.1 },
            { batchId: null, qtyBase: 5000, unitCost: 0.1 },
          ],
        }),
        expect.anything(),
      );
    });

    it('cancels a confirmed order whose recipe was later emptied (no silent stock loss)', async () => {
      // The reversal credits recorded batches, not the current recipe, so
      // editing or retiring the recipe after confirmation cannot change what
      // comes back.
      const ctx = setup();
      const base = debitOrder();
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.inventoryService.returnAllocations.mockResolvedValue({});

      await ctx.service.changeStatus(ownerId, base.id, 'cancelled');

      expect(ctx.recipeService.consumeSale).not.toHaveBeenCalled();
      expect(ctx.inventoryService.returnAllocations).toHaveBeenCalledTimes(1);
      expect(statusUpdate(ctx).status).toBe('cancelled');
    });

    it('never credits the same debit twice', async () => {
      const ctx = setup();
      const base = debitOrder();
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.inventoryService.returnAllocations.mockResolvedValue({});

      await ctx.service.changeStatus(ownerId, base.id, 'cancelled');
      expect(ctx.inventoryService.returnAllocations).toHaveBeenCalledTimes(1);

      // `cancelled` is terminal, so a second cancel is rejected outright.
      ctx.orderRepository.findOwnedById.mockResolvedValue(
        orderRow({ id: base.id, status: 'cancelled', stockDebit: [] }),
      );
      await expect(
        ctx.service.changeStatus(ownerId, base.id, 'cancelled'),
      ).rejects.toThrow('order.invalid_status_transition');
      expect(ctx.inventoryService.returnAllocations).toHaveBeenCalledTimes(1);
    });

    it('keeps the two sales of a shared ingredient under separate references', async () => {
      const ctx = setup();
      const shared = randomUUID();
      // One ingredient bought on two order lines = two `consumeSale` calls =
      // two SALE references. The reversal must not merge them, or the second
      // line's batches would be filed under the first line's sale.
      const base = orderRow({
        items: [
          { menuItemId: itemA, qty: 1 },
          { menuItemId: itemB, qty: 1 },
        ],
      });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.recipeService.getRecipeCost.mockResolvedValue({
        lines: [{ feasible: true }],
      });
      ctx.recipeService.consumeSale
        .mockResolvedValueOnce({
          referenceId: 'sale-1',
          lines: [
            {
              inventoryItemId: shared,
              qtyBase: 100,
              totalCost: 0,
              allocations: [{ batchId: batchOne, qtyBase: 100, unitCost: 0.1 }],
            },
          ],
        })
        .mockResolvedValueOnce({
          referenceId: 'sale-2',
          lines: [
            {
              inventoryItemId: shared,
              qtyBase: 60,
              totalCost: 0,
              allocations: [{ batchId: batchTwo, qtyBase: 60, unitCost: 0.2 }],
            },
          ],
        });

      await ctx.service.changeStatus(ownerId, base.id, 'confirmed');
      ctx.inventoryService.returnAllocations.mockResolvedValue({});
      ctx.orderRepository.findOwnedById.mockResolvedValue(
        orderRow({
          id: base.id,
          status: 'confirmed',
          stockDebit: (statusUpdate(ctx).appendDebits ?? []) as never,
        }),
      );
      await ctx.service.changeStatus(ownerId, base.id, 'cancelled');

      // Two credits, each anchored on its own sale.
      const refs = (
        ctx.inventoryService.returnAllocations.mock.calls as [string, unknown][]
      ).map((c) => (c[1] as { referenceId: string }).referenceId);
      expect(refs).toEqual(['sale-1', 'sale-2']);
    });

    it('releases the reserved promo use when the owner cancels', async () => {
      const ctx = setup();
      const discountCodeId = randomUUID();
      const base = orderRow({ status: 'pending', discountCodeId });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);

      await ctx.service.changeStatus(ownerId, base.id, 'cancelled');

      expect(ctx.prisma.discountCode.updateMany).toHaveBeenCalledWith({
        where: { id: discountCodeId, usedCount: { gt: 0 } },
        data: { usedCount: { decrement: 1 } },
      });
      expect(ctx.prisma.discountCode.updateMany).toHaveBeenCalledTimes(1);

      // Cancelled is terminal: a second owner cancel never reaches the CAS,
      // so the use is released exactly once.
      ctx.orderRepository.findOwnedById.mockResolvedValue(
        orderRow({ status: 'cancelled', discountCodeId }),
      );
      await expect(
        ctx.service.changeStatus(ownerId, base.id, 'cancelled'),
      ).rejects.toThrow('order.invalid_status_transition');
      expect(ctx.prisma.discountCode.updateMany).toHaveBeenCalledTimes(1);
    });

    it('keeps the reserved promo use when the order completes', async () => {
      const ctx = setup();
      const base = orderRow({ status: 'served', discountCodeId: randomUUID() });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);

      await ctx.service.changeStatus(ownerId, base.id, 'completed');

      expect(ctx.prisma.discountCode.updateMany).not.toHaveBeenCalled();
    });

    it('credits loyalty once when an order completes', async () => {
      const ctx = setup();
      const base = orderRow({ status: 'served', customerId: randomUUID() });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);

      await ctx.service.changeStatus(ownerId, base.id, 'completed');

      // The earn shares the completion transaction and reads the order row.
      expect(ctx.loyaltyService.earnForCompletedOrder).toHaveBeenCalledTimes(1);
      expect(ctx.loyaltyService.earnForCompletedOrder).toHaveBeenCalledWith(
        ctx.prisma,
        base,
      );
    });

    it('never credits loyalty on a cancellation', async () => {
      const ctx = setup();
      const base = orderRow({ status: 'confirmed' });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);

      await ctx.service.changeStatus(ownerId, base.id, 'cancelled');

      expect(ctx.loyaltyService.earnForCompletedOrder).not.toHaveBeenCalled();
    });

    it('does not credit loyalty when the completion is rejected', async () => {
      const ctx = setup();
      const base = orderRow({ status: 'pending', customerId: randomUUID() });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);

      await expect(
        ctx.service.changeStatus(ownerId, base.id, 'completed'),
      ).rejects.toBeInstanceOf(BadRequestException);

      expect(ctx.loyaltyService.earnForCompletedOrder).not.toHaveBeenCalled();
    });

    it('rejects invalid jumps (pending -> ready)', async () => {
      const ctx = setup();
      const base = orderRow({ status: 'pending' });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      await expect(
        ctx.service.changeStatus(ownerId, base.id, 'ready'),
      ).rejects.toMatchObject({
        message: 'order.invalid_status_transition',
      });
      expect(ctx.orderRepository.applyStatusChange).not.toHaveBeenCalled();
    });

    it('completes a valid status change', async () => {
      const ctx = setup();
      const base = orderRow({ items: [] });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);

      const res = await ctx.service.changeStatus(ownerId, base.id, 'confirmed');

      // Order status is announced by the order feed; `OrderService` has no
      // `MessageService` dependency, so this path cannot touch the inbox.
      expect(res.status).toBe('confirmed');
      expect(ctx.orderRepository.applyStatusChange).toHaveBeenCalledTimes(1);
    });

    it('rejects foreign orders (ownership)', async () => {
      const ctx = setup();
      // The owner-scoped read returns nothing for a foreign id, so the service
      // never holds another tenant's order.
      ctx.orderRepository.findOwnedById.mockResolvedValue(null);
      // `pending -> confirmed` is a legal transition, so only the ownership
      // gate can reject here — and nothing may be consumed or written.
      await expect(
        ctx.service.changeStatus(ownerId, randomUUID(), 'confirmed'),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(ctx.recipeService.getRecipeCost).not.toHaveBeenCalled();
      expect(ctx.recipeService.consumeSale).not.toHaveBeenCalled();
      expect(ctx.orderRepository.applyStatusChange).not.toHaveBeenCalled();
    });

    it('lets only one of two concurrent confirmations win the status write', async () => {
      const ctx = setup();
      const base = orderRow({ items: [] });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      // Both requests read `pending`; the first CAS matches and the second
      // finds the status already moved.
      ctx.orderRepository.applyStatusChange
        .mockResolvedValueOnce(orderRow({ id: base.id, status: 'confirmed' }))
        .mockResolvedValueOnce(null);

      const results = await Promise.allSettled([
        ctx.service.changeStatus(ownerId, base.id, 'confirmed'),
        ctx.service.changeStatus(ownerId, base.id, 'confirmed'),
      ]);

      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const rejected = results.find(
        (r): r is PromiseRejectedResult => r.status === 'rejected',
      );
      const reason = rejected?.reason as unknown;
      expect(reason).toBeInstanceOf(BadRequestException);
      expect(reason).toMatchObject({
        message: 'order.invalid_status_transition',
      });
      // Both writes carry the CAS predicate; only the winner is persisted.
      const writes = ctx.orderRepository.applyStatusChange.mock
        .calls as unknown as unknown[][];
      expect(writes).toHaveLength(2);
      for (const write of writes) {
        expect(write[2]).toMatchObject({ from: 'pending' });
      }
    });

    it('never resurrects an order when confirm and cancel race', async () => {
      const ctx = setup();
      const base = orderRow({ items: [] });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      // A tiny CAS: exactly one writer can match the status it read.
      let status = 'pending';
      ctx.orderRepository.applyStatusChange.mockImplementation(
        (
          id: string,
          userId: string,
          update: { from: string; status: string; history: unknown },
        ) => {
          if (status !== update.from) return Promise.resolve(null);
          status = update.status;
          return Promise.resolve(
            orderRow({
              id,
              userId,
              status: update.status,
              statusHistory: [update.history],
            }),
          );
        },
      );

      const results = await Promise.allSettled([
        ctx.service.changeStatus(ownerId, base.id, 'cancelled'),
        ctx.service.changeStatus(ownerId, base.id, 'confirmed'),
      ]);

      expect(['cancelled', 'confirmed']).toContain(status);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const rejected = results.find(
        (r): r is PromiseRejectedResult => r.status === 'rejected',
      );
      expect(rejected?.reason as unknown).toBeInstanceOf(BadRequestException);
    });
  });

  describe('changeKitchenStatus (#203)', () => {
    it('moves preparing → ready, attributing the employee and pushing ready once', async () => {
      const ctx = setup();
      const employeeId = randomUUID();
      const base = orderRow({ status: 'preparing' });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);

      const res = await ctx.service.changeKitchenStatus(
        ownerId,
        base.id,
        '  plated  ',
        employeeId,
      );

      expect(ctx.orderRepository.applyStatusChange).toHaveBeenCalledWith(
        base.id,
        ownerId,
        expect.objectContaining({
          status: 'ready',
          from: 'preparing',
        }),
        expect.anything(),
      );
      const update = statusUpdate(ctx);
      expect(update.history).toMatchObject({
        from: 'preparing',
        to: 'ready',
        by: employeeId,
        note: 'plated',
      });
      expect(ctx.auditService.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'order.status_changed',
          details: {
            orderId: base.id,
            from: 'preparing',
            to: 'ready',
            kitchen: true,
            employeeId,
            note: 'plated',
          },
        }),
        expect.anything(),
      );
      expect(ctx.pushService.notifyOrderStatusChanged).toHaveBeenCalledTimes(1);
      expect(ctx.pushService.notifyOrderStatusChanged).toHaveBeenCalledWith(
        ownerId,
        { id: base.id, orderNumber: base.orderNumber, status: 'ready' },
      );
      expect(res.status).toBe('ready');
    });

    it('needs no open shift: a kitchen token is not a cashier', async () => {
      const ctx = setup();
      const base = orderRow({ status: 'preparing' });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);

      await ctx.service.changeKitchenStatus(ownerId, base.id);

      expect(ctx.shiftService.getOpenShift).not.toHaveBeenCalled();
    });

    it.each([
      'pending',
      'confirmed',
      'ready',
      'served',
      'completed',
      'cancelled',
    ])(
      'refuses a %s order: the kitchen can only finish preparing',
      async (status) => {
        const ctx = setup();
        const base = orderRow({ status });
        ctx.orderRepository.findOwnedById.mockResolvedValue(base);

        await expect(
          ctx.service.changeKitchenStatus(ownerId, base.id),
        ).rejects.toThrow(BadRequestException);

        expect(ctx.orderRepository.applyStatusChange).not.toHaveBeenCalled();
        expect(ctx.pushService.notifyOrderStatusChanged).not.toHaveBeenCalled();
      },
    );

    it('answers 404 for another tenant’s order and writes nothing', async () => {
      const ctx = setup();
      ctx.orderRepository.findOwnedById.mockResolvedValue(null);

      await expect(
        ctx.service.changeKitchenStatus(ownerId, randomUUID()),
      ).rejects.toThrow(new NotFoundException('order.order_not_found'));

      expect(ctx.orderRepository.applyStatusChange).not.toHaveBeenCalled();
      expect(ctx.pushService.notifyOrderStatusChanged).not.toHaveBeenCalled();
    });

    it('does not push when the compare-and-set lost the race', async () => {
      const ctx = setup();
      const base = orderRow({ status: 'preparing' });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.orderRepository.applyStatusChange.mockResolvedValue(null);

      await expect(
        ctx.service.changeKitchenStatus(ownerId, base.id),
      ).rejects.toThrow('order.invalid_status_transition');

      expect(ctx.pushService.notifyOrderStatusChanged).not.toHaveBeenCalled();
    });

    it('pushes once per transition; a retried ready move pushes nothing', async () => {
      const ctx = setup();
      const base = orderRow({ status: 'preparing' });
      ctx.orderRepository.findOwnedById
        .mockResolvedValueOnce(base)
        .mockResolvedValueOnce(orderRow({ id: base.id, status: 'ready' }));

      await ctx.service.changeKitchenStatus(ownerId, base.id);
      await expect(
        ctx.service.changeKitchenStatus(ownerId, base.id),
      ).rejects.toThrow(BadRequestException);

      expect(ctx.pushService.notifyOrderStatusChanged).toHaveBeenCalledTimes(1);
    });

    it('still returns the moved order when the ready push fails', async () => {
      const ctx = setup();
      const base = orderRow({ status: 'preparing' });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.pushService.notifyOrderStatusChanged.mockRejectedValue(
        new Error('push down'),
      );

      const res = await ctx.service.changeKitchenStatus(ownerId, base.id);

      // Best effort: the status write already committed.
      expect(res.status).toBe('ready');
    });
  });

  describe('customer flows', () => {
    it('cancels with a valid token from pending', async () => {
      const ctx = setup();
      const base = orderRow({ status: 'pending', cancelToken: 'secret' });
      ctx.orderRepository.findById.mockResolvedValue(base);

      const res = await ctx.service.cancelPublicOrder(base.id, 'secret');
      expect(res.status).toBe('cancelled');
      expect(ctx.orderRepository.applyStatusChange).toHaveBeenCalledWith(
        base.id,
        ownerId,
        expect.objectContaining({ status: 'cancelled', from: 'pending' }),
        expect.anything(),
      );
    });

    it('pushes the customer cancellation only after the transaction commits', async () => {
      const ctx = setup();
      const base = orderRow({ status: 'pending', cancelToken: 'secret' });
      ctx.orderRepository.findById.mockResolvedValue(base);
      const tx = deferNextTransaction(ctx.prisma);

      const pending = ctx.service.cancelPublicOrder(base.id, 'secret');
      // The callback has finished and the transaction is still open: a push
      // moved inside it would already be visible here.
      await tx.ran;
      expect(ctx.pushService.notifyOrderStatusChanged).not.toHaveBeenCalled();

      tx.commit();
      await pending;

      expect(ctx.pushService.notifyOrderStatusChanged).toHaveBeenCalledWith(
        ownerId,
        { id: base.id, orderNumber: base.orderNumber, status: 'cancelled' },
      );
    });

    it('does not push when the cancel token is wrong', async () => {
      const ctx = setup();
      const base = orderRow({ status: 'pending', cancelToken: 'secret' });
      ctx.orderRepository.findById.mockResolvedValue(base);

      await expect(
        ctx.service.cancelPublicOrder(base.id, 'wrong'),
      ).rejects.toMatchObject({ message: 'order.order_not_found' });

      expect(ctx.pushService.notifyOrderStatusChanged).not.toHaveBeenCalled();
    });

    it('releases the reserved promo use exactly once when the customer cancels', async () => {
      const ctx = setup();
      const discountCodeId = randomUUID();
      const base = orderRow({
        status: 'pending',
        cancelToken: 'secret',
        discountCodeId,
        discountCode: 'WELCOME10',
      });
      ctx.orderRepository.findById.mockResolvedValue(base);

      await ctx.service.cancelPublicOrder(base.id, 'secret');

      expect(ctx.prisma.discountCode.updateMany).toHaveBeenCalledWith({
        where: { id: discountCodeId, usedCount: { gt: 0 } },
        data: { usedCount: { decrement: 1 } },
      });
      expect(ctx.prisma.discountCode.updateMany).toHaveBeenCalledTimes(1);

      // `cancelled` is terminal: a second cancel is refused before the status
      // write can match, so the use is never given back twice.
      ctx.orderRepository.findById.mockResolvedValue(
        orderRow({
          status: 'cancelled',
          cancelToken: 'secret',
          discountCodeId,
        }),
      );
      await expect(
        ctx.service.cancelPublicOrder(base.id, 'secret'),
      ).rejects.toThrow('order.cancel_not_allowed');
      expect(ctx.prisma.discountCode.updateMany).toHaveBeenCalledTimes(1);
    });

    it('releases nothing when the cancelled order carried no promo', async () => {
      const ctx = setup();
      const base = orderRow({ status: 'pending', cancelToken: 'secret' });
      ctx.orderRepository.findById.mockResolvedValue(base);

      await ctx.service.cancelPublicOrder(base.id, 'secret');

      expect(ctx.prisma.discountCode.updateMany).not.toHaveBeenCalled();
    });

    it('rejects cancellation with a wrong token', async () => {
      const ctx = setup();
      const base = orderRow({ status: 'pending', cancelToken: 'secret' });
      ctx.orderRepository.findById.mockResolvedValue(base);
      await expect(
        ctx.service.cancelPublicOrder(base.id, 'wrong'),
      ).rejects.toMatchObject({
        message: 'order.order_not_found',
      });
      expect(ctx.orderRepository.applyStatusChange).not.toHaveBeenCalled();
    });

    // A behavioural assertion cannot tell `!==` from a constant-time compare —
    // both reject a wrong token — so assert the primitive itself is reached.
    // Equal lengths here on purpose: the length guard rightly short-circuits
    // before `timingSafeEqual` on differing lengths, so only a same-length
    // wrong token reaches the primitive. The different-length case is covered
    // by the guard test below.
    it('compares the public cancel token through crypto.timingSafeEqual', async () => {
      const ctx = setup();
      const base = orderRow({ status: 'pending', cancelToken: 'secret' });
      ctx.orderRepository.findById.mockResolvedValue(base);
      timingSafeEqual.mockClear();

      await expect(
        ctx.service.cancelPublicOrder(base.id, 'secrex'),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(timingSafeEqual).toHaveBeenCalled();
      expect(ctx.orderRepository.applyStatusChange).not.toHaveBeenCalled();
    });

    it('compares the public track token through crypto.timingSafeEqual', async () => {
      const ctx = setup();
      const base = orderRow({ cancelToken: 'secret' });
      ctx.orderRepository.findById.mockResolvedValue(base);
      timingSafeEqual.mockClear();

      await expect(
        ctx.service.trackPublicOrder(base.id, 'secrex'),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(timingSafeEqual).toHaveBeenCalled();
    });

    // `timingSafeEqual` throws when the buffers differ in length, so the guard
    // has to run first. These are the oracle-narrowing shapes: a shared prefix.
    it('rejects a token of a different length instead of throwing', async () => {
      const ctx = setup();
      const real = 'a'.repeat(64);
      const base = orderRow({ status: 'pending', cancelToken: real });
      ctx.orderRepository.findById.mockResolvedValue(base);
      timingSafeEqual.mockClear();

      await expect(
        ctx.service.cancelPublicOrder(base.id, 'a'.repeat(63)),
      ).rejects.toBeInstanceOf(NotFoundException);
      await expect(
        ctx.service.cancelPublicOrder(base.id, `${real}0`),
      ).rejects.toBeInstanceOf(NotFoundException);
      // The guard short-circuits: the primitive is never reached, so removal
      // of the guard would throw RangeError instead of returning 404.
      expect(timingSafeEqual).not.toHaveBeenCalled();
      expect(ctx.orderRepository.applyStatusChange).not.toHaveBeenCalled();
    });

    it('rejects an empty token, which is what the controller sends when the query param is absent', async () => {
      const ctx = setup();
      const base = orderRow({ cancelToken: 'a'.repeat(64) });
      ctx.orderRepository.findById.mockResolvedValue(base);

      await expect(
        ctx.service.trackPublicOrder(base.id, ''),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    // #75 unifies the public path: an unknown id and a wrong token share one
    // 404 answer, so an outsider cannot tell the two apart. The `t` mock
    // echoes the raw key, so this asserts the key, not the Persian string.
    it('reports a wrong token with the not-found key on the public track path', async () => {
      const ctx = setup();
      const base = orderRow({ cancelToken: 'a'.repeat(64) });
      ctx.orderRepository.findById.mockResolvedValue(base);

      await expect(
        ctx.service.trackPublicOrder(base.id, 'b'.repeat(64)),
      ).rejects.toThrow('order.order_not_found');
    });

    it('reports a missing order as not-found on the public track path', async () => {
      const ctx = setup();
      ctx.orderRepository.findById.mockResolvedValue(null);

      await expect(
        ctx.service.trackPublicOrder(randomUUID(), 'b'.repeat(64)),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('answers a missing order and a wrong token identically on the public cancel path', async () => {
      const ctx = setup();
      const base = orderRow({
        status: 'pending',
        cancelToken: 'a'.repeat(64),
      });
      ctx.orderRepository.findById.mockResolvedValueOnce(base);
      const wrongToken = ctx.service.cancelPublicOrder(base.id, 'b'.repeat(64));
      ctx.orderRepository.findById.mockResolvedValueOnce(null);
      const missingOrder = ctx.service.cancelPublicOrder(
        base.id,
        'b'.repeat(64),
      );
      await expect(wrongToken).rejects.toThrow('order.order_not_found');
      await expect(missingOrder).rejects.toThrow('order.order_not_found');
    });

    it('rejects customer cancellation after preparation starts', async () => {
      const ctx = setup();
      const base = orderRow({ status: 'preparing', cancelToken: 'secret' });
      ctx.orderRepository.findById.mockResolvedValue(base);
      await expect(
        ctx.service.cancelPublicOrder(base.id, 'secret'),
      ).rejects.toMatchObject({
        message: 'order.cancel_not_allowed',
      });
      expect(ctx.orderRepository.applyStatusChange).not.toHaveBeenCalled();
    });

    it('returns the consumed stock when the customer cancels a confirmed order', async () => {
      const ctx = setup();
      const base = debitOrder({ cancelToken: 'secret' });
      ctx.orderRepository.findById.mockResolvedValue(base);
      ctx.inventoryService.returnAllocations.mockResolvedValue({});

      const res = await ctx.service.cancelPublicOrder(
        base.id,
        'secret',
        'اشتباه شد',
      );

      expect(ctx.inventoryService.returnAllocations).toHaveBeenCalledTimes(1);
      // The owner of the order is the tenant whose stock is returned.
      expect(ctx.inventoryService.returnAllocations).toHaveBeenCalledWith(
        ownerId,
        expect.objectContaining({
          itemId: invFlour,
          allocations: [{ batchId: batchOne, qtyBase: 10000, unitCost: 0.1 }],
          referenceType: 'ORDER_CANCEL',
        }),
        expect.anything(),
      );
      expect(res.status).toBe('cancelled');
      expect(res.cancelReason).toBe('اشتباه شد');
      expect(statusUpdate(ctx).history).toMatchObject({
        from: 'confirmed',
        to: 'cancelled',
        by: 'customer',
        note: 'اشتباه شد',
      });
      expect(statusUpdate(ctx).clearDebits).toBe(true);
    });

    it('refuses the customer cancellation when the stock return fails', async () => {
      const ctx = setup();
      const base = debitOrder({ cancelToken: 'secret' });
      ctx.orderRepository.findById.mockResolvedValue(base);
      ctx.inventoryService.returnAllocations.mockRejectedValue(
        new Error('inventory down'),
      );

      await expect(
        ctx.service.cancelPublicOrder(base.id, 'secret'),
      ).rejects.toThrow('order.stock_restock_failed');
      expect(ctx.orderRepository.applyStatusChange).not.toHaveBeenCalled();
    });

    it('cancels a pending order without touching inventory', async () => {
      const ctx = setup();
      const base = orderRow({
        status: 'pending',
        cancelToken: 'secret',
        items: [{ menuItemId: itemA, qty: 1 }],
      });
      ctx.orderRepository.findById.mockResolvedValue(base);

      await ctx.service.cancelPublicOrder(base.id, 'secret');

      expect(ctx.inventoryService.returnAllocations).not.toHaveBeenCalled();
      expect(statusUpdate(ctx).status).toBe('cancelled');
    });

    it('answers a lost cancellation race with an invalid transition', async () => {
      const ctx = setup();
      const base = orderRow({ status: 'pending', cancelToken: 'secret' });
      ctx.orderRepository.findById.mockResolvedValue(base);
      // Another writer moved the status after this transaction's read.
      ctx.orderRepository.applyStatusChange.mockResolvedValue(null);

      await expect(
        ctx.service.cancelPublicOrder(base.id, 'secret'),
      ).rejects.toMatchObject({
        message: 'order.invalid_status_transition',
      });
      expect(ctx.orderRepository.applyStatusChange).toHaveBeenCalledTimes(1);
    });

    it('treats an order with no recorded debit as owing nothing (legacy documents)', async () => {
      const ctx = setup();
      // A document written before `stockDebit` existed reads as an empty list.
      // The order is still cancellable and no stock is invented.
      const base = orderRow({
        status: 'confirmed',
        cancelToken: 'secret',
        items: [{ menuItemId: itemA, qty: 1 }],
      });
      ctx.orderRepository.findById.mockResolvedValue(base);

      await ctx.service.cancelPublicOrder(base.id, 'secret');

      expect(ctx.inventoryService.returnAllocations).not.toHaveBeenCalled();
      expect(statusUpdate(ctx).status).toBe('cancelled');
      expect(statusUpdate(ctx)).not.toHaveProperty('clearDebits');
    });

    it('tracks an order only with the token', async () => {
      const ctx = setup();
      const base = orderRow({ cancelToken: 'secret' });
      ctx.orderRepository.findById.mockResolvedValue(base);
      const tracked = await ctx.service.trackPublicOrder(base.id, 'secret');
      expect(tracked.orderNumber).toBe('A-1001');
      await expect(
        ctx.service.trackPublicOrder(base.id, 'nope'),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('getOwnerToken', () => {
    it('returns the stored cancel token for an owned order', async () => {
      const ctx = setup();
      const token = 'a'.repeat(64);
      const base = orderRow({ cancelToken: token });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);

      const result = await ctx.service.getOwnerToken(ownerId, base.id);

      expect(result).toEqual({ cancelToken: token });
      expect(ctx.orderRepository.findOwnedById).toHaveBeenCalledWith(
        ownerId,
        base.id,
      );
      expect(ctx.planLimits.assertFeatureAllowed).toHaveBeenCalledWith(
        ownerId,
        'orders',
      );
    });

    it('reports a missing order as not-found', async () => {
      const ctx = setup();
      ctx.orderRepository.findOwnedById.mockResolvedValue(null);

      const failure = ctx.service.getOwnerToken(ownerId, randomUUID());

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('order.order_not_found');
    });

    it('reports a foreign order as absent, never as forbidden', async () => {
      const ctx = setup();
      // The tenant filter is in the read: a foreign id simply has no row.
      ctx.orderRepository.findOwnedById.mockResolvedValue(null);

      const failure = ctx.service.getOwnerToken(ownerId, randomUUID());

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('order.order_not_found');
      await expect(failure).rejects.not.toBeInstanceOf(ForbiddenException);
    });

    it('refuses the token read when the owner plan has no orders, without touching the repository', async () => {
      const ctx = setup();
      ctx.planLimits.assertFeatureAllowed.mockRejectedValue(
        new ForbiddenException('subscription.feature_not_available'),
      );

      const failure = ctx.service.getOwnerToken(ownerId, randomUUID());

      await expect(failure).rejects.toBeInstanceOf(ForbiddenException);
      await expect(failure).rejects.toThrow(
        'subscription.feature_not_available',
      );
      // The gate runs before the read, so the order is never loaded.
      expect(ctx.orderRepository.findOwnedById).not.toHaveBeenCalled();
    });
  });

  describe('snapshots', () => {
    it('keeps the stored snapshot when menu prices change later', async () => {
      const ctx = setup();
      const base = orderRow({
        items: [
          {
            menuItemId: itemA,
            nameSnapshot: 'برگر',
            unitPriceSnapshot: 150000,
            qty: 1,
            lineTotal: 150000,
            selectedOptions: [],
          },
        ],
        subtotal: 150000,
        total: 150000,
      });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);

      const detail = await ctx.service.getOrderDetail(ownerId, base.id);

      // Detail must come from the stored order — menu is never re-read.
      expect(ctx.menuRepository.findMenuBySlug).not.toHaveBeenCalled();
      expect(ctx.menuRepository.findMenuById).not.toHaveBeenCalled();
      expect(detail.items[0]).toMatchObject({ unitPriceSnapshot: 150000 });
      expect(detail.total).toBe(150000);
    });

    it('exposes a fixed response key set (internal flags stay private)', async () => {
      const ctx = setup();
      const base = debitOrder();
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);

      const detail = await ctx.service.getOrderDetail(ownerId, base.id);

      expect(Object.keys(detail).sort()).toEqual([
        'cancelReason',
        'createdAt',
        'customerName',
        'customerPhone',
        'discount',
        'fullyRefunded',
        'id',
        'isPaid',
        'items',
        'lang',
        'menuId',
        'notes',
        'orderNumber',
        'paidAmount',
        'refundable',
        'refunded',
        'remaining',
        'serviceCharge',
        'source',
        'status',
        'statusHistory',
        'subtotal',
        'table',
        'tax',
        'tenders',
        'tip',
        'total',
        'type',
        'updatedAt',
        'userId',
      ]);
      // The internal stock-tracking field never reaches the wire.
      expect(Object.keys(detail)).not.toContain('stockDebit');
    });

    it('echoes the frozen promo code only when one was applied', async () => {
      const ctx = setup();
      const base = orderRow({ discountCode: 'WELCOME10' });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);

      const detail = await ctx.service.getOrderDetail(ownerId, base.id);
      expect(detail.discountCode).toBe('WELCOME10');

      // A legacy order has no snapshot: the field stays off the wire.
      ctx.orderRepository.findOwnedById.mockResolvedValue(orderRow());
      const legacy = await ctx.service.getOrderDetail(ownerId, randomUUID());
      expect(legacy).not.toHaveProperty('discountCode');
    });

    it('exposes cancelToken only in the creation response', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuBySlug.mockResolvedValue(publicMenu());
      ctx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });

      const created = await ctx.service.createPublicOrder(
        'my-menu',
        createDto(),
      );
      expect(created.cancelToken).toBeTruthy();

      const base = orderRow({ cancelToken: 'secret' });
      ctx.orderRepository.findById.mockResolvedValue(base);
      const tracked = await ctx.service.trackPublicOrder(base.id, 'secret');
      expect(tracked).not.toHaveProperty('cancelToken');
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      const detail = await ctx.service.getOrderDetail(ownerId, base.id);
      expect(detail).not.toHaveProperty('cancelToken');

      ctx.orderRepository.findByUser.mockResolvedValue({
        orders: [base],
        total: 1,
      });
      const listed = await ctx.service.listOrders(ownerId, {
        pageNumber: 1,
        pageSize: 20,
      } as never);
      expect(listed.items[0]).not.toHaveProperty('cancelToken');
    });

    it('passes the cashier filters through to the repository (#150)', async () => {
      const ctx = setup();
      const cashRegisterId = randomUUID();
      const employeeId = randomUUID();
      ctx.orderRepository.findByUser.mockResolvedValue({
        orders: [],
        total: 0,
      });

      await ctx.service.listOrders(ownerId, {
        pageNumber: 1,
        pageSize: 20,
        cashRegisterId,
        employeeId,
        paymentMethod: 'cash',
        from: '2026-09-01',
        to: '2026-09-30',
      } as never);

      expect(ctx.orderRepository.findByUser).toHaveBeenCalledWith(ownerId, {
        status: undefined,
        type: undefined,
        search: undefined,
        cashRegisterId,
        employeeId,
        paymentMethod: 'cash',
        dateFrom: '2026-09-01',
        dateTo: '2026-09-30',
        skip: 0,
        limit: 20,
      });
    });
  });

  describe('getFeed', () => {
    function seedSummary(
      ctx: ReturnType<typeof setup>,
      byStatus: { _id: string; count: number }[] = [],
    ) {
      ctx.orderRepository.countByStatus.mockResolvedValue({
        byStatus,
        today: 1,
        active: 1,
      });
    }

    it('reports no changes when nothing was touched after the cursor', async () => {
      const ctx = setup();
      ctx.orderRepository.findUpdatedSince.mockResolvedValue([]);
      seedSummary(ctx, [{ _id: 'pending', count: 3 }]);

      const feed = await ctx.service.getFeed(ownerId, {
        feedLimit: 20,
      } as never);

      expect(feed.hasChanges).toBe(false);
      expect(feed.updated).toEqual([]);
      expect(feed.hasMore).toBe(false);
      // The counts ride along with the delta so one poll can redraw the badges.
      expect(feed.summary).toEqual({
        byStatus: {
          pending: 3,
          confirmed: 0,
          preparing: 0,
          ready: 0,
          served: 0,
          completed: 0,
          cancelled: 0,
        },
        today: 1,
        active: 1,
        // Revenue and top items are a separate repository read, not part of the
        // status aggregation — `getSummary` composes both into one payload.
        revenue: { total: 0, today: 0, active: 0 },
        topItems: [],
      });
      // A first poll (no cursor) still asks for one bounded page, not history.
      expect(ctx.orderRepository.findUpdatedSince).toHaveBeenCalledWith(
        ownerId,
        undefined,
        20,
        undefined,
        undefined,
      );
    });

    it('reads the cursor and the limit the caller asked for', async () => {
      const ctx = setup();
      ctx.orderRepository.findUpdatedSince.mockResolvedValue([]);
      seedSummary(ctx);

      await ctx.service.getFeed(ownerId, {
        since: '2026-01-01T00:00:00.000Z',
        feedLimit: 5,
      } as never);

      expect(ctx.orderRepository.findUpdatedSince).toHaveBeenCalledWith(
        ownerId,
        new Date('2026-01-01T00:00:00.000Z'),
        5,
        undefined,
        undefined,
      );
      // Scoped to the caller's own rows: no other tenant's orders can reach
      // this read, and the owner board's own listing is never touched.
      expect(ctx.orderRepository.findByUser).not.toHaveBeenCalled();
    });

    it('slices the extra probe row away and reports there is more', async () => {
      const ctx = setup();
      ctx.orderRepository.findUpdatedSince.mockResolvedValue([
        orderRow({ orderNumber: 'A-1003' }),
        orderRow({ orderNumber: 'A-1002' }),
        orderRow({ orderNumber: 'A-1001' }),
      ]);
      seedSummary(ctx);

      const feed = await ctx.service.getFeed(ownerId, {
        feedLimit: 2,
      } as never);

      const served = feed.updated.map((o) => o.orderNumber);
      expect(served).toEqual(['A-1003', 'A-1002']);
      expect(feed.hasMore).toBe(true);
      expect(feed.hasChanges).toBe(true);
    });

    it('reports no more rows when the page is not filled', async () => {
      const ctx = setup();
      ctx.orderRepository.findUpdatedSince.mockResolvedValue([
        orderRow({ orderNumber: 'A-1001' }),
        orderRow({ orderNumber: 'A-1000' }),
      ]);
      seedSummary(ctx);

      const feed = await ctx.service.getFeed(ownerId, { limit: 2 } as never);

      expect(feed.updated).toHaveLength(2);
      expect(feed.hasMore).toBe(false);
    });

    it('stamps serverTime before it reads, so the next cursor cannot skip a row', async () => {
      const ctx = setup();
      jest.useFakeTimers();
      try {
        jest.setSystemTime(new Date('2026-01-01T10:00:00.000Z'));
        ctx.orderRepository.findUpdatedSince.mockImplementation(() => {
          // The read takes 5s; a cursor taken after it would hide anything
          // written in between.
          jest.setSystemTime(new Date('2026-01-01T10:00:05.000Z'));
          return [];
        });
        ctx.orderRepository.countByStatus.mockResolvedValue({
          byStatus: [],
          today: 0,
          active: 0,
        });

        const feed = await ctx.service.getFeed(ownerId, {} as never);

        expect(feed.serverTime).toBe('2026-01-01T10:00:00.000Z');
      } finally {
        jest.useRealTimers();
      }
    });

    it('projects only the feed fields, with ISO timestamps', async () => {
      const ctx = setup();
      const createdAt = new Date('2026-01-01T10:00:00.000Z');
      const updatedAt = new Date('2026-01-01T10:05:00.000Z');
      ctx.orderRepository.findUpdatedSince.mockResolvedValue([
        orderRow({
          orderNumber: 'A-1001',
          type: 'dine_in',
          table: 'T-4',
          customerName: 'علی',
          status: 'pending',
          total: 360000,
          createdAt,
          updatedAt,
        }),
        // A document written before `createdAt` existed still renders.
        orderRow({ customerName: 'زهرا', createdAt: null, updatedAt: null }),
      ]);
      seedSummary(ctx);

      const feed = await ctx.service.getFeed(ownerId, {} as never);

      expect(Object.keys(feed.updated[0]).sort()).toEqual([
        'createdAt',
        'customerName',
        'id',
        'orderNumber',
        'status',
        'table',
        'total',
        'type',
        'updatedAt',
      ]);
      expect(feed.updated[0]).toMatchObject({
        orderNumber: 'A-1001',
        type: 'dine_in',
        table: 'T-4',
        customerName: 'علی',
        status: 'pending',
        total: 360000,
        createdAt: createdAt.toISOString(),
        updatedAt: updatedAt.toISOString(),
      });
      expect(feed.updated[1].createdAt).toBe('');
      expect(feed.updated[1].updatedAt).toBe('');
      // The token and the tenant id stay off a row any poller can hold.
      expect(feed.updated[0]).not.toHaveProperty('cancelToken');
      expect(feed.updated[0]).not.toHaveProperty('userId');
      expect(feed.updated[0]).not.toHaveProperty('items');
    });

    it('renders an unparsable timestamp as empty rather than "Invalid Date"', async () => {
      const ctx = setup();
      ctx.orderRepository.findUpdatedSince.mockResolvedValue([
        orderRow({ createdAt: 'not-a-date', updatedAt: 'not-a-date' }),
      ]);
      seedSummary(ctx);

      const feed = await ctx.service.getFeed(ownerId, {} as never);

      expect(feed.updated[0].updatedAt).toBe('');
      expect(feed.updated[0].createdAt).toBe('');
    });

    it('sends the cursor pair down with the same since floor', async () => {
      const ctx = setup();
      ctx.orderRepository.findUpdatedSince.mockResolvedValue([]);
      seedSummary(ctx);
      const cursorId = randomUUID();

      await ctx.service.getFeed(ownerId, {
        since: '2026-01-01T00:00:00.000Z',
        cursorUpdatedAt: '2026-01-01T10:00:00.123Z',
        cursorId,
        feedLimit: 5,
      } as never);

      expect(ctx.orderRepository.findUpdatedSince).toHaveBeenCalledWith(
        ownerId,
        // The floor of the walk is carried unchanged onto every page.
        new Date('2026-01-01T00:00:00.000Z'),
        5,
        undefined,
        { updatedAt: new Date('2026-01-01T10:00:00.123Z'), id: cursorId },
      );
    });

    it('hands back the last served row as the cursor, never the probe row', async () => {
      const ctx = setup();
      const lastServed = orderRow({
        updatedAt: new Date('2026-01-01T10:00:00.123Z'),
      });
      ctx.orderRepository.findUpdatedSince.mockResolvedValue([
        orderRow({ updatedAt: new Date('2026-01-01T10:00:00.124Z') }),
        lastServed,
        // The probe row: it only answers "is there more" and is not served.
        orderRow({ updatedAt: new Date('2026-01-01T09:00:00.000Z') }),
      ]);
      seedSummary(ctx);

      const feed = await ctx.service.getFeed(ownerId, {
        feedLimit: 2,
      } as never);

      expect(feed.hasMore).toBe(true);
      expect(feed.nextCursorUpdatedAt).toBe('2026-01-01T10:00:00.123Z');
      expect(feed.nextCursorId).toBe(lastServed.id);
    });

    it('clears the cursor on the last page even when rows were served', async () => {
      const ctx = setup();
      ctx.orderRepository.findUpdatedSince.mockResolvedValue([
        orderRow(),
        orderRow(),
      ]);
      seedSummary(ctx);

      const feed = await ctx.service.getFeed(ownerId, {
        feedLimit: 2,
      } as never);

      expect(feed.updated).toHaveLength(2);
      expect(feed.hasMore).toBe(false);
      expect(feed.nextCursorUpdatedAt).toBeNull();
      expect(feed.nextCursorId).toBeNull();
    });

    it('serves sixty changes that share one millisecond exactly once across the walk', async () => {
      const ctx = setup();
      const instant = new Date('2026-01-01T10:00:00.000Z');
      const all = Array.from({ length: 60 }, () =>
        orderRow({ updatedAt: instant }),
      );
      // The keyset read the repository performs, in memory: only a cursor that
      // carries the id tie-breaker can walk sixty rows sharing one timestamp
      // without repeating or skipping any of them.
      ctx.orderRepository.findUpdatedSince.mockImplementation(
        (
          _owner: string,
          since: Date | undefined,
          limit: number,
          _registers?: string[],
          cursor?: { updatedAt: Date; id: string },
        ) => {
          const ordered = [...all].sort(
            (a, b) =>
              b.updatedAt.getTime() - a.updatedAt.getTime() ||
              (a.id < b.id ? 1 : -1),
          );
          const remaining = ordered.filter((row) => {
            if (since && row.updatedAt < since) return false;
            if (!cursor) return true;
            if (row.updatedAt < cursor.updatedAt) return true;
            const sameInstant =
              row.updatedAt.getTime() === cursor.updatedAt.getTime();
            return sameInstant && row.id < cursor.id;
          });
          return Promise.resolve(remaining.slice(0, limit + 1));
        },
      );
      seedSummary(ctx);

      const served: string[] = [];
      let cursor: { cursorUpdatedAt?: string; cursorId?: string } = {};
      for (let page = 0; page < 30; page += 1) {
        const feed = await ctx.service.getFeed(ownerId, {
          feedLimit: 7,
          ...cursor,
        } as never);
        served.push(...feed.updated.map((row) => row.id));
        if (!feed.hasMore) {
          expect(feed.nextCursorUpdatedAt).toBeNull();
          expect(feed.nextCursorId).toBeNull();
          break;
        }
        cursor = {
          cursorUpdatedAt: feed.nextCursorUpdatedAt ?? undefined,
          cursorId: feed.nextCursorId ?? undefined,
        };
      }

      expect(served).toHaveLength(60);
      expect(new Set(served).size).toBe(60);
    });
  });

  describe('getTrend', () => {
    /** Owner-local noon, so "today" is a fact and not a race with the clock. */
    const NOW = new Date(2026, 0, 15, 12, 0, 0, 0);

    // Frozen for the whole block: the window is a calendar range, so every
    // assertion below reads the same boundaries on every run of the suite.
    beforeEach(() => {
      jest.useFakeTimers();
      jest.setSystemTime(NOW);
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    /** One projected row: `createdAt` is what buckets it, nothing else. */
    function trendRow(createdAt: Date, total: number): OrderTrendRow {
      return { createdAt, status: 'completed', total };
    }

    it('zero-fills a day with no orders so points never gap', async () => {
      const ctx = setup();

      const trend = await ctx.service.getTrend(ownerId, new TrendOrdersDto());

      // Seven buckets ending today, one per calendar day: a quiet day is a
      // zero, never a gap the client has to interpolate across.
      expect(trend.days).toBe(7);
      expect(trend.points).toHaveLength(7);
      expect(trend.points.map((p) => p.date)).toEqual([
        '2026-01-09',
        '2026-01-10',
        '2026-01-11',
        '2026-01-12',
        '2026-01-13',
        '2026-01-14',
        '2026-01-15',
      ]);
      const counts = trend.points.map((p) => p.orders);
      const revenues = trend.points.map((p) => p.revenue);
      expect(counts).toEqual([0, 0, 0, 0, 0, 0, 0]);
      expect(revenues).toEqual([0, 0, 0, 0, 0, 0, 0]);
      expect(trend.from).toBe(trend.points[0].date);
      expect(trend.to).toBe('2026-01-15');
      expect(trend.totals).toEqual({ orders: 0, revenue: 0 });
      expect(trend.previous).toEqual({ orders: 0, revenue: 0 });
      // Money stays a JSON number; a quoted figure would break the chart maths.
      expect(typeof trend.totals.revenue).toBe('number');
      expect(typeof trend.points[0].orders).toBe('number');
    });

    it('buckets by the owner local day, not the UTC one', async () => {
      const ctx = setup();
      // Both rows are local wall-clock times: an order taken at 23:45 belongs
      // to that day for the owner. A UTC bucket boundary silently files it
      // under the previous day for every restaurant east of UTC.
      ctx.orderRepository.findTrendRows.mockResolvedValue([
        trendRow(new Date(2026, 0, 12, 23, 45, 0, 0), 150000),
        trendRow(new Date(2026, 0, 14, 0, 5, 0, 0), 60000),
      ]);

      const trend = await ctx.service.getTrend(ownerId, new TrendOrdersDto());

      expect(trend.points[3]).toEqual({
        date: '2026-01-12',
        orders: 1,
        revenue: 150000,
      });
      expect(trend.points[5]).toEqual({
        date: '2026-01-14',
        orders: 1,
        revenue: 60000,
      });
      expect(trend.totals).toEqual({ orders: 2, revenue: 210000 });
    });

    it('splits one read into the window and the one before it', async () => {
      const ctx = setup();
      ctx.orderRepository.findTrendRows.mockResolvedValue([
        trendRow(new Date(2026, 0, 15, 9, 0, 0, 0), 360000),
        trendRow(new Date(2026, 0, 10, 13, 0, 0, 0), 60000),
        // The previous window is the seven days immediately before 2026-01-09.
        trendRow(new Date(2026, 0, 8, 20, 0, 0, 0), 100000),
        trendRow(new Date(2026, 0, 4, 20, 0, 0, 0), 70000),
        trendRow(new Date(2026, 0, 2, 20, 0, 0, 0), 30000),
      ]);

      const trend = await ctx.service.getTrend(ownerId, new TrendOrdersDto());

      // One read serves both windows: the comparison must not double the cost
      // of a dashboard mount, and there is no second query to assert against.
      expect(ctx.orderRepository.findTrendRows).toHaveBeenCalledTimes(1);
      expect(trend.totals).toEqual({ orders: 2, revenue: 420000 });
      expect(trend.previous).toEqual({ orders: 3, revenue: 200000 });
    });

    it('asks for one range of local midnights, not two queries', async () => {
      const ctx = setup();

      await ctx.service.getTrend(ownerId, new TrendOrdersDto());

      const [askedOwner, readFrom, readTo] =
        ctx.orderRepository.findTrendRows.mock.calls[0];
      // Tenant scope travels with the read; the controller forwarded only the
      // caller's own id and never compared ownership itself.
      expect(askedOwner).toBe(ownerId);
      // Seven buckets ending today (01-09..01-15) plus the seven immediately
      // before them (01-02..01-08): the read opens on the first day of that
      // previous window, at the same local midnight `countByStatus` derives.
      expect(readFrom).toEqual(new Date(2026, 0, 2, 0, 0, 0, 0));
      // Exclusive upper bound: tomorrow's local midnight closes today's bucket
      // without the read ever asking for a row that does not exist yet.
      expect(readTo).toEqual(new Date(2026, 0, 16, 0, 0, 0, 0));
      expect(readFrom.getHours()).toBe(0);
      expect(readTo.getHours()).toBe(0);
      // No second read sneaks in behind the chart.
      expect(ctx.orderRepository.countByStatus).not.toHaveBeenCalled();
      expect(ctx.orderRepository.revenueSummary).not.toHaveBeenCalled();
    });

    it('reads the window off the DTO getter, never a raw `days` field', async () => {
      const ctx = setup();
      // Only the getter exists here: an implementation reading `query.days`
      // would find nothing and silently draw a week instead of three days.
      const dto = {
        get trendDays() {
          return 3;
        },
      } as never;

      const trend = await ctx.service.getTrend(ownerId, dto);

      expect(trend.days).toBe(3);
      expect(trend.points.map((p) => p.date)).toEqual([
        '2026-01-13',
        '2026-01-14',
        '2026-01-15',
      ]);
    });

    it('refuses a plan without the orders feature, reading nothing', async () => {
      const ctx = setup();
      ctx.planLimits.assertFeatureAllowed.mockRejectedValue(
        new ForbiddenException('subscription.feature_not_available'),
      );

      await expect(
        ctx.service.getTrend(ownerId, new TrendOrdersDto()),
      ).rejects.toBeInstanceOf(ForbiddenException);

      expect(ctx.planLimits.assertFeatureAllowed).toHaveBeenCalledWith(
        ownerId,
        'orders',
      );
      // The gate runs before any read: a downgrade must cost no database work,
      // and no bucket may be built from orders the plan no longer covers.
      expect(ctx.orderRepository.findTrendRows).not.toHaveBeenCalled();
    });

    it('sums totals without converting the money unit', async () => {
      const ctx = setup();
      ctx.orderRepository.findTrendRows.mockResolvedValue([
        trendRow(new Date(2026, 0, 15, 12, 30, 0, 0), 360000),
        trendRow(new Date(2026, 0, 15, 20, 0, 0, 0), 60000),
      ]);

      const trend = await ctx.service.getTrend(ownerId, new TrendOrdersDto());

      // `Order.total` is already the figure `Item.price` is written in, and
      // nothing else converts: no division happens here either.
      expect(trend.points[6]).toEqual({
        date: '2026-01-15',
        orders: 2,
        revenue: 420000,
      });
      // `totals` is the sum of the points, not a second aggregation.
      const summedOrders = trend.points.reduce((sum, p) => sum + p.orders, 0);
      const summedRevenue = trend.points.reduce((sum, p) => sum + p.revenue, 0);
      expect(trend.totals.orders).toBe(summedOrders);
      expect(trend.totals.revenue).toBe(summedRevenue);
    });
  });

  describe('order-created notification', () => {
    /**
     * The notification is deliberately not awaited by the caller, so a test
     * has to let its microtask chain (find the owner, then send) drain before
     * it can assert on it.
     */
    function flushNotification() {
      return new Promise<void>((resolve) => setImmediate(resolve));
    }

    function seedCreatedOrder(ctx: ReturnType<typeof setup>) {
      const created = orderRow({
        orderNumber: 'A-1001',
        customerName: 'علی',
        type: 'dine_in',
        table: 'T-4',
        total: 360000,
      });
      ctx.menuRepository.findMenuBySlug.mockResolvedValue(publicMenu());
      ctx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });
      ctx.orderRepository.create.mockResolvedValue(created);
      ctx.userService.findById.mockResolvedValue({
        phonenumber: '09120000000',
      });
      ctx.messaging.send.mockResolvedValue({ success: true });
      return created;
    }

    it('texts the owner the facts of the order just created', async () => {
      const ctx = setup();
      const created = seedCreatedOrder(ctx);

      await ctx.service.createPublicOrder('my-menu', createDto());
      await flushNotification();

      // The recipient is the restaurant owner, resolved by id — never the
      // customer who placed the order.
      expect(ctx.userService.findById).toHaveBeenCalledWith(ownerId);
      expect(ctx.messaging.send).toHaveBeenCalledWith({
        kind: 'transactional',
        channel: 'sms',
        address: { to: '09120000000' },
        payload: {
          orderNumber: 'A-1001',
          customerName: 'علی',
          total: 360000,
          orderType: 'dine_in',
          table: 'T-4',
        },
        idempotencyKey: created.id,
        meta: { event: 'order_created', ownerId },
      });
    });

    it('stays quiet when the owner has no phone on file', async () => {
      const ctx = setup();
      seedCreatedOrder(ctx);
      ctx.userService.findById.mockResolvedValue({ phonenumber: '   ' });

      const result = await ctx.service.createPublicOrder(
        'my-menu',
        createDto(),
      );
      await flushNotification();

      expect(result.orderNumber).toBe('A-1001');
      expect(ctx.messaging.send).not.toHaveBeenCalled();
    });

    it('never fails the order when the notification cannot be sent', async () => {
      const ctx = setup();
      seedCreatedOrder(ctx);
      ctx.messaging.send.mockRejectedValue(new Error('vendor down'));

      const result = await ctx.service.createPublicOrder(
        'my-menu',
        createDto(),
      );
      await flushNotification();

      // The order exists and is returned exactly as if the SMS had gone out.
      expect(result.orderNumber).toBe('A-1001');
      expect(result.status).toBe('pending');
      expect(ctx.messaging.send).toHaveBeenCalled();
    });

    it('never fails the order when the owner cannot even be read', async () => {
      const ctx = setup();
      seedCreatedOrder(ctx);
      ctx.userService.findById.mockRejectedValue(new Error('database down'));

      const result = await ctx.service.createPublicOrder(
        'my-menu',
        createDto(),
      );
      await flushNotification();

      expect(result.orderNumber).toBe('A-1001');
      expect(ctx.messaging.send).not.toHaveBeenCalled();
    });

    it('tells nobody when the order was never created', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuBySlug.mockResolvedValue(publicMenu());
      await expect(
        ctx.service.createPublicOrder(
          'my-menu',
          createDto({ items: [{ menuItemId: itemC, qty: 1 }] }),
        ),
      ).rejects.toBeInstanceOf(NotFoundException);
      await flushNotification();

      expect(ctx.orderRepository.create).not.toHaveBeenCalled();
      expect(ctx.userService.findById).not.toHaveBeenCalled();
      expect(ctx.messaging.send).not.toHaveBeenCalled();
    });
  });

  describe('plan entitlement', () => {
    /**
     * A menu owned by somebody other than the suite's `ownerId`.
     *
     * The public route is anonymous, so this is the only way an id can reach
     * the gate on that path — and it is what makes the test fail if the
     * implementation ever starts using a caller identity instead.
     */
    const menuOwnerId = randomUUID();

    function publicMenuOwnedBy(owner: typeof ownerId) {
      const menu = publicMenu();
      menu.userId = owner;
      return menu;
    }

    function planRefuses(ctx: ReturnType<typeof setup>) {
      ctx.planLimits.assertFeatureAllowed.mockRejectedValue(
        new ForbiddenException('subscription.feature_not_available'),
      );
    }

    describe('createPublicOrder', () => {
      it('gates on the menu owner plan, never on the customer ordering', async () => {
        const ctx = setup();
        ctx.menuRepository.findMenuBySlug.mockResolvedValue(
          publicMenuOwnedBy(menuOwnerId),
        );
        ctx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });

        await ctx.service.createPublicOrder('my-menu', createDto());

        expect(ctx.planLimits.assertFeatureAllowed).toHaveBeenCalledWith(
          menuOwnerId,
          'orders',
        );
        // Nothing standing in for the customer may be passed: the public route
        // has no signed-in customer, so any other id would bill a stranger's
        // plan for this restaurant's orders.
        expect(ctx.planLimits.assertFeatureAllowed).not.toHaveBeenCalledWith(
          ownerId,
          'orders',
        );
        // The same owner owns the order it just wrote.
        expect(ctx.orderRepository.nextOrderNumber).toHaveBeenCalledWith(
          menuOwnerId,
        );
      });

      it('refuses the order when the owner plan has no orders, writing nothing', async () => {
        const ctx = setup();
        ctx.menuRepository.findMenuBySlug.mockResolvedValue(
          publicMenuOwnedBy(menuOwnerId),
        );
        planRefuses(ctx);

        const failure = ctx.service.createPublicOrder('my-menu', createDto());

        await expect(failure).rejects.toBeInstanceOf(ForbiddenException);
        await expect(failure).rejects.toThrow(
          'subscription.feature_not_available',
        );
        // Not even the stock feasibility read runs, and nothing is persisted.
        expect(ctx.recipeService.getRecipeCost).not.toHaveBeenCalled();
        expect(ctx.orderRepository.nextOrderNumber).not.toHaveBeenCalled();
        expect(ctx.orderRepository.create).not.toHaveBeenCalled();
      });

      it('reports an unknown menu before it ever asks about a plan', async () => {
        const ctx = setup();
        ctx.menuRepository.findMenuBySlug.mockResolvedValue(null);

        await expect(
          ctx.service.createPublicOrder('ghost', createDto()),
        ).rejects.toBeInstanceOf(NotFoundException);

        // There is no owner to bill, so the plan is never consulted.
        expect(ctx.planLimits.assertFeatureAllowed).not.toHaveBeenCalled();
        expect(ctx.orderRepository.create).not.toHaveBeenCalled();
      });

      it('answers the plan gate before the method check', async () => {
        const ctx = setup();
        ctx.menuRepository.findMenuBySlug.mockResolvedValue(
          publicMenuOwnedBy(menuOwnerId),
        );
        planRefuses(ctx);
        ctx.prisma.user.findUnique.mockResolvedValue({
          ordering_methods: ['takeaway'],
          payment_methods: [],
        });

        await expect(
          ctx.service.createPublicOrder(
            'my-menu',
            createDto({ type: 'dine_in' }),
          ),
        ).rejects.toBeInstanceOf(ForbiddenException);

        // The settings row is never read when the plan already refuses.
        expect(ctx.prisma.user.findUnique).not.toHaveBeenCalled();
        expect(ctx.orderRepository.create).not.toHaveBeenCalled();
      });
    });

    describe('owner routes', () => {
      it('asks for the orders flag with the caller own id on every entry point', async () => {
        const ctx = setup();
        const base = orderRow({ items: [] });
        ctx.orderRepository.findOwnedById.mockResolvedValue(base);
        ctx.orderRepository.findByUser.mockResolvedValue({
          orders: [base],
          total: 1,
        });
        ctx.orderRepository.findUpdatedSince.mockResolvedValue([base]);
        ctx.orderRepository.findTrendRows.mockResolvedValue([]);

        await ctx.service.listOrders(ownerId, {
          pageNumber: 1,
          pageSize: 20,
        } as never);
        await ctx.service.getOrderDetail(ownerId, base.id);
        await ctx.service.getOwnerToken(ownerId, base.id);
        await ctx.service.changeStatus(ownerId, base.id, 'confirmed');
        await ctx.service.getSummary(ownerId);
        await ctx.service.getFeed(ownerId, { feedLimit: 20 } as never);
        await ctx.service.getTrend(ownerId, new TrendOrdersDto());

        const asked = ctx.planLimits.assertFeatureAllowed.mock.calls as [
          string,
          string,
        ][];
        expect(asked.length).toBeGreaterThanOrEqual(6);
        for (const call of asked) {
          expect(call).toEqual([ownerId, 'orders']);
        }
      });

      it('refuses a status change, leaving the order and the stock untouched', async () => {
        const ctx = setup();
        ctx.orderRepository.findOwnedById.mockResolvedValue(
          orderRow({ items: [{ menuItemId: itemA, qty: 1 }] }),
        );
        planRefuses(ctx);

        await expect(
          ctx.service.changeStatus(ownerId, randomUUID(), 'confirmed'),
        ).rejects.toBeInstanceOf(ForbiddenException);

        // The order is not even read, so no batch is deducted and nothing saved.
        expect(ctx.orderRepository.findOwnedById).not.toHaveBeenCalled();
        expect(ctx.recipeService.consumeSale).not.toHaveBeenCalled();
        expect(ctx.orderRepository.applyStatusChange).not.toHaveBeenCalled();
      });

      it('refuses every owner read without touching the repository', async () => {
        const ctx = setup();
        planRefuses(ctx);

        await expect(
          ctx.service.listOrders(ownerId, {
            pageNumber: 1,
            pageSize: 20,
          } as never),
        ).rejects.toBeInstanceOf(ForbiddenException);
        await expect(
          ctx.service.getOrderDetail(ownerId, randomUUID()),
        ).rejects.toBeInstanceOf(ForbiddenException);
        await expect(
          ctx.service.getOwnerToken(ownerId, randomUUID()),
        ).rejects.toBeInstanceOf(ForbiddenException);
        await expect(ctx.service.getSummary(ownerId)).rejects.toBeInstanceOf(
          ForbiddenException,
        );
        await expect(
          ctx.service.getFeed(ownerId, { feedLimit: 20 } as never),
        ).rejects.toBeInstanceOf(ForbiddenException);
        await expect(
          ctx.service.getTrend(ownerId, new TrendOrdersDto()),
        ).rejects.toBeInstanceOf(ForbiddenException);

        expect(ctx.orderRepository.findByUser).not.toHaveBeenCalled();
        expect(ctx.orderRepository.findOwnedById).not.toHaveBeenCalled();
        expect(ctx.orderRepository.findUpdatedSince).not.toHaveBeenCalled();
        expect(ctx.orderRepository.findTrendRows).not.toHaveBeenCalled();
        expect(ctx.orderRepository.countByStatus).not.toHaveBeenCalled();
      });
    });

    describe('routes that must outlive a downgrade', () => {
      it('keeps customer tracking and cancellation working after a downgrade', async () => {
        const ctx = setup();
        const base = orderRow({ status: 'pending', cancelToken: 'secret' });
        ctx.orderRepository.findById.mockResolvedValue(base);
        // A plan that refuses everything: neither route may consult it, or a
        // customer could not cancel an order they had already placed.
        planRefuses(ctx);
        ctx.planLimits.consumeAiQuota.mockRejectedValue(
          new ForbiddenException('subscription.ai_quota_exhausted'),
        );

        const tracked = await ctx.service.trackPublicOrder(base.id, 'secret');
        expect(tracked.orderNumber).toBe('A-1001');
        const cancelled = await ctx.service.cancelPublicOrder(
          base.id,
          'secret',
        );
        expect(cancelled.status).toBe('cancelled');

        expect(ctx.planLimits.assertFeatureAllowed).not.toHaveBeenCalled();
      });

      it('keeps the admin order routes ungated, no tenant plan is theirs', async () => {
        const ctx = setup();
        const base = orderRow();
        ctx.orderRepository.findAll.mockResolvedValue({
          orders: [base],
          total: 1,
        });
        ctx.orderRepository.findById.mockResolvedValue(base);
        planRefuses(ctx);

        const listed = await ctx.service.adminListOrders({
          pageNumber: 1,
          pageSize: 20,
        } as never);
        expect(listed.total).toBe(1);
        const detail = await ctx.service.adminGetOrder(base.id);
        expect(detail.orderNumber).toBe('A-1001');

        expect(ctx.planLimits.assertFeatureAllowed).not.toHaveBeenCalled();
      });
    });
  });

  describe('createCashierOrder (#143)', () => {
    const employeeId = randomUUID();
    const registerId = randomUUID();

    function cashierDto(overrides: Record<string, unknown> = {}) {
      return createDto({ menuId, paymentMethod: 'cash', ...overrides });
    }

    function openShift(overrides: Record<string, unknown> = {}) {
      return {
        shift: {
          id: randomUUID(),
          ownerId,
          employeeId,
          cashRegisterId: registerId,
          status: 'open',
          ...overrides,
        },
      };
    }

    function wireCashierOk(ctx: ReturnType<typeof setup>) {
      ctx.menuRepository.findMenuById.mockResolvedValue(publicMenu());
      ctx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });
      ctx.shiftService.getOpenShift.mockResolvedValue(openShift());
    }

    it('rejects a cashier order without paymentMethod before reading the shift', async () => {
      const ctx = setup();
      wireCashierOk(ctx);

      await expect(
        ctx.service.createCashierOrder(
          ownerId,
          employeeId,
          createDto({ menuId }),
        ),
      ).rejects.toMatchObject({ message: 'order.payment_required' });
      expect(ctx.shiftService.getOpenShift).not.toHaveBeenCalled();
      expect(ctx.orderRepository.create).not.toHaveBeenCalled();
    });

    it('rejects a cashier order with no open shift and creates nothing', async () => {
      const ctx = setup();
      wireCashierOk(ctx);
      ctx.shiftService.getOpenShift.mockResolvedValue({ shift: null });

      await expect(
        ctx.service.createCashierOrder(ownerId, employeeId, cashierDto()),
      ).rejects.toMatchObject({ message: 'shift.no_open_shift' });
      expect(ctx.orderRepository.create).not.toHaveBeenCalled();
    });

    it('rejects an open shift that belongs to another business', async () => {
      const ctx = setup();
      wireCashierOk(ctx);
      ctx.shiftService.getOpenShift.mockResolvedValue(
        openShift({ ownerId: randomUUID() }),
      );

      await expect(
        ctx.service.createCashierOrder(ownerId, employeeId, cashierDto()),
      ).rejects.toMatchObject({ message: 'shift.no_open_shift' });
      expect(ctx.orderRepository.create).not.toHaveBeenCalled();
    });

    it('rejects a credit order without a customer phone (the debt ledger key)', async () => {
      const ctx = setup();
      wireCashierOk(ctx);

      await expect(
        ctx.service.createCashierOrder(
          ownerId,
          employeeId,
          cashierDto({ paymentMethod: 'credit' }),
        ),
      ).rejects.toMatchObject({ message: 'order.credit_phone_required' });
      expect(ctx.orderRepository.create).not.toHaveBeenCalled();
    });

    it('refuses a disabled cash payment, creating nothing', async () => {
      const ctx = setup();
      wireCashierOk(ctx);
      ctx.prisma.user.findUnique.mockResolvedValue({
        ordering_methods: [],
        payment_methods: ['card'],
      });

      await expect(
        ctx.service.createCashierOrder(ownerId, employeeId, cashierDto()),
      ).rejects.toMatchObject({ message: 'order.payment_method_disabled' });

      expect(ctx.shiftService.getOpenShift).not.toHaveBeenCalled();
      expect(ctx.orderRepository.create).not.toHaveBeenCalled();
    });

    it('keeps credit allowed when only cash is configured', async () => {
      const ctx = setup();
      wireCashierOk(ctx);
      ctx.prisma.user.findUnique.mockResolvedValue({
        ordering_methods: [],
        payment_methods: ['cash'],
      });

      await ctx.service.createCashierOrder(
        ownerId,
        employeeId,
        cashierDto({ paymentMethod: 'credit', customerPhone: '09123456789' }),
      );

      expect(ctx.orderRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ paymentMethod: 'credit' }),
        expect.anything(),
      );
    });

    it('creates a cash order bound to the open register and echoes the wire', async () => {
      const ctx = setup();
      wireCashierOk(ctx);

      const result = await ctx.service.createCashierOrder(
        ownerId,
        employeeId,
        cashierDto(),
      );

      expect(ctx.orderRepository.create).toHaveBeenCalledTimes(1);
      expect(ctx.orderRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: ownerId,
          employeeId,
          cashRegisterId: registerId,
          paymentMethod: 'cash',
          source: 'pos',
        }),
        expect.anything(),
      );
      expect(result).toMatchObject({
        paymentMethod: 'cash',
        cashRegisterId: registerId,
        employeeId,
        source: 'pos',
      });
      expect(typeof result.cancelToken).toBe('string');
    });

    it('creates a credit order when the customer phone is present', async () => {
      const ctx = setup();
      wireCashierOk(ctx);

      const result = await ctx.service.createCashierOrder(
        ownerId,
        employeeId,
        cashierDto({ paymentMethod: 'credit', customerPhone: '09123456789' }),
      );

      expect(ctx.orderRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ paymentMethod: 'credit' }),
        expect.anything(),
      );
      expect(result.paymentMethod).toBe('credit');
    });

    it('redeems points on the cashier path in the order transaction', async () => {
      const ctx = setup();
      wireCashierOk(ctx);
      const customerId = randomUUID();
      ctx.customerService.requireOwned.mockResolvedValue({
        id: customerId,
        phone: '09120000000',
      });
      const priced = {
        userId: ownerId,
        customerId,
        points: 500,
        redemptionValue: 2,
        amount: 1000,
      };
      ctx.loyaltyService.quoteRedemption.mockResolvedValue(priced);
      // One sentinel tx: the quote, the order write and the debit must all
      // receive it, so a dropped `allowRedeem` on the cashier path would show
      // up as a missing call, never as a silently un-redeemed employee order.
      const tx = {
        discountCode: ctx.prisma.discountCode,
        user: ctx.prisma.user,
      };
      ctx.prisma.$transaction.mockImplementation(
        (fn: (client: unknown) => unknown) => fn(tx),
      );

      const result = await ctx.service.createCashierOrder(
        ownerId,
        employeeId,
        cashierDto({ customerId, pointsToRedeem: 500 }),
      );

      expect(ctx.loyaltyService.quoteRedemption).toHaveBeenCalledWith(tx, {
        userId: ownerId,
        customerId,
        points: 500,
        maxAmount: 360000,
      });
      expect(ctx.orderRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ discount: 1000, total: 359000 }),
        tx,
      );
      expect(ctx.loyaltyService.recordRedemption).toHaveBeenCalledWith(
        tx,
        result.id,
        priced,
      );
      expect(result).toMatchObject({ discount: 1000, total: 359000 });
    });

    it('keeps the dine_in table rule for cashier orders', async () => {
      const ctx = setup();
      wireCashierOk(ctx);

      await expect(
        ctx.service.createCashierOrder(
          ownerId,
          employeeId,
          cashierDto({ table: '   ' }),
        ),
      ).rejects.toMatchObject({ message: 'order.table_required' });
      expect(ctx.orderRepository.create).not.toHaveBeenCalled();
    });

    it('stores an owner-sent paymentMethod and attaches an owned register', async () => {
      const ctx = setup();
      const registerId = randomUUID();
      ctx.menuRepository.findMenuById.mockResolvedValue(publicMenu());
      ctx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });
      ctx.prisma.cashRegister.findFirst.mockResolvedValue({ id: registerId });
      let created: Record<string, unknown> | undefined;
      ctx.orderRepository.create.mockImplementation(
        (doc: Record<string, unknown>) => {
          created = doc;
          return Promise.resolve(orderRow({ ...doc, id: randomUUID() }));
        },
      );

      const result = await ctx.service.createManualOrder(
        ownerId,
        createDto({
          menuId,
          paymentMethod: 'cash',
          cashRegisterId: registerId,
        }),
      );

      expect(ctx.prisma.cashRegister.findFirst).toHaveBeenCalledWith({
        where: { id: registerId.toLowerCase(), ownerId, isActive: true },
        select: { id: true },
      });
      expect(created).toMatchObject({
        userId: ownerId,
        paymentMethod: 'cash',
        cashRegisterId: registerId,
        source: 'owner',
      });
      expect(result).toMatchObject({
        paymentMethod: 'cash',
        cashRegisterId: registerId,
        source: 'owner',
      });
    });

    it('applies the same promo rules to an owner-manual order', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuById.mockResolvedValue(publicMenu());
      ctx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });
      ctx.prisma.discountCode.findUnique.mockResolvedValue(
        discountRow({ type: 'amount', value: 40000 }),
      );

      const result = await ctx.service.createManualOrder(
        ownerId,
        createDto({ menuId, discountCode: 'WELCOME10' }),
      );

      expect(result.subtotal).toBe(360000);
      expect(result.discount).toBe(40000);
      expect(result.total).toBe(320000);
      expect(result.discountCode).toBe('WELCOME10');
      // The same guarded reservation as the public flow: one code, one use.
      expect(ctx.prisma.discountCode.updateMany).toHaveBeenCalledWith({
        where: { code: 'WELCOME10', isActive: true, applicableToOrders: true },
        data: { usedCount: { increment: 1 } },
      });
    });

    it('attributes an owner order with no picked register to the register on duty', async () => {
      const ctx = setup();
      const registerId = randomUUID();
      ctx.menuRepository.findMenuById.mockResolvedValue(publicMenu());
      ctx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });
      // No open shift: the oldest active register is the stable fallback.
      ctx.prisma.cashRegister.findFirst.mockResolvedValue({ id: registerId });
      let created: Record<string, unknown> | undefined;
      ctx.orderRepository.create.mockImplementation(
        (doc: Record<string, unknown>) => {
          created = doc;
          return Promise.resolve(orderRow({ ...doc, id: randomUUID() }));
        },
      );

      const result = await ctx.service.createManualOrder(
        ownerId,
        createDto({ menuId }),
      );

      expect(ctx.prisma.cashRegister.findFirst).toHaveBeenCalledWith({
        where: { ownerId, isActive: true },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: { id: true },
      });
      expect(created).toMatchObject({
        userId: ownerId,
        cashRegisterId: registerId,
      });
      expect(created).not.toHaveProperty('paymentMethod');
      expect(result.cashRegisterId).toBe(registerId);
    });

    it('leaves the register link empty only when the business has no register', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuById.mockResolvedValue(publicMenu());
      ctx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });
      let created: Record<string, unknown> | undefined;
      ctx.orderRepository.create.mockImplementation(
        (doc: Record<string, unknown>) => {
          created = doc;
          return Promise.resolve(orderRow({ ...doc, id: randomUUID() }));
        },
      );

      await ctx.service.createManualOrder(ownerId, createDto({ menuId }));

      expect(created).toMatchObject({ userId: ownerId });
      expect(created).not.toHaveProperty('cashRegisterId');
    });

    it('rejects an owner order on a foreign register and creates nothing', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuById.mockResolvedValue(publicMenu());
      ctx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });
      ctx.prisma.cashRegister.findFirst.mockResolvedValue(null);

      await expect(
        ctx.service.createManualOrder(
          ownerId,
          createDto({ menuId, cashRegisterId: randomUUID() }),
        ),
      ).rejects.toMatchObject({ message: 'cash_register.not_found' });
      expect(ctx.orderRepository.create).not.toHaveBeenCalled();
    });

    it('rejects an owner credit order without a customer phone and creates nothing', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuById.mockResolvedValue(publicMenu());
      ctx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });

      await expect(
        ctx.service.createManualOrder(
          ownerId,
          createDto({ menuId, paymentMethod: 'credit' }),
        ),
      ).rejects.toMatchObject({ message: 'order.credit_phone_required' });
      expect(ctx.prisma.cashRegister.findFirst).not.toHaveBeenCalled();
      expect(ctx.orderRepository.create).not.toHaveBeenCalled();
    });

    it('refuses a disabled owner payment, creating nothing', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuById.mockResolvedValue(publicMenu());
      ctx.prisma.user.findUnique.mockResolvedValue({
        ordering_methods: [],
        payment_methods: ['card'],
      });

      await expect(
        ctx.service.createManualOrder(
          ownerId,
          createDto({ menuId, paymentMethod: 'cash' }),
        ),
      ).rejects.toMatchObject({ message: 'order.payment_method_disabled' });

      expect(ctx.prisma.cashRegister.findFirst).not.toHaveBeenCalled();
      expect(ctx.orderRepository.create).not.toHaveBeenCalled();
    });

    it('accepts every payment method when none is configured', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuById.mockResolvedValue(publicMenu());
      ctx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });

      await ctx.service.createManualOrder(
        ownerId,
        createDto({ menuId, paymentMethod: 'cash' }),
      );

      expect(ctx.orderRepository.create).toHaveBeenCalledTimes(1);
    });

    it('keeps a cash order when settings cannot be read', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuById.mockResolvedValue(publicMenu());
      ctx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });
      ctx.prisma.user.findUnique.mockRejectedValue(new Error('db down'));

      await ctx.service.createManualOrder(
        ownerId,
        createDto({ menuId, paymentMethod: 'cash' }),
      );

      expect(ctx.orderRepository.create).toHaveBeenCalledTimes(1);
    });
  });

  describe('customer debt ledger (#152)', () => {
    const employeeId = randomUUID();
    const registerId = randomUUID();

    function creditDto() {
      return createDto({
        menuId,
        paymentMethod: 'credit',
        customerPhone: '09123456789',
      });
    }

    function wireCreditOk(ctx: ReturnType<typeof setup>) {
      ctx.menuRepository.findMenuById.mockResolvedValue(publicMenu());
      ctx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });
      const createdId = randomUUID();
      ctx.orderRepository.create.mockImplementation(
        (doc: Record<string, unknown>) =>
          Promise.resolve({
            ...orderRow({ ...doc }),
            id: createdId,
          }),
      );
      ctx.shiftService.getOpenShift.mockResolvedValue({
        shift: {
          id: randomUUID(),
          ownerId,
          employeeId,
          cashRegisterId: registerId,
          status: 'open',
        },
      });
      ctx.orderRepository.findDebtByOrderId.mockResolvedValue(null);
      return { createdId };
    }

    it('opens exactly one ledger row for a cashier credit order', async () => {
      const ctx = setup();
      const { createdId } = wireCreditOk(ctx);

      await ctx.service.createCashierOrder(ownerId, employeeId, creditDto());

      // 2x150000 + 1x60000 = 360000, phone carried from the cashier body.
      expect(ctx.orderRepository.findDebtByOrderId).toHaveBeenCalledWith(
        createdId,
        expect.anything(),
      );
      expect(ctx.orderRepository.createDebt).toHaveBeenCalledTimes(1);
      expect(ctx.orderRepository.createDebt).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: ownerId,
          orderId: createdId,
          customerPhone: '09123456789',
          total: 360000,
        }),
        expect.anything(),
      );
    });

    it('never mints a second row when the hook runs twice for one order', async () => {
      const ctx = setup();
      wireCreditOk(ctx);
      const existing = debtRow();
      const orderId = existing.orderId;

      const first = await ctx.service.createDebtForCreditOrder(
        ownerId,
        orderId,
        '09123456789',
        360000,
      );
      ctx.orderRepository.findDebtByOrderId.mockResolvedValue(existing);
      const second = await ctx.service.createDebtForCreditOrder(
        ownerId,
        orderId,
        '09123456789',
        360000,
      );

      expect(ctx.orderRepository.createDebt).toHaveBeenCalledTimes(1);
      expect(first).toMatchObject({ customerPhone: '09123456789' });
      expect(second).toBe(existing);
    });

    it('opens no ledger row for a cash order', async () => {
      const ctx = setup();
      wireCreditOk(ctx);

      await ctx.service.createCashierOrder(
        ownerId,
        employeeId,
        createDto({ menuId, paymentMethod: 'cash' }),
      );

      expect(ctx.orderRepository.findDebtByOrderId).not.toHaveBeenCalled();
      expect(ctx.orderRepository.createDebt).not.toHaveBeenCalled();
    });

    it('opens no ledger row for public orders', async () => {
      const publicCtx = setup();
      publicCtx.menuRepository.findMenuBySlug.mockResolvedValue(publicMenu());
      publicCtx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });

      await publicCtx.service.createPublicOrder('my-menu', createDto());

      expect(
        publicCtx.orderRepository.findDebtByOrderId,
      ).not.toHaveBeenCalled();
      expect(publicCtx.orderRepository.createDebt).not.toHaveBeenCalled();
    });

    it('opens one ledger row for an owner-manual credit order', async () => {
      const manualCtx = setup();
      manualCtx.menuRepository.findMenuById.mockResolvedValue(publicMenu());
      manualCtx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });
      const createdId = randomUUID();
      manualCtx.orderRepository.create.mockImplementation(
        (doc: Record<string, unknown>) =>
          Promise.resolve({
            ...orderRow({ ...doc }),
            id: createdId,
          }),
      );
      manualCtx.orderRepository.findDebtByOrderId.mockResolvedValue(null);

      await manualCtx.service.createManualOrder(
        ownerId,
        createDto({
          menuId,
          paymentMethod: 'credit',
          customerPhone: '09123456789',
        }),
      );

      expect(manualCtx.orderRepository.findDebtByOrderId).toHaveBeenCalledWith(
        createdId,
        expect.anything(),
      );
      expect(manualCtx.orderRepository.createDebt).toHaveBeenCalledTimes(1);
      expect(manualCtx.orderRepository.createDebt).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: ownerId,
          orderId: createdId,
          customerPhone: '09123456789',
        }),
        expect.anything(),
      );
    });

    it('settles part of the balance and returns the remaining view', async () => {
      const ctx = setup();
      const debt = debtRow({ total: 360000, paid: 100000 });
      ctx.orderRepository.findDebtByOrderId.mockResolvedValue(debt);
      ctx.orderRepository.incrementDebtPaid.mockResolvedValue({
        ...debt,
        paid: 150000,
      });

      const result = await ctx.service.settleDebt(ownerId, debt.orderId, 50000);

      // One guarded increment, never a read-modify-write of the whole row.
      expect(ctx.orderRepository.incrementDebtPaid).toHaveBeenCalledTimes(1);
      expect(ctx.orderRepository.incrementDebtPaid).toHaveBeenCalledWith(
        debt.orderId,
        ownerId,
        50000,
        expect.anything(),
      );
      expect(result).toEqual({
        orderId: debt.orderId,
        customerPhone: '09123456789',
        total: 360000,
        paid: 150000,
        balance: 210000,
      });
    });

    it('settles the last rial down to a zero balance', async () => {
      const ctx = setup();
      const debt = debtRow({ total: 360000, paid: 310000 });
      ctx.orderRepository.findDebtByOrderId.mockResolvedValue(debt);
      ctx.orderRepository.incrementDebtPaid.mockResolvedValue({
        ...debt,
        paid: 360000,
      });

      const result = await ctx.service.settleDebt(ownerId, debt.orderId, 50000);

      expect(result).toMatchObject({ paid: 360000, balance: 0 });
    });

    it('rejects an overpayment without touching the row', async () => {
      const ctx = setup();
      const debt = debtRow({ total: 360000, paid: 100000 });
      ctx.orderRepository.findDebtByOrderId.mockResolvedValue(debt);

      await expect(
        ctx.service.settleDebt(ownerId, debt.orderId, 260001),
      ).rejects.toMatchObject({ message: 'order.settle_amount_invalid' });
      expect(ctx.orderRepository.incrementDebtPaid).not.toHaveBeenCalled();
    });

    it('rejects a zero amount without touching the row', async () => {
      const ctx = setup();
      const debt = debtRow({ total: 360000, paid: 100000 });
      ctx.orderRepository.findDebtByOrderId.mockResolvedValue(debt);

      await expect(
        ctx.service.settleDebt(ownerId, debt.orderId, 0),
      ).rejects.toMatchObject({ message: 'order.settle_amount_invalid' });
      expect(ctx.orderRepository.incrementDebtPaid).not.toHaveBeenCalled();
    });

    it('rejects a settlement on a fully-paid row', async () => {
      const ctx = setup();
      const debt = debtRow({ total: 360000, paid: 360000 });
      ctx.orderRepository.findDebtByOrderId.mockResolvedValue(debt);

      await expect(
        ctx.service.settleDebt(ownerId, debt.orderId, 1000),
      ).rejects.toMatchObject({ message: 'order.debt_already_settled' });
      expect(ctx.orderRepository.incrementDebtPaid).not.toHaveBeenCalled();
    });

    it('reports a missing ledger row as debt_not_found', async () => {
      const ctx = setup();
      ctx.orderRepository.findDebtByOrderId.mockResolvedValue(null);

      const failure = ctx.service.settleDebt(ownerId, randomUUID(), 1000);

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('order.debt_not_found');
      expect(ctx.orderRepository.incrementDebtPaid).not.toHaveBeenCalled();
    });

    it('reports a foreign row as absent, never as forbidden', async () => {
      const ctx = setup();
      const debt = debtRow({ userId: randomUUID(), paid: 0 });
      ctx.orderRepository.findDebtByOrderId.mockResolvedValue(debt);

      const failure = ctx.service.settleDebt(ownerId, debt.orderId, 1000);

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('order.order_not_found');
      expect(ctx.orderRepository.incrementDebtPaid).not.toHaveBeenCalled();
    });

    it('refuses the settle when the owner plan has no orders, without touching the ledger', async () => {
      const ctx = setup();
      ctx.planLimits.assertFeatureAllowed.mockRejectedValue(
        new ForbiddenException('subscription.feature_not_available'),
      );

      const failure = ctx.service.settleDebt(ownerId, randomUUID(), 1000);

      await expect(failure).rejects.toBeInstanceOf(ForbiddenException);
      await expect(failure).rejects.toThrow(
        'subscription.feature_not_available',
      );
      // The gate runs before the read, so the ledger is never loaded.
      expect(ctx.orderRepository.findDebtByOrderId).not.toHaveBeenCalled();
    });

    it('re-reads after a lost guarded increment instead of over-settling', async () => {
      const ctx = setup();
      const debt = debtRow({ total: 360000, paid: 100000 });
      ctx.orderRepository.findDebtByOrderId
        .mockResolvedValueOnce(debt)
        // A concurrent settlement took the balance between the read and the
        // guarded update; the fresh row is what the caller sees.
        .mockResolvedValueOnce(debtRow({ total: 360000, paid: 350000 }));
      ctx.orderRepository.incrementDebtPaid.mockResolvedValue(null);

      await expect(
        ctx.service.settleDebt(ownerId, debt.orderId, 50000),
      ).rejects.toMatchObject({ message: 'order.settle_amount_invalid' });
      expect(ctx.orderRepository.incrementDebtPaid).toHaveBeenCalledTimes(1);
    });

    it('audits a successful settlement inside the settlement transaction', async () => {
      const ctx = setup();
      const debt = debtRow({ total: 360000, paid: 100000 });
      ctx.orderRepository.findDebtByOrderId.mockResolvedValue(debt);
      ctx.orderRepository.incrementDebtPaid.mockResolvedValue({
        ...debt,
        paid: 150000,
      });

      await ctx.service.settleDebt(ownerId, debt.orderId, 50000);

      // One transaction wraps the ledger move and its audit row.
      expect(ctx.prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(ctx.auditService.record).toHaveBeenCalledTimes(1);
      expect(ctx.auditService.record).toHaveBeenCalledWith(
        {
          actorId: ownerId,
          ownerId,
          action: 'order.debt_settled',
          targetType: 'order',
          targetId: debt.orderId,
          details: {
            orderId: debt.orderId,
            amount: 50000,
            total: 360000,
            paid: 150000,
            balance: 210000,
          },
        },
        expect.anything(),
      );
    });

    it('records no audit entry when the guarded increment matches nothing', async () => {
      const ctx = setup();
      const debt = debtRow({ total: 360000, paid: 100000 });
      ctx.orderRepository.findDebtByOrderId
        .mockResolvedValueOnce(debt)
        .mockResolvedValueOnce(debtRow({ total: 360000, paid: 350000 }));
      ctx.orderRepository.incrementDebtPaid.mockResolvedValue(null);

      await expect(
        ctx.service.settleDebt(ownerId, debt.orderId, 50000),
      ).rejects.toMatchObject({ message: 'order.settle_amount_invalid' });
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });

    it('records no audit entry when the amount is rejected', async () => {
      const ctx = setup();
      const debt = debtRow({ total: 360000, paid: 100000 });
      ctx.orderRepository.findDebtByOrderId.mockResolvedValue(debt);

      await expect(
        ctx.service.settleDebt(ownerId, debt.orderId, 260001),
      ).rejects.toMatchObject({ message: 'order.settle_amount_invalid' });
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });

    it('rejects the settlement when the audit fails, so nothing commits unrecorded', async () => {
      const ctx = setup();
      const debt = debtRow({ total: 360000, paid: 100000 });
      ctx.orderRepository.findDebtByOrderId.mockResolvedValue(debt);
      ctx.orderRepository.incrementDebtPaid.mockResolvedValue({
        ...debt,
        paid: 150000,
      });
      ctx.auditService.record.mockRejectedValue(new Error('audit store down'));

      // The audit runs inside the settlement transaction: its rejection
      // propagates instead of returning a settled view over an unaudited move.
      await expect(
        ctx.service.settleDebt(ownerId, debt.orderId, 50000),
      ).rejects.toThrow('audit store down');
    });

    it('keeps the owner debt ledger unscoped', async () => {
      const ctx = setup();
      ctx.orderRepository.listDebts.mockResolvedValue({
        debts: [],
        total: 0,
        totals: { count: 0, total: 0, paid: 0, balance: 0 },
      });

      await ctx.service.listDebts(ownerId);

      expect(ctx.prisma.employeeCashRegister.findMany).not.toHaveBeenCalled();
      const opts = (
        ctx.orderRepository.listDebts.mock.calls[0] as unknown as unknown[]
      )[1] as Record<string, unknown>;
      expect(opts.cashRegisterIds).toBeUndefined();
    });
  });

  describe('order refunds (#198)', () => {
    /** An order that paid `total` and has not been refunded yet. */
    function refundableOrder(overrides: Record<string, unknown> = {}) {
      return orderRow({
        total: 100000,
        refundedTotal: 0,
        paymentMethod: 'cash',
        ...overrides,
      });
    }

    /** The guarded UPDATE's returning row. */
    function updatedOrder(overrides: Record<string, unknown> = {}) {
      return {
        id: randomUUID(),
        orderNumber: 'A-1001',
        total: 100000,
        refundedTotal: 100000,
        ...overrides,
      };
    }

    it('rejects an amount above the refundable balance without writing', async () => {
      const ctx = setup();
      const base = refundableOrder({ refundedTotal: 40000 });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);

      await expect(
        ctx.service.refundOrder(ownerId, refundDto(base.id, { amount: 60001 })),
      ).rejects.toMatchObject({ message: 'order.refund_amount_invalid' });
      expect(ctx.orderRepository.incrementRefundedTotal).not.toHaveBeenCalled();
      expect(ctx.orderRepository.createRefund).not.toHaveBeenCalled();
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });

    it('replays the original refund for a repeated key instead of refunding twice', async () => {
      const ctx = setup();
      const base = refundableOrder({ refundedTotal: 50000 });
      const existing = refundRow({
        orderId: base.id,
        amount: 50000,
        refundedAfter: 50000,
        reason: 'اول',
      });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.orderRepository.findRefundByKey.mockResolvedValue(existing);

      const result = await ctx.service.refundOrder(
        ownerId,
        refundDto(base.id, { amount: 50000 }),
      );

      expect(result).toMatchObject({
        refundId: existing.id,
        refundedTotal: existing.refundedAfter,
        paid: 100000,
        refundable: 50000,
      });
      // A replay is a read: no increment, no row, no audit.
      expect(ctx.orderRepository.incrementRefundedTotal).not.toHaveBeenCalled();
      expect(ctx.orderRepository.createRefund).not.toHaveBeenCalled();
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });

    it('refuses the same key with a different amount as a conflict', async () => {
      const ctx = setup();
      const base = refundableOrder({ refundedTotal: 50000 });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.orderRepository.findRefundByKey.mockResolvedValue(
        refundRow({ orderId: base.id, amount: 50000 }),
      );

      const failure = ctx.service.refundOrder(
        ownerId,
        refundDto(base.id, { amount: 30000 }),
      );

      await expect(failure).rejects.toBeInstanceOf(ConflictException);
      await expect(failure).rejects.toThrow(
        'order.refund_idempotency_conflict',
      );
      expect(ctx.orderRepository.createRefund).not.toHaveBeenCalled();
    });

    it('re-reads after a lost guarded update instead of over-refunding', async () => {
      const ctx = setup();
      const base = refundableOrder();
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.orderRepository.incrementRefundedTotal.mockResolvedValue(null);

      await expect(
        ctx.service.refundOrder(ownerId, refundDto(base.id, { amount: 50000 })),
      ).rejects.toMatchObject({ message: 'order.refund_amount_invalid' });
      expect(ctx.orderRepository.incrementRefundedTotal).toHaveBeenCalledTimes(
        1,
      );
      expect(ctx.orderRepository.createRefund).not.toHaveBeenCalled();
    });

    it('reports 404 when the order vanished between the read and the guarded update', async () => {
      const ctx = setup();
      const base = refundableOrder();
      ctx.orderRepository.findOwnedById
        .mockResolvedValueOnce(base)
        .mockResolvedValueOnce(null);
      ctx.orderRepository.incrementRefundedTotal.mockResolvedValue(null);

      await expect(
        ctx.service.refundOrder(ownerId, refundDto(base.id, { amount: 50000 })),
      ).rejects.toMatchObject({ message: 'order.order_not_found' });
    });

    it('returns the stock exactly once when the refund reaches the order total', async () => {
      const ctx = setup();
      const base = refundableOrder({ stockDebit: [debitRow()] });
      const refundId = randomUUID();
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.orderRepository.incrementRefundedTotal.mockResolvedValue(
        updatedOrder({ id: base.id }),
      );
      ctx.inventoryService.returnAllocations.mockResolvedValue({});
      ctx.orderRepository.createRefund.mockImplementation(
        (input: Record<string, unknown>) =>
          Promise.resolve(refundRow({ ...input, id: refundId })),
      );

      const result = await ctx.service.refundOrder(
        ownerId,
        refundDto(base.id, { amount: 100000 }),
      );

      expect(ctx.inventoryService.returnAllocations).toHaveBeenCalledTimes(1);
      expect(ctx.inventoryService.returnAllocations).toHaveBeenCalledWith(
        ownerId,
        expect.objectContaining({ referenceType: 'ORDER_REFUND' }),
        expect.anything(),
      );
      expect(ctx.orderRepository.deleteStockDebits).toHaveBeenCalledWith(
        base.id,
        expect.anything(),
      );
      const written = (
        ctx.orderRepository.createRefund.mock.calls[0] as unknown as unknown[]
      )[0] as Record<string, unknown>;
      expect(written).toMatchObject({
        refundedAfter: 100000,
        stockReversed: true,
      });
      expect(result).toMatchObject({
        refundId,
        refundedTotal: 100000,
        paid: 100000,
        refundable: 0,
        fullyRefunded: true,
        stockReversed: true,
      });
    });

    it('keeps the stock when the refund is partial', async () => {
      const ctx = setup();
      const base = refundableOrder({ stockDebit: [debitRow()] });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.orderRepository.incrementRefundedTotal.mockResolvedValue(
        updatedOrder({ id: base.id, refundedTotal: 40000 }),
      );
      ctx.orderRepository.createRefund.mockResolvedValue(
        refundRow({ orderId: base.id, amount: 40000, refundedAfter: 40000 }),
      );

      const result = await ctx.service.refundOrder(
        ownerId,
        refundDto(base.id, { amount: 40000 }),
      );

      // The kitchen consumed the ingredients; a partial refund must not
      // pretend the whole order came back.
      expect(ctx.inventoryService.returnAllocations).not.toHaveBeenCalled();
      expect(ctx.orderRepository.deleteStockDebits).not.toHaveBeenCalled();
      expect(result).toMatchObject({
        stockReversed: false,
        fullyRefunded: false,
      });
    });

    it('rolls the refund back when the stock reversal fails', async () => {
      const ctx = setup();
      const base = refundableOrder({ stockDebit: [debitRow()] });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.orderRepository.incrementRefundedTotal.mockResolvedValue(
        updatedOrder({ id: base.id }),
      );
      ctx.inventoryService.returnAllocations.mockRejectedValue(
        new Error('inventory down'),
      );
      const dto = refundDto(base.id, { amount: 100000 });

      const refund = ctx.service.refundOrder(ownerId, dto);

      await expect(refund).rejects.toMatchObject({
        message: 'order.refund_stock_reversal_failed',
      });
      // The throw aborts the transaction before the ledger row or audit exists.
      expect(ctx.orderRepository.createRefund).not.toHaveBeenCalled();
      expect(ctx.orderRepository.deleteStockDebits).not.toHaveBeenCalled();
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });

    it('never reverses stock twice when the order was already cancelled', async () => {
      const ctx = setup();
      // The cancellation cleared the debits; the locked re-read is the
      // authority, not the amount.
      const base = orderRow({
        total: 100000,
        refundedTotal: 0,
        status: 'cancelled',
        stockDebit: [],
      });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.orderRepository.incrementRefundedTotal.mockResolvedValue(
        updatedOrder({ id: base.id }),
      );
      ctx.orderRepository.createRefund.mockResolvedValue(
        refundRow({ orderId: base.id, amount: 100000, refundedAfter: 100000 }),
      );

      const result = await ctx.service.refundOrder(
        ownerId,
        refundDto(base.id, { amount: 100000 }),
      );

      expect(ctx.inventoryService.returnAllocations).not.toHaveBeenCalled();
      expect(ctx.orderRepository.deleteStockDebits).not.toHaveBeenCalled();
      expect(result.stockReversed).toBe(false);
    });

    it('takes the order row lock before re-reading the order', async () => {
      const ctx = setup();
      const base = refundableOrder();
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.orderRepository.incrementRefundedTotal.mockResolvedValue(
        updatedOrder({ id: base.id, refundedTotal: 50000 }),
      );
      ctx.orderRepository.createRefund.mockResolvedValue(
        refundRow({ orderId: base.id }),
      );

      await ctx.service.refundOrder(ownerId, refundDto(base.id));

      expect(ctx.orderRepository.lockOrder).toHaveBeenCalledWith(
        base.id,
        expect.anything(),
      );
      // Ordering is the correctness argument: a read before the lock could
      // see stock debits a waiting cancellation is about to clear.
      const lock = ctx.orderRepository.lockOrder.mock.invocationCallOrder[0];
      const read =
        ctx.orderRepository.findOwnedById.mock.invocationCallOrder[0];
      expect(lock).toBeLessThan(read);
    });

    it('replays the winner when the ledger insert loses the unique race', async () => {
      const ctx = setup();
      const base = refundableOrder();
      const existing = refundRow({
        orderId: base.id,
        amount: 50000,
        refundedAfter: 50000,
      });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.orderRepository.findRefundByKey
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(existing);
      ctx.orderRepository.incrementRefundedTotal.mockResolvedValue(
        updatedOrder({ id: base.id, refundedTotal: 50000 }),
      );
      ctx.orderRepository.createRefund.mockRejectedValue({ code: 'P2002' });

      const dto = refundDto(base.id);
      const result = await ctx.service.refundOrder(ownerId, dto);

      expect(result).toMatchObject({
        refundId: existing.id,
        refundedTotal: existing.refundedAfter,
      });
      // The loser wrote no second row and no audit of its own.
      expect(ctx.orderRepository.createRefund).toHaveBeenCalledTimes(1);
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });

    it('reports a conflict when the raced key was used with another amount', async () => {
      const ctx = setup();
      const base = refundableOrder();
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.orderRepository.findRefundByKey
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(refundRow({ amount: 70000 }));
      ctx.orderRepository.incrementRefundedTotal.mockResolvedValue(
        updatedOrder({ id: base.id, refundedTotal: 50000 }),
      );
      ctx.orderRepository.createRefund.mockRejectedValue({ code: 'P2002' });

      const failure = ctx.service.refundOrder(ownerId, refundDto(base.id));

      await expect(failure).rejects.toBeInstanceOf(ConflictException);
      await expect(failure).rejects.toThrow(
        'order.refund_idempotency_conflict',
      );
    });

    it('writes the refund and its audit row in the same transaction', async () => {
      const ctx = setup();
      const base = refundableOrder();
      const refundId = randomUUID();
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.orderRepository.incrementRefundedTotal.mockResolvedValue(
        updatedOrder({ id: base.id, refundedTotal: 50000 }),
      );
      ctx.orderRepository.createRefund.mockResolvedValue(
        refundRow({
          id: refundId,
          orderId: base.id,
          amount: 50000,
          refundedAfter: 50000,
        }),
      );

      await ctx.service.refundOrder(ownerId, refundDto(base.id), {
        requestId: 'req-198',
      });

      expect(ctx.prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(ctx.auditService.record).toHaveBeenCalledTimes(1);
      expect(ctx.auditService.record).toHaveBeenCalledWith(
        {
          actorId: ownerId,
          ownerId,
          action: 'order.refund_created',
          targetType: 'order',
          targetId: base.id,
          details: {
            refundId,
            amount: 50000,
            reason: '',
            refundedTotal: 50000,
            fullyRefunded: false,
            stockReversed: false,
          },
          requestId: 'req-198',
        },
        expect.anything(),
      );
    });

    it('caps a credit refund at what was collected on the debt', async () => {
      const ctx = setup();
      const base = orderRow({ total: 500000, paymentMethod: 'credit' });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.orderRepository.findDebtByOrderId.mockResolvedValue(
        debtRow({ orderId: base.id, total: 500000, paid: 120000 }),
      );

      await expect(
        ctx.service.refundOrder(
          ownerId,
          refundDto(base.id, { amount: 120001 }),
        ),
      ).rejects.toMatchObject({ message: 'order.refund_amount_invalid' });

      expect(ctx.orderRepository.findDebtByOrderId).toHaveBeenCalledWith(
        base.id,
        expect.anything(),
      );
      // A refund never moves the debt ledger.
      expect(ctx.orderRepository.incrementDebtPaid).not.toHaveBeenCalled();
    });

    it('refunds a credit order against what was paid, not its total', async () => {
      const ctx = setup();
      const base = orderRow({ total: 500000, paymentMethod: 'credit' });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.orderRepository.findDebtByOrderId.mockResolvedValue(
        debtRow({ orderId: base.id, total: 500000, paid: 120000 }),
      );
      ctx.orderRepository.incrementRefundedTotal.mockResolvedValue({
        id: base.id,
        orderNumber: 'A-1001',
        total: 500000,
        refundedTotal: 100000,
      });
      ctx.orderRepository.createRefund.mockResolvedValue(
        refundRow({ orderId: base.id, amount: 100000, refundedAfter: 100000 }),
      );
      const dto = refundDto(base.id, { amount: 100000 });

      await ctx.service.refundOrder(ownerId, dto);

      // The fourth argument is the paid base from the debt ledger (120000),
      // never the 500000 order total: a credit refund returns only money the
      // customer actually handed over.
      expect(ctx.orderRepository.incrementRefundedTotal).toHaveBeenCalledWith(
        base.id,
        ownerId,
        100000,
        120000,
        expect.anything(),
      );
    });

    it('reports a replay against the current total, not the row snapshot', async () => {
      const ctx = setup();
      // The original refund left the order at 50000; later refunds raised it.
      const base = refundableOrder({ refundedTotal: 100000 });
      const existing = refundRow({
        orderId: base.id,
        amount: 50000,
        refundedAfter: 50000,
      });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.orderRepository.findRefundByKey.mockResolvedValue(existing);

      const result = await ctx.service.refundOrder(
        ownerId,
        refundDto(base.id, { amount: 50000 }),
      );

      // The echoed snapshot stays the row's, but what is still refundable is
      // derived from the order as it is now, not from the old row.
      expect(result.refundedTotal).toBe(50000);
      expect(result.refundable).toBe(0);
      expect(result.fullyRefunded).toBe(true);
    });

    it('reads an order on another register as absent for an employee', async () => {
      const ctx = setup();
      const employeeId = randomUUID();
      const registerId = randomUUID();
      const base = refundableOrder({ cashRegisterId: randomUUID() });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.prisma.employeeCashRegister.findMany.mockResolvedValue([
        { cashRegisterId: registerId },
      ]);

      await expect(
        ctx.service.refundOrder(ownerId, refundDto(base.id), { employeeId }),
      ).rejects.toMatchObject({ message: 'order.order_not_found' });
      expect(ctx.orderRepository.incrementRefundedTotal).not.toHaveBeenCalled();
    });

    it('lets an employee refund an order on an assigned register', async () => {
      const ctx = setup();
      const employeeId = randomUUID();
      const registerId = randomUUID();
      const base = refundableOrder({ cashRegisterId: registerId });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.prisma.employeeCashRegister.findMany.mockResolvedValue([
        { cashRegisterId: registerId },
      ]);
      ctx.orderRepository.incrementRefundedTotal.mockResolvedValue(
        updatedOrder({ id: base.id, refundedTotal: 50000 }),
      );
      ctx.orderRepository.createRefund.mockResolvedValue(
        refundRow({ orderId: base.id }),
      );

      await ctx.service.refundOrder(ownerId, refundDto(base.id), {
        employeeId,
        actorRole: 'employee',
      });

      const written = (
        ctx.orderRepository.createRefund.mock.calls[0] as unknown as unknown[]
      )[0] as Record<string, unknown>;
      // The employee is the actor of the ledger row; the tenant is the owner.
      expect(written).toMatchObject({
        userId: ownerId,
        actorId: employeeId,
        actorRole: 'employee',
      });
    });

    it('serializes a cancellation on the order row before reversing stock', async () => {
      const ctx = setup();
      const base = debitOrder();
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);

      await ctx.service.changeStatus(ownerId, base.id, 'cancelled');

      expect(ctx.orderRepository.lockOrder).toHaveBeenCalledWith(
        base.id,
        expect.anything(),
      );
      const lock = ctx.orderRepository.lockOrder.mock.invocationCallOrder[0];
      const read =
        ctx.orderRepository.findOwnedById.mock.invocationCallOrder[0];
      expect(lock).toBeLessThan(read);
    });

    it('does not lock the order for a move that cannot reverse stock', async () => {
      const ctx = setup();
      const base = orderRow({ status: 'pending' });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);

      await ctx.service.changeStatus(ownerId, base.id, 'confirmed');

      expect(ctx.orderRepository.lockOrder).not.toHaveBeenCalled();
    });

    it('serializes a public cancellation on the order row before the re-read', async () => {
      const ctx = setup();
      const base = orderRow({ status: 'pending' });
      ctx.orderRepository.findById.mockResolvedValue(base);

      await ctx.service.cancelPublicOrder(base.id, 'token-abc');

      expect(ctx.orderRepository.lockOrder).toHaveBeenCalledWith(
        base.id,
        expect.anything(),
      );
      const lock = ctx.orderRepository.lockOrder.mock.invocationCallOrder[0];
      const read = ctx.orderRepository.findById.mock.invocationCallOrder[0];
      expect(lock).toBeLessThan(read);
    });

    it('exposes the refund view on the single-order detail', async () => {
      const ctx = setup();
      const base = orderRow({ total: 100000, refundedTotal: 30000 });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.orderRepository.listRefundTotals.mockResolvedValue({
        refunded: 30000,
        count: 1,
      });

      const detail = await ctx.service.getOrderDetail(ownerId, base.id);

      expect(detail).toMatchObject({
        refunded: 30000,
        refundable: 70000,
        fullyRefunded: false,
      });
      expect(ctx.orderRepository.listRefundTotals).toHaveBeenCalled();
    });

    it('refuses the refund when the owner plan has no orders, before any read', async () => {
      const ctx = setup();
      ctx.planLimits.assertFeatureAllowed.mockRejectedValue(
        new ForbiddenException('subscription.feature_not_available'),
      );

      const failure = ctx.service.refundOrder(ownerId, refundDto(randomUUID()));

      await expect(failure).rejects.toBeInstanceOf(ForbiddenException);
      expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
      expect(ctx.orderRepository.lockOrder).not.toHaveBeenCalled();
    });

    it('reports a foreign order as absent, never as forbidden, without writing', async () => {
      const ctx = setup();
      ctx.orderRepository.findOwnedById.mockResolvedValue(null);

      const failure = ctx.service.refundOrder(ownerId, refundDto(randomUUID()));

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('order.order_not_found');
      await expect(failure).rejects.not.toBeInstanceOf(ForbiddenException);
      expect(ctx.orderRepository.incrementRefundedTotal).not.toHaveBeenCalled();
      expect(ctx.orderRepository.createRefund).not.toHaveBeenCalled();
    });
  });

  describe('order tenders (#310)', () => {
    /** An unpaid order of 100000 Rial. */
    function tenderableOrder(overrides: Record<string, unknown> = {}) {
      return orderRow({
        total: 100000,
        status: 'pending',
        paymentMethod: 'cash',
        ...overrides,
      });
    }

    it('rejects an over-tender without writing', async () => {
      const ctx = setup();
      const base = tenderableOrder();
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      // 40000 already paid: only 60000 is left.
      ctx.orderRepository.sumTenderAmount.mockResolvedValue(40000);

      await expect(
        ctx.service.registerTender(
          ownerId,
          tenderDto(base.id, { amount: 60001 }),
        ),
      ).rejects.toMatchObject({ message: 'order.tender_amount_invalid' });
      expect(ctx.orderRepository.createTender).not.toHaveBeenCalled();
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });

    it('rejects a tender on an order that is already fully paid', async () => {
      const ctx = setup();
      const base = tenderableOrder();
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.orderRepository.sumTenderAmount.mockResolvedValue(100000);

      await expect(
        ctx.service.registerTender(ownerId, tenderDto(base.id, { amount: 1 })),
      ).rejects.toMatchObject({ message: 'order.tender_already_paid' });
      expect(ctx.orderRepository.createTender).not.toHaveBeenCalled();
    });

    it('rejects a cancelled order before the amount check', async () => {
      const ctx = setup();
      const base = tenderableOrder({ status: 'cancelled' });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.orderRepository.findDebtByOrderId.mockResolvedValue(
        debtRow({ orderId: base.id, total: 100000, paid: 0 }),
      );

      // The amount is also over the remaining balance: the state wins.
      await expect(
        ctx.service.registerTender(
          ownerId,
          tenderDto(base.id, { amount: 999999 }),
        ),
      ).rejects.toMatchObject({ message: 'order.tender_order_cancelled' });
      expect(ctx.orderRepository.createTender).not.toHaveBeenCalled();
      // A cancelled order never reaches the debt branch, even with a row.
      expect(ctx.orderRepository.findDebtByOrderId).not.toHaveBeenCalled();
      expect(ctx.orderRepository.incrementDebtPaid).not.toHaveBeenCalled();
    });

    it('answers a zero-total order as already paid with no tender', async () => {
      const ctx = setup();
      const base = tenderableOrder({ total: 0 });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);

      await expect(
        ctx.service.registerTender(ownerId, tenderDto(base.id, { amount: 1 })),
      ).rejects.toMatchObject({ message: 'order.tender_already_paid' });
      expect(ctx.orderRepository.createTender).not.toHaveBeenCalled();
    });

    it('records a partial tender and reports the remaining balance', async () => {
      const ctx = setup();
      const base = tenderableOrder();
      const row = tenderRow({ orderId: base.id, amount: 20000 });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.orderRepository.sumTenderAmount.mockResolvedValue(30000);
      ctx.orderRepository.createTender.mockResolvedValue(row);

      const result = await ctx.service.registerTender(
        ownerId,
        tenderDto(base.id, { amount: 20000 }),
      );

      expect(result).toMatchObject({
        tender: {
          id: row.id,
          orderId: base.id,
          method: 'cash',
          amount: 20000,
          paidAt: '2026-01-01T10:00:00.000Z',
        },
        orderNumber: 'A-1001',
        total: 100000,
        paidAmount: 50000,
        remaining: 50000,
        isPaid: false,
        status: 'pending',
      });
      // No gateway reference was sent, so none is on the wire.
      expect(result.tender).not.toHaveProperty('gatewayRef');
      // A partial tender never completes the order, so no status push.
      expect(ctx.orderRepository.applyStatusChange).not.toHaveBeenCalled();
      expect(ctx.pushService.notifyOrderStatusChanged).not.toHaveBeenCalled();
    });

    it('writes the tender and its audit row in the same transaction', async () => {
      const ctx = setup();
      const base = tenderableOrder();
      const row = tenderRow({ orderId: base.id, amount: 20000 });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.orderRepository.sumTenderAmount.mockResolvedValue(30000);
      ctx.orderRepository.createTender.mockResolvedValue(row);

      await ctx.service.registerTender(
        ownerId,
        tenderDto(base.id, { amount: 20000 }),
        { requestId: 'req-310' },
      );

      expect(ctx.prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(ctx.orderRepository.createTender).toHaveBeenCalledWith(
        expect.objectContaining({
          orderId: base.id,
          userId: ownerId,
          method: 'cash',
          amount: 20000,
          idempotencyKey: 'tender-1',
          actorId: ownerId,
          actorRole: 'user',
        }),
        expect.anything(),
      );
      expect(ctx.auditService.record).toHaveBeenCalledWith(
        {
          actorId: ownerId,
          ownerId,
          action: 'order.tender_registered',
          targetType: 'order',
          targetId: base.id,
          details: {
            tenderId: row.id,
            orderId: base.id,
            method: 'cash',
            amount: 20000,
            paidAmount: 50000,
            remaining: 50000,
            isPaid: false,
          },
          requestId: 'req-310',
        },
        expect.anything(),
      );
    });

    it('stores and audits the gateway reference when one was given', async () => {
      const ctx = setup();
      const base = tenderableOrder();
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.orderRepository.createTender.mockResolvedValue(
        tenderRow({ gatewayRef: 'ZP-9' }),
      );

      const result = await ctx.service.registerTender(
        ownerId,
        tenderDto(base.id, { gatewayRef: '  ZP-9  ' }),
      );

      expect(ctx.orderRepository.createTender).toHaveBeenCalledWith(
        expect.objectContaining({ gatewayRef: 'ZP-9' }),
        expect.anything(),
      );
      expect(ctx.auditService.record).toHaveBeenCalledWith(
        expect.objectContaining({
          details: expect.objectContaining({ gatewayRef: 'ZP-9' }) as never,
        }),
        expect.anything(),
      );
      expect(result.tender.gatewayRef).toBe('ZP-9');
    });

    it('completes a served order when this tender pays it in full', async () => {
      const ctx = setup();
      const base = tenderableOrder({ status: 'served' });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.orderRepository.sumTenderAmount.mockResolvedValue(60000);
      ctx.orderRepository.createTender.mockResolvedValue(
        tenderRow({ orderId: base.id, amount: 40000 }),
      );

      const result = await ctx.service.registerTender(
        ownerId,
        tenderDto(base.id, { amount: 40000 }),
      );

      expect(result).toMatchObject({
        paidAmount: 100000,
        remaining: 0,
        isPaid: true,
        status: 'completed',
      });
      // The existing served -> completed rule, with its history entry.
      expect(ctx.orderRepository.applyStatusChange).toHaveBeenCalledWith(
        base.id,
        ownerId,
        expect.objectContaining({
          status: 'completed',
          from: 'served',
          history: expect.objectContaining({
            from: 'served',
            to: 'completed',
            note: '',
          }) as never,
        }),
        expect.anything(),
      );
      expect(ctx.auditService.record).toHaveBeenCalledWith(
        expect.objectContaining({
          details: expect.objectContaining({
            statusFrom: 'served',
            statusTo: 'completed',
          }) as never,
        }),
        expect.anything(),
      );
      // A committed served -> completed move announces itself once, exactly
      // like changeStatus (the feed alone is not the only channel).
      expect(ctx.pushService.notifyOrderStatusChanged).toHaveBeenCalledTimes(1);
      expect(ctx.pushService.notifyOrderStatusChanged).toHaveBeenCalledWith(
        ownerId,
        expect.objectContaining({ id: base.id, status: 'completed' }),
      );
    });

    it('credits loyalty when this tender completes the order', async () => {
      const ctx = setup();
      const base = tenderableOrder({
        status: 'served',
        customerId: randomUUID(),
      });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.orderRepository.sumTenderAmount.mockResolvedValue(60000);
      ctx.orderRepository.createTender.mockResolvedValue(
        tenderRow({ orderId: base.id, amount: 40000 }),
      );

      await ctx.service.registerTender(
        ownerId,
        tenderDto(base.id, { amount: 40000 }),
      );

      expect(ctx.loyaltyService.earnForCompletedOrder).toHaveBeenCalledWith(
        ctx.prisma,
        base,
      );
    });

    it('never credits loyalty when the tender leaves the order open', async () => {
      const ctx = setup();
      const base = tenderableOrder({ status: 'served' });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.orderRepository.createTender.mockResolvedValue(
        tenderRow({ orderId: base.id, amount: 40000 }),
      );

      await ctx.service.registerTender(
        ownerId,
        tenderDto(base.id, { amount: 40000 }),
      );

      expect(ctx.loyaltyService.earnForCompletedOrder).not.toHaveBeenCalled();
    });

    it('never completes an order that is not served, even when fully paid', async () => {
      const ctx = setup();
      const base = tenderableOrder({ status: 'ready' });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.orderRepository.sumTenderAmount.mockResolvedValue(60000);
      ctx.orderRepository.createTender.mockResolvedValue(
        tenderRow({ orderId: base.id, amount: 40000 }),
      );

      const result = await ctx.service.registerTender(
        ownerId,
        tenderDto(base.id, { amount: 40000 }),
      );

      expect(result).toMatchObject({ isPaid: true, status: 'ready' });
      // Skipping the kitchen flow is what a forced completion would do.
      expect(ctx.orderRepository.applyStatusChange).not.toHaveBeenCalled();
      expect(ctx.pushService.notifyOrderStatusChanged).not.toHaveBeenCalled();
      expect(ctx.loyaltyService.earnForCompletedOrder).not.toHaveBeenCalled();
    });

    it('collects after the fact on a completed order that is not fully paid', async () => {
      const ctx = setup();
      const base = tenderableOrder({ status: 'completed' });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.orderRepository.createTender.mockResolvedValue(tenderRow());

      const result = await ctx.service.registerTender(
        ownerId,
        tenderDto(base.id),
      );

      expect(result.status).toBe('completed');
      expect(ctx.orderRepository.applyStatusChange).not.toHaveBeenCalled();
    });

    it('rejects a credit tender on an order without a debt row', async () => {
      const ctx = setup();
      const base = tenderableOrder();
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.orderRepository.lockDebtByOrderId.mockResolvedValue(null);

      await expect(
        ctx.service.registerTender(
          ownerId,
          tenderDto(base.id, { method: 'credit' }),
        ),
      ).rejects.toMatchObject({ message: 'order.tender_credit_unavailable' });
      expect(ctx.orderRepository.createTender).not.toHaveBeenCalled();
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });

    it('rejects a credit tender above the debt balance', async () => {
      const ctx = setup();
      const base = tenderableOrder();
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.orderRepository.lockDebtByOrderId.mockResolvedValue(
        debtRow({ orderId: base.id, total: 100000, paid: 60000 }),
      );

      // 50000 is within the order remaining (100000) but over the tab's 40000.
      await expect(
        ctx.service.registerTender(
          ownerId,
          tenderDto(base.id, { method: 'credit', amount: 50000 }),
        ),
      ).rejects.toMatchObject({ message: 'order.tender_amount_invalid' });
      expect(ctx.orderRepository.createTender).not.toHaveBeenCalled();
      expect(ctx.orderRepository.incrementDebtPaid).not.toHaveBeenCalled();
    });

    it('caps a credit tender on the locked debt row, not a plain read', async () => {
      const ctx = setup();
      const base = tenderableOrder();
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      // The locked row says only 10000 is outstanding, even though the order
      // itself still has 100000 remaining.
      ctx.orderRepository.lockDebtByOrderId.mockResolvedValue(
        debtRow({ orderId: base.id, total: 100000, paid: 90000 }),
      );

      await expect(
        ctx.service.registerTender(
          ownerId,
          tenderDto(base.id, { method: 'credit', amount: 50000 }),
        ),
      ).rejects.toMatchObject({ message: 'order.tender_amount_invalid' });

      // The cap reads the row under SELECT ... FOR UPDATE, so a settlement
      // committing between a plain read and the insert can never be exceeded.
      expect(ctx.orderRepository.lockDebtByOrderId).toHaveBeenCalledWith(
        base.id,
        expect.anything(),
      );
      expect(ctx.orderRepository.findDebtByOrderId).not.toHaveBeenCalled();
      expect(ctx.orderRepository.createTender).not.toHaveBeenCalled();
    });

    it('records a credit tender without moving the debt', async () => {
      const ctx = setup();
      const base = tenderableOrder();
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.orderRepository.lockDebtByOrderId.mockResolvedValue(
        debtRow({ orderId: base.id, total: 100000, paid: 0 }),
      );
      ctx.orderRepository.createTender.mockResolvedValue(tenderRow());

      await ctx.service.registerTender(
        ownerId,
        tenderDto(base.id, { method: 'credit', amount: 30000 }),
      );

      // The debt IS this receivable's collection path: tendering it must not
      // pay it, or POST /order/debt/settle would collect the same money twice.
      expect(ctx.orderRepository.incrementDebtPaid).not.toHaveBeenCalled();
      expect(ctx.orderRepository.createTender).toHaveBeenCalledTimes(1);
    });

    it('never rewrites Order.paymentMethod from a tender', async () => {
      const ctx = setup();
      // The order was created as a credit order; a cash tender collects it.
      const base = tenderableOrder({
        paymentMethod: 'credit',
        status: 'served',
      });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.orderRepository.createTender.mockResolvedValue(tenderRow());

      await ctx.service.registerTender(
        ownerId,
        tenderDto(base.id, { amount: 100000 }),
      );

      expect(ctx.orderRepository.createTender).toHaveBeenCalledWith(
        expect.not.objectContaining({
          paymentMethod: expect.anything() as unknown,
        }) as never,
        expect.anything(),
      );
      // The completion move carries no paymentMethod either: it is locked at
      // creation for reporting (#141).
      expect(ctx.orderRepository.applyStatusChange).toHaveBeenCalledWith(
        base.id,
        ownerId,
        expect.not.objectContaining({
          paymentMethod: expect.anything() as unknown,
        }) as never,
        expect.anything(),
      );
    });

    it('reduces the debt tab for a non-credit tender in the same transaction', async () => {
      const ctx = setup();
      const base = tenderableOrder();
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.orderRepository.findDebtByOrderId.mockResolvedValue(
        debtRow({ orderId: base.id, total: 100000, paid: 0 }),
      );
      ctx.orderRepository.incrementDebtPaid.mockResolvedValue(
        debtRow({ orderId: base.id, total: 100000, paid: 50000 }),
      );
      ctx.orderRepository.createTender.mockResolvedValue(tenderRow());

      await ctx.service.registerTender(
        ownerId,
        tenderDto(base.id, { amount: 50000 }),
      );

      expect(ctx.orderRepository.incrementDebtPaid).toHaveBeenCalledWith(
        base.id,
        ownerId,
        50000,
        expect.anything(),
      );
    });

    it('rolls the whole tender back when the debt guard matches nothing', async () => {
      const ctx = setup();
      const base = tenderableOrder();
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.orderRepository.findDebtByOrderId.mockResolvedValue(
        debtRow({ orderId: base.id, total: 100000, paid: 0 }),
      );
      ctx.orderRepository.incrementDebtPaid.mockResolvedValue(null);

      await expect(
        ctx.service.registerTender(
          ownerId,
          tenderDto(base.id, { amount: 50000 }),
        ),
      ).rejects.toMatchObject({ message: 'order.tender_amount_invalid' });
      expect(ctx.orderRepository.createTender).not.toHaveBeenCalled();
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });

    it('replays the original tender for a repeated key instead of charging twice', async () => {
      const ctx = setup();
      const base = tenderableOrder();
      const existing = tenderRow({
        orderId: base.id,
        amount: 50000,
        idempotencyKey: 'tender-1',
      });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.orderRepository.findTenderByKey.mockResolvedValue(existing);
      ctx.orderRepository.sumTenderAmount.mockResolvedValue(50000);

      const result = await ctx.service.registerTender(
        ownerId,
        tenderDto(base.id),
      );

      expect(result).toMatchObject({
        tender: { id: existing.id },
        paidAmount: 50000,
        remaining: 50000,
        isPaid: false,
        status: 'pending',
      });
      // A replay is a read: no row, no audit, no debt move.
      expect(ctx.orderRepository.createTender).not.toHaveBeenCalled();
      expect(ctx.auditService.record).not.toHaveBeenCalled();
      expect(ctx.orderRepository.incrementDebtPaid).not.toHaveBeenCalled();
    });

    it('replays the current payment state, not the row snapshot', async () => {
      const ctx = setup();
      // The original tender was 40000; a later one raised the sum to 90000.
      const base = tenderableOrder();
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.orderRepository.findTenderByKey.mockResolvedValue(
        tenderRow({ orderId: base.id, amount: 40000 }),
      );
      ctx.orderRepository.sumTenderAmount.mockResolvedValue(90000);

      const result = await ctx.service.registerTender(
        ownerId,
        tenderDto(base.id, { amount: 40000 }),
      );

      expect(result).toMatchObject({ paidAmount: 90000, remaining: 10000 });
    });

    it('refuses the same key with a different amount as a conflict', async () => {
      const ctx = setup();
      const base = tenderableOrder();
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.orderRepository.findTenderByKey.mockResolvedValue(
        tenderRow({ orderId: base.id, amount: 50000 }),
      );

      const failure = ctx.service.registerTender(
        ownerId,
        tenderDto(base.id, { amount: 30000 }),
      );

      await expect(failure).rejects.toBeInstanceOf(ConflictException);
      await expect(failure).rejects.toThrow(
        'order.tender_idempotency_conflict',
      );
      expect(ctx.orderRepository.createTender).not.toHaveBeenCalled();
    });

    it('refuses the same key with a different method as a conflict', async () => {
      const ctx = setup();
      const base = tenderableOrder();
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.orderRepository.findTenderByKey.mockResolvedValue(
        tenderRow({ orderId: base.id, method: 'cash' }),
      );

      const failure = ctx.service.registerTender(
        ownerId,
        tenderDto(base.id, { method: 'card' }),
      );

      await expect(failure).rejects.toBeInstanceOf(ConflictException);
      await expect(failure).rejects.toThrow(
        'order.tender_idempotency_conflict',
      );
      expect(ctx.orderRepository.createTender).not.toHaveBeenCalled();
    });

    it('replays the winner when the ledger insert loses the unique race', async () => {
      const ctx = setup();
      const base = tenderableOrder();
      const existing = tenderRow({ orderId: base.id, amount: 50000 });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.orderRepository.findTenderByKey
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(existing);
      ctx.orderRepository.sumTenderAmount
        .mockResolvedValueOnce(0)
        .mockResolvedValueOnce(50000);
      ctx.orderRepository.createTender.mockRejectedValue({ code: 'P2002' });

      const result = await ctx.service.registerTender(
        ownerId,
        tenderDto(base.id),
      );

      expect(result.tender.id).toBe(existing.id);
      // The loser wrote no second row and no audit of its own.
      expect(ctx.orderRepository.createTender).toHaveBeenCalledTimes(1);
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });

    it('reports a conflict when the raced key was used with another amount', async () => {
      const ctx = setup();
      const base = tenderableOrder();
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.orderRepository.findTenderByKey
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(tenderRow({ orderId: base.id, amount: 70000 }));
      ctx.orderRepository.createTender.mockRejectedValue({ code: 'P2002' });

      const failure = ctx.service.registerTender(ownerId, tenderDto(base.id));

      await expect(failure).rejects.toBeInstanceOf(ConflictException);
      await expect(failure).rejects.toThrow(
        'order.tender_idempotency_conflict',
      );
    });

    it('takes the order row lock before re-reading the order', async () => {
      const ctx = setup();
      const base = tenderableOrder();
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.orderRepository.createTender.mockResolvedValue(tenderRow());

      await ctx.service.registerTender(ownerId, tenderDto(base.id));

      const lock = ctx.orderRepository.lockOrder.mock.invocationCallOrder[0];
      const read =
        ctx.orderRepository.findOwnedById.mock.invocationCallOrder[0];
      // A read before the lock could miss a tender committing concurrently.
      expect(lock).toBeLessThan(read);
    });

    it('reports a foreign order as absent, never as forbidden, without writing', async () => {
      const ctx = setup();
      ctx.orderRepository.findOwnedById.mockResolvedValue(null);

      const failure = ctx.service.registerTender(
        ownerId,
        tenderDto(randomUUID()),
      );

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('order.order_not_found');
      await expect(failure).rejects.not.toBeInstanceOf(ForbiddenException);
      expect(ctx.orderRepository.createTender).not.toHaveBeenCalled();
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });

    it('reads an order on another register as absent for an employee', async () => {
      const ctx = setup();
      const employeeId = randomUUID();
      const base = tenderableOrder({ cashRegisterId: randomUUID() });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.prisma.employeeCashRegister.findMany.mockResolvedValue([
        { cashRegisterId: randomUUID() },
      ]);

      await expect(
        ctx.service.registerTender(ownerId, tenderDto(base.id), { employeeId }),
      ).rejects.toMatchObject({ message: 'order.order_not_found' });
      expect(ctx.orderRepository.createTender).not.toHaveBeenCalled();
    });

    it('lets an employee tender an order on an assigned register and audits the employee', async () => {
      const ctx = setup();
      const employeeId = randomUUID();
      const registerId = randomUUID();
      const base = tenderableOrder({ cashRegisterId: registerId });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.orderRepository.createTender.mockResolvedValue(tenderRow());
      ctx.prisma.employeeCashRegister.findMany.mockResolvedValue([
        { cashRegisterId: registerId },
      ]);

      await ctx.service.registerTender(ownerId, tenderDto(base.id), {
        employeeId,
        actorRole: 'employee',
      });

      // The employee is the actor of the ledger row; the tenant is the owner.
      expect(ctx.orderRepository.createTender).toHaveBeenCalledWith(
        expect.objectContaining({ actorId: employeeId, actorRole: 'employee' }),
        expect.anything(),
      );
      // An employee is not a User row: the owner stays the audit actor and
      // the employee is recorded in the details.
      expect(ctx.auditService.record).toHaveBeenCalledWith(
        expect.objectContaining({
          actorId: ownerId,
          details: expect.objectContaining({ employeeId }) as never,
        }),
        expect.anything(),
      );
    });

    it('invalidates the owner caches after a fresh write but not on a replay', async () => {
      const cache = memoryCache();
      const ctx = setup(cache);
      const base = tenderableOrder();
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.orderRepository.createTender.mockResolvedValue(tenderRow());

      await ctx.service.registerTender(ownerId, tenderDto(base.id));
      expect(cache.del).toHaveBeenCalledWith(`order:summary:${ownerId}`);

      cache.del.mockClear();
      ctx.orderRepository.findTenderByKey.mockResolvedValue(tenderRow());
      await ctx.service.registerTender(ownerId, tenderDto(base.id));
      expect(cache.del).not.toHaveBeenCalled();
    });

    it('exposes the tender ledger on the single-order detail', async () => {
      const ctx = setup();
      const base = orderRow({ total: 100000 });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.orderRepository.listTenders.mockResolvedValue([
        tenderRow({ orderId: base.id, amount: 30000, method: 'cash' }),
        tenderRow({ orderId: base.id, amount: 50000, method: 'card' }),
      ]);

      const detail = await ctx.service.getOrderDetail(ownerId, base.id);

      expect(detail).toMatchObject({
        paidAmount: 80000,
        remaining: 20000,
        isPaid: false,
      });
      expect(detail.tenders).toHaveLength(2);
      expect(detail.tenders?.[1]).toMatchObject({
        method: 'card',
        amount: 50000,
      });
    });

    it('refuses the tender when the owner plan has no orders, before any read', async () => {
      const ctx = setup();
      ctx.planLimits.assertFeatureAllowed.mockRejectedValue(
        new ForbiddenException('subscription.feature_not_available'),
      );

      const failure = ctx.service.registerTender(
        ownerId,
        tenderDto(randomUUID()),
      );

      await expect(failure).rejects.toBeInstanceOf(ForbiddenException);
      expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
      expect(ctx.orderRepository.lockOrder).not.toHaveBeenCalled();
    });
  });

  describe('option groups', () => {
    /** A menu whose first item carries one required and one optional group. */
    function optionMenu() {
      const menu = publicMenu();
      menu.categories[0].items = [
        {
          id: itemA,
          name: 'برگر',
          price: 150000,
          available: true,
          optionGroups: [
            {
              name: 'Size',
              required: true,
              options: [
                { name: 'Small', priceDelta: 0 },
                { name: 'Large', priceDelta: 50000 },
              ],
            },
            {
              name: 'Extras',
              required: false,
              options: [{ name: 'Cheese', priceDelta: 20000 }],
            },
          ],
        },
        { id: itemB, name: 'سیب‌زمینی', price: 60000, available: true },
      ] as never;
      return menu;
    }

    function wireOptionOk(ctx: ReturnType<typeof setup>) {
      ctx.menuRepository.findMenuBySlug.mockResolvedValue(optionMenu());
      ctx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });
    }

    it('adds the option surcharges to lineTotal and snapshots the picks', async () => {
      const ctx = setup();
      wireOptionOk(ctx);

      const result = await ctx.service.createPublicOrder(
        'my-menu',
        createDto({
          items: [
            {
              menuItemId: itemA,
              qty: 2,
              selections: [
                { groupName: 'Size', optionName: 'Large' },
                { groupName: 'Extras', optionName: 'Cheese' },
              ],
            },
          ],
        }),
      );

      // (150000 + 50000 + 20000) * 2 = 440000; the base stays frozen alone.
      // Stored in canonical (sorted-by-group) order, not payload order.
      expect(result.items).toHaveLength(1);
      expect(result.items[0]).toMatchObject({
        menuItemId: itemA,
        nameSnapshot: 'برگر',
        unitPriceSnapshot: 150000,
        qty: 2,
        lineTotal: 440000,
        selectedOptions: [
          { groupName: 'Extras', optionName: 'Cheese', priceDelta: 20000 },
          { groupName: 'Size', optionName: 'Large', priceDelta: 50000 },
        ],
      });
      expect(result.subtotal).toBe(440000);
      expect(result.total).toBe(440000);
    });

    it('rejects a missing required selection and persists nothing', async () => {
      const ctx = setup();
      wireOptionOk(ctx);

      const failure = ctx.service.createPublicOrder(
        'my-menu',
        createDto({
          items: [
            {
              menuItemId: itemA,
              qty: 1,
              selections: [{ groupName: 'Extras', optionName: 'Cheese' }],
            },
          ],
        }),
      );

      await expect(failure).rejects.toMatchObject({
        message: 'order.required_option_missing',
      });
      expect(ctx.orderRepository.create).not.toHaveBeenCalled();
      // The stock gate runs after option validation, so it never runs.
      expect(ctx.recipeService.getRecipeCost).not.toHaveBeenCalled();
    });

    it('rejects an unknown group name and persists nothing', async () => {
      const ctx = setup();
      wireOptionOk(ctx);

      await expect(
        ctx.service.createPublicOrder(
          'my-menu',
          createDto({
            items: [
              {
                menuItemId: itemA,
                qty: 1,
                selections: [
                  { groupName: 'Nope', optionName: 'Large' },
                  { groupName: 'Extras', optionName: 'Cheese' },
                ],
              },
            ],
          }),
        ),
      ).rejects.toMatchObject({ message: 'order.invalid_option_selection' });
      expect(ctx.orderRepository.create).not.toHaveBeenCalled();
      expect(ctx.recipeService.getRecipeCost).not.toHaveBeenCalled();
    });

    it('rejects an unknown option name and persists nothing', async () => {
      const ctx = setup();
      wireOptionOk(ctx);

      await expect(
        ctx.service.createPublicOrder(
          'my-menu',
          createDto({
            items: [
              {
                menuItemId: itemA,
                qty: 1,
                selections: [{ groupName: 'Size', optionName: 'Huge' }],
              },
            ],
          }),
        ),
      ).rejects.toMatchObject({ message: 'order.invalid_option_selection' });
      expect(ctx.orderRepository.create).not.toHaveBeenCalled();
    });

    it('rejects two selections from the same group and persists nothing', async () => {
      const ctx = setup();
      wireOptionOk(ctx);

      await expect(
        ctx.service.createPublicOrder(
          'my-menu',
          createDto({
            items: [
              {
                menuItemId: itemA,
                qty: 1,
                selections: [
                  { groupName: 'Size', optionName: 'Small' },
                  { groupName: 'Size', optionName: 'Large' },
                ],
              },
            ],
          }),
        ),
      ).rejects.toMatchObject({ message: 'order.invalid_option_selection' });
      expect(ctx.orderRepository.create).not.toHaveBeenCalled();
    });

    it('accepts an omitted optional group with no surcharge', async () => {
      const ctx = setup();
      wireOptionOk(ctx);

      const result = await ctx.service.createPublicOrder(
        'my-menu',
        createDto({
          items: [
            {
              menuItemId: itemA,
              qty: 1,
              selections: [{ groupName: 'Size', optionName: 'Small' }],
            },
          ],
        }),
      );

      expect(result.items[0]).toMatchObject({
        unitPriceSnapshot: 150000,
        lineTotal: 150000,
        selectedOptions: [
          { groupName: 'Size', optionName: 'Small', priceDelta: 0 },
        ],
      });
    });

    it('keeps lines with different selections apart and merges identical ones', async () => {
      const ctx = setup();
      wireOptionOk(ctx);

      const result = await ctx.service.createPublicOrder(
        'my-menu',
        createDto({
          items: [
            {
              menuItemId: itemA,
              qty: 1,
              selections: [{ groupName: 'Size', optionName: 'Small' }],
            },
            {
              menuItemId: itemA,
              qty: 2,
              selections: [{ groupName: 'Size', optionName: 'Large' }],
            },
            {
              menuItemId: itemA,
              qty: 3,
              selections: [{ groupName: 'Size', optionName: 'Small' }],
            },
          ],
        }),
      );

      expect(result.items).toHaveLength(2);
      const small = result.items.find(
        (l) => l.selectedOptions[0]?.optionName === 'Small',
      );
      const large = result.items.find(
        (l) => l.selectedOptions[0]?.optionName === 'Large',
      );
      // 1 + 3 merged Small rows: (150000 + 0) * 4.
      expect(small).toMatchObject({ qty: 4, lineTotal: 600000 });
      // 2 Large rows: (150000 + 50000) * 2.
      expect(large).toMatchObject({ qty: 2, lineTotal: 400000 });
      expect(result.subtotal).toBe(1000000);
    });

    it('merges identical selections regardless of their payload order', async () => {
      const ctx = setup();
      wireOptionOk(ctx);

      const result = await ctx.service.createPublicOrder(
        'my-menu',
        createDto({
          items: [
            {
              menuItemId: itemA,
              qty: 1,
              selections: [
                { groupName: 'Extras', optionName: 'Cheese' },
                { groupName: 'Size', optionName: 'Large' },
              ],
            },
            {
              menuItemId: itemA,
              qty: 1,
              selections: [
                { groupName: 'Size', optionName: 'Large' },
                { groupName: 'Extras', optionName: 'Cheese' },
              ],
            },
          ],
        }),
      );

      expect(result.items).toHaveLength(1);
      expect(result.items[0]).toMatchObject({ qty: 2, lineTotal: 440000 });
    });

    it('echoes an empty selection list on legacy lines instead of null', async () => {
      const ctx = setup();
      wireOptionOk(ctx);

      const result = await ctx.service.createPublicOrder(
        'my-menu',
        createDto({ items: [{ menuItemId: itemB, qty: 1 }] }),
      );

      expect(result.items[0]).toMatchObject({
        menuItemId: itemB,
        unitPriceSnapshot: 60000,
        lineTotal: 60000,
        selectedOptions: [],
      });
    });

    it('reads the stored selection snapshot, never the current menu', async () => {
      const ctx = setup();
      const base = orderRow({
        items: [
          {
            menuItemId: itemA,
            nameSnapshot: 'برگر',
            unitPriceSnapshot: 150000,
            qty: 1,
            lineTotal: 200000,
            selectedOptions: [
              { groupName: 'Size', optionName: 'Large', priceDelta: 50000 },
            ],
          },
          {
            menuItemId: itemB,
            nameSnapshot: 'سیب‌زمینی',
            unitPriceSnapshot: 60000,
            qty: 1,
            lineTotal: 60000,
          },
        ],
        subtotal: 260000,
        total: 260000,
      });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);

      const detail = await ctx.service.getOrderDetail(ownerId, base.id);

      expect(ctx.menuRepository.findMenuBySlug).not.toHaveBeenCalled();
      expect(ctx.menuRepository.findMenuById).not.toHaveBeenCalled();
      expect(detail.items[0]).toMatchObject({
        selectedOptions: [
          { groupName: 'Size', optionName: 'Large', priceDelta: 50000 },
        ],
      });
      // A line stored before selections existed reads as an empty list.
      expect(detail.items[1]).toMatchObject({ selectedOptions: [] });
    });
  });

  describe('employee register scope', () => {
    const employeeId = randomUUID();
    const ownRegisterId = randomUUID();
    const otherRegisterId = randomUUID();

    function scopeEmployee(ctx: ReturnType<typeof setup>, ids: string[]) {
      ctx.prisma.employeeCashRegister.findMany.mockResolvedValue(
        ids.map((cashRegisterId) => ({ cashRegisterId })),
      );
    }

    it('pins the order list to the employee assigned registers', async () => {
      const ctx = setup();
      scopeEmployee(ctx, [ownRegisterId]);
      ctx.orderRepository.findByUser.mockResolvedValue({
        orders: [],
        total: 0,
      });

      await ctx.service.listOrders(
        ownerId,
        { pageNumber: 1, pageSize: 20 } as never,
        employeeId,
      );

      expect(ctx.prisma.employeeCashRegister.findMany).toHaveBeenCalledWith({
        where: { employeeId },
        select: { cashRegisterId: true },
      });
      expect(ctx.orderRepository.findByUser).toHaveBeenCalledWith(
        ownerId,
        expect.objectContaining({ cashRegisterIds: [ownRegisterId] }),
      );
    });

    it('reads no orders for an unassigned employee, never the whole tenant', async () => {
      const ctx = setup();
      scopeEmployee(ctx, []);
      ctx.orderRepository.findByUser.mockResolvedValue({
        orders: [],
        total: 0,
      });

      await ctx.service.listOrders(
        ownerId,
        { pageNumber: 1, pageSize: 20 } as never,
        employeeId,
      );

      expect(ctx.orderRepository.findByUser).toHaveBeenCalledWith(
        ownerId,
        expect.objectContaining({ cashRegisterIds: [] }),
      );
    });

    it('pins the feed delta to the employee assigned registers', async () => {
      const ctx = setup();
      scopeEmployee(ctx, [ownRegisterId]);
      ctx.orderRepository.findUpdatedSince.mockResolvedValue([]);

      await ctx.service.getFeed(
        ownerId,
        { feedLimit: 20 } as never,
        employeeId,
      );

      expect(ctx.orderRepository.findUpdatedSince).toHaveBeenCalledWith(
        ownerId,
        undefined,
        20,
        [ownRegisterId],
        undefined,
      );
    });

    it('keeps the employee register scope when the feed walks with a cursor', async () => {
      const ctx = setup();
      scopeEmployee(ctx, [ownRegisterId]);
      ctx.orderRepository.findUpdatedSince.mockResolvedValue([]);
      const cursorId = randomUUID();

      await ctx.service.getFeed(
        ownerId,
        {
          cursorUpdatedAt: '2026-01-01T00:00:00.123Z',
          cursorId,
          feedLimit: 20,
        } as never,
        employeeId,
      );

      expect(ctx.orderRepository.findUpdatedSince).toHaveBeenCalledWith(
        ownerId,
        undefined,
        20,
        [ownRegisterId],
        { updatedAt: new Date('2026-01-01T00:00:00.123Z'), id: cursorId },
      );
    });

    it('reads an order on another register as not found', async () => {
      const ctx = setup();
      scopeEmployee(ctx, [ownRegisterId]);
      ctx.orderRepository.findOwnedById.mockResolvedValue(
        orderRow({ cashRegisterId: otherRegisterId }),
      );

      await expect(
        ctx.service.getOrderDetail(ownerId, randomUUID(), employeeId),
      ).rejects.toMatchObject({ message: 'order.order_not_found' });
    });

    it('reads an order on its own register', async () => {
      const ctx = setup();
      scopeEmployee(ctx, [ownRegisterId]);
      ctx.orderRepository.findOwnedById.mockResolvedValue(
        orderRow({ cashRegisterId: ownRegisterId }),
      );

      const result = await ctx.service.getOrderDetail(
        ownerId,
        randomUUID(),
        employeeId,
      );

      expect(result.cashRegisterId).toBe(ownRegisterId);
    });

    it('refuses the cancel token of an order on another register', async () => {
      const ctx = setup();
      scopeEmployee(ctx, [ownRegisterId]);
      ctx.orderRepository.findOwnedById.mockResolvedValue(
        orderRow({ cashRegisterId: otherRegisterId }),
      );

      await expect(
        ctx.service.getOwnerToken(ownerId, randomUUID(), employeeId),
      ).rejects.toMatchObject({ message: 'order.order_not_found' });
    });

    it('returns the cancel token of an order on its own register', async () => {
      const ctx = setup();
      scopeEmployee(ctx, [ownRegisterId]);
      ctx.orderRepository.findOwnedById.mockResolvedValue(
        orderRow({ cashRegisterId: ownRegisterId }),
      );

      const result = await ctx.service.getOwnerToken(
        ownerId,
        randomUUID(),
        employeeId,
      );

      expect(result.cancelToken).toBe('token-abc');
    });

    it('refuses a status change on another cashier register', async () => {
      const ctx = setup();
      ctx.orderRepository.findOwnedById.mockResolvedValue(
        orderRow({ cashRegisterId: otherRegisterId }),
      );

      await expect(
        ctx.service.changeStatus(
          ownerId,
          randomUUID(),
          'confirmed',
          undefined,
          employeeId,
          ownRegisterId,
        ),
      ).rejects.toMatchObject({ message: 'order.order_not_found' });
      expect(ctx.orderRepository.applyStatusChange).not.toHaveBeenCalled();
    });

    it('refuses a status change when the cashier has no open shift', async () => {
      const ctx = setup();
      ctx.orderRepository.findOwnedById.mockResolvedValue(
        orderRow({ cashRegisterId: ownRegisterId }),
      );

      await expect(
        ctx.service.changeStatus(
          ownerId,
          randomUUID(),
          'confirmed',
          undefined,
          employeeId,
        ),
      ).rejects.toMatchObject({ message: 'shift.no_open_shift' });
      expect(ctx.orderRepository.applyStatusChange).not.toHaveBeenCalled();
    });

    it('allows a status change on the cashier own open register', async () => {
      const ctx = setup();
      ctx.orderRepository.findOwnedById.mockResolvedValue(
        orderRow({ cashRegisterId: ownRegisterId, items: [] }),
      );

      const result = await ctx.service.changeStatus(
        ownerId,
        randomUUID(),
        'confirmed',
        undefined,
        employeeId,
        ownRegisterId,
      );

      expect(result.cashRegisterId).toBe(ownRegisterId);
      expect(ctx.orderRepository.applyStatusChange).toHaveBeenCalledTimes(1);
      // An employee is not a User row, so the audit actor/tenant is the
      // business owner and the employee is only recorded in the details.
      const entry = (
        ctx.auditService.record.mock.calls[0] as unknown as unknown[]
      )[0] as {
        actorId: string;
        ownerId: string;
        details: Record<string, unknown>;
      };
      expect(entry).toMatchObject({
        actorId: ownerId,
        ownerId,
        details: { employeeId, cashRegisterId: ownRegisterId },
      });
    });

    it('pins the debt ledger to the employee assigned registers', async () => {
      const ctx = setup();
      scopeEmployee(ctx, [ownRegisterId]);
      ctx.orderRepository.listDebts.mockResolvedValue({
        debts: [],
        total: 0,
        totals: { count: 0, total: 0, paid: 0, balance: 0 },
      });

      await ctx.service.listDebts(
        ownerId,
        undefined,
        undefined,
        undefined,
        employeeId,
      );

      expect(ctx.orderRepository.listDebts).toHaveBeenCalledWith(
        ownerId,
        expect.objectContaining({ cashRegisterIds: [ownRegisterId] }),
      );
    });

    it('reads no debts for an unassigned employee, never the whole tenant', async () => {
      const ctx = setup();
      scopeEmployee(ctx, []);
      ctx.orderRepository.listDebts.mockResolvedValue({
        debts: [],
        total: 0,
        totals: { count: 0, total: 0, paid: 0, balance: 0 },
      });

      await ctx.service.listDebts(
        ownerId,
        undefined,
        undefined,
        undefined,
        employeeId,
      );

      expect(ctx.orderRepository.listDebts).toHaveBeenCalledWith(
        ownerId,
        expect.objectContaining({ cashRegisterIds: [] }),
      );
    });

    it('reads a debt detail on another register as not found', async () => {
      const ctx = setup();
      scopeEmployee(ctx, [ownRegisterId]);
      const debt = debtRow();
      ctx.orderRepository.findDebtByOrderId.mockResolvedValue(debt);
      ctx.orderRepository.findOwnedById.mockResolvedValue(
        orderRow({ id: debt.orderId, cashRegisterId: otherRegisterId }),
      );

      await expect(
        ctx.service.getDebtDetail(ownerId, debt.orderId, employeeId),
      ).rejects.toMatchObject({ message: 'order.order_not_found' });
    });

    it('reads a debt detail on the employee own register', async () => {
      const ctx = setup();
      scopeEmployee(ctx, [ownRegisterId]);
      const debt = debtRow({ total: 100, paid: 40 });
      ctx.orderRepository.findDebtByOrderId.mockResolvedValue(debt);
      ctx.orderRepository.findOwnedById.mockResolvedValue(
        orderRow({
          id: debt.orderId,
          cashRegisterId: ownRegisterId,
          customerName: 'رضا',
          status: 'confirmed',
        }),
      );

      const result = await ctx.service.getDebtDetail(
        ownerId,
        debt.orderId,
        employeeId,
      );

      expect(result.debt.balance).toBe(60);
      expect(result.order.customerName).toBe('رضا');
    });

    it('refuses a settlement on another register and writes nothing', async () => {
      const ctx = setup();
      scopeEmployee(ctx, [ownRegisterId]);
      const debt = debtRow();
      ctx.orderRepository.findDebtByOrderId.mockResolvedValue(debt);
      ctx.orderRepository.findById.mockResolvedValue(
        orderRow({ id: debt.orderId, cashRegisterId: otherRegisterId }),
      );

      await expect(
        ctx.service.settleDebt(ownerId, debt.orderId, 1000, employeeId),
      ).rejects.toMatchObject({ message: 'order.order_not_found' });
      expect(ctx.orderRepository.incrementDebtPaid).not.toHaveBeenCalled();
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });

    it('refuses a settlement by an employee with no register', async () => {
      const ctx = setup();
      scopeEmployee(ctx, []);
      const debt = debtRow();
      ctx.orderRepository.findDebtByOrderId.mockResolvedValue(debt);
      ctx.orderRepository.findById.mockResolvedValue(
        orderRow({ id: debt.orderId, cashRegisterId: ownRegisterId }),
      );

      await expect(
        ctx.service.settleDebt(ownerId, debt.orderId, 1000, employeeId),
      ).rejects.toMatchObject({ message: 'order.order_not_found' });
      expect(ctx.orderRepository.incrementDebtPaid).not.toHaveBeenCalled();
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });

    it('re-checks the register inside the settlement transaction', async () => {
      const ctx = setup();
      ctx.prisma.employeeCashRegister.findMany
        .mockResolvedValueOnce([{ cashRegisterId: ownRegisterId }])
        // Unassigned after the pre-check, before the write commits.
        .mockResolvedValueOnce([]);
      const debt = debtRow();
      ctx.orderRepository.findDebtByOrderId.mockResolvedValue(debt);
      ctx.orderRepository.findById.mockResolvedValue(
        orderRow({ id: debt.orderId, cashRegisterId: ownRegisterId }),
      );

      await expect(
        ctx.service.settleDebt(ownerId, debt.orderId, 1000, employeeId),
      ).rejects.toMatchObject({ message: 'order.order_not_found' });
      expect(ctx.orderRepository.incrementDebtPaid).not.toHaveBeenCalled();
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });

    it('settles a debt on the employee own register and audits the employee', async () => {
      const ctx = setup();
      scopeEmployee(ctx, [ownRegisterId]);
      const debt = debtRow({ total: 360000, paid: 0 });
      ctx.orderRepository.findDebtByOrderId.mockResolvedValue(debt);
      ctx.orderRepository.findById.mockResolvedValue(
        orderRow({ id: debt.orderId, cashRegisterId: ownRegisterId }),
      );
      ctx.orderRepository.incrementDebtPaid.mockResolvedValue({
        ...debt,
        paid: 1000,
      });

      const result = await ctx.service.settleDebt(
        ownerId,
        debt.orderId,
        1000,
        employeeId,
      );

      expect(result.balance).toBe(359000);
      // Typed extraction of the audit call: a nested `expect.objectContaining`
      // is `any` and would trip no-unsafe-assignment on the `details` property.
      const auditArgs = (
        ctx.auditService.record.mock.calls[0] as unknown as unknown[]
      )[0] as {
        actorId: string;
        ownerId: string;
        action: string;
        details: Record<string, unknown>;
      };
      expect(auditArgs).toMatchObject({
        actorId: ownerId,
        ownerId,
        action: 'order.debt_settled',
      });
      expect(auditArgs.details.employeeId).toBe(employeeId);
    });
  });

  describe('summary cache (#251)', () => {
    function seedSummary(ctx: ReturnType<typeof setup>) {
      ctx.orderRepository.countByStatus.mockResolvedValue({
        byStatus: [{ _id: 'pending', count: 2 }],
        today: 1,
        active: 1,
      });
      ctx.orderRepository.revenueSummary.mockResolvedValue({
        total: 500,
        today: 100,
        active: 1,
      });
      ctx.orderRepository.topItems.mockResolvedValue([
        { name: 'قهوه', qty: 3, revenue: 300 },
      ]);
    }

    it('serves the second poll from the cache instead of re-aggregating', async () => {
      const cache = memoryCache();
      const ctx = setup(cache);
      seedSummary(ctx);
      ctx.orderRepository.findUpdatedSince.mockResolvedValue([]);

      await ctx.service.getFeed(ownerId, { feedLimit: 20 } as never);
      await ctx.service.getFeed(ownerId, { feedLimit: 20 } as never);

      expect(ctx.orderRepository.countByStatus).toHaveBeenCalledTimes(1);
      expect(ctx.orderRepository.revenueSummary).toHaveBeenCalledTimes(1);
      expect(ctx.orderRepository.topItems).toHaveBeenCalledTimes(1);
      expect(cache.set).toHaveBeenCalledWith(
        `order:summary:${ownerId}`,
        expect.anything(),
        expect.any(Number),
      );
    });

    it('still enforces the plan gate before reading a cached summary', async () => {
      const cache = memoryCache();
      const ctx = setup(cache);
      seedSummary(ctx);

      await ctx.service.getSummary(ownerId);
      ctx.planLimits.assertFeatureAllowed.mockRejectedValueOnce(
        new ForbiddenException('plan.feature_disabled'),
      );

      await expect(ctx.service.getSummary(ownerId)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      expect(ctx.orderRepository.countByStatus).toHaveBeenCalledTimes(1);
    });

    it('falls back to a live computation when Redis fails', async () => {
      const cache = {
        get: jest.fn().mockRejectedValue(new Error('redis down')),
        set: jest.fn().mockResolvedValue(undefined),
        del: jest.fn().mockResolvedValue(undefined),
      };
      const ctx = setup(cache);
      seedSummary(ctx);

      const summary = await ctx.service.getSummary(ownerId);

      expect(summary.today).toBe(1);
      expect(ctx.orderRepository.countByStatus).toHaveBeenCalledTimes(1);
    });

    it('invalidates the summary on an order write', async () => {
      const cache = memoryCache();
      const ctx = setup(cache);
      seedSummary(ctx);
      await ctx.service.getSummary(ownerId);
      expect(cache._store.has(`order:summary:${ownerId}`)).toBe(true);

      const base = orderRow({ items: [{ menuItemId: itemA, qty: 1 }] });
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);
      ctx.recipeService.getRecipeCost.mockResolvedValue({
        lines: [{ feasible: true }],
      });
      ctx.recipeService.consumeSale.mockResolvedValue(
        saleResult([{ batchId: batchOne, qtyBase: 100, unitCost: 1 }]),
      );

      await ctx.service.changeStatus(ownerId, base.id, 'confirmed');

      expect(cache.del).toHaveBeenCalledWith(`order:summary:${ownerId}`);
      expect(cache._store.has(`order:summary:${ownerId}`)).toBe(false);
      expect(cache.del).toHaveBeenCalledWith(`assistant:ctx:${ownerId}`);
    });
  });

  describe('customer linkage (#194)', () => {
    function wireCreate(ctx: ReturnType<typeof setup>) {
      ctx.menuRepository.findMenuById.mockResolvedValue(publicMenu());
      ctx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });
    }

    it('resolves the phone in the order transaction and attaches the customer', async () => {
      const ctx = setup();
      wireCreate(ctx);
      const customerId = randomUUID();
      ctx.customerService.resolveOrCreateByPhone.mockResolvedValue(customerId);

      const result = await ctx.service.createManualOrder(
        ownerId,
        createDto({ menuId, customerPhone: '09123456789' }),
      );

      // Tenant, canonical phone and the order's name go in; the id comes out.
      expect(ctx.customerService.resolveOrCreateByPhone).toHaveBeenCalledWith(
        ownerId,
        '09123456789',
        'علی',
        expect.anything(),
      );
      expect(ctx.orderRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ customerId }),
        expect.anything(),
      );
      // Existing ledger rows of that phone are relinked in the same tx.
      expect(ctx.customerService.linkDebtsByPhone).toHaveBeenCalledWith(
        ownerId,
        '09123456789',
        customerId,
        expect.anything(),
      );
      expect(result.customerId).toBe(customerId);
    });

    it('uses an explicitly owned customer id without resolving the phone', async () => {
      const ctx = setup();
      wireCreate(ctx);
      const customerId = randomUUID();
      ctx.customerService.requireOwned.mockResolvedValue({
        id: customerId,
        phone: '09120000000',
      });

      await ctx.service.createManualOrder(
        ownerId,
        createDto({ menuId, customerId, customerPhone: '09123456789' }),
      );

      expect(ctx.customerService.requireOwned).toHaveBeenCalledWith(
        ownerId,
        customerId,
        expect.anything(),
      );
      expect(ctx.customerService.resolveOrCreateByPhone).not.toHaveBeenCalled();
      // An explicit id is not a phone resolution: the ledger is not relinked.
      expect(ctx.customerService.linkDebtsByPhone).not.toHaveBeenCalled();
      expect(ctx.orderRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ customerId }),
        expect.anything(),
      );
    });

    it('writes a credit ledger row under the explicit customer’s phone, not a mismatched typed one', async () => {
      const ctx = setup();
      wireCreate(ctx);
      const customerId = randomUUID();
      const customerPhone = '09120000000';
      ctx.customerService.requireOwned.mockResolvedValue({
        id: customerId,
        phone: customerPhone,
      });

      await ctx.service.createManualOrder(
        ownerId,
        createDto({
          menuId,
          customerId,
          customerPhone: '09123456789',
          paymentMethod: 'credit',
        }),
      );

      // The order keeps the typed contact phone...
      expect(ctx.orderRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ customerPhone: '09123456789' }),
        expect.anything(),
      );
      // ...but the ledger row belongs to the customer it was linked to, so
      // phone and customerId can never disagree on one debt row.
      expect(ctx.orderRepository.createDebt).toHaveBeenCalledWith(
        expect.objectContaining({ customerId, customerPhone }),
        expect.anything(),
      );
    });

    it('public QR order resolves the phone inside the transaction under the menu owner', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuBySlug.mockResolvedValue(publicMenu());
      ctx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });
      const customerId = randomUUID();
      ctx.customerService.resolveOrCreateByPhone.mockResolvedValue(customerId);

      await ctx.service.createPublicOrder(
        'my-menu',
        createDto({ customerPhone: '09123456789' }),
      );

      // The tenant is the menu owner (publicMenu().userId), never the caller.
      expect(ctx.customerService.resolveOrCreateByPhone).toHaveBeenCalledWith(
        ownerId,
        '09123456789',
        'علی',
        expect.anything(),
      );
      expect(ctx.orderRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ customerId }),
        expect.anything(),
      );
      expect(ctx.customerService.linkDebtsByPhone).toHaveBeenCalledWith(
        ownerId,
        '09123456789',
        customerId,
        expect.anything(),
      );
    });

    it('public order for a soft-deleted customer phone links to the restored row', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuBySlug.mockResolvedValue(publicMenu());
      ctx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });
      const restoredId = randomUUID();
      // CustomerService.resolveOrCreateByPhone upserts on [tenant, phone]:
      // a soft-deleted row is restored and its id returned (covered in the
      // customer service spec). The order flow must attach that same id.
      ctx.customerService.resolveOrCreateByPhone.mockResolvedValue(restoredId);

      await ctx.service.createPublicOrder(
        'my-menu',
        createDto({ customerPhone: '09123456789' }),
      );

      expect(ctx.orderRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ customerId: restoredId }),
        expect.anything(),
      );
      expect(ctx.orderRepository.create).toHaveBeenCalledTimes(1);
    });

    it('rejects a foreign customer id as absent and creates nothing', async () => {
      const ctx = setup();
      wireCreate(ctx);
      ctx.customerService.requireOwned.mockRejectedValue(
        new NotFoundException('customer.customer_not_found'),
      );

      const failure = ctx.service.createManualOrder(
        ownerId,
        createDto({ menuId, customerId: randomUUID() }),
      );

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('customer.customer_not_found');
      expect(ctx.orderRepository.create).not.toHaveBeenCalled();
      expect(ctx.customerService.linkDebtsByPhone).not.toHaveBeenCalled();
    });

    it('leaves an order without a phone or id unlinked', async () => {
      const ctx = setup();
      wireCreate(ctx);

      await ctx.service.createManualOrder(ownerId, createDto({ menuId }));

      expect(ctx.customerService.resolveOrCreateByPhone).not.toHaveBeenCalled();
      expect(ctx.customerService.requireOwned).not.toHaveBeenCalled();
      expect(ctx.customerService.linkDebtsByPhone).not.toHaveBeenCalled();
      const input = (
        ctx.orderRepository.create.mock.calls[0] as unknown as unknown[]
      )[0] as Record<string, unknown>;
      expect(input).not.toHaveProperty('customerId');
    });

    it('links a credit ledger row to the same customer', async () => {
      const ctx = setup();
      wireCreate(ctx);
      const customerId = randomUUID();
      ctx.customerService.resolveOrCreateByPhone.mockResolvedValue(customerId);
      ctx.orderRepository.findDebtByOrderId.mockResolvedValue(null);

      await ctx.service.createManualOrder(
        ownerId,
        createDto({
          menuId,
          paymentMethod: 'credit',
          customerPhone: '09123456789',
        }),
      );

      expect(ctx.orderRepository.createDebt).toHaveBeenCalledWith(
        expect.objectContaining({ customerId }),
        expect.anything(),
      );
    });
  });

  describe('loyalty redemption (#323)', () => {
    const redemptionCustomerId = randomUUID();

    /**
     * Unit coverage only.
     *
     * The rollback and the two-transaction race are PostgreSQL behaviours: CI
     * is unit-only by design and this host has no local test database (the
     * running stack is off-limits), so no e2e spec is added that could never
     * run. The specs below pin the seam instead: one sentinel transaction
     * object reaches the quote, the order write and the debit, so they can
     * only commit or roll back together, and the guarded insert's refusal is
     * asserted at the loyalty boundary.
     */
    function sentinelTx(ctx: ReturnType<typeof setup>) {
      const tx = {
        discountCode: ctx.prisma.discountCode,
        user: ctx.prisma.user,
      };
      ctx.prisma.$transaction.mockImplementation(
        (fn: (client: unknown) => unknown) => fn(tx),
      );
      return tx;
    }

    function wireCreate(ctx: ReturnType<typeof setup>) {
      ctx.menuRepository.findMenuById.mockResolvedValue(publicMenu());
      ctx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });
    }

    /** What LoyaltyService prices: one point at two rials. */
    function quote(overrides: Record<string, unknown> = {}) {
      return {
        userId: ownerId,
        customerId: redemptionCustomerId,
        points: 500,
        redemptionValue: 2,
        amount: 1000,
        ...overrides,
      };
    }

    function redeemDto(overrides: Record<string, unknown> = {}) {
      return createDto({
        menuId,
        customerId: redemptionCustomerId,
        pointsToRedeem: 500,
        ...overrides,
      });
    }

    function wireCustomer(ctx: ReturnType<typeof setup>) {
      ctx.customerService.requireOwned.mockResolvedValue({
        id: redemptionCustomerId,
        phone: '09120000000',
      });
    }

    it('prices the points and folds them into the order discount and total', async () => {
      const ctx = setup();
      wireCreate(ctx);
      wireCustomer(ctx);
      const tx = sentinelTx(ctx);
      const priced = quote();
      ctx.loyaltyService.quoteRedemption.mockResolvedValue(priced);

      const result = await ctx.service.createManualOrder(ownerId, redeemDto());

      // The client sent points, the tenant value priced them, and the order
      // net (360000, no promo) is the cap handed to the loyalty service.
      expect(ctx.loyaltyService.quoteRedemption).toHaveBeenCalledWith(tx, {
        userId: ownerId,
        customerId: redemptionCustomerId,
        points: 500,
        maxAmount: 360000,
      });
      expect(ctx.orderRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({
          customerId: redemptionCustomerId,
          discount: 1000,
          total: 359000,
        }),
        tx,
      );
      // The ledger row is written for the order it belongs to, in the same tx.
      expect(ctx.loyaltyService.recordRedemption).toHaveBeenCalledWith(
        tx,
        result.id,
        priced,
      );
    });

    it('stacks on the promo discount and caps by the post-promo net', async () => {
      const ctx = setup();
      wireCreate(ctx);
      wireCustomer(ctx);
      const tx = sentinelTx(ctx);
      ctx.prisma.discountCode.findUnique.mockResolvedValue(
        discountRow({ type: 'fixed', value: 60000 }),
      );
      ctx.loyaltyService.quoteRedemption.mockResolvedValue(
        quote({ amount: 500 }),
      );

      await ctx.service.createManualOrder(
        ownerId,
        redeemDto({ discountCode: 'WELCOME10', pointsToRedeem: 250 }),
      );

      expect(ctx.loyaltyService.quoteRedemption).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({ maxAmount: 300000 }),
      );
      expect(ctx.orderRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ discount: 60500, total: 299500 }),
        tx,
      );
      // The promo reservation shares the same transaction.
      expect(ctx.prisma.discountCode.updateMany).toHaveBeenCalledTimes(1);
    });

    it('never redeems on the public route, even when a crafted body carries points', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuBySlug.mockResolvedValue(publicMenu());
      ctx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });
      const tx = sentinelTx(ctx);
      const resolved = randomUUID();
      ctx.customerService.resolveOrCreateByPhone.mockResolvedValue(resolved);

      // The public DTO no longer carries the field; this body bypasses the
      // pipe on purpose. `source: 'owner'` proves the gate is the caller's
      // flag, never the source string.
      const result = await ctx.service.createPublicOrder(
        'my-menu',
        createDto({
          customerPhone: '09123456789',
          pointsToRedeem: 500,
          source: 'owner',
        }),
      );

      expect(ctx.loyaltyService.quoteRedemption).not.toHaveBeenCalled();
      expect(ctx.loyaltyService.recordRedemption).not.toHaveBeenCalled();
      expect(result.discount).toBe(0);
      expect(result.total).toBe(360000);
      expect(ctx.orderRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ discount: 0, total: 360000 }),
        tx,
      );
    });

    it('keeps the pre-#323 order when no points are requested', async () => {
      const ctx = setup();
      wireCreate(ctx);
      wireCustomer(ctx);
      const tx = sentinelTx(ctx);

      await ctx.service.createManualOrder(
        ownerId,
        createDto({ menuId, customerId: redemptionCustomerId }),
      );

      expect(ctx.loyaltyService.quoteRedemption).not.toHaveBeenCalled();
      expect(ctx.loyaltyService.recordRedemption).not.toHaveBeenCalled();
      expect(ctx.orderRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ discount: 0, total: 360000 }),
        tx,
      );
    });

    it('rejects an over-cap redemption before the order is written', async () => {
      const ctx = setup();
      wireCreate(ctx);
      wireCustomer(ctx);
      const tx = sentinelTx(ctx);
      ctx.loyaltyService.quoteRedemption.mockRejectedValue(
        new BadRequestException('order.redeem_exceeds_total'),
      );

      await expect(
        ctx.service.createManualOrder(ownerId, redeemDto()),
      ).rejects.toMatchObject({ message: 'order.redeem_exceeds_total' });
      // The quote runs on the same transaction, so its throw unwinds it.
      expect(ctx.loyaltyService.quoteRedemption).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({ points: 500 }),
      );
      expect(ctx.orderRepository.create).not.toHaveBeenCalled();
      expect(ctx.loyaltyService.recordRedemption).not.toHaveBeenCalled();
    });

    it('rejects an unaffordable redemption before the order is written', async () => {
      const ctx = setup();
      wireCreate(ctx);
      wireCustomer(ctx);
      const tx = sentinelTx(ctx);
      ctx.loyaltyService.quoteRedemption.mockRejectedValue(
        new BadRequestException('order.redeem_insufficient_points'),
      );

      await expect(
        ctx.service.createManualOrder(ownerId, redeemDto()),
      ).rejects.toMatchObject({ message: 'order.redeem_insufficient_points' });
      expect(ctx.loyaltyService.quoteRedemption).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({ points: 500 }),
      );
      expect(ctx.orderRepository.create).not.toHaveBeenCalled();
      expect(ctx.loyaltyService.recordRedemption).not.toHaveBeenCalled();
    });

    it('rejects a redemption with no customer link', async () => {
      const ctx = setup();
      wireCreate(ctx);
      const tx = sentinelTx(ctx);
      ctx.loyaltyService.quoteRedemption.mockRejectedValue(
        new BadRequestException('order.redeem_customer_required'),
      );

      await expect(
        ctx.service.createManualOrder(
          ownerId,
          createDto({ menuId, pointsToRedeem: 100 }),
        ),
      ).rejects.toMatchObject({ message: 'order.redeem_customer_required' });
      expect(ctx.loyaltyService.quoteRedemption).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({ customerId: null }),
      );
      expect(ctx.orderRepository.create).not.toHaveBeenCalled();
    });

    it('rejects the create when the guarded debit loses its race', async () => {
      const ctx = setup();
      wireCreate(ctx);
      wireCustomer(ctx);
      const tx = sentinelTx(ctx);
      ctx.loyaltyService.quoteRedemption.mockResolvedValue(quote());
      ctx.loyaltyService.recordRedemption.mockRejectedValue(
        new BadRequestException('order.redeem_insufficient_points'),
      );

      await expect(
        ctx.service.createManualOrder(ownerId, redeemDto()),
      ).rejects.toMatchObject({ message: 'order.redeem_insufficient_points' });
      // The throw is inside the transaction, so the committed-order
      // notification never runs even though the row mock was reached.
      expect(ctx.loyaltyService.recordRedemption).toHaveBeenCalledWith(
        tx,
        expect.any(String),
        expect.objectContaining({ points: 500 }),
      );
      expect(ctx.pushService.notifyOrderCreated).not.toHaveBeenCalled();
    });

    it('writes the credit ledger for the post-redemption total', async () => {
      const ctx = setup();
      wireCreate(ctx);
      wireCustomer(ctx);
      const tx = sentinelTx(ctx);
      ctx.orderRepository.findDebtByOrderId.mockResolvedValue(null);
      ctx.loyaltyService.quoteRedemption.mockResolvedValue(quote());

      await ctx.service.createManualOrder(
        ownerId,
        redeemDto({
          paymentMethod: 'credit',
          customerPhone: '09123456789',
        }),
      );

      // The receipt total (360000 - 1000), not the pre-redeem one: the debt
      // ledger must agree with what the customer actually owes.
      expect(ctx.orderRepository.createDebt).toHaveBeenCalledWith(
        expect.objectContaining({
          total: 359000,
          customerId: redemptionCustomerId,
        }),
        tx,
      );
    });

    it('answers 409 for the same idempotency key with different points', async () => {
      const ctx = setup();
      const first = redeemDto({ idempotencyKey: 'redeem-key' });
      ctx.orderRepository.findByIdempotencyKey.mockResolvedValue(
        orderRow({
          id: randomUUID(),
          idempotencyKey: 'redeem-key',
          idempotencyFingerprint: orderIdempotencyFingerprint(first),
        }),
      );

      await expect(
        ctx.service.createManualOrder(
          ownerId,
          redeemDto({ idempotencyKey: 'redeem-key', pointsToRedeem: 250 }),
        ),
      ).rejects.toMatchObject({ message: 'order.create_idempotency_conflict' });
      // A conflict is decided before any menu, customer or redemption work.
      expect(ctx.orderRepository.create).not.toHaveBeenCalled();
      expect(ctx.loyaltyService.quoteRedemption).not.toHaveBeenCalled();
    });

    it('replays a create whose points are unchanged', async () => {
      const ctx = setup();
      const dto = redeemDto({ idempotencyKey: 'redeem-key' });
      const prior = orderRow({
        id: randomUUID(),
        idempotencyKey: 'redeem-key',
        idempotencyFingerprint: orderIdempotencyFingerprint(dto),
        discount: 1000,
        total: 359000,
      });
      ctx.orderRepository.findByIdempotencyKey.mockResolvedValue(prior);

      const result = await ctx.service.createManualOrder(ownerId, dto);

      expect(result.id).toBe(prior.id);
      expect(result.discount).toBe(1000);
      expect(ctx.orderRepository.create).not.toHaveBeenCalled();
      // No second debit on a replay.
      expect(ctx.loyaltyService.quoteRedemption).not.toHaveBeenCalled();
      expect(ctx.loyaltyService.recordRedemption).not.toHaveBeenCalled();
    });
  });

  describe('order idempotency (#290)', () => {
    const key = 'submit-7f3a';

    function ownerDto(overrides: Record<string, unknown> = {}) {
      return createDto({ menuId, idempotencyKey: key, ...overrides });
    }

    function wireOwnerCreate(ctx: ReturnType<typeof setup>) {
      ctx.menuRepository.findMenuById.mockResolvedValue(publicMenu());
      ctx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });
    }

    it('first create persists the key and its fingerprint and notifies once', async () => {
      const ctx = setup();
      wireOwnerCreate(ctx);
      let written: Record<string, unknown> | undefined;
      ctx.orderRepository.create.mockImplementation(
        (doc: Record<string, unknown>) => {
          written = doc;
          return Promise.resolve(orderRow({ ...doc, id: randomUUID() }));
        },
      );
      const dto = ownerDto();

      await ctx.service.createManualOrder(ownerId, dto);

      expect(ctx.orderRepository.findByIdempotencyKey).toHaveBeenCalledWith(
        ownerId,
        key,
      );
      expect(written).toMatchObject({ idempotencyKey: key });
      // Computed from the validated DTO only, before any resolution.
      expect(written?.idempotencyFingerprint).toBe(
        orderIdempotencyFingerprint(dto),
      );
      expect(ctx.orderRepository.create).toHaveBeenCalledTimes(1);
      expect(ctx.pushService.notifyOrderCreated).toHaveBeenCalledTimes(1);
    });

    it('keeps today’s behaviour when no key is sent: no lookup at all', async () => {
      const ctx = setup();
      wireOwnerCreate(ctx);

      await ctx.service.createManualOrder(ownerId, createDto({ menuId }));

      expect(ctx.orderRepository.findByIdempotencyKey).not.toHaveBeenCalled();
      const written = (
        ctx.orderRepository.create.mock.calls[0] as unknown as unknown[]
      )[0] as Record<string, unknown>;
      expect(written).not.toHaveProperty('idempotencyKey');
      expect(written).not.toHaveProperty('idempotencyFingerprint');
    });

    it('replays the prior order with the same mapper and no side effects', async () => {
      const cache = memoryCache();
      const ctx = setup(cache);
      const dto = ownerDto();
      const prior = orderRow({
        id: randomUUID(),
        // The status moved since the first call: a replay answers the order
        // as stored now.
        status: 'confirmed',
        cancelToken: 'original-token',
        idempotencyKey: key,
        idempotencyFingerprint: orderIdempotencyFingerprint(dto),
      });
      ctx.orderRepository.findByIdempotencyKey.mockResolvedValue(prior);

      const result = await ctx.service.createManualOrder(ownerId, dto);

      expect(result.id).toBe(prior.id);
      expect(result.status).toBe('confirmed');
      // The original tracking credential, never a fresh one.
      expect(result.cancelToken).toBe('original-token');
      expect(ctx.orderRepository.create).not.toHaveBeenCalled();
      expect(ctx.orderRepository.nextOrderNumber).not.toHaveBeenCalled();
      // Nothing resolved either: no menu, no customer, no promo.
      expect(ctx.menuRepository.findMenuById).not.toHaveBeenCalled();
      expect(ctx.customerService.resolveOrCreateByPhone).not.toHaveBeenCalled();
      expect(ctx.prisma.discountCode.updateMany).not.toHaveBeenCalled();
      expect(ctx.orderRepository.createDebt).not.toHaveBeenCalled();
      // No notification and no cache invalidation on a replay.
      expect(ctx.pushService.notifyOrderCreated).not.toHaveBeenCalled();
      expect(ctx.messaging.send).not.toHaveBeenCalled();
      expect(cache.del).not.toHaveBeenCalled();
    });

    it('rejects the same key with a different payload as 409 and writes nothing', async () => {
      const ctx = setup();
      ctx.orderRepository.findByIdempotencyKey.mockResolvedValue(
        orderRow({
          idempotencyKey: key,
          idempotencyFingerprint: 'b'.repeat(64),
        }),
      );

      const failure = ctx.service.createManualOrder(ownerId, ownerDto());

      await expect(failure).rejects.toBeInstanceOf(ConflictException);
      await expect(failure).rejects.toMatchObject({
        message: 'order.create_idempotency_conflict',
      });
      expect(ctx.orderRepository.create).not.toHaveBeenCalled();
      expect(ctx.orderRepository.nextOrderNumber).not.toHaveBeenCalled();
    });

    it('scopes the key per business: another owner with the same key creates its own order', async () => {
      const ctx = setup();
      const otherOwner = randomUUID();
      ctx.menuRepository.findMenuById.mockResolvedValue({
        ...publicMenu(),
        userId: otherOwner,
      });
      ctx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });
      const foreign = orderRow({
        userId: ownerId,
        idempotencyKey: key,
        idempotencyFingerprint: orderIdempotencyFingerprint(ownerDto()),
      });
      // The stored row exists, but the lookup is tenant-scoped: business B
      // never sees business A's key.
      ctx.orderRepository.findByIdempotencyKey.mockImplementation(
        (userId: string) =>
          Promise.resolve(userId === ownerId ? foreign : null),
      );

      await ctx.service.createManualOrder(otherOwner, ownerDto());

      expect(ctx.orderRepository.findByIdempotencyKey).toHaveBeenCalledWith(
        otherOwner,
        key,
      );
      expect(ctx.orderRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ userId: otherOwner, idempotencyKey: key }),
        expect.anything(),
      );
      expect(ctx.pushService.notifyOrderCreated).toHaveBeenCalledTimes(1);
    });

    it('turns a raced unique collision on the key into the winner replay, never a retry', async () => {
      const ctx = setup();
      wireOwnerCreate(ctx);
      const dto = ownerDto();
      const winner = orderRow({
        id: randomUUID(),
        idempotencyKey: key,
        idempotencyFingerprint: orderIdempotencyFingerprint(dto),
      });
      ctx.orderRepository.findByIdempotencyKey
        // Pre-check: the winner has not committed yet.
        .mockResolvedValueOnce(null)
        // After the collision its transaction is committed.
        .mockResolvedValueOnce(winner);
      ctx.orderRepository.create.mockRejectedValue(
        Object.assign(new Error('unique'), {
          code: 'P2002',
          meta: { target: ['userId', 'idempotencyKey'] },
        }),
      );

      const result = await ctx.service.createManualOrder(ownerId, dto);

      expect(result.id).toBe(winner.id);
      // One number minted: an idempotency collision is never retried.
      expect(ctx.orderRepository.nextOrderNumber).toHaveBeenCalledTimes(1);
      expect(ctx.orderRepository.create).toHaveBeenCalledTimes(1);
      expect(ctx.pushService.notifyOrderCreated).not.toHaveBeenCalled();
    });

    it('answers 409 when the raced winner carries a different payload', async () => {
      const ctx = setup();
      wireOwnerCreate(ctx);
      const dto = ownerDto();
      ctx.orderRepository.findByIdempotencyKey
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(
          orderRow({
            idempotencyKey: key,
            idempotencyFingerprint: 'c'.repeat(64),
          }),
        );
      ctx.orderRepository.create.mockRejectedValue(
        Object.assign(new Error('unique'), {
          code: 'P2002',
          meta: { target: ['userId', 'idempotencyKey'] },
        }),
      );

      const failure = ctx.service.createManualOrder(ownerId, dto);

      await expect(failure).rejects.toMatchObject({
        message: 'order.create_idempotency_conflict',
      });
      expect(ctx.orderRepository.nextOrderNumber).toHaveBeenCalledTimes(1);
    });

    it('re-reads the winner on a targetless P2002 when a key was sent', async () => {
      const ctx = setup();
      wireOwnerCreate(ctx);
      const dto = ownerDto();
      const winner = orderRow({
        id: randomUUID(),
        idempotencyKey: key,
        idempotencyFingerprint: orderIdempotencyFingerprint(dto),
      });
      ctx.orderRepository.findByIdempotencyKey
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(winner);
      // The driver reported no meta.target: the key is still the constraint a
      // retry could never fix, so it is resolved before any retry.
      ctx.orderRepository.create.mockRejectedValue(
        Object.assign(new Error('unique'), { code: 'P2002' }),
      );

      const result = await ctx.service.createManualOrder(ownerId, dto);

      expect(result.id).toBe(winner.id);
      expect(ctx.orderRepository.nextOrderNumber).toHaveBeenCalledTimes(1);
      expect(ctx.orderRepository.create).toHaveBeenCalledTimes(1);
      expect(ctx.pushService.notifyOrderCreated).not.toHaveBeenCalled();
    });

    it('answers 409, never the raw P2002, when a targetless collision has no readable winner', async () => {
      const ctx = setup();
      wireOwnerCreate(ctx);
      // Both the pre-check and the post-collision re-read miss.
      ctx.orderRepository.findByIdempotencyKey.mockResolvedValue(null);
      ctx.orderRepository.create.mockRejectedValue(
        Object.assign(new Error('unique'), { code: 'P2002' }),
      );

      const failure = ctx.service.createManualOrder(ownerId, ownerDto());

      await expect(failure).rejects.toBeInstanceOf(ConflictException);
      await expect(failure).rejects.toMatchObject({
        message: 'order.create_idempotency_conflict',
      });
      expect(ctx.orderRepository.nextOrderNumber).toHaveBeenCalledTimes(1);
      expect(ctx.orderRepository.create).toHaveBeenCalledTimes(1);
    });

    it('keeps the order-number retry for a targetless P2002 when no key was sent', async () => {
      const ctx = setup();
      wireOwnerCreate(ctx);
      ctx.orderRepository.nextOrderNumber
        .mockResolvedValueOnce('A-1001')
        .mockResolvedValueOnce('A-1002');
      ctx.orderRepository.create
        .mockRejectedValueOnce(
          Object.assign(new Error('unique'), { code: 'P2002' }),
        )
        .mockImplementation((doc: Record<string, unknown>) =>
          Promise.resolve(orderRow({ ...doc, id: randomUUID() })),
        );

      const result = await ctx.service.createManualOrder(
        ownerId,
        createDto({ menuId }),
      );

      expect(result.orderNumber).toBe('A-1002');
      // The second attempt wrote the only order.
      expect(ctx.orderRepository.nextOrderNumber).toHaveBeenCalledTimes(2);
      expect(ctx.orderRepository.create).toHaveBeenCalledTimes(2);
      // No key was sent: the replay lookup never runs.
      expect(ctx.orderRepository.findByIdempotencyKey).not.toHaveBeenCalled();
    });

    describe('cashier replay', () => {
      const employeeId = randomUUID();
      const registerA = randomUUID();
      const registerB = randomUUID();

      function cashierDto(overrides: Record<string, unknown> = {}) {
        return createDto({
          menuId,
          paymentMethod: 'cash',
          idempotencyKey: key,
          ...overrides,
        });
      }

      it('answers 404 for a replay outside the assigned registers, before the fingerprint', async () => {
        const ctx = setup();
        const dto = cashierDto();
        ctx.orderRepository.findByIdempotencyKey.mockResolvedValue(
          orderRow({
            cashRegisterId: registerA,
            idempotencyKey: key,
            // Deliberately mismatched: the register scope runs first, so the
            // key can never confirm an order the employee may not see.
            idempotencyFingerprint: 'd'.repeat(64),
          }),
        );
        ctx.prisma.employeeCashRegister.findMany.mockResolvedValue([
          { cashRegisterId: registerB },
        ]);

        const failure = ctx.service.createCashierOrder(
          ownerId,
          employeeId,
          dto,
        );

        await expect(failure).rejects.toMatchObject({
          message: 'order.order_not_found',
        });
        // The open-shift check is not re-run on a replay.
        expect(ctx.shiftService.getOpenShift).not.toHaveBeenCalled();
        expect(ctx.orderRepository.create).not.toHaveBeenCalled();
      });

      it('replays an order on the employee’s own register', async () => {
        const ctx = setup();
        const dto = cashierDto();
        const prior = orderRow({
          id: randomUUID(),
          cashRegisterId: registerA,
          idempotencyKey: key,
          idempotencyFingerprint: orderIdempotencyFingerprint(dto),
        });
        ctx.orderRepository.findByIdempotencyKey.mockResolvedValue(prior);
        ctx.prisma.employeeCashRegister.findMany.mockResolvedValue([
          { cashRegisterId: registerA },
        ]);

        const result = await ctx.service.createCashierOrder(
          ownerId,
          employeeId,
          dto,
        );

        expect(result.id).toBe(prior.id);
        expect(ctx.shiftService.getOpenShift).not.toHaveBeenCalled();
        expect(ctx.orderRepository.create).not.toHaveBeenCalled();
      });

      it('persists key and fingerprint on a first cashier create', async () => {
        const ctx = setup();
        ctx.menuRepository.findMenuById.mockResolvedValue(publicMenu());
        ctx.recipeService.getRecipeCost.mockResolvedValue({ lines: [] });
        ctx.shiftService.getOpenShift.mockResolvedValue({
          shift: {
            id: randomUUID(),
            ownerId,
            employeeId,
            cashRegisterId: registerA,
            status: 'open',
          },
        });
        const dto = cashierDto();

        await ctx.service.createCashierOrder(ownerId, employeeId, dto);

        expect(ctx.orderRepository.create).toHaveBeenCalledWith(
          expect.objectContaining({
            userId: ownerId,
            employeeId,
            cashRegisterId: registerA,
            idempotencyKey: key,
            idempotencyFingerprint: orderIdempotencyFingerprint(dto),
          }),
          expect.anything(),
        );
      });
    });
  });

  describe('online order payment (#311)', () => {
    /** A 100000-unit order with nothing tendered yet. */
    function payableOrder(overrides: Record<string, unknown> = {}) {
      return orderRow({ total: 100000, status: 'pending', ...overrides });
    }

    /** One payment intent row as Prisma returns it (#311). */
    function intentRow(overrides: Record<string, unknown> = {}) {
      return {
        id: randomUUID(),
        orderId: randomUUID(),
        userId: ownerId,
        trackId: '15966442233311',
        amount: 100000,
        status: 'pending',
        refId: null,
        tenderId: null,
        createdAt: new Date('2026-01-01T10:00:00.000Z'),
        updatedAt: new Date('2026-01-01T10:00:00.000Z'),
        ...overrides,
      };
    }

    function initiateDto(orderId: string) {
      return { orderId } as never;
    }

    function verifyDto(overrides: Record<string, unknown> = {}) {
      return { trackId: '111111', ...overrides } as never;
    }

    describe('initiate', () => {
      it('opens one intent for the remaining balance and attaches the gateway trackId', async () => {
        const ctx = setup();
        const base = payableOrder();
        const intent = intentRow({
          orderId: base.id,
          amount: 60000,
          trackId: null,
        });
        ctx.orderRepository.findOwnedById.mockResolvedValue(base);
        // 40000 already tendered: only 60000 is left to charge.
        ctx.orderRepository.sumTenderAmount.mockResolvedValue(40000);
        ctx.orderRepository.createPaymentIntent.mockResolvedValue(intent);
        ctx.zibal.requestPayment.mockResolvedValue({ trackId: '111111' });

        const result = await ctx.service.initiateOrderPayment(
          ownerId,
          initiateDto(base.id),
        );

        expect(ctx.orderRepository.createPaymentIntent).toHaveBeenCalledWith(
          { orderId: base.id, userId: ownerId, amount: 60000 },
          expect.anything(),
        );
        // The gateway call runs after the locked transaction, with the amount
        // the server derived (never a client value).
        expect(ctx.prisma.$transaction).toHaveBeenCalledTimes(1);
        expect(
          ctx.zibal.requestPayment.mock.invocationCallOrder[0],
        ).toBeGreaterThan(ctx.prisma.$transaction.mock.invocationCallOrder[0]);
        expect(ctx.zibal.requestPayment).toHaveBeenCalledWith({
          amount: 60000,
          callbackUrl: 'http://localhost:3000/order/payment/callback',
          description: 'avyd order A-1001',
        });
        // The tenant plan gates the write, like every other order write.
        expect(ctx.planLimits.assertFeatureAllowed).toHaveBeenCalledWith(
          ownerId,
          'orders',
        );
        expect(
          ctx.orderRepository.attachPaymentIntentTrackId,
        ).toHaveBeenCalledWith(intent.id, '111111');
        expect(result).toMatchObject({
          intentId: intent.id,
          orderId: base.id,
          orderNumber: 'A-1001',
          trackId: '111111',
          paymentUrl: 'https://gateway.zibal.ir/start/111111',
          amount: 60000,
        });
      });

      it('builds the callback from FRONTEND_URL, stripping the trailing slash', async () => {
        const ctx = setup(undefined, {
          FRONTEND_URL: 'https://panel.avyd.example/',
        });
        const base = payableOrder();
        ctx.orderRepository.findOwnedById.mockResolvedValue(base);
        ctx.orderRepository.createPaymentIntent.mockResolvedValue(
          intentRow({ orderId: base.id }),
        );
        ctx.zibal.requestPayment.mockResolvedValue({ trackId: '222222' });

        await ctx.service.initiateOrderPayment(ownerId, initiateDto(base.id));

        expect(ctx.zibal.requestPayment).toHaveBeenCalledWith(
          expect.objectContaining({
            callbackUrl: 'https://panel.avyd.example/order/payment/callback',
          }),
        );
      });

      it('answers a matching pending intent unchanged, without calling the gateway', async () => {
        const ctx = setup();
        const base = payableOrder();
        const pending = intentRow({
          orderId: base.id,
          trackId: '100001',
          amount: 100000,
        });
        ctx.orderRepository.findOwnedById.mockResolvedValue(base);
        ctx.orderRepository.findLatestPendingPaymentIntent.mockResolvedValue(
          pending,
        );

        const result = await ctx.service.initiateOrderPayment(
          ownerId,
          initiateDto(base.id),
        );

        expect(result).toMatchObject({
          intentId: pending.id,
          trackId: '100001',
          paymentUrl: 'https://gateway.zibal.ir/start/100001',
        });
        expect(ctx.zibal.requestPayment).not.toHaveBeenCalled();
        expect(ctx.orderRepository.createPaymentIntent).not.toHaveBeenCalled();
        expect(ctx.orderRepository.failPaymentIntent).not.toHaveBeenCalled();
      });

      it('supersedes a pending intent whose amount no longer matches the balance', async () => {
        const ctx = setup();
        const base = payableOrder();
        const stale = intentRow({
          orderId: base.id,
          trackId: '100002',
          amount: 50000,
        });
        ctx.orderRepository.findOwnedById.mockResolvedValue(base);
        ctx.orderRepository.findLatestPendingPaymentIntent.mockResolvedValue(
          stale,
        );
        ctx.orderRepository.createPaymentIntent.mockResolvedValue(
          intentRow({ orderId: base.id, trackId: null }),
        );
        ctx.zibal.requestPayment.mockResolvedValue({
          trackId: '100003',
        });

        await ctx.service.initiateOrderPayment(ownerId, initiateDto(base.id));

        expect(ctx.orderRepository.failPaymentIntent).toHaveBeenCalledWith(
          stale.id,
          undefined,
          expect.anything(),
        );
        expect(ctx.orderRepository.createPaymentIntent).toHaveBeenCalledWith(
          expect.objectContaining({ amount: 100000 }),
          expect.anything(),
        );
      });

      it('supersedes a pending intent that never received a trackId', async () => {
        const ctx = setup();
        const base = payableOrder();
        const abandoned = intentRow({ orderId: base.id, trackId: null });
        ctx.orderRepository.findOwnedById.mockResolvedValue(base);
        ctx.orderRepository.findLatestPendingPaymentIntent.mockResolvedValue(
          abandoned,
        );
        ctx.orderRepository.createPaymentIntent.mockResolvedValue(
          intentRow({ orderId: base.id, trackId: null }),
        );
        ctx.zibal.requestPayment.mockResolvedValue({ trackId: '100004' });

        await ctx.service.initiateOrderPayment(ownerId, initiateDto(base.id));

        // No trackId means the customer was never sent anywhere: it cannot
        // be replayed, it is replaced.
        expect(ctx.orderRepository.failPaymentIntent).toHaveBeenCalledWith(
          abandoned.id,
          undefined,
          expect.anything(),
        );
        expect(ctx.zibal.requestPayment).toHaveBeenCalledTimes(1);
      });

      it('refuses the initiate when the owner plan has no orders, before any read', async () => {
        const ctx = setup();
        ctx.planLimits.assertFeatureAllowed.mockRejectedValue(
          new ForbiddenException('subscription.feature_not_available'),
        );

        const failure = ctx.service.initiateOrderPayment(
          ownerId,
          initiateDto(randomUUID()),
        );

        await expect(failure).rejects.toBeInstanceOf(ForbiddenException);
        expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
        expect(ctx.zibal.requestPayment).not.toHaveBeenCalled();
      });

      it('rejects a cancelled order before any intent write', async () => {
        const ctx = setup();
        const base = payableOrder({ status: 'cancelled' });
        ctx.orderRepository.findOwnedById.mockResolvedValue(base);

        const failure = ctx.service.initiateOrderPayment(
          ownerId,
          initiateDto(base.id),
        );

        await expect(failure).rejects.toMatchObject({
          message: 'order.tender_order_cancelled',
        });
        expect(ctx.orderRepository.createPaymentIntent).not.toHaveBeenCalled();
        expect(ctx.zibal.requestPayment).not.toHaveBeenCalled();
      });

      it('rejects an order that is already fully paid', async () => {
        const ctx = setup();
        const base = payableOrder();
        ctx.orderRepository.findOwnedById.mockResolvedValue(base);
        ctx.orderRepository.sumTenderAmount.mockResolvedValue(100000);

        const failure = ctx.service.initiateOrderPayment(
          ownerId,
          initiateDto(base.id),
        );

        await expect(failure).rejects.toMatchObject({
          message: 'order.tender_already_paid',
        });
        expect(ctx.orderRepository.createPaymentIntent).not.toHaveBeenCalled();
        expect(ctx.zibal.requestPayment).not.toHaveBeenCalled();
      });

      it('marks the intent failed when the gateway request throws', async () => {
        const ctx = setup();
        const base = payableOrder();
        const intent = intentRow({ orderId: base.id, trackId: null });
        ctx.orderRepository.findOwnedById.mockResolvedValue(base);
        ctx.orderRepository.createPaymentIntent.mockResolvedValue(intent);
        ctx.zibal.requestPayment.mockRejectedValue(new Error('gateway down'));

        const failure = ctx.service.initiateOrderPayment(
          ownerId,
          initiateDto(base.id),
        );

        await expect(failure).rejects.toBeInstanceOf(BadRequestException);
        await expect(failure).rejects.toMatchObject({
          message: 'order.zibal_request_failed',
        });
        // No trackId was obtained: the intent can never be verified.
        expect(ctx.orderRepository.failPaymentIntent).toHaveBeenCalledWith(
          intent.id,
        );
        expect(
          ctx.orderRepository.attachPaymentIntentTrackId,
        ).not.toHaveBeenCalled();
      });

      it('reports a foreign order as absent, never forbidden, without writing', async () => {
        const ctx = setup();
        ctx.orderRepository.findOwnedById.mockResolvedValue(null);

        const failure = ctx.service.initiateOrderPayment(
          ownerId,
          initiateDto(randomUUID()),
        );

        await expect(failure).rejects.toBeInstanceOf(NotFoundException);
        await expect(failure).rejects.toThrow('order.order_not_found');
        await expect(failure).rejects.not.toBeInstanceOf(ForbiddenException);
        expect(ctx.orderRepository.createPaymentIntent).not.toHaveBeenCalled();
        expect(ctx.zibal.requestPayment).not.toHaveBeenCalled();
      });

      it('reports an order outside the employee’s registers as absent', async () => {
        const ctx = setup();
        const employeeId = randomUUID();
        const base = payableOrder({ cashRegisterId: randomUUID() });
        ctx.orderRepository.findOwnedById.mockResolvedValue(base);
        ctx.prisma.employeeCashRegister.findMany.mockResolvedValue([]);

        const failure = ctx.service.initiateOrderPayment(
          ownerId,
          initiateDto(base.id),
          { employeeId },
        );

        await expect(failure).rejects.toMatchObject({
          message: 'order.order_not_found',
        });
        expect(ctx.orderRepository.createPaymentIntent).not.toHaveBeenCalled();
        expect(ctx.zibal.requestPayment).not.toHaveBeenCalled();
      });

      it('answers 409 when the intent was resolved while the gateway was answering', async () => {
        const ctx = setup();
        const base = payableOrder();
        ctx.orderRepository.findOwnedById.mockResolvedValue(base);
        ctx.orderRepository.createPaymentIntent.mockResolvedValue(
          intentRow({ orderId: base.id, trackId: null }),
        );
        ctx.zibal.requestPayment.mockResolvedValue({
          trackId: '100005',
        });
        ctx.orderRepository.attachPaymentIntentTrackId.mockResolvedValue(0);

        const failure = ctx.service.initiateOrderPayment(
          ownerId,
          initiateDto(base.id),
        );

        await expect(failure).rejects.toBeInstanceOf(ConflictException);
        await expect(failure).rejects.toMatchObject({
          message: 'order.payment_pending',
        });
      });

      it('refuses in production when no merchant id is set, writing nothing', async () => {
        const ctx = setup(undefined, { DEPLOY_PROFILE: 'server-production' });

        const failure = ctx.service.initiateOrderPayment(
          ownerId,
          initiateDto(randomUUID()),
        );

        await expect(failure).rejects.toBeInstanceOf(
          ServiceUnavailableException,
        );
        await expect(failure).rejects.toMatchObject({
          message: 'order.payment_gateway_not_configured',
        });
        expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
        expect(ctx.orderRepository.createPaymentIntent).not.toHaveBeenCalled();
        expect(ctx.zibal.requestPayment).not.toHaveBeenCalled();
      });

      it('refuses in production when the merchant id is the Zibal test merchant', async () => {
        const ctx = setup(undefined, {
          DEPLOY_PROFILE: 'server-production',
          ZIBAL_MERCHANT_ID: 'zibal',
        });

        const failure = ctx.service.initiateOrderPayment(
          ownerId,
          initiateDto(randomUUID()),
        );

        await expect(failure).rejects.toMatchObject({
          message: 'order.payment_gateway_not_configured',
        });
        expect(ctx.zibal.requestPayment).not.toHaveBeenCalled();
      });

      it('lets a production profile through when a real merchant id is set', async () => {
        const ctx = setup(undefined, {
          DEPLOY_PROFILE: 'server-production',
          ZIBAL_MERCHANT_ID: randomUUID(),
        });
        const base = payableOrder();
        ctx.orderRepository.findOwnedById.mockResolvedValue(base);
        ctx.orderRepository.createPaymentIntent.mockResolvedValue(
          intentRow({ orderId: base.id }),
        );
        ctx.zibal.requestPayment.mockResolvedValue({ trackId: '100006' });

        await ctx.service.initiateOrderPayment(ownerId, initiateDto(base.id));

        expect(ctx.zibal.requestPayment).toHaveBeenCalledTimes(1);
      });
    });

    describe('verify', () => {
      /**
       * An intent whose owner may pay: the order is readable, the gateway
       * verifies successfully, and nothing else is tendered yet.
       */
      function wired(
        overrides: {
          order?: Record<string, unknown>;
          intent?: Record<string, unknown>;
        } = {},
      ) {
        const ctx = setup();
        const base = payableOrder(overrides.order);
        const intent = intentRow({ orderId: base.id, ...overrides.intent });
        ctx.orderRepository.findPaymentIntentByTrackId.mockResolvedValue(
          intent,
        );
        ctx.orderRepository.findById.mockResolvedValue(base);
        ctx.orderRepository.findOwnedById.mockResolvedValue(base);
        ctx.zibal.verifyPayment.mockResolvedValue({
          code: 100,
          refId: 'REF-1',
        });
        return { ctx, base, intent };
      }

      it('writes the online tender and reports the order as paid', async () => {
        const { ctx, base, intent } = wired({
          intent: { trackId: '111111' },
        });
        const tender = tenderRow({
          orderId: base.id,
          method: 'online',
          amount: 100000,
          gatewayRef: '111111',
        });
        ctx.orderRepository.createTender.mockResolvedValue(tender);

        const result = await ctx.service.verifyOrderPayment(verifyDto());

        // The callback is public: an expired plan must never fail a captured payment.
        expect(ctx.planLimits.assertFeatureAllowed).not.toHaveBeenCalled();
        // Verified by trackId only: the gateway confirms the captured
        // amount against the intent's frozen amount, never a client value.
        expect(ctx.zibal.verifyPayment).toHaveBeenCalledWith({
          trackId: '111111',
        });
        expect(ctx.orderRepository.storePaymentIntentRef).toHaveBeenCalledWith(
          intent.id,
          'REF-1',
        );
        expect(ctx.orderRepository.createTender).toHaveBeenCalledWith(
          expect.objectContaining({
            orderId: base.id,
            userId: ownerId,
            method: 'online',
            amount: 100000,
            gatewayRef: '111111',
            idempotencyKey: `online:${intent.id}`,
            actorId: ownerId,
            actorRole: 'user',
          }),
          expect.anything(),
        );
        expect(ctx.orderRepository.verifyPaymentIntent).toHaveBeenCalledWith(
          intent.id,
          tender.id,
          expect.anything(),
        );
        // The tender, its intent claim and its audit row share one transaction.
        expect(ctx.auditService.record).toHaveBeenCalledWith(
          expect.objectContaining({
            actorId: ownerId,
            ownerId,
            action: 'order.online_payment_verified',
            targetType: 'order',
            targetId: base.id,
            details: expect.objectContaining({
              intentId: intent.id,
              trackId: '111111',
              refId: 'REF-1',
              tenderId: tender.id,
              amount: 100000,
              paidAmount: 100000,
              isPaid: true,
            }) as never,
          }),
          expect.anything(),
        );
        expect(result).toMatchObject({
          status: 'paid',
          orderId: base.id,
          orderNumber: 'A-1001',
          amount: 100000,
          paidAmount: 100000,
          remaining: 0,
          isPaid: true,
          orderStatus: 'pending',
          tenderId: tender.id,
          refId: 'REF-1',
          redirectUrl: `http://localhost:3000/order/payment/result?status=paid&orderId=${base.id}`,
        });
      });

      it('completes a served order when the verified payment fills it', async () => {
        const { ctx, base } = wired({
          order: { status: 'served' },
          intent: { trackId: '111111' },
        });
        ctx.orderRepository.createTender.mockResolvedValue(
          tenderRow({ orderId: base.id, method: 'online', amount: 100000 }),
        );

        const result = await ctx.service.verifyOrderPayment(verifyDto());

        expect(result.orderStatus).toBe('completed');
        expect(ctx.orderRepository.applyStatusChange).toHaveBeenCalledWith(
          base.id,
          ownerId,
          expect.objectContaining({ status: 'completed', from: 'served' }),
          expect.anything(),
        );
        expect(ctx.auditService.record).toHaveBeenCalledWith(
          expect.objectContaining({
            details: expect.objectContaining({
              statusFrom: 'served',
              statusTo: 'completed',
            }) as never,
          }),
          expect.anything(),
        );
        // A committed served -> completed move announces itself once.
        expect(ctx.pushService.notifyOrderStatusChanged).toHaveBeenCalledWith(
          ownerId,
          expect.objectContaining({ id: base.id, status: 'completed' }),
        );
      });

      it('credits loyalty when the verified payment completes the order', async () => {
        const { ctx, base } = wired({
          order: { status: 'served', customerId: randomUUID() },
          intent: { trackId: '111111' },
        });
        ctx.orderRepository.createTender.mockResolvedValue(
          tenderRow({ orderId: base.id, method: 'online', amount: 100000 }),
        );

        await ctx.service.verifyOrderPayment(verifyDto());

        // Same transaction as the tender, the intent claim and the audit row.
        expect(ctx.loyaltyService.earnForCompletedOrder).toHaveBeenCalledWith(
          ctx.prisma,
          base,
        );
      });

      it('closes a success=0 callback as failed with no tender, no status move and no audit', async () => {
        const { ctx, base, intent } = wired();

        const result = await ctx.service.verifyOrderPayment(
          verifyDto({ success: '0' }),
        );

        expect(ctx.orderRepository.failPaymentIntent).toHaveBeenCalledWith(
          intent.id,
        );
        expect(ctx.zibal.verifyPayment).not.toHaveBeenCalled();
        expect(ctx.orderRepository.createTender).not.toHaveBeenCalled();
        expect(ctx.orderRepository.applyStatusChange).not.toHaveBeenCalled();
        expect(ctx.auditService.record).not.toHaveBeenCalled();
        expect(ctx.loyaltyService.earnForCompletedOrder).not.toHaveBeenCalled();
        expect(result).toMatchObject({
          status: 'failed',
          orderId: base.id,
          amount: 100000,
        });
        expect(result).not.toHaveProperty('tenderId');
        expect(result.redirectUrl).toBe(
          `http://localhost:3000/order/payment/result?status=failed&orderId=${base.id}`,
        );
      });

      it('answers the winner’s outcome when a success=0 callback loses the claim race', async () => {
        const ctx = setup();
        const base = payableOrder();
        const pending = intentRow({ orderId: base.id });
        const winner = intentRow({
          ...pending,
          status: 'verified',
          tenderId: randomUUID(),
          refId: 'REF-W',
        });
        ctx.orderRepository.findPaymentIntentByTrackId
          .mockResolvedValueOnce(pending)
          .mockResolvedValueOnce(winner);
        ctx.orderRepository.failPaymentIntent.mockResolvedValue(0);
        ctx.orderRepository.findById.mockResolvedValue(base);
        ctx.orderRepository.sumTenderAmount.mockResolvedValue(100000);

        const result = await ctx.service.verifyOrderPayment(
          verifyDto({ success: '0' }),
        );

        expect(result.status).toBe('paid');
        expect(result.tenderId).toBe(winner.tenderId);
        expect(ctx.zibal.verifyPayment).not.toHaveBeenCalled();
      });

      it('replays a verified intent without a gateway call or a write', async () => {
        const cache = memoryCache();
        const ctx = setup(cache);
        const base = payableOrder();
        const tenderId = randomUUID();
        ctx.orderRepository.findPaymentIntentByTrackId.mockResolvedValue(
          intentRow({
            orderId: base.id,
            status: 'verified',
            tenderId,
            refId: 'REF-1',
          }),
        );
        ctx.orderRepository.findById.mockResolvedValue(base);
        ctx.orderRepository.sumTenderAmount.mockResolvedValue(100000);

        const result = await ctx.service.verifyOrderPayment(verifyDto());

        expect(result).toMatchObject({
          status: 'paid',
          tenderId,
          refId: 'REF-1',
          paidAmount: 100000,
          isPaid: true,
        });
        expect(ctx.zibal.verifyPayment).not.toHaveBeenCalled();
        expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
        expect(ctx.orderRepository.createTender).not.toHaveBeenCalled();
        // A replay wrote nothing: no cached projection to invalidate.
        expect(cache.del).not.toHaveBeenCalled();
      });

      it('replays a failed intent on success=0', async () => {
        const ctx = setup();
        const base = payableOrder();
        ctx.orderRepository.findPaymentIntentByTrackId.mockResolvedValue(
          intentRow({
            orderId: base.id,
            status: 'failed',
            refId: 'REF-X',
          }),
        );
        ctx.orderRepository.findById.mockResolvedValue(base);

        const result = await ctx.service.verifyOrderPayment(
          verifyDto({ success: '0' }),
        );

        expect(result).toMatchObject({ status: 'failed', refId: 'REF-X' });
        expect(ctx.orderRepository.failPaymentIntent).not.toHaveBeenCalled();
        expect(ctx.zibal.verifyPayment).not.toHaveBeenCalled();
      });

      it('rejects a success=1 callback on an already failed intent with a conflict', async () => {
        const ctx = setup();
        ctx.orderRepository.findPaymentIntentByTrackId.mockResolvedValue(
          intentRow({ status: 'failed' }),
        );

        const failure = ctx.service.verifyOrderPayment(verifyDto());

        await expect(failure).rejects.toBeInstanceOf(ConflictException);
        await expect(failure).rejects.toMatchObject({
          message: 'order.payment_not_pending',
        });
        expect(ctx.zibal.verifyPayment).not.toHaveBeenCalled();
      });

      it('keeps the intent pending when the gateway verify throws (timeout)', async () => {
        const { ctx } = wired();
        ctx.zibal.verifyPayment.mockRejectedValue(new Error('ETIMEDOUT'));

        const failure = ctx.service.verifyOrderPayment(verifyDto());

        await expect(failure).rejects.toBeInstanceOf(BadGatewayException);
        await expect(failure).rejects.toMatchObject({
          message: 'order.payment_verify_failed',
        });
        // Verify is retryable: an outage never strands a captured payment.
        expect(ctx.orderRepository.failPaymentIntent).not.toHaveBeenCalled();
        expect(
          ctx.orderRepository.storePaymentIntentRef,
        ).not.toHaveBeenCalled();
        expect(ctx.orderRepository.createTender).not.toHaveBeenCalled();
      });

      it('closes the intent when the gateway declines the payment', async () => {
        const { ctx, intent } = wired();
        ctx.zibal.verifyPayment.mockResolvedValue({
          code: -9,
          refId: 'REF-X',
        });

        const result = await ctx.service.verifyOrderPayment(verifyDto());

        expect(ctx.orderRepository.failPaymentIntent).toHaveBeenCalledWith(
          intent.id,
          'REF-X',
        );
        expect(
          ctx.orderRepository.storePaymentIntentRef,
        ).not.toHaveBeenCalled();
        expect(ctx.orderRepository.createTender).not.toHaveBeenCalled();
        expect(result).toMatchObject({ status: 'failed', refId: 'REF-X' });
      });

      it('closes the intent when the verified amount does not match the frozen amount', async () => {
        const { ctx, intent } = wired();
        // The intent froze 100000 Toman; the gateway captured a different
        // Rial amount. A mismatched capture must never settle the order.
        ctx.zibal.verifyPayment.mockResolvedValue({
          code: 100,
          refId: 'REF-1',
          amount: 999,
        });

        const result = await ctx.service.verifyOrderPayment(verifyDto());

        expect(ctx.zibal.verifyPayment).toHaveBeenCalledWith({
          trackId: '111111',
        });
        expect(ctx.orderRepository.failPaymentIntent).toHaveBeenCalledWith(
          intent.id,
          'REF-1',
        );
        expect(
          ctx.orderRepository.storePaymentIntentRef,
        ).not.toHaveBeenCalled();
        expect(ctx.orderRepository.createTender).not.toHaveBeenCalled();
        expect(ctx.orderRepository.verifyPaymentIntent).not.toHaveBeenCalled();
        expect(ctx.auditService.record).not.toHaveBeenCalled();
        expect(result).toMatchObject({ status: 'failed', refId: 'REF-1' });
      });

      it('rejects a balance that shrank below the verified amount, writing no tender', async () => {
        const { ctx } = wired();
        // A cash tender came in after the intent was created.
        ctx.orderRepository.sumTenderAmount.mockResolvedValue(50000);

        const failure = ctx.service.verifyOrderPayment(verifyDto());

        await expect(failure).rejects.toBeInstanceOf(ConflictException);
        await expect(failure).rejects.toMatchObject({
          message: 'order.payment_amount_changed',
        });
        expect(ctx.orderRepository.createTender).not.toHaveBeenCalled();
        expect(ctx.orderRepository.verifyPaymentIntent).not.toHaveBeenCalled();
        expect(ctx.auditService.record).not.toHaveBeenCalled();
        expect(ctx.pushService.notifyOrderStatusChanged).not.toHaveBeenCalled();
      });

      it('settles the order debt by the verified amount in the same transaction', async () => {
        const { ctx, base } = wired();
        ctx.orderRepository.findDebtByOrderId.mockResolvedValue(
          debtRow({ orderId: base.id, total: 100000, paid: 0 }),
        );
        ctx.orderRepository.incrementDebtPaid.mockResolvedValue(
          debtRow({ orderId: base.id, total: 100000, paid: 100000 }),
        );
        ctx.orderRepository.createTender.mockResolvedValue(
          tenderRow({ orderId: base.id, method: 'online', amount: 100000 }),
        );

        await ctx.service.verifyOrderPayment(verifyDto());

        expect(ctx.orderRepository.incrementDebtPaid).toHaveBeenCalledWith(
          base.id,
          ownerId,
          100000,
          expect.anything(),
        );
      });

      it('rolls the tender back when the debt increment matches nothing', async () => {
        const { ctx, base } = wired();
        ctx.orderRepository.findDebtByOrderId.mockResolvedValue(
          debtRow({ orderId: base.id, total: 100000, paid: 0 }),
        );
        ctx.orderRepository.incrementDebtPaid.mockResolvedValue(null);

        const failure = ctx.service.verifyOrderPayment(verifyDto());

        await expect(failure).rejects.toMatchObject({
          message: 'order.payment_amount_changed',
        });
        expect(ctx.orderRepository.createTender).not.toHaveBeenCalled();
        expect(ctx.auditService.record).not.toHaveBeenCalled();
      });

      it('reports an unknown trackId as a missing payment', async () => {
        const ctx = setup();

        const failure = ctx.service.verifyOrderPayment(
          verifyDto({ trackId: '999999999' }),
        );

        await expect(failure).rejects.toBeInstanceOf(NotFoundException);
        await expect(failure).rejects.toMatchObject({
          message: 'order.payment_not_found',
        });
        expect(ctx.zibal.verifyPayment).not.toHaveBeenCalled();
      });

      it('refuses in production when no real merchant id is set, leaving the intent pending', async () => {
        const ctx = setup(undefined, { DEPLOY_PROFILE: 'server-production' });
        ctx.orderRepository.findPaymentIntentByTrackId.mockResolvedValue(
          intentRow(),
        );

        const failure = ctx.service.verifyOrderPayment(verifyDto());

        await expect(failure).rejects.toBeInstanceOf(
          ServiceUnavailableException,
        );
        await expect(failure).rejects.toMatchObject({
          message: 'order.payment_gateway_not_configured',
        });
        expect(ctx.zibal.verifyPayment).not.toHaveBeenCalled();
        expect(ctx.orderRepository.failPaymentIntent).not.toHaveBeenCalled();
        expect(
          ctx.orderRepository.storePaymentIntentRef,
        ).not.toHaveBeenCalled();
        expect(ctx.orderRepository.createTender).not.toHaveBeenCalled();
        expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
      });

      it('still closes a success=0 intent in production even when no merchant id is set', async () => {
        const ctx = setup(undefined, { DEPLOY_PROFILE: 'server-production' });
        const intent = intentRow();
        ctx.orderRepository.findPaymentIntentByTrackId.mockResolvedValue(
          intent,
        );

        const result = await ctx.service.verifyOrderPayment(
          verifyDto({ success: '0' }),
        );

        expect(ctx.orderRepository.failPaymentIntent).toHaveBeenCalledWith(
          intent.id,
        );
        expect(ctx.zibal.verifyPayment).not.toHaveBeenCalled();
        expect(result.status).toBe('failed');
      });

      it('rolls the whole transaction back when the intent claim is lost', async () => {
        const { ctx, base } = wired();
        ctx.orderRepository.createTender.mockResolvedValue(
          tenderRow({ orderId: base.id, method: 'online', amount: 100000 }),
        );
        ctx.orderRepository.verifyPaymentIntent.mockResolvedValue(0);

        const failure = ctx.service.verifyOrderPayment(verifyDto());

        await expect(failure).rejects.toBeInstanceOf(ConflictException);
        await expect(failure).rejects.toMatchObject({
          message: 'order.payment_not_pending',
        });
        // The mock transaction cannot roll back, so assert the writes that
        // would follow the claim: none happened.
        expect(ctx.orderRepository.applyStatusChange).not.toHaveBeenCalled();
        expect(ctx.auditService.record).not.toHaveBeenCalled();
        expect(ctx.pushService.notifyOrderStatusChanged).not.toHaveBeenCalled();
      });

      it('never writes a second tender when the callback is replayed', async () => {
        const cache = memoryCache();
        const ctx = setup(cache);
        const base = payableOrder();
        const prior = tenderRow({
          orderId: base.id,
          method: 'online',
          amount: 100000,
          // The replay is credible only for this intent's own online tender
          // carrying this gateway trackId.
          gatewayRef: '111111',
        });
        ctx.orderRepository.findPaymentIntentByTrackId.mockResolvedValue(
          intentRow({ orderId: base.id }),
        );
        ctx.zibal.verifyPayment.mockResolvedValue({
          code: 201,
          refId: 'REF-1',
        });
        ctx.orderRepository.findOwnedById.mockResolvedValue(base);
        ctx.orderRepository.findTenderByKey.mockResolvedValue(prior);
        ctx.orderRepository.sumTenderAmount.mockResolvedValue(100000);

        const result = await ctx.service.verifyOrderPayment(verifyDto());

        expect(result).toMatchObject({ status: 'paid', tenderId: prior.id });
        expect(ctx.orderRepository.createTender).not.toHaveBeenCalled();
        expect(ctx.auditService.record).not.toHaveBeenCalled();
        expect(ctx.pushService.notifyOrderStatusChanged).not.toHaveBeenCalled();
        expect(cache.del).not.toHaveBeenCalled();
      });

      it('refuses a pre-claimed tender key: a cash tender is not this payment’s replay', async () => {
        const { ctx } = wired();
        // The `online:<intentId>` key is returned by initiate, so a client
        // could plant an unrelated tender under it before the callback.
        ctx.orderRepository.findTenderByKey.mockResolvedValue(
          tenderRow({ method: 'cash', gatewayRef: null }),
        );

        const failure = ctx.service.verifyOrderPayment(verifyDto());

        await expect(failure).rejects.toBeInstanceOf(ConflictException);
        await expect(failure).rejects.toMatchObject({
          message: 'order.payment_not_pending',
        });
        expect(ctx.orderRepository.verifyPaymentIntent).not.toHaveBeenCalled();
        expect(ctx.auditService.record).not.toHaveBeenCalled();
      });

      it('re-reads instead of trusting a stale intent when the ref store loses', async () => {
        const ctx = setup();
        const base = payableOrder();
        const pending = intentRow({ orderId: base.id, trackId: '111111' });
        const failed = intentRow({
          ...pending,
          status: 'failed',
          refId: 'REF-1',
        });
        ctx.orderRepository.findPaymentIntentByTrackId
          .mockResolvedValueOnce(pending)
          .mockResolvedValueOnce(failed);
        ctx.zibal.verifyPayment.mockResolvedValue({
          code: 100,
          refId: 'REF-1',
        });
        // Another callback resolved the intent while the gateway answered.
        ctx.orderRepository.storePaymentIntentRef.mockResolvedValue(0);
        ctx.orderRepository.findById.mockResolvedValue(base);

        const result = await ctx.service.verifyOrderPayment(verifyDto());

        expect(result.status).toBe('failed');
        expect(ctx.orderRepository.createTender).not.toHaveBeenCalled();
        expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
      });

      it('rejects a cancelled order, leaving the intent pending and writing no tender', async () => {
        const { ctx } = wired({ order: { status: 'cancelled' } });

        const failure = ctx.service.verifyOrderPayment(verifyDto());

        await expect(failure).rejects.toBeInstanceOf(BadRequestException);
        await expect(failure).rejects.toMatchObject({
          message: 'order.tender_order_cancelled',
        });
        // The gateway captured the money: the intent stays pending so a
        // refund can reconcile it, and no tender or audit was written.
        expect(ctx.orderRepository.verifyPaymentIntent).not.toHaveBeenCalled();
        expect(ctx.orderRepository.createTender).not.toHaveBeenCalled();
        expect(ctx.auditService.record).not.toHaveBeenCalled();
      });

      it('settles the stored intent amount, not the order’s remaining balance', async () => {
        // The intent froze 30000 when it was created; the order still shows
        // 100000 remaining. The tender written is the stored amount.
        const { ctx } = wired({
          intent: { amount: 30000, trackId: '111111' },
        });
        ctx.orderRepository.createTender.mockResolvedValue(
          tenderRow({ method: 'online', amount: 30000 }),
        );

        await ctx.service.verifyOrderPayment(verifyDto());

        expect(ctx.zibal.verifyPayment).toHaveBeenCalledWith({
          trackId: '111111',
        });
        expect(ctx.orderRepository.createTender).toHaveBeenCalledWith(
          expect.objectContaining({ amount: 30000 }),
          expect.anything(),
        );
      });
    });

    it('refuses a direct online tender: online money only comes from a verified callback', async () => {
      const ctx = setup();
      const base = payableOrder();
      ctx.orderRepository.findOwnedById.mockResolvedValue(base);

      const failure = ctx.service.registerTender(
        ownerId,
        tenderDto(base.id, { method: 'online' }),
      );

      await expect(failure).rejects.toBeInstanceOf(BadRequestException);
      await expect(failure).rejects.toMatchObject({
        message: 'order.tender_online_requires_verification',
      });
      expect(ctx.orderRepository.createTender).not.toHaveBeenCalled();
      expect(ctx.orderRepository.sumTenderAmount).not.toHaveBeenCalled();
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });
  });
});
