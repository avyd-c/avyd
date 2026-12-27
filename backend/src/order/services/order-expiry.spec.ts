import { BadRequestException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { OrderService } from './order.service';
import type { OrderRow } from './order.repository';

const ownerId = randomUUID();
const orderId = randomUUID();
const batchId = randomUUID();
const inventoryItemId = randomUUID();

/** The text the sweep resolves from `order.expired_cancel_reason`. */
const REASON = 'order.expired_cancel_reason';

/** Typed matcher helper: `expect.objectContaining` is typed `any`. */
const objectContaining = (expected: object): unknown =>
  expect.objectContaining(expected);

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

/** One plain Prisma order row with the child tables the service reads. */
function orderRow(overrides: Record<string, unknown> = {}): OrderRow {
  return {
    id: orderId,
    userId: ownerId,
    menuId: null,
    employeeId: null,
    cashRegisterId: null,
    customerId: null,
    orderNumber: 'A-1001',
    type: 'dine_in',
    table: '',
    customerName: 'علی',
    customerPhone: '',
    lang: 'fa',
    subtotal: 0,
    discount: 0,
    total: 0,
    discountCode: null,
    discountCodeId: null,
    status: 'pending',
    notes: '',
    etaMinutes: null,
    source: 'qr',
    paymentMethod: null,
    cancelReason: '',
    cancelToken: 'token',
    createdAt: new Date('2026-12-13T10:00:00.000Z'),
    updatedAt: new Date('2026-12-13T10:00:00.000Z'),
    items: [],
    statusHistory: [],
    stockDebit: [],
    ...overrides,
  } as unknown as OrderRow;
}

/** One recorded batch deduction, as a pending order could defensively hold. */
function stockDebit() {
  return {
    inventoryItemId,
    batchId,
    qtyBase: 200,
    unitCost: 0.1,
    saleReferenceId: 'sale-1',
  };
}

function setup() {
  const orderRepository = {
    findOwnedById: jest.fn(),
    applyStatusChange: jest.fn(),
  };
  const inventoryService = {
    returnAllocations: jest.fn().mockResolvedValue(undefined),
    flushLowStockInbox: jest.fn(),
  };
  const auditService = {
    record: jest.fn().mockResolvedValue({ id: randomUUID() }),
  };
  const prisma = {
    $transaction: jest.fn(),
    // #197: the promo reservation released by the cancellation.
    discountCode: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
  };
  // Prisma's interactive transaction hands its callback the transaction
  // client: the same delegate mocks serve reads inside and outside it.
  prisma.$transaction.mockImplementation((fn: (tx: unknown) => unknown) =>
    fn(prisma),
  );
  const cache = { del: jest.fn().mockResolvedValue(undefined) };
  const loyaltyService = {
    // #322: expiry cancels, it never completes, so no points are earned.
    earnForCompletedOrder: jest.fn().mockResolvedValue(undefined),
    // #549: cancelling an expired order restores any redeemed points.
    restoreRedemption: jest.fn().mockResolvedValue(undefined),
  };
  const pushService = {
    notifyOrderCreated: jest.fn().mockResolvedValue(undefined),
    notifyOrderStatusChanged: jest.fn().mockResolvedValue(undefined),
  };
  const service = new OrderService(
    orderRepository as never,
    {
      findMenuById: jest.fn(),
      findMenuBySlug: jest.fn(),
      findMenusByUserId: jest.fn(),
    } as never,
    { findOwnedItemById: jest.fn() } as never,
    { getRecipeCost: jest.fn(), consumeSale: jest.fn() } as never,
    inventoryService as never,
    { findById: jest.fn() } as never,
    { send: jest.fn() } as never,
    pushService as never,
    { assertFeatureAllowed: jest.fn(), consumeAiQuota: jest.fn() } as never,
    { getOpenShift: jest.fn() } as never,
    prisma as never,
    {
      requireOwned: jest.fn(),
      resolveOrCreateByPhone: jest.fn(),
      linkDebtsByPhone: jest.fn(),
    } as never,
    auditService as never,
    // #277: expiry never resolves a table.
    { resolveOrderTable: jest.fn() } as never,
    loyaltyService as never,
    cache as never,
  );
  return {
    service,
    orderRepository,
    inventoryService,
    auditService,
    prisma,
    pushService,
    loyaltyService,
  };
}

describe('OrderService.expirePendingOrder', () => {
  it('cancels a stale pending order with the expired reason and an automatic audit row', async () => {
    const ctx = setup();
    ctx.orderRepository.findOwnedById.mockResolvedValue(orderRow());
    ctx.orderRepository.applyStatusChange.mockImplementation(
      (id: string, userId: string, update: Record<string, unknown>) =>
        Promise.resolve(
          orderRow({
            id,
            userId,
            status: update.status,
            cancelReason: update.cancelReason,
            statusHistory: [update.history],
          }),
        ),
    );

    const tx = deferNextTransaction(ctx.prisma);

    const pending = ctx.service.expirePendingOrder(ownerId, orderId, REASON);
    // The callback has finished and the transaction is still open: a push
    // moved inside it would already be visible here.
    await tx.ran;
    expect(ctx.pushService.notifyOrderStatusChanged).not.toHaveBeenCalled();

    tx.commit();
    const result = await pending;

    expect(result?.status).toBe('cancelled');
    expect(ctx.orderRepository.applyStatusChange).toHaveBeenCalledWith(
      orderId,
      ownerId,
      objectContaining({
        status: 'cancelled',
        from: 'pending',
        cancelReason: REASON,
        history: objectContaining({
          from: 'pending',
          to: 'cancelled',
          // The automatic actor, never an owner id, is recorded as `by`.
          by: 'system',
          note: REASON,
        }),
      }),
      expect.anything(),
    );
    expect(ctx.auditService.record).toHaveBeenCalledWith(
      objectContaining({
        actorId: ownerId,
        ownerId,
        action: 'order.order_cancelled',
        targetType: 'order',
        targetId: orderId,
        source: 'automatic',
        details: objectContaining({
          orderId,
          from: 'pending',
          to: 'cancelled',
          automatic: true,
          reason: 'expired',
        }),
      }),
      expect.anything(),
    );
    // #549: the expiry cancellation restores any points the order redeemed,
    // inside the same transaction as the status move.
    expect(ctx.loyaltyService.restoreRedemption).toHaveBeenCalledTimes(1);
    expect(ctx.loyaltyService.restoreRedemption).toHaveBeenCalledWith(
      expect.anything(),
      orderId,
    );
    // #223: one push for the committed automatic cancellation, after the
    // transaction that moved the order.
    expect(ctx.pushService.notifyOrderStatusChanged).toHaveBeenCalledTimes(1);
    expect(ctx.pushService.notifyOrderStatusChanged).toHaveBeenCalledWith(
      ownerId,
      objectContaining({ id: orderId, status: 'cancelled' }),
    );
  });

  it('never touches a confirmed order', async () => {
    const ctx = setup();
    ctx.orderRepository.findOwnedById.mockResolvedValue(
      orderRow({ status: 'confirmed' }),
    );

    const result = await ctx.service.expirePendingOrder(
      ownerId,
      orderId,
      REASON,
    );

    // The owner confirmed it first: the sweep loses and writes nothing.
    expect(result).toBeNull();
    expect(ctx.orderRepository.applyStatusChange).not.toHaveBeenCalled();
    expect(ctx.inventoryService.returnAllocations).not.toHaveBeenCalled();
    expect(ctx.auditService.record).not.toHaveBeenCalled();
    // Nor does it announce a cancellation that never happened.
    expect(ctx.pushService.notifyOrderStatusChanged).not.toHaveBeenCalled();
    // A confirmed order never reaches the promo release either.
    expect(ctx.prisma.discountCode.updateMany).not.toHaveBeenCalled();
  });

  it('does nothing for a missing or foreign order', async () => {
    const ctx = setup();
    ctx.orderRepository.findOwnedById.mockResolvedValue(null);

    const result = await ctx.service.expirePendingOrder(
      ownerId,
      orderId,
      REASON,
    );

    expect(result).toBeNull();
    expect(ctx.orderRepository.applyStatusChange).not.toHaveBeenCalled();
    expect(ctx.auditService.record).not.toHaveBeenCalled();
  });

  it('returns stock exactly once and clears the debit rows', async () => {
    const ctx = setup();
    ctx.orderRepository.findOwnedById.mockResolvedValue(
      orderRow({ stockDebit: [stockDebit()] }),
    );
    ctx.orderRepository.applyStatusChange.mockResolvedValue(
      orderRow({ status: 'cancelled', stockDebit: [] }),
    );

    await ctx.service.expirePendingOrder(ownerId, orderId, REASON);

    expect(ctx.inventoryService.returnAllocations).toHaveBeenCalledTimes(1);
    expect(ctx.inventoryService.returnAllocations).toHaveBeenCalledWith(
      ownerId,
      objectContaining({
        itemId: inventoryItemId,
        allocations: [{ batchId, qtyBase: 200, unitCost: 0.1 }],
        referenceType: 'ORDER_EXPIRE',
        referenceId: 'sale-1',
      }),
      expect.anything(),
    );
    expect(ctx.orderRepository.applyStatusChange).toHaveBeenCalledWith(
      orderId,
      ownerId,
      objectContaining({ clearDebits: true }),
      expect.anything(),
    );

    // A second sweep sees the terminal row and returns before any credit:
    // the stock is returned once, never twice.
    ctx.orderRepository.findOwnedById.mockResolvedValue(
      orderRow({ status: 'cancelled' }),
    );
    await ctx.service.expirePendingOrder(ownerId, orderId, REASON);
    expect(ctx.inventoryService.returnAllocations).toHaveBeenCalledTimes(1);
    // #549: the points restore is likewise exactly once.
    expect(ctx.loyaltyService.restoreRedemption).toHaveBeenCalledTimes(1);
    // A second sweep is a no-op, so the owner is not notified twice.
    expect(ctx.pushService.notifyOrderStatusChanged).toHaveBeenCalledTimes(1);
  });

  it('reports a lost race as nothing expired and writes no audit row', async () => {
    const ctx = setup();
    // A row that somehow still holds debits: the losing runner credits them
    // first, then has to roll that credit back when the CAS loses.
    ctx.orderRepository.findOwnedById.mockResolvedValue(
      orderRow({ stockDebit: [stockDebit()] }),
    );
    // Another runner moved the order between the read and the CAS.
    ctx.orderRepository.applyStatusChange.mockResolvedValue(null);

    const result = await ctx.service.expirePendingOrder(
      ownerId,
      orderId,
      REASON,
    );

    expect(result).toBeNull();
    // Both writes ran on the SAME transaction client, so the throw rolls the
    // credit back with the failed status move: stock is never returned twice.
    expect(ctx.inventoryService.returnAllocations).toHaveBeenCalledWith(
      ownerId,
      expect.anything(),
      ctx.prisma,
    );
    expect(ctx.orderRepository.applyStatusChange).toHaveBeenCalledWith(
      orderId,
      ownerId,
      expect.anything(),
      ctx.prisma,
    );
    // No audit row (and the inbox message is the sweep's post-commit job,
    // covered in its own spec).
    expect(ctx.auditService.record).not.toHaveBeenCalled();
    // #549: the lost race throws before the restore, so the winner owns it.
    expect(ctx.loyaltyService.restoreRedemption).not.toHaveBeenCalled();
    // The losing runner never announces the cancellation the winner owns.
    expect(ctx.pushService.notifyOrderStatusChanged).not.toHaveBeenCalled();
  });

  it('releases the promo reservation of the expired order', async () => {
    const ctx = setup();
    const discountCodeId = randomUUID();
    ctx.orderRepository.findOwnedById.mockResolvedValue(
      orderRow({ discountCodeId }),
    );
    ctx.orderRepository.applyStatusChange.mockResolvedValue(
      orderRow({ status: 'cancelled' }),
    );

    await ctx.service.expirePendingOrder(ownerId, orderId, REASON);

    expect(ctx.prisma.discountCode.updateMany).toHaveBeenCalledWith({
      where: { id: discountCodeId, usedCount: { gt: 0 } },
      data: { usedCount: { decrement: 1 } },
    });
  });

  it('keeps the order pending when the stock credit fails', async () => {
    const ctx = setup();
    ctx.orderRepository.findOwnedById.mockResolvedValue(
      orderRow({ stockDebit: [stockDebit()] }),
    );
    ctx.inventoryService.returnAllocations.mockRejectedValue(
      new Error('inventory unreachable'),
    );

    await expect(
      ctx.service.expirePendingOrder(ownerId, orderId, REASON),
    ).rejects.toBeInstanceOf(BadRequestException);

    // Ingredients must never be lost to a cancellation: no status move and
    // no audit row when the credit failed.
    expect(ctx.orderRepository.applyStatusChange).not.toHaveBeenCalled();
    expect(ctx.auditService.record).not.toHaveBeenCalled();
    expect(ctx.loyaltyService.restoreRedemption).not.toHaveBeenCalled();
  });
});
