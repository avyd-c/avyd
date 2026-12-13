import { randomUUID } from 'crypto';
import {
  PENDING_ORDER_EXPIRY_BATCH,
  PENDING_ORDER_EXPIRY_CLAIM_TTL_MS,
  PENDING_ORDER_EXPIRY_INTERVAL_MS,
  PendingOrderExpiryService,
  pendingExpiryCutoff,
} from './pending-order-expiry.service';

const ownerId = randomUUID();
const orderId = randomUUID();
const otherOrderId = randomUUID();

/** A fixed instant: the cutoff is what the run derives from it. */
const NOW = new Date('2026-12-13T12:00:00.000Z');
const CLAIM_KEY = `order:pending-expiry:${orderId}`;

function cancelledOrder(overrides: Record<string, unknown> = {}) {
  return {
    id: orderId,
    userId: ownerId,
    orderNumber: 'A-1001',
    status: 'cancelled',
    ...overrides,
  };
}

function setup() {
  const orderRepository = {
    findPendingOrderOwners: jest
      .fn()
      .mockResolvedValue([{ id: ownerId, pendingOrderTtlMinutes: 60 }]),
    findExpiredPendingOrders: jest
      .fn()
      .mockResolvedValue([{ id: orderId, userId: ownerId }]),
  };
  const orderService = {
    expirePendingOrder: jest.fn().mockResolvedValue(cancelledOrder()),
  };
  const messages = {
    createMessage: jest.fn().mockResolvedValue({ id: randomUUID() }),
  };
  const i18n = { t: jest.fn((key: string) => key) };
  const cache = {
    get: jest.fn().mockResolvedValue(undefined),
    set: jest.fn().mockResolvedValue(undefined),
    // What a Keyv/Redis store exposes; empty for the in-memory default.
    stores: [] as Array<{ opts?: { store?: { client?: { set: jest.Mock } } } }>,
  };
  const service = new PendingOrderExpiryService(
    orderRepository as never,
    orderService as never,
    messages as never,
    i18n as never,
    cache as never,
  );
  return { service, orderRepository, orderService, messages, i18n, cache };
}

type Ctx = ReturnType<typeof setup>;

/** The raw Redis client the claim uses when the store exposes one. */
function withRedisClient(ctx: Ctx, claimResult: unknown) {
  const client = { set: jest.fn().mockResolvedValue(claimResult) };
  ctx.cache.stores = [{ opts: { store: { client } } }];
  return client;
}

