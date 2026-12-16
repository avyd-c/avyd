import { randomUUID } from 'crypto';
import { PointsRepository } from './points.repository';

const ownerId = randomUUID();
const customerId = randomUUID();
const orderId = randomUUID();

function setup() {
  const pointsLedger = {
    createMany: jest.fn(),
    aggregate: jest.fn(),
    findMany: jest.fn().mockResolvedValue([]),
    count: jest.fn().mockResolvedValue(0),
  };
  const $queryRaw = jest.fn().mockResolvedValue([]);
  const prisma = { pointsLedger, $queryRaw };
  const repository = new PointsRepository(prisma as never);
  return { repository, prisma, pointsLedger, $queryRaw };
}

/** One ledger row as PostgreSQL stores it. */
function ledgerRow(overrides: Record<string, unknown> = {}) {
  return {
    id: randomUUID(),
    userId: ownerId,
    customerId,
    orderId,
    delta: 100,
    reason: 'earn',
    reference: `earn:${orderId}`,
    expiresAt: null,
    createdAt: new Date('2026-01-01T10:00:00.000Z'),
    ...overrides,
  };
}

/** The single argument of the first call to a mock. */
function firstArg(mock: jest.Mock): Record<string, unknown> {
  return (mock.mock.calls[0] as unknown as unknown[])[0] as Record<
    string,
    unknown
  >;
}

/**
 * Unit coverage only (#323): a guarded insert's real behaviour - a rolled-back
 * order, two concurrent redemptions - is PostgreSQL. CI is unit-only by design
 * and this host has no local test database (the running stack is off-limits),
 * so these specs pin the statement, its binds and the lock order instead of
 * adding an e2e that could never run.
 */
