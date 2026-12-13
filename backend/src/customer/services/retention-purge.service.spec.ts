import { randomUUID } from 'crypto';
import {
  RETENTION_PURGE_BATCH,
  RETENTION_PURGE_CLAIM_TTL_MS,
  RETENTION_PURGE_INTERVAL_MS,
  RetentionPurgeService,
  retentionCutoff,
} from './retention-purge.service';

const ownerId = randomUUID();
const otherOwnerId = randomUUID();

/** A fixed instant: the cutoff is what the run derives from it. */
const NOW = new Date('2026-12-13T12:00:00.000Z');
const DAY_MS = 24 * 60 * 60 * 1000;
const CLAIM_KEY = `customer:retention-purge:${ownerId}:assistant_conversations`;

function setup() {
  const customerDataRepository = {
    findActiveRetentionPolicies: jest.fn().mockResolvedValue([
      {
        userId: ownerId,
        category: 'assistant_conversations',
        retentionDays: 30,
      },
    ]),
    findStaleConversationIds: jest.fn().mockResolvedValue([]),
    deleteConversations: jest.fn().mockResolvedValue(0),
    findStaleOrderIds: jest.fn().mockResolvedValue([]),
    anonymizeOrdersByIds: jest.fn().mockResolvedValue(0),
  };
  const auditService = {
    record: jest.fn().mockResolvedValue({ id: randomUUID() }),
  };
  const tx = {};
  const prisma = {
    $transaction: jest.fn((work: (client: unknown) => unknown) => work(tx)),
  };
  const cache = {
    get: jest.fn().mockResolvedValue(undefined),
    set: jest.fn().mockResolvedValue(undefined),
    // What a Keyv/Redis store exposes; empty for the in-memory default.
    stores: [] as Array<{ opts?: { store?: { client?: { set: jest.Mock } } } }>,
  };
  const service = new RetentionPurgeService(
    customerDataRepository as never,
    auditService as never,
    prisma as never,
    cache as never,
  );
  return { service, customerDataRepository, auditService, prisma, cache, tx };
}

type Ctx = ReturnType<typeof setup>;

/** The raw Redis client the claim uses when the store exposes one. */
function withRedisClient(ctx: Ctx, claimResult: unknown) {
  const client = { set: jest.fn().mockResolvedValue(claimResult) };
  ctx.cache.stores = [{ opts: { store: { client } } }];
  return client;
}