describe('PendingOrderExpiryService', () => {
  describe('expirePendingOrders', () => {
    it("uses each tenant's own window to decide what is stale", async () => {
      const ctx = setup();

      await ctx.service.expirePendingOrders(NOW);

      expect(ctx.orderRepository.findExpiredPendingOrders).toHaveBeenCalledWith(
        ownerId,
        // 60 minutes before the run instant.
        new Date(NOW.getTime() - 60 * 60_000),
        PENDING_ORDER_EXPIRY_BATCH,
      );
    });

    it('cancels one stale order and writes one inbox message', async () => {
      const ctx = setup();

      const result = await ctx.service.expirePendingOrders(NOW);

      expect(ctx.orderService.expirePendingOrder).toHaveBeenCalledWith(
        ownerId,
        orderId,
        'order.expired_cancel_reason',
      );
      expect(ctx.messages.createMessage).toHaveBeenCalledWith(ownerId, {
        title: 'order.expired_title',
        body: 'order.expired_body',
        kind: 'info',
      });
      expect(result).toEqual({ expired: 1, skipped: 0 });
    });

    it('claims the order before cancelling it', async () => {
      const ctx = setup();
      const client = withRedisClient(ctx, 'OK');

      await ctx.service.expirePendingOrders(NOW);

      // The atomic claim is the write: one round trip, the TTL on the key.
      expect(client.set).toHaveBeenCalledWith(
        CLAIM_KEY,
        '1',
        'PX',
        String(PENDING_ORDER_EXPIRY_CLAIM_TTL_MS),
        'NX',
      );
      expect(ctx.cache.set).not.toHaveBeenCalled();
      const claimOrder = client.set.mock.invocationCallOrder[0];
      const expireOrder =
        ctx.orderService.expirePendingOrder.mock.invocationCallOrder[0];
      expect(claimOrder).toBeLessThan(expireOrder);
    });

    it('claims through the cache when the store exposes no raw client', async () => {
      const ctx = setup();

      await ctx.service.expirePendingOrders(NOW);

      // The in-memory store cannot do NX: the plain write mirrors the claim
      // and the in-flight Set is the only in-process guard.
      expect(ctx.cache.set).toHaveBeenCalledWith(
        CLAIM_KEY,
        '1',
        PENDING_ORDER_EXPIRY_CLAIM_TTL_MS,
      );
    });

    it('skips an order whose claim is already visible in the cache', async () => {
      const ctx = setup();
      ctx.cache.get.mockResolvedValue('1');

      const result = await ctx.service.expirePendingOrders(NOW);

      expect(result).toEqual({ expired: 0, skipped: 1 });
      expect(ctx.orderService.expirePendingOrder).not.toHaveBeenCalled();
    });

    it('lets only one instance process an order whose claim is held', async () => {
      const ctx = setup();
      withRedisClient(ctx, null);

      const result = await ctx.service.expirePendingOrders(NOW);

      // Another process won the NX: no second cancellation, no second notice.
      expect(result).toEqual({ expired: 0, skipped: 1 });
      expect(ctx.orderService.expirePendingOrder).not.toHaveBeenCalled();
      expect(ctx.messages.createMessage).not.toHaveBeenCalled();
    });

    it('does nothing for a tenant whose window is zero', async () => {
      const ctx = setup();
      ctx.orderRepository.findPendingOrderOwners.mockResolvedValue([
        { id: ownerId, pendingOrderTtlMinutes: 0 },
      ]);

      const result = await ctx.service.expirePendingOrders(NOW);

      // Zero is the off switch: no stale read, no cancellation.
      expect(
        ctx.orderRepository.findExpiredPendingOrders,
      ).not.toHaveBeenCalled();
      expect(ctx.orderService.expirePendingOrder).not.toHaveBeenCalled();
      expect(result).toEqual({ expired: 0, skipped: 0 });
    });

    it('sweeps the enabled tenant while a disabled one in the same run is left alone', async () => {
      const ctx = setup();
      const disabledOwnerId = randomUUID();
      ctx.orderRepository.findPendingOrderOwners.mockResolvedValue([
        { id: disabledOwnerId, pendingOrderTtlMinutes: 0 },
        { id: ownerId, pendingOrderTtlMinutes: 60 },
      ]);

      const result = await ctx.service.expirePendingOrders(NOW);

      // One disabled tenant must not suppress the sweep of another, nor be
      // swept itself.
      expect(
        ctx.orderRepository.findExpiredPendingOrders,
      ).toHaveBeenCalledTimes(1);
      expect(ctx.orderRepository.findExpiredPendingOrders).toHaveBeenCalledWith(
        ownerId,
        new Date(NOW.getTime() - 60 * 60_000),
        PENDING_ORDER_EXPIRY_BATCH,
      );
      expect(ctx.orderService.expirePendingOrder).toHaveBeenCalledTimes(1);
      expect(result).toEqual({ expired: 1, skipped: 0 });
    });

    it('keeps sweeping when the cache cannot answer (the claim is advisory)', async () => {
      const ctx = setup();
      ctx.cache.get.mockRejectedValue(new Error('redis down'));

      const result = await ctx.service.expirePendingOrders(NOW);

      // The DB compare-and-set is the real guard: a cache outage must not
      // starve the sweep.
      expect(ctx.orderService.expirePendingOrder).toHaveBeenCalledTimes(1);
      expect(result).toEqual({ expired: 1, skipped: 0 });
    });

    it('keeps sweeping when the atomic claim write fails', async () => {
      const ctx = setup();
      const client = withRedisClient(ctx, 'OK');
      client.set.mockRejectedValue(new Error('redis down'));

      const result = await ctx.service.expirePendingOrders(NOW);

      expect(ctx.orderService.expirePendingOrder).toHaveBeenCalledTimes(1);
      expect(result).toEqual({ expired: 1, skipped: 0 });
    });

    it('is idempotent: a second sweep expires and announces nothing', async () => {
      const ctx = setup();
      // The stale read still returns the order, but the status compare-and-set
      // has already lost to the first sweep.
      ctx.orderService.expirePendingOrder
        .mockResolvedValueOnce(cancelledOrder())
        .mockResolvedValueOnce(null);

      const first = await ctx.service.expirePendingOrders(NOW);
      const second = await ctx.service.expirePendingOrders(NOW);

      expect(first).toEqual({ expired: 1, skipped: 0 });
      expect(second).toEqual({ expired: 0, skipped: 1 });
      expect(ctx.messages.createMessage).toHaveBeenCalledTimes(1);
    });

    it('keeps sweeping after one order fails, and announces only the success', async () => {
      const ctx = setup();
      ctx.orderRepository.findExpiredPendingOrders.mockResolvedValue([
        { id: orderId, userId: ownerId },
        { id: otherOrderId, userId: ownerId },
      ]);
      ctx.orderService.expirePendingOrder
        .mockRejectedValueOnce(new Error('restock failed'))
        .mockResolvedValueOnce(cancelledOrder({ id: otherOrderId }));

      const result = await ctx.service.expirePendingOrders(NOW);

      expect(result).toEqual({ expired: 1, skipped: 1 });
      // The failed one stays pending (retried after the claim expires) and
      // must not produce a "cancelled" notice.
      expect(ctx.messages.createMessage).toHaveBeenCalledTimes(1);
    });

    it('writes no message when the order was already moved by the owner', async () => {
      const ctx = setup();
      ctx.orderService.expirePendingOrder.mockResolvedValue(null);

      const result = await ctx.service.expirePendingOrders(NOW);

      expect(result).toEqual({ expired: 0, skipped: 1 });
      expect(ctx.messages.createMessage).not.toHaveBeenCalled();
    });

    it('reads nothing when no tenant has a pending order', async () => {
      const ctx = setup();
      ctx.orderRepository.findPendingOrderOwners.mockResolvedValue([]);

      const result = await ctx.service.expirePendingOrders(NOW);

      expect(result).toEqual({ expired: 0, skipped: 0 });
      expect(
        ctx.orderRepository.findExpiredPendingOrders,
      ).not.toHaveBeenCalled();
      expect(ctx.messages.createMessage).not.toHaveBeenCalled();
    });
  });

  describe('pendingExpiryCutoff', () => {
    it('treats zero as the off switch', () => {
      expect(pendingExpiryCutoff(NOW, 0)).toBeNull();
    });

    it('refuses a negative or non-finite window instead of sweeping everything', () => {
      expect(pendingExpiryCutoff(NOW, -5)).toBeNull();
      expect(pendingExpiryCutoff(NOW, Number.NaN)).toBeNull();
      expect(pendingExpiryCutoff(NOW, Number.POSITIVE_INFINITY)).toBeNull();
    });

    it('is now minus the window in minutes', () => {
      expect(pendingExpiryCutoff(NOW, 30)?.toISOString()).toBe(
        '2026-12-13T11:30:00.000Z',
      );
    });
  });

  describe('scheduling', () => {
    function withNodeEnv<T>(value: string | undefined, run: () => T): T {
      const previous = process.env.NODE_ENV;
      if (value === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = value;
      try {
        return run();
      } finally {
        if (previous === undefined) delete process.env.NODE_ENV;
        else process.env.NODE_ENV = previous;
      }
    }

    it('never starts a timer outside production', () => {
      const ctx = setup();
      jest.useFakeTimers();
      try {
        withNodeEnv('test', () => ctx.service.onModuleInit());
        expect(jest.getTimerCount()).toBe(0);
      } finally {
        jest.useRealTimers();
      }
    });

    it('starts one sweep timer in production and clears it on destroy', () => {
      const ctx = setup();
      jest.useFakeTimers();
      try {
        withNodeEnv('production', () => ctx.service.onModuleInit());
        expect(jest.getTimerCount()).toBe(1);
        expect(PENDING_ORDER_EXPIRY_INTERVAL_MS).toBe(5 * 60 * 1000);

        ctx.service.onModuleDestroy();
        expect(jest.getTimerCount()).toBe(0);

        // Destroy is idempotent: a second call must not throw on a null timer.
        ctx.service.onModuleDestroy();
      } finally {
        jest.useRealTimers();
      }
    });
  });
});
