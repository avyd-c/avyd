import { BadRequestException, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { PlanLimitExceededException } from '../../subscription/exceptions/plan-limit-exceeded.exception';
import { ListCustomerPointsDto } from '../dto/list-customer-points.dto';
import { LoyaltyService } from './loyalty.service';

const ownerId = randomUUID();
const customerId = randomUUID();
const orderId = randomUUID();

function setup() {
  const pointsRepository = {
    createEarnOnce: jest.fn(),
    lockCustomer: jest.fn().mockResolvedValue(true),
    createRedeemOnce: jest.fn().mockResolvedValue(1),
    balance: jest.fn().mockResolvedValue(0),
    expiringBetween: jest.fn().mockResolvedValue(0),
    list: jest.fn().mockResolvedValue({ items: [], total: 0 }),
  };
  const customerRepository = { findOwnedById: jest.fn() };
  const customerService = { requireOwned: jest.fn() };
  const planLimits = {
    isFeatureAllowed: jest.fn().mockResolvedValue(true),
    assertFeatureAllowed: jest.fn().mockResolvedValue(undefined),
  };
  const auditService = {
    record: jest.fn().mockResolvedValue({ id: randomUUID() }),
  };
  const service = new LoyaltyService(
    pointsRepository as never,
    customerRepository as never,
    customerService as never,
    planLimits as never,
    auditService as never,
  );
  // The caller's transaction: the tenant settings read goes through it.
  const tx = { user: { findUnique: jest.fn() } };
  return {
    service,
    pointsRepository,
    customerRepository,
    customerService,
    planLimits,
    auditService,
    tx,
  };
}

/** One stored customer row as the repository hands it back. */
function customerRow(overrides: Record<string, unknown> = {}) {
  return {
    id: customerId,
    userId: ownerId,
    name: 'علی',
    phone: '09123456789',
    notes: '',
    preferences: null,
    deletedAt: null,
    createdAt: new Date('2026-01-01T10:00:00.000Z'),
    updatedAt: new Date('2026-01-01T10:00:00.000Z'),
    ...overrides,
  };
}

/** The order fields earning reads; OrderRow carries all of them. */
function completedOrder(overrides: Record<string, unknown> = {}) {
  return {
    id: orderId,
    userId: ownerId,
    customerId,
    subtotal: 100000,
    discount: 0,
    ...overrides,
  };
}

function tenantSettings(overrides: Record<string, unknown> = {}) {
  return {
    loyaltyEnabled: true,
    loyaltyEarnRate: 100,
    loyaltyExpiryDays: 0,
    ...overrides,
  };
}

/** An earn call wired to succeed: live customer, enabled club, points. */
function wired(
  overrides: {
    order?: Record<string, unknown>;
    settings?: Record<string, unknown>;
  } = {},
) {
  const ctx = setup();
  ctx.customerRepository.findOwnedById.mockResolvedValue(customerRow());
  ctx.tx.user.findUnique.mockResolvedValue(tenantSettings(overrides.settings));
  ctx.pointsRepository.createEarnOnce.mockResolvedValue(1);
  return { ...ctx, order: completedOrder(overrides.order) };
}

/** One ledger row as the repository returns it. */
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

function pointsQuery(overrides: Record<string, unknown> = {}) {
  return Object.assign(new ListCustomerPointsDto(), overrides);
}

afterEach(() => {
  jest.useRealTimers();
});

describe('LoyaltyService', () => {
  describe('earnForCompletedOrder', () => {
    it('credits floor((subtotal - discount) * rate / 10000) once with the earn reference', async () => {
      const ctx = wired({ order: { discount: 10000 } });

      await ctx.service.earnForCompletedOrder(ctx.tx as never, ctx.order);

      // 90000 * 100 / 10000 = 900 points.
      expect(ctx.pointsRepository.createEarnOnce).toHaveBeenCalledWith(
        {
          userId: ownerId,
          customerId,
          orderId,
          delta: 900,
          reference: `earn:${orderId}`,
          expiresAt: null,
        },
        ctx.tx,
      );
    });

    it('matches the acceptance example: 100000 at 100 bps earns 1000 points', async () => {
      const ctx = wired();

      await ctx.service.earnForCompletedOrder(ctx.tx as never, ctx.order);

      expect(ctx.pointsRepository.createEarnOnce).toHaveBeenCalledWith(
        expect.objectContaining({ delta: 1000, reference: `earn:${orderId}` }),
        ctx.tx,
      );
    });

    it('floors a fractional result instead of rounding it up', async () => {
      const ctx = wired({ order: { subtotal: 199 } });

      await ctx.service.earnForCompletedOrder(ctx.tx as never, ctx.order);

      // 199 * 100 / 10000 = 1.99 -> 1 point.
      expect(ctx.pointsRepository.createEarnOnce).toHaveBeenCalledWith(
        expect.objectContaining({ delta: 1 }),
        ctx.tx,
      );
    });

    it('never lets a discount larger than the subtotal earn negative points', async () => {
      const ctx = wired({
        order: { subtotal: 1000, discount: 5000 },
        settings: { loyaltyEarnRate: 10000 },
      });

      await ctx.service.earnForCompletedOrder(ctx.tx as never, ctx.order);

      // base is clamped to 0, so nothing is written at all.
      expect(ctx.pointsRepository.createEarnOnce).not.toHaveBeenCalled();
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });

    it('stamps the expiry from the tenant’s expiry days', async () => {
      jest.useFakeTimers();
      jest.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
      const ctx = wired({ settings: { loyaltyExpiryDays: 30 } });

      await ctx.service.earnForCompletedOrder(ctx.tx as never, ctx.order);

      expect(ctx.pointsRepository.createEarnOnce).toHaveBeenCalledWith(
        expect.objectContaining({
          expiresAt: new Date('2026-01-31T00:00:00.000Z'),
        }),
        ctx.tx,
      );
    });

    it('writes the audit row only after the ledger insert created a row', async () => {
      const ctx = wired();

      await ctx.service.earnForCompletedOrder(ctx.tx as never, ctx.order);

      expect(ctx.auditService.record).toHaveBeenCalledWith(
        {
          actorId: ownerId,
          ownerId,
          action: 'customer.loyalty_points_earned',
          targetType: 'customer',
          targetId: customerId,
          details: {
            orderId,
            customerId,
            points: 1000,
            earnRate: 100,
            base: 100000,
          },
        },
        ctx.tx,
      );
      const insert =
        ctx.pointsRepository.createEarnOnce.mock.invocationCallOrder[0];
      const audit = ctx.auditService.record.mock.invocationCallOrder[0];
      expect(insert).toBeLessThan(audit);
    });

    it('never double-credits a replayed completion', async () => {
      const ctx = wired();
      // The unique earn reference already exists: ON CONFLICT DO NOTHING.
      ctx.pointsRepository.createEarnOnce.mockResolvedValue(0);

      await expect(
        ctx.service.earnForCompletedOrder(ctx.tx as never, ctx.order),
      ).resolves.toBeUndefined();

      expect(ctx.pointsRepository.createEarnOnce).toHaveBeenCalledWith(
        expect.objectContaining({ reference: `earn:${orderId}` }),
        ctx.tx,
      );
      // Nothing was credited, so nothing may be audited.
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });

    it('skips an order without a customer and reads nothing', async () => {
      const ctx = wired({ order: { customerId: null } });

      await ctx.service.earnForCompletedOrder(ctx.tx as never, ctx.order);

      expect(ctx.customerRepository.findOwnedById).not.toHaveBeenCalled();
      expect(ctx.tx.user.findUnique).not.toHaveBeenCalled();
      expect(ctx.pointsRepository.createEarnOnce).not.toHaveBeenCalled();
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });

    it('skips a foreign or soft-deleted customer without reading settings', async () => {
      const ctx = wired();
      // findOwnedById filters userId and deletedAt: another tenant's or a
      // deleted row is null.
      ctx.customerRepository.findOwnedById.mockResolvedValue(null);

      await ctx.service.earnForCompletedOrder(ctx.tx as never, ctx.order);

      expect(ctx.customerRepository.findOwnedById).toHaveBeenCalledWith(
        ownerId,
        customerId,
        ctx.tx,
      );
      expect(ctx.tx.user.findUnique).not.toHaveBeenCalled();
      expect(ctx.pointsRepository.createEarnOnce).not.toHaveBeenCalled();
    });

    it('skips when the tenant disabled the programme', async () => {
      const ctx = wired({ settings: { loyaltyEnabled: false } });

      await ctx.service.earnForCompletedOrder(ctx.tx as never, ctx.order);

      expect(ctx.planLimits.isFeatureAllowed).not.toHaveBeenCalled();
      expect(ctx.pointsRepository.createEarnOnce).not.toHaveBeenCalled();
    });

    it('skips when the earn rate is zero', async () => {
      const ctx = wired({ settings: { loyaltyEarnRate: 0 } });

      await ctx.service.earnForCompletedOrder(ctx.tx as never, ctx.order);

      expect(ctx.planLimits.isFeatureAllowed).not.toHaveBeenCalled();
      expect(ctx.pointsRepository.createEarnOnce).not.toHaveBeenCalled();
    });

    it('skips silently when the plan does not include loyalty', async () => {
      const ctx = wired();
      ctx.planLimits.isFeatureAllowed.mockResolvedValue(false);

      await expect(
        ctx.service.earnForCompletedOrder(ctx.tx as never, ctx.order),
      ).resolves.toBeUndefined();

      // The open transaction is forwarded, so the gate never opens a second
      // connection while the completion holds one.
      expect(ctx.planLimits.isFeatureAllowed).toHaveBeenCalledWith(
        ownerId,
        'loyalty',
        ctx.tx,
      );
      expect(ctx.pointsRepository.createEarnOnce).not.toHaveBeenCalled();
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });

    it('skips an order worth less than one point', async () => {
      const ctx = wired({ order: { subtotal: 50 } });

      await ctx.service.earnForCompletedOrder(ctx.tx as never, ctx.order);

      // 50 * 100 / 10000 = 0.5 -> 0.
      expect(ctx.pointsRepository.createEarnOnce).not.toHaveBeenCalled();
    });
  });

  describe('quoteRedemption (#323)', () => {
    /** A redeem call wired to succeed: enabled club, value 2, balance 1000. */
    function redeemable(settings: Record<string, unknown> = {}) {
      const ctx = setup();
      ctx.tx.user.findUnique.mockResolvedValue({
        loyaltyEnabled: true,
        loyaltyRedemptionValue: 2,
        ...settings,
      });
      ctx.pointsRepository.balance.mockResolvedValue(1000);
      return ctx;
    }

    function redeemInput(overrides: Record<string, unknown> = {}) {
      return {
        userId: ownerId,
        customerId,
        points: 500,
        maxAmount: 2000,
        ...overrides,
      };
    }

    it('prices the points from the tenant value and locks the customer before reading the balance', async () => {
      const ctx = redeemable();

      const quote = await ctx.service.quoteRedemption(
        ctx.tx as never,
        redeemInput(),
      );

      expect(quote).toEqual({
        userId: ownerId,
        customerId,
        points: 500,
        redemptionValue: 2,
        amount: 1000,
      });
      // The lock is the concurrency guarantee: it precedes the SUM read.
      expect(ctx.pointsRepository.lockCustomer).toHaveBeenCalledWith(
        ownerId,
        customerId,
        ctx.tx,
      );
      expect(ctx.pointsRepository.balance).toHaveBeenCalledWith(
        ownerId,
        customerId,
        ctx.tx,
      );
      const lock =
        ctx.pointsRepository.lockCustomer.mock.invocationCallOrder[0];
      const balance = ctx.pointsRepository.balance.mock.invocationCallOrder[0];
      expect(lock).toBeLessThan(balance);
      // Nothing is written while quoting.
      expect(ctx.pointsRepository.createRedeemOnce).not.toHaveBeenCalled();
    });

    it('rejects a non-positive or fractional request before any read', async () => {
      const ctx = redeemable();

      for (const points of [0, -1, 1.5, Number.NaN]) {
        await expect(
          ctx.service.quoteRedemption(ctx.tx as never, redeemInput({ points })),
        ).rejects.toMatchObject({ message: 'order.redeem_points_invalid' });
      }
      expect(ctx.tx.user.findUnique).not.toHaveBeenCalled();
      expect(ctx.pointsRepository.lockCustomer).not.toHaveBeenCalled();
    });

    it('requires a customer link: an anonymous order cannot redeem', async () => {
      const ctx = redeemable();

      await expect(
        ctx.service.quoteRedemption(
          ctx.tx as never,
          redeemInput({ customerId: null }),
        ),
      ).rejects.toMatchObject({ message: 'order.redeem_customer_required' });
      expect(ctx.pointsRepository.lockCustomer).not.toHaveBeenCalled();
    });

    it('rejects a switched-off programme even when the customer has points', async () => {
      const ctx = redeemable({ loyaltyEnabled: false });

      await expect(
        ctx.service.quoteRedemption(ctx.tx as never, redeemInput()),
      ).rejects.toMatchObject({ message: 'order.loyalty_disabled' });
      expect(ctx.pointsRepository.lockCustomer).not.toHaveBeenCalled();
    });

    it('rejects a plan without the loyalty capability with the same 400', async () => {
      const ctx = redeemable();
      ctx.planLimits.isFeatureAllowed.mockResolvedValue(false);

      await expect(
        ctx.service.quoteRedemption(ctx.tx as never, redeemInput()),
      ).rejects.toMatchObject({ message: 'order.loyalty_disabled' });
      expect(ctx.planLimits.isFeatureAllowed).toHaveBeenCalledWith(
        ownerId,
        'loyalty',
        ctx.tx,
      );
      expect(ctx.pointsRepository.lockCustomer).not.toHaveBeenCalled();
    });

    it('rejects when one point is worth nothing', async () => {
      const ctx = redeemable({ loyaltyRedemptionValue: 0 });

      await expect(
        ctx.service.quoteRedemption(ctx.tx as never, redeemInput()),
      ).rejects.toMatchObject({ message: 'order.redeem_value_zero' });
      expect(ctx.pointsRepository.lockCustomer).not.toHaveBeenCalled();
    });

    it('rejects a value above the order net instead of clamping it', async () => {
      const ctx = redeemable();

      await expect(
        ctx.service.quoteRedemption(
          ctx.tx as never,
          redeemInput({ points: 1001, maxAmount: 2000 }),
        ),
      ).rejects.toMatchObject({ message: 'order.redeem_exceeds_total' });
      expect(ctx.pointsRepository.lockCustomer).not.toHaveBeenCalled();
    });

    it('rejects more points than the balance holds', async () => {
      const ctx = redeemable();

      await expect(
        ctx.service.quoteRedemption(
          ctx.tx as never,
          // Within the net cap (1001 * 2 <= 4000), but above the 1000 balance.
          redeemInput({ points: 1001, maxAmount: 4000 }),
        ),
      ).rejects.toMatchObject({ message: 'order.redeem_insufficient_points' });
      // The debit is never attempted on a rejected quote.
      expect(ctx.pointsRepository.createRedeemOnce).not.toHaveBeenCalled();
    });

    it('accepts exactly the balance and exactly the net cap', async () => {
      const ctx = redeemable();

      const quote = await ctx.service.quoteRedemption(
        ctx.tx as never,
        redeemInput({ points: 1000, maxAmount: 2000 }),
      );

      expect(quote.amount).toBe(2000);
    });

    it('reports a deleted or foreign customer as a 404 after the lock misses', async () => {
      const ctx = redeemable();
      ctx.pointsRepository.lockCustomer.mockResolvedValue(false);

      await expect(
        ctx.service.quoteRedemption(ctx.tx as never, redeemInput()),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(ctx.pointsRepository.balance).not.toHaveBeenCalled();
    });
  });

  describe('recordRedemption (#323)', () => {
    function quote(overrides: Record<string, unknown> = {}) {
      return {
        userId: ownerId,
        customerId,
        points: 500,
        redemptionValue: 2,
        amount: 1000,
        ...overrides,
      };
    }

    it('writes the redeem row for the order and audits it', async () => {
      const ctx = setup();

      await ctx.service.recordRedemption(ctx.tx as never, orderId, quote());

      expect(ctx.pointsRepository.createRedeemOnce).toHaveBeenCalledWith(
        {
          userId: ownerId,
          customerId,
          orderId,
          points: 500,
          reference: `redeem:${orderId}`,
        },
        ctx.tx,
      );
      expect(ctx.auditService.record).toHaveBeenCalledWith(
        {
          actorId: ownerId,
          ownerId,
          action: 'customer.loyalty_points_redeemed',
          targetType: 'customer',
          targetId: customerId,
          details: {
            orderId,
            customerId,
            points: 500,
            redemptionValue: 2,
            amount: 1000,
          },
        },
        ctx.tx,
      );
      const insert =
        ctx.pointsRepository.createRedeemOnce.mock.invocationCallOrder[0];
      const audit = ctx.auditService.record.mock.invocationCallOrder[0];
      expect(insert).toBeLessThan(audit);
    });

    it('refuses the whole redemption when the guarded insert wrote nothing', async () => {
      const ctx = setup();
      // The balance moved under the quote: the guard matched no row.
      ctx.pointsRepository.createRedeemOnce.mockResolvedValue(0);

      await expect(
        ctx.service.recordRedemption(ctx.tx as never, orderId, quote()),
      ).rejects.toBeInstanceOf(BadRequestException);
      // Nothing was debited, so nothing may be audited.
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });
  });

  describe('getCustomerPoints', () => {
    it('returns the balance, the capped expiring sum and one page of entries', async () => {
      const ctx = setup();
      const row = ledgerRow({ orderId: null, expiresAt: null });
      ctx.customerService.requireOwned.mockResolvedValue(customerRow());
      ctx.pointsRepository.balance.mockResolvedValue(250);
      ctx.pointsRepository.expiringBetween.mockResolvedValue(100);
      ctx.pointsRepository.list.mockResolvedValue({ items: [row], total: 1 });

      const result = await ctx.service.getCustomerPoints(
        ownerId,
        customerId,
        pointsQuery(),
      );

      expect(ctx.planLimits.assertFeatureAllowed).toHaveBeenCalledWith(
        ownerId,
        'loyalty',
      );
      expect(ctx.customerService.requireOwned).toHaveBeenCalledWith(
        ownerId,
        customerId,
      );
      expect(result).toEqual({
        customerId,
        balance: 250,
        expiringSoon: 100,
        entries: {
          items: [
            {
              id: row.id,
              delta: 100,
              reason: 'earn',
              orderId: null,
              expiresAt: null,
              createdAt: '2026-01-01T10:00:00.000Z',
            },
          ],
          total: 1,
          page: 1,
          limit: 20,
        },
      });
    });

    it('caps expiringSoon at the balance, since spent points cannot be lost', async () => {
      const ctx = setup();
      ctx.customerService.requireOwned.mockResolvedValue(customerRow());
      ctx.pointsRepository.balance.mockResolvedValue(50);
      ctx.pointsRepository.expiringBetween.mockResolvedValue(80);

      const result = await ctx.service.getCustomerPoints(
        ownerId,
        customerId,
        pointsQuery(),
      );

      expect(result.expiringSoon).toBe(50);
    });

    it('reports zero expiring points when nothing expires soon', async () => {
      const ctx = setup();
      ctx.customerService.requireOwned.mockResolvedValue(customerRow());
      ctx.pointsRepository.balance.mockResolvedValue(120);
      ctx.pointsRepository.expiringBetween.mockResolvedValue(0);

      const result = await ctx.service.getCustomerPoints(
        ownerId,
        customerId,
        pointsQuery(),
      );

      expect(result.expiringSoon).toBe(0);
    });

    it('never reports a negative expiring amount on a spent balance', async () => {
      const ctx = setup();
      ctx.customerService.requireOwned.mockResolvedValue(customerRow());
      ctx.pointsRepository.balance.mockResolvedValue(0);
      ctx.pointsRepository.expiringBetween.mockResolvedValue(30);

      const result = await ctx.service.getCustomerPoints(
        ownerId,
        customerId,
        pointsQuery(),
      );

      expect(result.expiringSoon).toBe(0);
    });

    it('pages with the DTO bounds and forwards the reason filter', async () => {
      const ctx = setup();
      ctx.customerService.requireOwned.mockResolvedValue(customerRow());

      const result = await ctx.service.getCustomerPoints(
        ownerId,
        customerId,
        pointsQuery({ page: 3, limit: 5, reason: 'redeem' }),
      );

      expect(ctx.pointsRepository.list).toHaveBeenCalledWith(
        ownerId,
        customerId,
        {
          reason: 'redeem',
          skip: 10,
          limit: 5,
        },
      );
      expect(result.entries.page).toBe(3);
      expect(result.entries.limit).toBe(5);
    });

    it('defaults to the first page of twenty and omits an absent reason', async () => {
      const ctx = setup();
      ctx.customerService.requireOwned.mockResolvedValue(customerRow());

      const result = await ctx.service.getCustomerPoints(
        ownerId,
        customerId,
        pointsQuery(),
      );

      expect(ctx.pointsRepository.list).toHaveBeenCalledWith(
        ownerId,
        customerId,
        {
          skip: 0,
          limit: 20,
        },
      );
      expect(result.entries.page).toBe(1);
      expect(result.entries.limit).toBe(20);
    });

    it('answers 404 for a foreign, unknown or soft-deleted customer and reads no ledger', async () => {
      const ctx = setup();
      // The ownership rule lives in CustomerService, which reports a foreign
      // or soft-deleted row as a 404; the ledger must never be read after it.
      ctx.customerService.requireOwned.mockRejectedValue(
        new NotFoundException('customer.customer_not_found'),
      );

      const failure = ctx.service.getCustomerPoints(
        ownerId,
        customerId,
        pointsQuery(),
      );

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('customer.customer_not_found');
      expect(ctx.pointsRepository.balance).not.toHaveBeenCalled();
      expect(ctx.pointsRepository.expiringBetween).not.toHaveBeenCalled();
      expect(ctx.pointsRepository.list).not.toHaveBeenCalled();
    });

    it('answers the plan refusal before touching the customer', async () => {
      const ctx = setup();
      const refusal = new PlanLimitExceededException('plus');
      ctx.planLimits.assertFeatureAllowed.mockRejectedValue(refusal);

      await expect(
        ctx.service.getCustomerPoints(ownerId, customerId, pointsQuery()),
      ).rejects.toBe(refusal);

      expect(ctx.customerService.requireOwned).not.toHaveBeenCalled();
      expect(ctx.pointsRepository.list).not.toHaveBeenCalled();
    });
  });
});
