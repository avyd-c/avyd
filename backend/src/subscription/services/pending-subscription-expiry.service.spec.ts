import { randomUUID } from 'crypto';
import {
  PENDING_SUBSCRIPTION_EXPIRY_BATCH,
  PENDING_SUBSCRIPTION_EXPIRY_INTERVAL_MS,
  PendingSubscriptionExpiryService,
} from './pending-subscription-expiry.service';
import { pendingSubscriptionCutoff } from '../subscription.constants';

const subscriptionId = randomUUID();
const otherSubscriptionId = randomUUID();

/** A fixed instant: the cutoff is what the run derives from it. */
const NOW = new Date('2026-12-13T12:00:00.000Z');
const CUTOFF = pendingSubscriptionCutoff(NOW);

/** One stale pending purchase, as the sweep's read returns it. */
function staleRow(overrides: Record<string, unknown> = {}) {
  return {
    id: subscriptionId,
    discountCode: 'WELCOME10',
    ...overrides,
  };
}

function setup() {
  const tx = {
    userSubscription: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    discountCode: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
  };
  const prisma = {
    userSubscription: { findMany: jest.fn().mockResolvedValue([]) },
    $transaction: jest.fn(),
  };
  // The callback runs against the transaction client, as Prisma would.
  const runTransaction = (fn: (client: unknown) => unknown) => fn(tx);
  prisma.$transaction.mockImplementation(runTransaction);
  const service = new PendingSubscriptionExpiryService(prisma as never);
  return { service, prisma, tx };
}

describe('PendingSubscriptionExpiryService', () => {
  describe('expirePendingSubscriptions', () => {
    it('reads only pending purchases older than the shared window, oldest first and bounded', async () => {
      const ctx = setup();

      await ctx.service.expirePendingSubscriptions(NOW);

      // A fresh purchase is never even a candidate: the age filter is part of
      // the read, not a check after it.
      expect(ctx.prisma.userSubscription.findMany).toHaveBeenCalledWith({
        where: { status: 'pending', createdAt: { lt: CUTOFF } },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: PENDING_SUBSCRIPTION_EXPIRY_BATCH,
        select: { id: true, discountCode: true },
      });
    });

    it('leaves a fresh pending purchase untouched', async () => {
      const ctx = setup();
      ctx.prisma.userSubscription.findMany.mockResolvedValue([]);

      const result = await ctx.service.expirePendingSubscriptions(NOW);

      expect(result).toEqual({ expired: 0, skipped: 0 });
      // Nothing older than the window means no claim, no status write and no
      // release: the buyer may still complete the payment.
      expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
      expect(ctx.tx.userSubscription.updateMany).not.toHaveBeenCalled();
      expect(ctx.tx.discountCode.updateMany).not.toHaveBeenCalled();
    });

    it('closes a stale row and gives its reserved use back once', async () => {
      const ctx = setup();
      ctx.prisma.userSubscription.findMany.mockResolvedValue([staleRow()]);

      const result = await ctx.service.expirePendingSubscriptions(NOW);

      // The claim is a compare-and-set on the same age and status the read
      // selected: a row a verify moved in between no longer matches.
      expect(ctx.tx.userSubscription.updateMany).toHaveBeenCalledWith({
        where: {
          id: subscriptionId,
          status: 'pending',
          createdAt: { lt: CUTOFF },
        },
        data: { status: 'failed' },
      });
      // The guarded decrement is the one every release uses: never below zero.
      expect(ctx.tx.discountCode.updateMany).toHaveBeenCalledWith({
        where: { code: 'WELCOME10', usedCount: { gt: 0 } },
        data: { usedCount: { decrement: 1 } },
      });
      expect(result).toEqual({ expired: 1, skipped: 0 });
    });

    it('releases nothing for a row that reserved no discount', async () => {
      const ctx = setup();
      ctx.prisma.userSubscription.findMany.mockResolvedValue([
        staleRow({ discountCode: null }),
      ]);

      const result = await ctx.service.expirePendingSubscriptions(NOW);

      expect(ctx.tx.discountCode.updateMany).not.toHaveBeenCalled();
      expect(result).toEqual({ expired: 1, skipped: 0 });
    });

    it('is idempotent: a second sweep over the same row expires and releases nothing', async () => {
      const ctx = setup();
      // A concurrent run read the row before the first sweep committed, so
      // the second run still sees it as a candidate.
      ctx.prisma.userSubscription.findMany.mockResolvedValue([staleRow()]);
      ctx.tx.userSubscription.updateMany
        .mockResolvedValueOnce({ count: 1 })
        .mockResolvedValueOnce({ count: 0 });

      const first = await ctx.service.expirePendingSubscriptions(NOW);
      const second = await ctx.service.expirePendingSubscriptions(NOW);

      expect(first).toEqual({ expired: 1, skipped: 0 });
      expect(second).toEqual({ expired: 0, skipped: 1 });
      // Exactly one release for one reservation.
      expect(ctx.tx.discountCode.updateMany).toHaveBeenCalledTimes(1);
    });

    it('lets a concurrent verify win: a lost claim never releases the use', async () => {
      const ctx = setup();
      ctx.prisma.userSubscription.findMany.mockResolvedValue([staleRow()]);
      // The activation transaction claimed pending -> completed first.
      ctx.tx.userSubscription.updateMany.mockResolvedValue({ count: 0 });

      const result = await ctx.service.expirePendingSubscriptions(NOW);

      expect(result).toEqual({ expired: 0, skipped: 1 });
      // The use belongs to the payment that just completed: giving it back
      // would let the cap be spent twice.
      expect(ctx.tx.discountCode.updateMany).not.toHaveBeenCalled();
    });

    it('does not count a row as expired when its release fails', async () => {
      const ctx = setup();
      ctx.prisma.userSubscription.findMany.mockResolvedValue([staleRow()]);
      ctx.tx.discountCode.updateMany.mockRejectedValue(new Error('db down'));

      const result = await ctx.service.expirePendingSubscriptions(NOW);

      // The release shares the claim transaction, so its failure discards the
      // status write too: the row stays pending and is retried next tick.
      expect(result).toEqual({ expired: 0, skipped: 1 });
      expect(ctx.tx.userSubscription.updateMany).toHaveBeenCalledTimes(1);
    });

    it('keeps sweeping after one row fails', async () => {
      const ctx = setup();
      ctx.prisma.userSubscription.findMany.mockResolvedValue([
        staleRow(),
        staleRow({ id: otherSubscriptionId, discountCode: null }),
      ]);
      ctx.tx.userSubscription.updateMany
        .mockRejectedValueOnce(new Error('lock timeout'))
        .mockResolvedValueOnce({ count: 1 });

      const result = await ctx.service.expirePendingSubscriptions(NOW);

      expect(result).toEqual({ expired: 1, skipped: 1 });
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
        expect(PENDING_SUBSCRIPTION_EXPIRY_INTERVAL_MS).toBe(5 * 60 * 1000);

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
