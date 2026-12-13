import { randomUUID } from 'crypto';
import {
  EXPIRY_ALERT_CLAIM_TTL_MS,
  EXPIRY_ALERT_HORIZON_DAYS,
  EXPIRY_ALERT_INTERVAL_MS,
  ExpiryAlertService,
  expiryAlertClaimKey,
  expiryAlertDateKey,
} from './expiry-alert.service';

const ownerId = randomUUID();
const otherOwnerId = randomUUID();

/** A fixed instant: the UTC day is the dedupe dimension. */
const NOW = new Date('2026-12-12T15:00:00.000Z');
const DATE_KEY = expiryAlertDateKey(NOW);
const CLAIM_KEY = expiryAlertClaimKey(ownerId, DATE_KEY);

/** The slice of a Keyv store the Redis claim reaches through. */
interface ClaimStore {
  opts?: { store?: { client?: { set: jest.Mock } } };
}

function batchRow(overrides: Record<string, unknown> = {}) {
  return {
    userId: ownerId,
    itemId: randomUUID(),
    remainingQty: 100,
    expiryDate: new Date('2026-12-14T00:00:00.000Z'),
    item: { name: 'Flour', baseUnit: 'g' },
    ...overrides,
  };
}

function setup() {
  const prisma = {
    stockBatch: { findMany: jest.fn().mockResolvedValue([]) },
  };
  const pushService = {
    notifyExpiringBatches: jest.fn().mockResolvedValue(undefined),
  };
  const cache = {
    get: jest.fn().mockResolvedValue(undefined),
    set: jest.fn().mockResolvedValue(undefined),
    // What a Keyv/Redis store exposes; empty for the in-memory default.
    stores: [] as ClaimStore[],
  };
  const service = new ExpiryAlertService(
    prisma as never,
    pushService as never,
    cache as never,
  );
  return { service, prisma, pushService, cache };
}