describe('RetentionPurgeService', () => {
  describe('purgeExpiredData', () => {
    it('purges old assistant threads and audits the count', async () => {
      const ctx = setup();
      ctx.customerDataRepository.findStaleConversationIds.mockResolvedValue([
        'a1',
        'a2',
      ]);
      ctx.customerDataRepository.deleteConversations.mockResolvedValue(2);

      const result = await ctx.service.purgeExpiredData(NOW);

      expect(
        ctx.customerDataRepository.findStaleConversationIds,
      ).toHaveBeenCalledWith(
        ownerId,
        new Date(NOW.getTime() - 30 * DAY_MS),
        RETENTION_PURGE_BATCH,
      );
      expect(
        ctx.customerDataRepository.deleteConversations,
      ).toHaveBeenCalledWith(ownerId, ['a1', 'a2'], ctx.tx);
      expect(ctx.auditService.record).toHaveBeenCalledWith(
        {
          actorId: ownerId,
          ownerId,
          action: 'customer.retention_purged',
          targetType: 'user',
          targetId: ownerId,
          source: 'scheduler',
          details: { category: 'assistant_conversations', deleted: 2 },
        },
        ctx.tx,
      );
      expect(result).toEqual({ purged: 2, skipped: 0 });
    });

    it('tombstones finalized order PII and never deletes rows', async () => {
      const ctx = setup();
      ctx.customerDataRepository.findActiveRetentionPolicies.mockResolvedValue([
        { userId: ownerId, category: 'order_pii', retentionDays: 90 },
      ]);
      ctx.customerDataRepository.findStaleOrderIds.mockResolvedValue(['o1']);
      ctx.customerDataRepository.anonymizeOrdersByIds.mockResolvedValue(1);

      const result = await ctx.service.purgeExpiredData(NOW);

      expect(ctx.customerDataRepository.findStaleOrderIds).toHaveBeenCalledWith(
        ownerId,
        new Date(NOW.getTime() - 90 * DAY_MS),
        RETENTION_PURGE_BATCH,
      );
      expect(
        ctx.customerDataRepository.anonymizeOrdersByIds,
      ).toHaveBeenCalledWith(ownerId, ['o1'], ctx.tx);
      // Financial rows: anonymized in place, never removed.
      expect(
        ctx.customerDataRepository.deleteConversations,
      ).not.toHaveBeenCalled();
      expect(ctx.auditService.record).toHaveBeenCalledWith(
        expect.objectContaining({
          details: { category: 'order_pii', anonymized: 1 },
        }),
        ctx.tx,
      );
      expect(result).toEqual({ purged: 1, skipped: 0 });
    });

    it('writes no audit row when a lost claim left nothing to anonymize', async () => {
      const ctx = setup();
      ctx.customerDataRepository.findActiveRetentionPolicies.mockResolvedValue([
        { userId: ownerId, category: 'order_pii', retentionDays: 90 },
      ]);
      // The read returned ids, but another runner already tombstoned them:
      // the guarded update matches zero rows.
      ctx.customerDataRepository.findStaleOrderIds.mockResolvedValue(['o1']);
      ctx.customerDataRepository.anonymizeOrdersByIds.mockResolvedValue(0);

      const result = await ctx.service.purgeExpiredData(NOW);

      expect(ctx.auditService.record).not.toHaveBeenCalled();
      expect(result).toEqual({ purged: 0, skipped: 1 });
    });

    it('writes no audit row when nothing changed', async () => {
      const ctx = setup();
      ctx.customerDataRepository.findStaleConversationIds.mockResolvedValue([
        'a1',
      ]);
      ctx.customerDataRepository.deleteConversations.mockResolvedValue(0);

      const result = await ctx.service.purgeExpiredData(NOW);

      expect(ctx.auditService.record).not.toHaveBeenCalled();
      expect(result).toEqual({ purged: 0, skipped: 1 });
    });

    it('skips a tenant/category whose claim is already held', async () => {
      const ctx = setup();
      ctx.cache.get.mockResolvedValue('1');

      const result = await ctx.service.purgeExpiredData(NOW);

      expect(
        ctx.customerDataRepository.findStaleConversationIds,
      ).not.toHaveBeenCalled();
      expect(ctx.auditService.record).not.toHaveBeenCalled();
      expect(result).toEqual({ purged: 0, skipped: 1 });
    });

    it('lets only one instance win the NX claim', async () => {
      const ctx = setup();
      withRedisClient(ctx, null);

      const result = await ctx.service.purgeExpiredData(NOW);

      expect(
        ctx.customerDataRepository.findStaleConversationIds,
      ).not.toHaveBeenCalled();
      expect(result).toEqual({ purged: 0, skipped: 1 });
    });

    it('claims with SET NX and the 30-minute TTL', async () => {
      const ctx = setup();
      const client = withRedisClient(ctx, 'OK');

      await ctx.service.purgeExpiredData(NOW);

      expect(client.set).toHaveBeenCalledWith(
        CLAIM_KEY,
        '1',
        'PX',
        String(RETENTION_PURGE_CLAIM_TTL_MS),
        'NX',
      );
    });

    it('keeps sweeping when Redis is down (fail open)', async () => {
      const ctx = setup();
      ctx.cache.get.mockRejectedValue(new Error('redis down'));
      ctx.customerDataRepository.findStaleConversationIds.mockResolvedValue([
        'a1',
      ]);
      ctx.customerDataRepository.deleteConversations.mockResolvedValue(1);

      const result = await ctx.service.purgeExpiredData(NOW);

      expect(result).toEqual({ purged: 1, skipped: 0 });
      expect(ctx.auditService.record).toHaveBeenCalledTimes(1);
    });

    it('a second run finds nothing and audits nothing again', async () => {
      const ctx = setup();
      ctx.customerDataRepository.findStaleConversationIds
        .mockResolvedValueOnce(['a1'])
        .mockResolvedValueOnce([]);
      ctx.customerDataRepository.deleteConversations.mockResolvedValue(1);

      const first = await ctx.service.purgeExpiredData(NOW);
      const second = await ctx.service.purgeExpiredData(NOW);

      expect(first).toEqual({ purged: 1, skipped: 0 });
      expect(second).toEqual({ purged: 0, skipped: 1 });
      expect(ctx.auditService.record).toHaveBeenCalledTimes(1);
    });

    it('one failing tenant does not stop the others', async () => {
      const ctx = setup();
      ctx.customerDataRepository.findActiveRetentionPolicies.mockResolvedValue([
        {
          userId: ownerId,
          category: 'assistant_conversations',
          retentionDays: 30,
        },
        { userId: otherOwnerId, category: 'order_pii', retentionDays: 30 },
      ]);
      ctx.customerDataRepository.findStaleConversationIds.mockResolvedValue([
        'a1',
      ]);
      ctx.customerDataRepository.deleteConversations.mockRejectedValue(
        new Error('delete failed'),
      );
      ctx.customerDataRepository.findStaleOrderIds.mockResolvedValue(['o1']);
      ctx.customerDataRepository.anonymizeOrdersByIds.mockResolvedValue(1);

      const result = await ctx.service.purgeExpiredData(NOW);

      // The failed tenant is skipped and retried next tick; the second one
      // still runs.
      expect(ctx.customerDataRepository.findStaleOrderIds).toHaveBeenCalledWith(
        otherOwnerId,
        expect.any(Date),
        RETENTION_PURGE_BATCH,
      );
      expect(ctx.auditService.record).toHaveBeenCalledTimes(1);
      expect(result).toEqual({ purged: 1, skipped: 1 });
    });

    it('does not sweep a zero window', async () => {
      const ctx = setup();
      ctx.customerDataRepository.findActiveRetentionPolicies.mockResolvedValue([
        { userId: ownerId, category: 'order_pii', retentionDays: 0 },
      ]);

      const result = await ctx.service.purgeExpiredData(NOW);

      expect(
        ctx.customerDataRepository.findStaleOrderIds,
      ).not.toHaveBeenCalled();
      expect(result).toEqual({ purged: 0, skipped: 0 });
    });

    it('runs one batch per tenant/category, bounded to 200 rows', async () => {
      const ctx = setup();

      await ctx.service.purgeExpiredData(NOW);

      expect(
        ctx.customerDataRepository.findStaleConversationIds,
      ).toHaveBeenCalledWith(ownerId, expect.any(Date), 200);
    });
  });

  describe('retentionCutoff', () => {
    it('treats zero as the off switch', () => {
      expect(retentionCutoff(NOW, 0)).toBeNull();
    });

    it('refuses a negative or non-finite window', () => {
      expect(retentionCutoff(NOW, -5)).toBeNull();
      expect(retentionCutoff(NOW, Number.NaN)).toBeNull();
      expect(retentionCutoff(NOW, Number.POSITIVE_INFINITY)).toBeNull();
    });

    it('is now minus the window in days', () => {
      expect(retentionCutoff(NOW, 30)?.toISOString()).toBe(
        '2026-11-13T12:00:00.000Z',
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

    it('starts one timer in production and clears it on destroy', () => {
      const ctx = setup();
      jest.useFakeTimers();
      try {
        withNodeEnv('production', () => ctx.service.onModuleInit());
        expect(jest.getTimerCount()).toBe(1);
        expect(RETENTION_PURGE_INTERVAL_MS).toBe(6 * 60 * 60 * 1000);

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