describe('PointsRepository', () => {
  describe('createEarnOnce', () => {
    it('inserts one earn row with the idempotency reference and returns the count', async () => {
      const ctx = setup();
      ctx.pointsLedger.createMany.mockResolvedValue({ count: 1 });
      const expiresAt = new Date('2026-02-01T10:00:00.000Z');

      const written = await ctx.repository.createEarnOnce({
        userId: ownerId,
        customerId,
        orderId,
        delta: 1000,
        reference: `earn:${orderId}`,
        expiresAt,
      });

      expect(ctx.pointsLedger.createMany).toHaveBeenCalledWith({
        data: [
          {
            userId: ownerId,
            customerId,
            orderId,
            delta: 1000,
            reason: 'earn',
            reference: `earn:${orderId}`,
            expiresAt,
          },
        ],
        // ON CONFLICT DO NOTHING, never a caught P2002: a unique violation
        // caught inside a transaction would leave it aborted.
        skipDuplicates: true,
      });
      expect(written).toBe(1);
    });

    it('reports zero when the reference already exists, without throwing', async () => {
      const ctx = setup();
      ctx.pointsLedger.createMany.mockResolvedValue({ count: 0 });

      await expect(
        ctx.repository.createEarnOnce({
          userId: ownerId,
          customerId,
          orderId,
          delta: 1000,
          reference: `earn:${orderId}`,
          expiresAt: null,
        }),
      ).resolves.toBe(0);
    });

    it('joins the caller’s transaction when one is given', async () => {
      const ctx = setup();
      const tx = { pointsLedger: { createMany: jest.fn() } };
      tx.pointsLedger.createMany.mockResolvedValue({ count: 1 });

      await ctx.repository.createEarnOnce(
        {
          userId: ownerId,
          customerId,
          orderId,
          delta: 10,
          reference: `earn:${orderId}`,
          expiresAt: null,
        },
        tx as never,
      );

      expect(tx.pointsLedger.createMany).toHaveBeenCalledTimes(1);
      expect(ctx.pointsLedger.createMany).not.toHaveBeenCalled();
    });
  });

  describe('lockCustomer (#323)', () => {
    it('locks one live customer of the tenant with the ids as bind values', async () => {
      const ctx = setup();
      ctx.$queryRaw.mockResolvedValue([{ id: customerId }]);

      await expect(
        ctx.repository.lockCustomer(ownerId, customerId, ctx.prisma as never),
      ).resolves.toBe(true);

      const call = ctx.$queryRaw.mock.calls[0] as unknown[];
      const sql = (call[0] as string[]).join('?');
      // The lock is what serializes two redemptions of one customer.
      expect(sql).toContain('FOR UPDATE');
      expect(sql).toContain('"deletedAt" IS NULL');
      expect(call.slice(1)).toEqual([customerId, ownerId]);
    });

    it('locks nothing for a malformed id', async () => {
      const ctx = setup();

      await expect(
        ctx.repository.lockCustomer(ownerId, 'nope', ctx.prisma as never),
      ).resolves.toBe(false);
      await expect(
        ctx.repository.lockCustomer('nope', customerId, ctx.prisma as never),
      ).resolves.toBe(false);
      expect(ctx.$queryRaw).not.toHaveBeenCalled();
    });

    it('reports a missing, foreign or deleted customer as unlocked', async () => {
      const ctx = setup();
      ctx.$queryRaw.mockResolvedValue([]);

      await expect(
        ctx.repository.lockCustomer(ownerId, customerId, ctx.prisma as never),
      ).resolves.toBe(false);
    });
  });

  describe('createRedeemOnce (#323)', () => {
    it('writes one redeem row with a guarded balance subquery', async () => {
      const ctx = setup();
      ctx.$queryRaw.mockResolvedValue([{ id: randomUUID() }]);

      const written = await ctx.repository.createRedeemOnce(
        {
          userId: ownerId,
          customerId,
          orderId,
          points: 500,
          reference: `redeem:${orderId}`,
        },
        ctx.prisma as never,
      );

      expect(written).toBe(1);
      const call = ctx.$queryRaw.mock.calls[0] as unknown[];
      const sql = (call[0] as string[]).join('?');
      // The guard and the insert are one statement: the SUM must still cover
      // the debit, and a replayed reference inserts nothing.
      expect(sql).toContain('SUM("delta")');
      expect(sql).toContain('ON CONFLICT ("reference") DO NOTHING');
      expect(sql).toContain('RETURNING id');
      // The generated row id leads; the inputs follow in statement order, and
      // the guard repeats tenant, customer and points as its own binds.
      const values = call.slice(1);
      expect(values.slice(1)).toEqual([
        ownerId,
        customerId,
        orderId,
        -500,
        `redeem:${orderId}`,
        ownerId,
        customerId,
        500,
      ]);
    });

    it('reports the guard refusal as zero written rows', async () => {
      const ctx = setup();
      ctx.$queryRaw.mockResolvedValue([]);

      await expect(
        ctx.repository.createRedeemOnce(
          {
            userId: ownerId,
            customerId,
            orderId,
            points: 500,
            reference: `redeem:${orderId}`,
          },
          ctx.prisma as never,
        ),
      ).resolves.toBe(0);
    });

    it('refuses to run unguarded for a malformed input', async () => {
      const ctx = setup();
      const valid = {
        userId: ownerId,
        customerId,
        orderId,
        points: 500,
        reference: `redeem:${orderId}`,
      };

      await expect(
        ctx.repository.createRedeemOnce(
          { ...valid, userId: 'nope' },
          ctx.prisma as never,
        ),
      ).resolves.toBe(0);
      await expect(
        ctx.repository.createRedeemOnce(
          { ...valid, points: 0 },
          ctx.prisma as never,
        ),
      ).resolves.toBe(0);
      await expect(
        ctx.repository.createRedeemOnce(
          { ...valid, points: 1.5 },
          ctx.prisma as never,
        ),
      ).resolves.toBe(0);
      expect(ctx.$queryRaw).not.toHaveBeenCalled();
    });
  });

  describe('balance', () => {
    it('sums the deltas inside one tenant and customer', async () => {
      const ctx = setup();
      ctx.pointsLedger.aggregate.mockResolvedValue({ _sum: { delta: 250 } });

      const balance = await ctx.repository.balance(ownerId, customerId);

      expect(balance).toBe(250);
      expect(ctx.pointsLedger.aggregate).toHaveBeenCalledWith({
        where: { userId: ownerId, customerId },
        _sum: { delta: true },
      });
    });

    it('reports zero for a customer with no ledger rows', async () => {
      const ctx = setup();
      ctx.pointsLedger.aggregate.mockResolvedValue({ _sum: { delta: null } });

      await expect(ctx.repository.balance(ownerId, customerId)).resolves.toBe(
        0,
      );
    });

    it('reads on the caller’s transaction when one is given (#323)', async () => {
      const ctx = setup();
      const txLedger = {
        aggregate: jest.fn().mockResolvedValue({ _sum: { delta: 40 } }),
      };
      const tx = { pointsLedger: txLedger } as never;

      await expect(
        ctx.repository.balance(ownerId, customerId, tx),
      ).resolves.toBe(40);

      expect(txLedger.aggregate).toHaveBeenCalledTimes(1);
      expect(ctx.pointsLedger.aggregate).not.toHaveBeenCalled();
    });
  });

  describe('expiringBetween', () => {
    it('sums only earn rows whose expiry falls inside the window', async () => {
      const ctx = setup();
      const from = new Date('2026-01-01T00:00:00.000Z');
      const to = new Date('2026-01-31T00:00:00.000Z');
      ctx.pointsLedger.aggregate.mockResolvedValue({ _sum: { delta: 80 } });

      const expiring = await ctx.repository.expiringBetween(
        ownerId,
        customerId,
        from,
        to,
      );

      expect(expiring).toBe(80);
      expect(ctx.pointsLedger.aggregate).toHaveBeenCalledWith({
        where: {
          userId: ownerId,
          customerId,
          reason: 'earn',
          // Half-open at the start, inclusive at the end: a point expiring
          // exactly now is already gone, one expiring at the boundary counts.
          expiresAt: { gt: from, lte: to },
        },
        _sum: { delta: true },
      });
    });

    it('reports zero when nothing expires in the window', async () => {
      const ctx = setup();
      ctx.pointsLedger.aggregate.mockResolvedValue({ _sum: { delta: null } });

      await expect(
        ctx.repository.expiringBetween(
          ownerId,
          customerId,
          new Date(),
          new Date(),
        ),
      ).resolves.toBe(0);
    });
  });

  describe('list', () => {
    it('pages newest first inside the tenant and customer', async () => {
      const ctx = setup();
      ctx.pointsLedger.findMany.mockResolvedValue([ledgerRow()]);
      ctx.pointsLedger.count.mockResolvedValue(1);

      const page = await ctx.repository.list(ownerId, customerId, {
        skip: 20,
        limit: 10,
      });

      expect(ctx.pointsLedger.findMany).toHaveBeenCalledWith({
        where: { userId: ownerId, customerId },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: 20,
        take: 10,
      });
      expect(ctx.pointsLedger.count).toHaveBeenCalledWith({
        where: { userId: ownerId, customerId },
      });
      expect(page).toMatchObject({ total: 1 });
      expect(page.items).toHaveLength(1);
    });

    it('narrows both the page and the count to one reason', async () => {
      const ctx = setup();

      await ctx.repository.list(ownerId, customerId, {
        reason: 'redeem',
        skip: 0,
        limit: 20,
      });

      const where = { userId: ownerId, customerId, reason: 'redeem' };
      expect(firstArg(ctx.pointsLedger.findMany).where).toEqual(where);
      expect(firstArg(ctx.pointsLedger.count).where).toEqual(where);
    });

    it('leaves the reason out when the filter is absent', async () => {
      const ctx = setup();

      await ctx.repository.list(ownerId, customerId, { skip: 0, limit: 20 });

      const args = firstArg(ctx.pointsLedger.findMany);
      expect(args.where).toEqual({ userId: ownerId, customerId });
      expect((args.where as Record<string, unknown>).reason).toBeUndefined();
    });
  });
});