describe('ExpiryAlertService', () => {
  describe('runExpiryAlerts', () => {
    it('selects only real remaining stock expiring inside the horizon', async () => {
      const ctx = setup();

      await ctx.service.runExpiryAlerts(NOW);

      expect(ctx.prisma.stockBatch.findMany).toHaveBeenCalledWith({
        where: {
          remainingQty: { gt: 0 },
          expiryDate: {
            not: null,
            // NOW + the exported horizon: three days ahead of the run.
            lte: new Date(
              NOW.getTime() + EXPIRY_ALERT_HORIZON_DAYS * 86_400_000,
            ),
          },
          // A soft-deleted item's batches must not alert.
          item: { isDeleted: false },
        },
        select: {
          userId: true,
          itemId: true,
          remainingQty: true,
          expiryDate: true,
          item: { select: { name: true, baseUnit: true } },
        },
        orderBy: [{ expiryDate: 'asc' }, { id: 'asc' }],
      });
    });

    it('sends one alert per owner grouping every expiring batch', async () => {
      const ctx = setup();
      const first = batchRow();
      const second = batchRow({
        itemId: randomUUID(),
        remainingQty: 40,
        expiryDate: new Date('2026-12-15T00:00:00.000Z'),
        item: { name: 'Milk', baseUnit: 'ml' },
      });
      ctx.prisma.stockBatch.findMany.mockResolvedValue([first, second]);

      const result = await ctx.service.runExpiryAlerts(NOW);

      // Two batches, one owner, one notification.
      expect(ctx.pushService.notifyExpiringBatches).toHaveBeenCalledTimes(1);
      expect(ctx.pushService.notifyExpiringBatches).toHaveBeenCalledWith(
        ownerId,
        [
          {
            itemId: first.itemId,
            itemName: 'Flour',
            expiryDate: first.expiryDate,
            remainingQty: 100,
            baseUnit: 'g',
          },
          {
            itemId: second.itemId,
            itemName: 'Milk',
            expiryDate: second.expiryDate,
            remainingQty: 40,
            baseUnit: 'ml',
          },
        ],
        EXPIRY_ALERT_HORIZON_DAYS,
      );
      expect(result).toEqual({ notified: 1, skipped: 0 });
    });

    it('claims the day before pushing, with a two-day TTL', async () => {
      const ctx = setup();
      ctx.prisma.stockBatch.findMany.mockResolvedValue([batchRow()]);

      await ctx.service.runExpiryAlerts(NOW);

      expect(ctx.cache.set).toHaveBeenCalledWith(
        CLAIM_KEY,
        '1',
        EXPIRY_ALERT_CLAIM_TTL_MS,
      );
      const claimOrder = ctx.cache.set.mock.invocationCallOrder[0];
      const pushOrder =
        ctx.pushService.notifyExpiringBatches.mock.invocationCallOrder[0];
      expect(claimOrder).toBeLessThan(pushOrder);
    });

    it('uses SET NX on the Redis client when the store exposes one', async () => {
      const ctx = setup();
      ctx.prisma.stockBatch.findMany.mockResolvedValue([batchRow()]);
      const client = { set: jest.fn().mockResolvedValue('OK') };
      ctx.cache.stores = [{ opts: { store: { client } } }];

      const result = await ctx.service.runExpiryAlerts(NOW);

      // The atomic claim is the write: one round trip, the TTL on the key.
      expect(client.set).toHaveBeenCalledWith(
        CLAIM_KEY,
        '1',
        'PX',
        String(EXPIRY_ALERT_CLAIM_TTL_MS),
        'NX',
      );
      expect(ctx.cache.set).not.toHaveBeenCalled();
      expect(result).toEqual({ notified: 1, skipped: 0 });
    });

    it('skips the owner when the day is already claimed', async () => {
      const ctx = setup();
      ctx.prisma.stockBatch.findMany.mockResolvedValue([batchRow()]);
      ctx.cache.get.mockResolvedValue('1');

      const result = await ctx.service.runExpiryAlerts(NOW);

      // A repeated sweep the same day is silent: no second push, no new claim.
      expect(result).toEqual({ notified: 0, skipped: 1 });
      expect(ctx.pushService.notifyExpiringBatches).not.toHaveBeenCalled();
      expect(ctx.cache.set).not.toHaveBeenCalled();
    });

    it('skips the owner when another process won the atomic claim', async () => {
      const ctx = setup();
      ctx.prisma.stockBatch.findMany.mockResolvedValue([batchRow()]);
      const client = { set: jest.fn().mockResolvedValue(null) };
      ctx.cache.stores = [{ opts: { store: { client } } }];

      const result = await ctx.service.runExpiryAlerts(NOW);

      expect(result).toEqual({ notified: 0, skipped: 1 });
      expect(ctx.pushService.notifyExpiringBatches).not.toHaveBeenCalled();
    });

    it('does nothing when no batch is expiring', async () => {
      const ctx = setup();

      const result = await ctx.service.runExpiryAlerts(NOW);

      expect(result).toEqual({ notified: 0, skipped: 0 });
      expect(ctx.cache.get).not.toHaveBeenCalled();
      expect(ctx.pushService.notifyExpiringBatches).not.toHaveBeenCalled();
    });

    it('keeps sweeping other owners when one push fails', async () => {
      const ctx = setup();
      ctx.prisma.stockBatch.findMany.mockResolvedValue([
        batchRow(),
        batchRow({ userId: otherOwnerId }),
      ]);
      ctx.pushService.notifyExpiringBatches
        .mockRejectedValueOnce(new Error('push down'))
        .mockResolvedValueOnce(undefined);

      const result = await ctx.service.runExpiryAlerts(NOW);

      // Best effort: the failure is counted and the next owner still alerts.
      expect(result).toEqual({ notified: 1, skipped: 1 });
      expect(ctx.pushService.notifyExpiringBatches).toHaveBeenCalledTimes(2);
      const calls = ctx.pushService.notifyExpiringBatches.mock.calls;
      const second = calls[1] as [string, unknown, number];
      expect(second[0]).toBe(otherOwnerId);
      expect(second[2]).toBe(EXPIRY_ALERT_HORIZON_DAYS);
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

    it('starts one six-hourly timer in production and clears it on destroy', () => {
      const ctx = setup();
      jest.useFakeTimers();
      try {
        withNodeEnv('production', () => ctx.service.onModuleInit());
        expect(jest.getTimerCount()).toBe(1);
        expect(EXPIRY_ALERT_INTERVAL_MS).toBe(6 * 60 * 60 * 1000);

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
