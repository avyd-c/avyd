import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import {
  addMonths,
  SubscriptionService,
  toPlanResponse,
} from './subscription.service';
import {
  SUBSCRIPTION_STATUSES,
  SUBSCRIPTION_TERMINAL_STATUSES,
} from '../subscription.constants';

/**
 * Typed matcher helpers. `expect.any`/`expect.objectContaining` are typed
 * `any`, and assigning that into an expected object trips the strict
 * `no-unsafe-assignment` rule. The matcher itself is unchanged; only the
 * static type is `unknown`, which is what the comparison actually accepts.
 */
const anyValue = (type: unknown): unknown => expect.any(type);
const objectContaining = (expected: object): unknown =>
  expect.objectContaining(expected);

/**
 * Freezes `Date` at `iso` for the duration of `run`, so a purchase window
 * (period start, credit days) is asserted exactly instead of approximately.
 */
async function withNow<T>(iso: string, run: () => Promise<T>): Promise<T> {
  jest.useFakeTimers();
  jest.setSystemTime(new Date(iso));
  try {
    return await run();
  } finally {
    jest.useRealTimers();
  }
}

const userId = randomUUID();
const otherUserId = randomUUID();
const freePlanId = randomUUID();
const plusPlanId = randomUUID();
const proPlanId = randomUUID();
const subscriptionId = randomUUID();
const discountId = randomUUID();

function limitsOf(overrides: Record<string, unknown> = {}) {
  return {
    menus: null,
    categories: null,
    items: null,
    orders: true,
    inventory: true,
    receipts: true,
    ai: true,
    loyalty: true,
    aiRequestsPerMonth: null,
    employees: null,
    cashRegisters: null,
    storageBytes: null,
    ...overrides,
  };
}

function planRow(overrides: Record<string, unknown> = {}) {
  return {
    id: proPlanId,
    key: 'pro',
    name: 'پرو',
    description: 'همهٔ قابلیت‌ها با سقف نامحدود',
    price: 399000,
    sortOrder: 3,
    isActive: true,
    ...limitsOf(),
    ...overrides,
  };
}

/** رایگان: zeros and denied capabilities, the other side of a null ceiling. */
function freePlanRow() {
  return planRow({
    id: freePlanId,
    key: 'free',
    name: 'رایگان',
    description: 'فقط تعریف منو',
    price: 0,
    sortOrder: 1,
    ...limitsOf({
      menus: 1,
      categories: 10,
      items: 100,
      orders: false,
      inventory: false,
      receipts: false,
      ai: false,
      loyalty: false,
      aiRequestsPerMonth: 0,
      employees: 0,
      cashRegisters: 0,
      storageBytes: 104857600,
    }),
  });
}

/** A pending purchase, as the owner started it. */
function pendingSub(overrides: Record<string, unknown> = {}) {
  return {
    id: subscriptionId,
    userId,
    planId: proPlanId,
    durationInMonths: 3,
    pricePaid: 1197000,
    status: 'pending',
    trackId: '111111',
    discountCode: null,
    refId: null,
    startDate: new Date('2026-01-01T00:00:00.000Z'),
    endDate: new Date('2026-04-01T00:00:00.000Z'),
    ...overrides,
  };
}

/** A completed row for the ledger reads. */
function completedSub(overrides: Record<string, unknown> = {}) {
  return {
    id: subscriptionId,
    userId,
    planId: proPlanId,
    durationInMonths: 3,
    pricePaid: 1197000,
    status: 'completed',
    startDate: new Date('2026-01-01T00:00:00.000Z'),
    endDate: new Date('2026-04-01T00:00:00.000Z'),
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  };
}

function discountRow(overrides: Record<string, unknown> = {}) {
  return {
    id: discountId,
    code: 'WELCOME10',
    type: 'percent',
    value: 10,
    maxUses: null,
    usedCount: 0,
    expiresAt: null,
    applicablePlans: [],
    applicableToOrders: false,
    isActive: true,
    ...overrides,
  };
}

function setup() {
  const prisma = {
    subscriptionPlan: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      findMany: jest.fn(),
    },
    userSubscription: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    discountCode: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
      deleteMany: jest.fn(),
    },
    user: { findUnique: jest.fn().mockResolvedValue(null) },
    $transaction: jest.fn(),
  };
  const tx = {
    $queryRaw: jest.fn().mockResolvedValue([]),
    userSubscription: {
      create: jest.fn(),
      findFirst: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      findUnique: jest.fn(),
    },
    user: {
      update: jest.fn(),
      findUnique: jest.fn().mockResolvedValue(null),
    },
    discountCode: { findUnique: jest.fn(), update: jest.fn() },
  };
  const runTransaction = (fn: (client: unknown) => unknown) => fn(tx);
  prisma.$transaction.mockImplementation(runTransaction);

  const planLimits = {
    // Default: an owner with no paid plan, so a purchase is a first buy.
    resolvePlan: jest.fn().mockResolvedValue(freePlanRow()),
    usageFor: jest.fn(),
  };
  const zibal = {
    requestPayment: jest.fn(),
    verifyPayment: jest.fn(),
    startPayUrl: 'https://gateway.zibal.ir/start/',
  };
  const i18n = { t: jest.fn((key: string) => key) };
  const config = { get: () => 'http://localhost:3000' };
  const messaging = { send: jest.fn().mockResolvedValue({ success: true }) };
  const auditService = { record: jest.fn() };
  const service = new SubscriptionService(
    prisma as never,
    planLimits as never,
    zibal as never,
    i18n as never,
    config as never,
    messaging as never,
    auditService as never,
  );
  return {
    service,
    prisma,
    tx,
    planLimits,
    zibal,
    i18n,
    config,
    messaging,
    auditService,
  };
}

describe('toPlanResponse', () => {
  it('maps a stored plan onto the wire shape, rebuilding its limits', () => {
    const response = toPlanResponse(planRow() as never);

    expect(response).toEqual({
      id: proPlanId,
      key: 'pro',
      name: 'پرو',
      description: 'همهٔ قابلیت‌ها با سقف نامحدود',
      price: 399000,
      sortOrder: 3,
      isActive: true,
      limits: limitsOf(),
    });
  });

  it('keeps a zero allowance zero and a missing ceiling null', () => {
    const free = toPlanResponse(freePlanRow() as never);

    // Collapsing either reading mis-sells the plan: null is پرو's promise, 0 is
    // رایگان's refusal.
    expect(free.limits.menus).toBe(1);
    expect(free.limits.aiRequestsPerMonth).toBe(0);
    expect(free.limits.orders).toBe(false);
  });

  it('reads an unreadable ceiling as unlimited, not as a denial', () => {
    const response = toPlanResponse(
      planRow({ menus: undefined, orders: undefined }) as never,
    );

    expect(response.limits.menus).toBeNull();
    expect(response.limits.orders).toBe(false);
  });
});

describe('SubscriptionService', () => {
  describe('listActivePlans', () => {
    it('asks for the active plans sorted by catalogue order', async () => {
      const ctx = setup();
      ctx.prisma.subscriptionPlan.findMany.mockResolvedValue([
        freePlanRow(),
        planRow(),
      ]);

      await ctx.service.listActivePlans();

      expect(ctx.prisma.subscriptionPlan.findMany).toHaveBeenCalledWith({
        where: { isActive: true },
        orderBy: { sortOrder: 'asc' },
      });
    });

    it('returns the active plans in that order, never a retired one', async () => {
      const ctx = setup();
      ctx.prisma.subscriptionPlan.findMany.mockResolvedValue([
        freePlanRow(),
        planRow(),
      ]);

      const plans = await ctx.service.listActivePlans();

      expect(plans.map((p) => p.key)).toEqual(['free', 'pro']);
      expect(plans.map((p) => p.id)).toEqual([freePlanId, proPlanId]);
    });

    it('returns an empty catalogue rather than every plan when none is active', async () => {
      const ctx = setup();
      ctx.prisma.subscriptionPlan.findMany.mockResolvedValue([]);

      await expect(ctx.service.listActivePlans()).resolves.toEqual([]);
    });
  });

  describe('getSnapshot', () => {
    it("returns the owner's plan and usage together", async () => {
      const ctx = setup();
      ctx.planLimits.resolvePlan.mockResolvedValue(planRow());
      ctx.planLimits.usageFor.mockResolvedValue({
        menus: 2,
        categories: 7,
        items: 40,
        employees: 0,
        cashRegisters: 0,
        aiRequestsThisMonth: 3,
      });

      const snapshot = await ctx.service.getSnapshot(userId);

      expect(ctx.planLimits.resolvePlan).toHaveBeenCalledWith(userId);
      expect(ctx.planLimits.usageFor).toHaveBeenCalledWith(userId);
      expect(ctx.prisma.user.findUnique).toHaveBeenCalledWith({
        where: { id: userId },
        select: {
          subscriptionStartDate: true,
          subscriptionEndDate: true,
        },
      });
      expect(snapshot.plan).toEqual(toPlanResponse(planRow() as never));
      expect(snapshot.usage).toEqual({
        menus: 2,
        categories: 7,
        items: 40,
        employees: 0,
        cashRegisters: 0,
        aiRequestsThisMonth: 3,
      });
    });

    it('reports the remaining days and an expiring window', async () => {
      const ctx = setup();
      ctx.planLimits.resolvePlan.mockResolvedValue(planRow());
      ctx.planLimits.usageFor.mockResolvedValue({
        menus: 0,
        categories: 0,
        items: 0,
        employees: 0,
        cashRegisters: 0,
        aiRequestsThisMonth: 0,
      });
      const end = new Date(Date.now() + 3 * 86400000);
      ctx.prisma.user.findUnique.mockResolvedValue({
        subscriptionStartDate: new Date('2026-01-01T00:00:00.000Z'),
        subscriptionEndDate: end,
      });

      const snapshot = await ctx.service.getSnapshot(userId);

      expect(snapshot.subscription).toEqual({
        startDate: '2026-01-01T00:00:00.000Z',
        endDate: end.toISOString(),
        daysRemaining: 3,
        isExpiringSoon: true,
        durationInMonths: null,
        pricePaid: null,
      });
    });

    it('carries the term and the amount paid on the latest completed subscription', async () => {
      const ctx = setup();
      ctx.planLimits.resolvePlan.mockResolvedValue(planRow());
      ctx.planLimits.usageFor.mockResolvedValue({
        menus: 0,
        categories: 0,
        items: 0,
        employees: 0,
        cashRegisters: 0,
        aiRequestsThisMonth: 0,
      });
      ctx.prisma.userSubscription.findFirst.mockResolvedValue({
        planId: proPlanId,
        durationInMonths: 6,
        pricePaid: 2430000,
      });

      const snapshot = await ctx.service.getSnapshot(userId);

      // The newest paid row is the active term. Ownership is the filter
      // itself, so a foreign row can never answer here. `cancelled` is
      // included because the paid window survives a cancellation.
      expect(ctx.prisma.userSubscription.findFirst).toHaveBeenCalledWith({
        where: {
          userId,
          status: { in: ['completed', 'cancelled'] },
        },
        orderBy: { createdAt: 'desc' },
        select: { planId: true, durationInMonths: true, pricePaid: true },
      });
      expect(snapshot.subscription?.durationInMonths).toBe(6);
      expect(snapshot.subscription?.pricePaid).toBe(2430000);
    });

    it('keeps the term visible for a cancelled subscription still inside its window', async () => {
      const ctx = setup();
      ctx.planLimits.resolvePlan.mockResolvedValue(planRow());
      ctx.planLimits.usageFor.mockResolvedValue({
        menus: 0,
        categories: 0,
        items: 0,
        employees: 0,
        cashRegisters: 0,
        aiRequestsThisMonth: 0,
      });
      // A historical `cancelled` row still carries the term the owner paid
      // for; the billing page must see it while its window lasts.
      ctx.prisma.userSubscription.findFirst.mockResolvedValue({
        planId: proPlanId,
        durationInMonths: 12,
        pricePaid: 9408000,
      });

      const snapshot = await ctx.service.getSnapshot(userId);

      expect(snapshot.subscription?.durationInMonths).toBe(12);
      expect(snapshot.subscription?.pricePaid).toBe(9408000);
    });

    it('ignores a completed term that belongs to a different plan', async () => {
      const ctx = setup();
      ctx.planLimits.resolvePlan.mockResolvedValue(planRow());
      ctx.planLimits.usageFor.mockResolvedValue({
        menus: 0,
        categories: 0,
        items: 0,
        employees: 0,
        cashRegisters: 0,
        aiRequestsThisMonth: 0,
      });
      // An admin-assigned پرو owner with only a completed پلاس payment: the
      // old term must not be presented as the current plan's term.
      ctx.prisma.userSubscription.findFirst.mockResolvedValue({
        planId: plusPlanId,
        durationInMonths: 6,
        pricePaid: 2430000,
      });

      const snapshot = await ctx.service.getSnapshot(userId);

      expect(snapshot.subscription).toMatchObject({
        durationInMonths: null,
        pricePaid: null,
      });
    });

    it('answers a null term and amount when no payment ever completed', async () => {
      const ctx = setup();
      ctx.planLimits.resolvePlan.mockResolvedValue(planRow());
      ctx.planLimits.usageFor.mockResolvedValue({
        menus: 0,
        categories: 0,
        items: 0,
        employees: 0,
        cashRegisters: 0,
        aiRequestsThisMonth: 0,
      });
      ctx.prisma.userSubscription.findFirst.mockResolvedValue(null);

      const snapshot = await ctx.service.getSnapshot(userId);

      // A free owner has no completed row; the fields stay nullable rather
      // than inventing a zero price.
      expect(snapshot.subscription).toMatchObject({
        durationInMonths: null,
        pricePaid: null,
      });
    });

    it('reads no subscription row for an owner id that is not a UUID', async () => {
      const ctx = setup();
      ctx.planLimits.resolvePlan.mockResolvedValue(planRow());
      ctx.planLimits.usageFor.mockResolvedValue({
        menus: 0,
        categories: 0,
        items: 0,
        employees: 0,
        cashRegisters: 0,
        aiRequestsThisMonth: 0,
      });

      const snapshot = await ctx.service.getSnapshot('not-a-uuid');

      // A malformed id cannot own a row, and handing it to the query would be
      // a read that can only fail.
      expect(ctx.prisma.userSubscription.findFirst).not.toHaveBeenCalled();
      expect(ctx.prisma.user.findUnique).not.toHaveBeenCalled();
      expect(snapshot.subscription).toMatchObject({
        durationInMonths: null,
        pricePaid: null,
      });
    });

    it('answers a null subscription window for an owner with no plan dates', async () => {
      const ctx = setup();
      ctx.planLimits.resolvePlan.mockResolvedValue(planRow());
      ctx.planLimits.usageFor.mockResolvedValue({
        menus: 0,
        categories: 0,
        items: 0,
        employees: 0,
        cashRegisters: 0,
        aiRequestsThisMonth: 0,
      });
      ctx.prisma.user.findUnique.mockResolvedValue(null);

      const snapshot = await ctx.service.getSnapshot(userId);

      expect(snapshot.subscription).toEqual({
        startDate: null,
        endDate: null,
        daysRemaining: null,
        isExpiringSoon: false,
        durationInMonths: null,
        pricePaid: null,
      });
    });

    it('propagates plan_not_found instead of inventing a default plan', async () => {
      const ctx = setup();
      ctx.planLimits.resolvePlan.mockRejectedValue(
        new NotFoundException('subscription.plan_not_found'),
      );
      ctx.planLimits.usageFor.mockResolvedValue({
        menus: 0,
        categories: 0,
        items: 0,
        employees: 0,
        cashRegisters: 0,
        aiRequestsThisMonth: 0,
      });

      const failure = ctx.service.getSnapshot(userId);

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('subscription.plan_not_found');
    });

    it('resolves the plan through the limits service, not the plans table', async () => {
      const ctx = setup();
      ctx.planLimits.resolvePlan.mockResolvedValue(planRow());
      ctx.planLimits.usageFor.mockResolvedValue({
        menus: 0,
        categories: 0,
        items: 0,
        employees: 0,
        cashRegisters: 0,
        aiRequestsThisMonth: 0,
      });

      await ctx.service.getSnapshot(userId);

      // A second resolution path here would be a second fallback rule, and the
      // two would drift.
      expect(ctx.prisma.subscriptionPlan.findMany).not.toHaveBeenCalled();
      expect(ctx.prisma.subscriptionPlan.findFirst).not.toHaveBeenCalled();
    });
  });

  describe('statuses', () => {
    it('carries expired and cancelled alongside the purchase states', () => {
      expect(SUBSCRIPTION_STATUSES).toEqual(
        expect.arrayContaining([
          'pending',
          'completed',
          'failed',
          'expired',
          'cancelled',
        ]),
      );
    });

    it('treats completed, expired and cancelled as terminal, failed as non-terminal', () => {
      // `failed` is not a closed ledger state, but verify rejects it with a
      // conflict instead of re-activating it; everything else closed stays closed.
      expect(SUBSCRIPTION_TERMINAL_STATUSES).toEqual(
        expect.arrayContaining(['completed', 'expired', 'cancelled']),
      );
      expect(SUBSCRIPTION_TERMINAL_STATUSES).not.toContain('pending');
      expect(SUBSCRIPTION_TERMINAL_STATUSES).not.toContain('failed');
    });
  });

  describe('purchase', () => {
    const plusRow = () =>
      planRow({ id: plusPlanId, key: 'plus', price: 129000, sortOrder: 2 });

    it('rejects a plan that is not purchasable before writing anything', async () => {
      const ctx = setup();
      ctx.prisma.subscriptionPlan.findFirst.mockResolvedValue(freePlanRow());

      const failure = ctx.service.purchase(userId, {
        planKey: 'free',
        durationInMonths: 1,
      } as never);

      await expect(failure).rejects.toBeInstanceOf(BadRequestException);
      await expect(failure).rejects.toThrow(
        'subscription.plan_not_purchasable',
      );
      expect(ctx.tx.userSubscription.create).not.toHaveBeenCalled();
      expect(ctx.zibal.requestPayment).not.toHaveBeenCalled();
    });

    it('rejects a duration the catalogue does not sell', async () => {
      const ctx = setup();
      ctx.prisma.subscriptionPlan.findFirst.mockResolvedValue(plusRow());

      const failure = ctx.service.purchase(userId, {
        planKey: 'plus',
        durationInMonths: 2,
      } as never);

      await expect(failure).rejects.toThrow('subscription.duration_invalid');
      // No pending row and no gateway call: the refusal happens before both.
      expect(ctx.tx.userSubscription.create).not.toHaveBeenCalled();
      expect(ctx.zibal.requestPayment).not.toHaveBeenCalled();
    });

    it('refuses the retired 3-month term before writing anything', async () => {
      const ctx = setup();
      ctx.prisma.subscriptionPlan.findFirst.mockResolvedValue(plusRow());

      const failure = ctx.service.purchase(userId, {
        planKey: 'plus',
        durationInMonths: 3,
      } as never);

      // 3 months left the catalogue: it survives only in history, and
      // renewal is the purchase route.
      await expect(failure).rejects.toBeInstanceOf(BadRequestException);
      await expect(failure).rejects.toThrow('subscription.duration_invalid');
      expect(ctx.tx.userSubscription.create).not.toHaveBeenCalled();
      expect(ctx.zibal.requestPayment).not.toHaveBeenCalled();
      expect(ctx.prisma.discountCode.findUnique).not.toHaveBeenCalled();
    });

    it('rejects a used-up discount code without creating a subscription', async () => {
      const ctx = setup();
      ctx.prisma.subscriptionPlan.findFirst.mockResolvedValue(plusRow());
      ctx.prisma.discountCode.findUnique.mockResolvedValue(
        discountRow({ maxUses: 5, usedCount: 5 }),
      );

      const failure = ctx.service.purchase(userId, {
        planKey: 'plus',
        durationInMonths: 6,
        discountCode: 'welcome10',
      } as never);

      await expect(failure).rejects.toThrow('subscription.discount_used_up');
      // The lookup is normalised, and the cap is checked before the write.
      expect(ctx.prisma.discountCode.findUnique).toHaveBeenCalledWith({
        where: { code: 'WELCOME10' },
      });
      expect(ctx.tx.userSubscription.create).not.toHaveBeenCalled();
      expect(ctx.zibal.requestPayment).not.toHaveBeenCalled();
      expect(ctx.prisma.discountCode.updateMany).not.toHaveBeenCalled();
    });

    it('reserves one use atomically before writing the pending row', async () => {
      const ctx = setup();
      ctx.prisma.subscriptionPlan.findFirst.mockResolvedValue(plusRow());
      ctx.prisma.discountCode.findUnique.mockResolvedValue(
        discountRow({ maxUses: 1, usedCount: 0 }),
      );
      ctx.prisma.discountCode.updateMany.mockResolvedValue({ count: 1 });
      ctx.tx.userSubscription.create.mockResolvedValue({
        id: subscriptionId,
      });
      ctx.zibal.requestPayment.mockResolvedValue({ trackId: '100001' });

      await ctx.service.purchase(userId, {
        planKey: 'plus',
        durationInMonths: 6,
        discountCode: 'welcome10',
      } as never);

      expect(ctx.prisma.discountCode.updateMany).toHaveBeenCalledTimes(1);
      expect(ctx.prisma.discountCode.updateMany).toHaveBeenCalledWith({
        where: { code: 'WELCOME10', isActive: true, usedCount: { lt: 1 } },
        data: { usedCount: { increment: 1 } },
      });
      expect(ctx.tx.userSubscription.create).toHaveBeenCalledTimes(1);
      expect(ctx.zibal.requestPayment).toHaveBeenCalledTimes(1);
    });

    it('refuses the loser of a last-use race before any gateway call', async () => {
      const ctx = setup();
      ctx.prisma.subscriptionPlan.findFirst.mockResolvedValue(plusRow());
      ctx.prisma.discountCode.findUnique.mockResolvedValue(
        discountRow({ maxUses: 1, usedCount: 0 }),
      );
      // A concurrent purchase won the single remaining use between the read
      // and the conditional increment.
      ctx.prisma.discountCode.updateMany.mockResolvedValue({ count: 0 });

      const failure = ctx.service.purchase(userId, {
        planKey: 'plus',
        durationInMonths: 6,
        discountCode: 'welcome10',
      } as never);

      await expect(failure).rejects.toBeInstanceOf(BadRequestException);
      await expect(failure).rejects.toThrow('subscription.discount_used_up');
      expect(ctx.tx.userSubscription.create).not.toHaveBeenCalled();
      expect(ctx.zibal.requestPayment).not.toHaveBeenCalled();
      expect(ctx.prisma.discountCode.updateMany).toHaveBeenCalledTimes(1);
    });

    it('reserves an unlimited code without a usedCount ceiling', async () => {
      const ctx = setup();
      ctx.prisma.subscriptionPlan.findFirst.mockResolvedValue(plusRow());
      ctx.prisma.discountCode.findUnique.mockResolvedValue(discountRow());
      ctx.prisma.discountCode.updateMany.mockResolvedValue({ count: 1 });
      ctx.tx.userSubscription.create.mockResolvedValue({
        id: subscriptionId,
      });
      ctx.zibal.requestPayment.mockResolvedValue({ trackId: '100002' });

      await ctx.service.purchase(userId, {
        planKey: 'plus',
        durationInMonths: 6,
        discountCode: 'welcome10',
      } as never);

      expect(ctx.prisma.discountCode.updateMany).toHaveBeenCalledWith({
        where: { code: 'WELCOME10', isActive: true },
        data: { usedCount: { increment: 1 } },
      });
      expect(ctx.zibal.requestPayment).toHaveBeenCalledTimes(1);
    });

    it('releases the reserved use when the gateway request fails', async () => {
      const ctx = setup();
      ctx.prisma.subscriptionPlan.findFirst.mockResolvedValue(plusRow());
      ctx.prisma.discountCode.findUnique.mockResolvedValue(
        discountRow({ maxUses: 1, usedCount: 0 }),
      );
      ctx.prisma.discountCode.updateMany.mockResolvedValue({ count: 1 });
      ctx.tx.userSubscription.create.mockResolvedValue({
        id: subscriptionId,
        discountCode: 'WELCOME10',
      });
      ctx.zibal.requestPayment.mockRejectedValue(new Error('gateway down'));

      const failure = ctx.service.purchase(userId, {
        planKey: 'plus',
        durationInMonths: 6,
        discountCode: 'welcome10',
      } as never);

      await expect(failure).rejects.toThrow(
        'subscription.zibal_request_failed',
      );
      expect(ctx.prisma.userSubscription.update).toHaveBeenCalledWith({
        where: { id: subscriptionId },
        data: { status: 'failed' },
      });
      expect(ctx.prisma.discountCode.updateMany).toHaveBeenCalledTimes(2);
      expect(ctx.prisma.discountCode.updateMany).toHaveBeenLastCalledWith({
        where: { code: 'WELCOME10', usedCount: { gt: 0 } },
        data: { usedCount: { decrement: 1 } },
      });
    });

    it('refuses to start a charge in production without a real merchant id (#4)', async () => {
      const ctx = setup();
      (ctx.config as unknown as { get: (key: string) => string }).get = (
        key: string,
      ) =>
        ({
          DEPLOY_PROFILE: 'server-production',
          ZIBAL_MERCHANT_ID: '',
        })[key] ?? '';
      ctx.prisma.subscriptionPlan.findFirst.mockResolvedValue(plusRow());
      ctx.prisma.discountCode.findUnique.mockResolvedValue(
        discountRow({ maxUses: 1, usedCount: 0 }),
      );
      ctx.prisma.discountCode.updateMany.mockResolvedValue({ count: 1 });
      ctx.tx.userSubscription.create.mockResolvedValue({
        id: subscriptionId,
        discountCode: 'WELCOME10',
      });
      ctx.zibal.requestPayment.mockResolvedValue({ trackId: '111111' });

      const failure = ctx.service.purchase(userId, {
        planKey: 'plus',
        durationInMonths: 6,
        discountCode: 'welcome10',
      } as never);

      await expect(failure).rejects.toThrow(
        'subscription.payment_gateway_not_configured',
      );
      // The gateway is never called, and the row + reservation are unwound
      // exactly like a gateway failure.
      expect(ctx.zibal.requestPayment).not.toHaveBeenCalled();
      expect(ctx.prisma.userSubscription.update).toHaveBeenCalledWith({
        where: { id: subscriptionId },
        data: { status: 'failed' },
      });
      expect(ctx.prisma.discountCode.updateMany).toHaveBeenLastCalledWith({
        where: { code: 'WELCOME10', usedCount: { gt: 0 } },
        data: { usedCount: { decrement: 1 } },
      });
    });

    it('releases the reserved use when the pending row cannot be written', async () => {
      const ctx = setup();
      ctx.prisma.subscriptionPlan.findFirst.mockResolvedValue(plusRow());
      ctx.prisma.discountCode.findUnique.mockResolvedValue(
        discountRow({ maxUses: 1, usedCount: 0 }),
      );
      ctx.prisma.discountCode.updateMany.mockResolvedValue({ count: 1 });
      ctx.tx.userSubscription.create.mockRejectedValue(
        new Error('database down'),
      );

      const failure = ctx.service.purchase(userId, {
        planKey: 'plus',
        durationInMonths: 6,
        discountCode: 'welcome10',
      } as never);

      await expect(failure).rejects.toThrow('database down');
      expect(ctx.zibal.requestPayment).not.toHaveBeenCalled();
      expect(ctx.prisma.discountCode.updateMany).toHaveBeenLastCalledWith({
        where: { code: 'WELCOME10', usedCount: { gt: 0 } },
        data: { usedCount: { decrement: 1 } },
      });
    });

    it('releases the reserved use when the trackId cannot be stored', async () => {
      const ctx = setup();
      ctx.prisma.subscriptionPlan.findFirst.mockResolvedValue(plusRow());
      ctx.prisma.discountCode.findUnique.mockResolvedValue(
        discountRow({ maxUses: 1, usedCount: 0 }),
      );
      ctx.prisma.discountCode.updateMany.mockResolvedValue({ count: 1 });
      ctx.tx.userSubscription.create.mockResolvedValue({
        id: subscriptionId,
        discountCode: 'WELCOME10',
      });
      ctx.zibal.requestPayment.mockResolvedValue({ trackId: '100003' });
      ctx.prisma.userSubscription.update.mockRejectedValueOnce(
        new Error('database down'),
      );

      const failure = ctx.service.purchase(userId, {
        planKey: 'plus',
        durationInMonths: 6,
        discountCode: 'welcome10',
      } as never);

      await expect(failure).rejects.toThrow('database down');
      expect(ctx.prisma.userSubscription.update).toHaveBeenLastCalledWith({
        where: { id: subscriptionId },
        data: { status: 'failed' },
      });
      expect(ctx.prisma.discountCode.updateMany).toHaveBeenLastCalledWith({
        where: { code: 'WELCOME10', usedCount: { gt: 0 } },
        data: { usedCount: { decrement: 1 } },
      });
    });

    it('creates a pending row, then attaches the gateway trackId', async () => {
      const ctx = setup();
      ctx.prisma.subscriptionPlan.findFirst.mockResolvedValue(plusRow());
      ctx.prisma.discountCode.findUnique.mockResolvedValue(discountRow());
      ctx.prisma.discountCode.updateMany.mockResolvedValue({ count: 1 });
      ctx.tx.userSubscription.create.mockResolvedValue({
        id: subscriptionId,
      });
      ctx.zibal.requestPayment.mockResolvedValue({ trackId: '999999' });

      const result = await ctx.service.purchase(userId, {
        planKey: 'plus',
        durationInMonths: 6,
        discountCode: 'welcome10',
      } as never);

      // 129000 * 6 = 774000 less the 10% term discount = 696600; the coupon
      // takes another 10% (69660), so 626940 is payable.
      expect(ctx.tx.userSubscription.create).toHaveBeenCalledWith({
        data: objectContaining({
          userId,
          planId: plusPlanId,
          durationInMonths: 6,
          pricePaid: 626940,
          originalAmount: 696600,
          discountAmount: 69660,
          discountCode: 'WELCOME10',
          status: 'pending',
          startDate: anyValue(Date),
          endDate: anyValue(Date),
        }),
      });
      expect(ctx.prisma.userSubscription.update).toHaveBeenCalledWith({
        where: { id: subscriptionId },
        data: { trackId: '999999' },
      });
      expect(result).toEqual({
        trackId: '999999',
        amount: 626940,
        paymentUrl: 'https://gateway.zibal.ir/start/999999',
      });
    });

    it('floors a fractional amount coupon so the pending row stays integral', async () => {
      const ctx = setup();
      ctx.prisma.subscriptionPlan.findFirst.mockResolvedValue(plusRow());
      // A row from before the DTO guard: an amount code with a fraction.
      ctx.prisma.discountCode.findUnique.mockResolvedValue(
        discountRow({ type: 'amount', value: 1000.5 }),
      );
      ctx.prisma.discountCode.updateMany.mockResolvedValue({ count: 1 });
      ctx.tx.userSubscription.create.mockResolvedValue({
        id: subscriptionId,
      });
      ctx.zibal.requestPayment.mockResolvedValue({ trackId: '100005' });

      await ctx.service.purchase(userId, {
        planKey: 'plus',
        durationInMonths: 6,
        discountCode: 'welcome10',
      } as never);

      // 129000 * 6 = 774000 less the 10% term discount = 696600; the amount
      // coupon floors to 1000 (never rounds up), so 695600 is payable and
      // both Int columns stay whole.
      expect(ctx.tx.userSubscription.create).toHaveBeenCalledWith({
        data: objectContaining({
          pricePaid: 695600,
          originalAmount: 696600,
          discountAmount: 1000,
        }),
      });
    });

    it('charges the plain monthly rate for a single month', async () => {
      const ctx = setup();
      ctx.prisma.subscriptionPlan.findFirst.mockResolvedValue(
        planRow({ id: plusPlanId, key: 'plus', price: 450000, sortOrder: 2 }),
      );
      ctx.tx.userSubscription.create.mockResolvedValue({
        id: subscriptionId,
      });
      ctx.zibal.requestPayment.mockResolvedValue({ trackId: '100006' });

      const result = await ctx.service.purchase(userId, {
        planKey: 'plus',
        durationInMonths: 1,
      } as never);

      // 1 month is never discounted: 450000, no code involved.
      expect(ctx.tx.userSubscription.create).toHaveBeenCalledWith({
        data: objectContaining({
          durationInMonths: 1,
          pricePaid: 450000,
          originalAmount: 450000,
          discountAmount: 0,
        }),
      });
      expect(ctx.prisma.discountCode.findUnique).not.toHaveBeenCalled();
      expect(result.amount).toBe(450000);
    });

    it('charges the 6-month catalogue price without a discount code', async () => {
      const ctx = setup();
      ctx.prisma.subscriptionPlan.findFirst.mockResolvedValue(
        planRow({ id: plusPlanId, key: 'plus', price: 450000, sortOrder: 2 }),
      );
      ctx.tx.userSubscription.create.mockResolvedValue({
        id: subscriptionId,
      });
      ctx.zibal.requestPayment.mockResolvedValue({ trackId: '100007' });

      const result = await ctx.service.purchase(userId, {
        planKey: 'plus',
        durationInMonths: 6,
      } as never);

      // 450000 * 6 = 2700000 less 10% = 2430000.
      expect(ctx.tx.userSubscription.create).toHaveBeenCalledWith({
        data: objectContaining({
          durationInMonths: 6,
          pricePaid: 2430000,
          originalAmount: 2430000,
          discountAmount: 0,
        }),
      });
      expect(ctx.prisma.discountCode.findUnique).not.toHaveBeenCalled();
      expect(result.amount).toBe(2430000);
    });

    it('charges 20% off for the 12-month term', async () => {
      const ctx = setup();
      ctx.prisma.subscriptionPlan.findFirst.mockResolvedValue(
        planRow({ id: plusPlanId, key: 'plus', price: 450000, sortOrder: 2 }),
      );
      ctx.tx.userSubscription.create.mockResolvedValue({
        id: subscriptionId,
      });
      ctx.zibal.requestPayment.mockResolvedValue({ trackId: '100008' });

      const result = await ctx.service.purchase(userId, {
        planKey: 'plus',
        durationInMonths: 12,
      } as never);

      // 450000 * 12 = 5400000 less 20% = 4320000.
      expect(ctx.tx.userSubscription.create).toHaveBeenCalledWith({
        data: objectContaining({
          durationInMonths: 12,
          pricePaid: 4320000,
          originalAmount: 4320000,
          discountAmount: 0,
        }),
      });
      expect(ctx.prisma.discountCode.findUnique).not.toHaveBeenCalled();
      expect(result.amount).toBe(4320000);
    });

    it('refuses a downgrade before writing a row or calling the gateway', async () => {
      const ctx = setup();
      ctx.planLimits.resolvePlan.mockResolvedValue(planRow()); // پرو owner
      ctx.prisma.subscriptionPlan.findFirst.mockResolvedValue(plusRow()); // wants پلاس

      const failure = ctx.service.purchase(userId, {
        planKey: 'plus',
        durationInMonths: 1,
      } as never);

      await expect(failure).rejects.toBeInstanceOf(BadRequestException);
      await expect(failure).rejects.toThrow(
        'subscription.downgrade_not_allowed',
      );
      // A refused tier never leaves a pending row, calls the gateway or
      // spends a discount lookup.
      expect(ctx.tx.userSubscription.create).not.toHaveBeenCalled();
      expect(ctx.zibal.requestPayment).not.toHaveBeenCalled();
      expect(ctx.prisma.discountCode.findUnique).not.toHaveBeenCalled();
    });

    it('renews from the committed end date at the full price', async () => {
      const ctx = setup();
      const currentEnd = new Date('2026-12-20T00:00:00.000Z');
      ctx.planLimits.resolvePlan.mockResolvedValue(planRow()); // already پرو
      ctx.prisma.subscriptionPlan.findFirst.mockResolvedValue(planRow());
      ctx.tx.user.findUnique.mockResolvedValue({
        subscriptionEndDate: currentEnd,
      });
      ctx.tx.userSubscription.create.mockResolvedValue({
        id: subscriptionId,
      });
      ctx.zibal.requestPayment.mockResolvedValue({ trackId: '100009' });

      await withNow('2026-12-02T00:00:00.000Z', () =>
        ctx.service.purchase(userId, {
          planKey: 'pro',
          durationInMonths: 1,
        } as never),
      );

      // The next term starts when the current one ends, not today, so no paid
      // day is thrown away. The price is the full catalogue price: a renewal
      // earns no credit.
      expect(ctx.tx.userSubscription.create).toHaveBeenCalledWith({
        data: objectContaining({
          pricePaid: 399000,
          originalAmount: 399000,
          discountAmount: 0,
          startDate: currentEnd,
          endDate: addMonths(currentEnd, 1),
        }),
      });
      expect(ctx.tx.userSubscription.findFirst).not.toHaveBeenCalled();
    });

    it('starts a renewal now when the paid window is already over', async () => {
      const ctx = setup();
      ctx.planLimits.resolvePlan.mockResolvedValue(planRow());
      ctx.prisma.subscriptionPlan.findFirst.mockResolvedValue(planRow());
      ctx.tx.user.findUnique.mockResolvedValue({
        subscriptionEndDate: new Date('2026-11-01T00:00:00.000Z'),
      });
      ctx.tx.userSubscription.create.mockResolvedValue({
        id: subscriptionId,
      });
      ctx.zibal.requestPayment.mockResolvedValue({ trackId: '100010' });

      await withNow('2026-12-02T00:00:00.000Z', () =>
        ctx.service.purchase(userId, {
          planKey: 'pro',
          durationInMonths: 1,
        } as never),
      );

      expect(ctx.tx.userSubscription.create).toHaveBeenCalledWith({
        data: objectContaining({
          startDate: new Date('2026-12-02T00:00:00.000Z'),
          endDate: addMonths(new Date('2026-12-02T00:00:00.000Z'), 1),
        }),
      });
    });

    it('credits the unused remainder of the current period on an upgrade', async () => {
      const ctx = setup();
      ctx.planLimits.resolvePlan.mockResolvedValue(plusRow()); // on پلاس
      ctx.prisma.subscriptionPlan.findFirst.mockResolvedValue(planRow()); // buys پرو
      ctx.tx.userSubscription.findFirst
        .mockResolvedValueOnce(
          completedSub({
            planId: plusPlanId,
            pricePaid: 129000,
            startDate: new Date('2026-11-12T00:00:00.000Z'),
            endDate: new Date('2026-12-12T00:00:00.000Z'), // 30-day period
          }),
        )
        // No other pending purchase claimed the term first.
        .mockResolvedValueOnce(null);
      ctx.tx.userSubscription.create.mockResolvedValue({
        id: subscriptionId,
      });
      ctx.zibal.requestPayment.mockResolvedValue({ trackId: '100011' });

      const result = await withNow('2026-12-02T00:00:00.000Z', () =>
        ctx.service.purchase(userId, {
          planKey: 'pro',
          durationInMonths: 1,
        } as never),
      );

      // 10 of 30 days left at 129000/30 per day = 43000 credited off 399000.
      expect(ctx.tx.userSubscription.create).toHaveBeenCalledWith({
        data: objectContaining({
          planId: proPlanId,
          pricePaid: 356000,
          originalAmount: 399000,
          discountAmount: 43000,
          startDate: new Date('2026-12-02T00:00:00.000Z'),
          endDate: addMonths(new Date('2026-12-02T00:00:00.000Z'), 1),
        }),
      });
      // The gateway is asked for the credited amount, not the list price.
      expect(ctx.zibal.requestPayment).toHaveBeenCalledWith(
        objectContaining({ amount: 356000 }),
      );
      expect(result.amount).toBe(356000);
    });

    it('credits one upgrade per term: a second concurrent purchase pays full price', async () => {
      const ctx = setup();
      ctx.planLimits.resolvePlan.mockResolvedValue(plusRow());
      ctx.prisma.subscriptionPlan.findFirst.mockResolvedValue(planRow());
      const term = completedSub({
        planId: plusPlanId,
        pricePaid: 129000,
        startDate: new Date('2026-11-12T00:00:00.000Z'),
        endDate: new Date('2026-12-12T00:00:00.000Z'),
      });
      // The user-row lock serializes the two purchases: the first sees no
      // claimant and takes the credit, the second sees the first one's pending
      // row and pays full price instead of crediting the same days again.
      ctx.tx.userSubscription.findFirst
        .mockResolvedValueOnce(term) // first: the current term
        .mockResolvedValueOnce(null) // first: nobody claimed it yet
        .mockResolvedValueOnce(term) // second: the same term
        .mockResolvedValueOnce({ id: subscriptionId }); // second: already held
      let row = 0;
      ctx.tx.userSubscription.create.mockImplementation(() =>
        Promise.resolve({ id: `row-${++row}`, discountCode: null }),
      );
      ctx.zibal.requestPayment
        .mockResolvedValueOnce({ trackId: '111111' })
        .mockResolvedValueOnce({ trackId: '222222' });

      await withNow('2026-12-02T00:00:00.000Z', () =>
        ctx.service.purchase(userId, {
          planKey: 'pro',
          durationInMonths: 1,
        } as never),
      );
      await withNow('2026-12-02T00:00:00.000Z', () =>
        ctx.service.purchase(userId, {
          planKey: 'pro',
          durationInMonths: 1,
        } as never),
      );

      const charged = ctx.zibal.requestPayment.mock.calls.map(
        (call: unknown[]) => (call[0] as { amount: number }).amount,
      );
      // 399000 - 43000 credit first, then the catalogue price.
      expect(charged).toEqual([356000, 399000]);
    });

    it('ignores a stale pending purchase when deciding the upgrade credit', async () => {
      const ctx = setup();
      ctx.planLimits.resolvePlan.mockResolvedValue(plusRow());
      ctx.prisma.subscriptionPlan.findFirst.mockResolvedValue(planRow());
      ctx.tx.userSubscription.findFirst
        .mockResolvedValueOnce(
          completedSub({
            planId: plusPlanId,
            pricePaid: 129000,
            startDate: new Date('2026-11-12T00:00:00.000Z'),
            endDate: new Date('2026-12-12T00:00:00.000Z'),
          }),
        )
        // The stale row is excluded by the query itself, so the read sees no
        // claimant.
        .mockResolvedValueOnce(null);
      ctx.tx.userSubscription.create.mockResolvedValue({
        id: subscriptionId,
      });
      ctx.zibal.requestPayment.mockResolvedValue({ trackId: '100012' });

      await withNow('2026-12-02T00:00:00.000Z', () =>
        ctx.service.purchase(userId, {
          planKey: 'pro',
          durationInMonths: 1,
        } as never),
      );

      // The claimant read shares the sweep's window: one hour before the
      // purchase instant.
      expect(ctx.tx.userSubscription.findFirst).toHaveBeenNthCalledWith(2, {
        where: {
          userId,
          status: 'pending',
          planId: { not: plusPlanId },
          createdAt: { gte: new Date('2026-12-01T23:00:00.000Z') },
          startDate: {
            gte: new Date('2026-11-12T00:00:00.000Z'),
            lt: new Date('2026-12-12T00:00:00.000Z'),
          },
        },
        select: { id: true },
      });
      // No live claimant: the unused remainder is credited again.
      expect(ctx.tx.userSubscription.create).toHaveBeenCalledWith({
        data: objectContaining({ pricePaid: 356000, discountAmount: 43000 }),
      });
    });

    it('lets a fresh pending purchase keep the term claimed', async () => {
      const ctx = setup();
      ctx.planLimits.resolvePlan.mockResolvedValue(plusRow());
      ctx.prisma.subscriptionPlan.findFirst.mockResolvedValue(planRow());
      ctx.tx.userSubscription.findFirst
        .mockResolvedValueOnce(
          completedSub({
            planId: plusPlanId,
            pricePaid: 129000,
            startDate: new Date('2026-11-12T00:00:00.000Z'),
            endDate: new Date('2026-12-12T00:00:00.000Z'),
          }),
        )
        .mockResolvedValueOnce({ id: subscriptionId });
      ctx.tx.userSubscription.create.mockResolvedValue({
        id: subscriptionId,
      });
      ctx.zibal.requestPayment.mockResolvedValue({ trackId: '100013' });

      await withNow('2026-12-02T00:00:00.000Z', () =>
        ctx.service.purchase(userId, {
          planKey: 'pro',
          durationInMonths: 1,
        } as never),
      );

      // Inside the window the first pending purchase still holds the term:
      // no second credit for the same days.
      expect(ctx.tx.userSubscription.create).toHaveBeenCalledWith({
        data: objectContaining({ pricePaid: 399000, discountAmount: 0 }),
      });
    });

    it('reads the credit from the completed row of the current plan', async () => {
      const ctx = setup();
      ctx.planLimits.resolvePlan.mockResolvedValue(plusRow());
      ctx.prisma.subscriptionPlan.findFirst.mockResolvedValue(planRow());
      ctx.tx.userSubscription.findFirst.mockResolvedValue(null);
      ctx.tx.userSubscription.create.mockResolvedValue({
        id: subscriptionId,
      });
      ctx.zibal.requestPayment.mockResolvedValue({ trackId: '100014' });

      await ctx.service.purchase(userId, {
        planKey: 'pro',
        durationInMonths: 1,
      } as never);

      expect(ctx.tx.userSubscription.findFirst).toHaveBeenCalledWith({
        where: { userId, planId: plusPlanId, status: 'completed' },
        orderBy: { createdAt: 'desc' },
      });
      // No completed row: nothing is credited, the owner pays in full.
      expect(ctx.tx.userSubscription.create).toHaveBeenCalledWith({
        data: objectContaining({
          pricePaid: 399000,
          originalAmount: 399000,
          discountAmount: 0,
        }),
      });
    });

    it('charges a first purchase in full: رایگان has nothing to credit', async () => {
      const ctx = setup(); // resolvePlan defaults to رایگان
      ctx.prisma.subscriptionPlan.findFirst.mockResolvedValue(plusRow());
      ctx.tx.userSubscription.create.mockResolvedValue({
        id: subscriptionId,
      });
      ctx.zibal.requestPayment.mockResolvedValue({ trackId: '100015' });

      await withNow('2026-12-02T00:00:00.000Z', () =>
        ctx.service.purchase(userId, {
          planKey: 'plus',
          durationInMonths: 1,
        } as never),
      );

      // No paid plan means no period to prorate: no row is even read.
      expect(ctx.tx.userSubscription.findFirst).not.toHaveBeenCalled();
      expect(ctx.tx.userSubscription.create).toHaveBeenCalledWith({
        data: objectContaining({
          pricePaid: 129000,
          originalAmount: 129000,
          discountAmount: 0,
          startDate: new Date('2026-12-02T00:00:00.000Z'),
        }),
      });
    });

    it('applies the coupon on top of the credit', async () => {
      const ctx = setup();
      ctx.planLimits.resolvePlan.mockResolvedValue(plusRow());
      ctx.prisma.subscriptionPlan.findFirst.mockResolvedValue(planRow());
      ctx.tx.userSubscription.findFirst
        .mockResolvedValueOnce(
          completedSub({
            planId: plusPlanId,
            pricePaid: 129000,
            startDate: new Date('2026-11-12T00:00:00.000Z'),
            endDate: new Date('2026-12-12T00:00:00.000Z'),
          }),
        )
        .mockResolvedValueOnce(null);
      ctx.prisma.discountCode.findUnique.mockResolvedValue(discountRow());
      ctx.prisma.discountCode.updateMany.mockResolvedValue({ count: 1 });
      ctx.tx.userSubscription.create.mockResolvedValue({
        id: subscriptionId,
      });
      ctx.zibal.requestPayment.mockResolvedValue({ trackId: '100016' });

      await withNow('2026-12-02T00:00:00.000Z', () =>
        ctx.service.purchase(userId, {
          planKey: 'pro',
          durationInMonths: 1,
          discountCode: 'welcome10',
        } as never),
      );

      // Coupon 10% of 399000 = 39900, plus the 43000 credit: 316100 payable.
      expect(ctx.tx.userSubscription.create).toHaveBeenCalledWith({
        data: objectContaining({
          pricePaid: 316100,
          originalAmount: 399000,
          discountAmount: 82900,
          discountCode: 'WELCOME10',
        }),
      });
    });

    it('never charges a negative amount when the credit exceeds the new price', async () => {
      const ctx = setup();
      ctx.planLimits.resolvePlan.mockResolvedValue(plusRow());
      ctx.prisma.subscriptionPlan.findFirst.mockResolvedValue(planRow());
      ctx.tx.userSubscription.findFirst
        .mockResolvedValueOnce(
          completedSub({
            planId: plusPlanId,
            // More paid value left than the target plan costs.
            pricePaid: 3900000,
            startDate: new Date('2026-12-02T00:00:00.000Z'),
            endDate: new Date('2027-01-01T00:00:00.000Z'),
          }),
        )
        .mockResolvedValueOnce(null);
      ctx.tx.userSubscription.create.mockResolvedValue({
        id: subscriptionId,
        userId,
        planId: proPlanId,
        durationInMonths: 1,
        startDate: new Date('2026-12-02T00:00:00.000Z'),
        endDate: addMonths(new Date('2026-12-02T00:00:00.000Z'), 1),
        discountCode: null,
        status: 'pending',
      });

      const result = await withNow('2026-12-02T00:00:00.000Z', () =>
        ctx.service.purchase(userId, {
          planKey: 'pro',
          durationInMonths: 1,
        } as never),
      );

      // Payable is floored at zero; the row records the whole base as
      // discounted so the ledger still adds up.
      expect(ctx.tx.userSubscription.create).toHaveBeenCalledWith({
        data: objectContaining({
          pricePaid: 0,
          originalAmount: 399000,
          discountAmount: 399000,
        }),
      });
      // Nothing to charge: no gateway call. The pending row is activated
      // exactly as a verified payment would be (one transaction for the
      // purchase, one for the activation).
      expect(ctx.zibal.requestPayment).not.toHaveBeenCalled();
      expect(ctx.prisma.$transaction).toHaveBeenCalledTimes(2);
      expect(ctx.tx.userSubscription.updateMany).toHaveBeenCalledWith({
        where: { id: subscriptionId, status: 'pending' },
        data: objectContaining({ status: 'completed' }),
      });
      expect(ctx.tx.user.update).toHaveBeenCalledWith({
        where: { id: userId },
        data: objectContaining({ currentPlanId: proPlanId }),
      });
      // The response keeps its shape; empty trackId/paymentUrl is the
      // documented signal that there is no gateway step.
      expect(result).toEqual({ trackId: '', amount: 0, paymentUrl: '' });
    });

    it('fails the row and releases the discount when the zero-price activation throws', async () => {
      const ctx = setup();
      ctx.planLimits.resolvePlan.mockResolvedValue(plusRow());
      ctx.prisma.subscriptionPlan.findFirst.mockResolvedValue(planRow());
      ctx.tx.userSubscription.findFirst
        .mockResolvedValueOnce(
          completedSub({
            planId: plusPlanId,
            pricePaid: 3900000,
            startDate: new Date('2026-12-02T00:00:00.000Z'),
            endDate: new Date('2027-01-01T00:00:00.000Z'),
          }),
        )
        .mockResolvedValueOnce(null);
      ctx.prisma.discountCode.findUnique.mockResolvedValue(discountRow());
      ctx.prisma.discountCode.updateMany.mockResolvedValue({ count: 1 });
      ctx.tx.userSubscription.create.mockResolvedValue({
        id: subscriptionId,
        planId: proPlanId,
        durationInMonths: 1,
        startDate: new Date('2026-12-02T00:00:00.000Z'),
        discountCode: 'WELCOME10',
      });
      // The purchase transaction succeeds; the activation transaction fails.
      ctx.prisma.$transaction
        .mockImplementationOnce((fn: (client: unknown) => unknown) =>
          fn(ctx.tx),
        )
        .mockRejectedValueOnce(new Error('lock timeout'));

      const failure = withNow('2026-12-02T00:00:00.000Z', () =>
        ctx.service.purchase(userId, {
          planKey: 'pro',
          durationInMonths: 1,
        } as never),
      );

      await expect(failure).rejects.toThrow('lock timeout');
      // The row can never be verified (no trackId), so it is closed, not
      // left pending.
      expect(ctx.prisma.userSubscription.update).toHaveBeenCalledWith({
        where: { id: subscriptionId },
        data: { status: 'failed' },
      });
      // The reservation goes back exactly once (the increment happened
      // first, the decrement is the only one).
      const decrements = ctx.prisma.discountCode.updateMany.mock.calls.filter(
        (call: unknown[]) =>
          (
            call[0] as {
              data?: { usedCount?: { decrement?: number } };
            }
          ).data?.usedCount?.decrement === 1,
      );
      expect(decrements).toHaveLength(1);
    });

    it('marks the pending row failed when the gateway request throws', async () => {
      const ctx = setup();
      ctx.prisma.subscriptionPlan.findFirst.mockResolvedValue(plusRow());
      ctx.tx.userSubscription.create.mockResolvedValue({
        id: subscriptionId,
      });
      ctx.zibal.requestPayment.mockRejectedValue(new Error('gateway down'));

      const failure = ctx.service.purchase(userId, {
        planKey: 'plus',
        durationInMonths: 1,
      } as never);

      await expect(failure).rejects.toThrow(
        'subscription.zibal_request_failed',
      );
      expect(ctx.prisma.userSubscription.update).toHaveBeenCalledTimes(1);
      expect(ctx.prisma.userSubscription.update).toHaveBeenCalledWith({
        where: { id: subscriptionId },
        data: { status: 'failed' },
      });
      // No discount was sent, so there is no code to read or redeem.
      expect(ctx.prisma.discountCode.findUnique).not.toHaveBeenCalled();
    });
  });

  describe('verify (single live record)', () => {
    it('expires every prior completed subscription when a new payment completes', async () => {
      const ctx = setup();
      const sub = pendingSub();
      ctx.prisma.userSubscription.findFirst.mockResolvedValue(sub);
      ctx.prisma.subscriptionPlan.findUnique.mockResolvedValue(planRow());
      ctx.zibal.verifyPayment.mockResolvedValue({
        code: 100,
        refId: 'REF-1',
        amount: 11970000,
      });

      const result = await ctx.service.verify(userId, {
        trackId: '111111',
        success: '1',
      } as never);

      expect(result.planKey).toBe('pro');
      // The payment, its redemption and the plan switch are one transaction.
      expect(ctx.prisma.$transaction).toHaveBeenCalledTimes(1);
      // Only one subscription may be live: the priors close as expired, and
      // the record being completed is excluded so it is not expired by its
      // own verification.
      expect(ctx.tx.userSubscription.updateMany).toHaveBeenCalledWith({
        where: { userId, status: 'completed', id: { not: sub.id } },
        data: { status: 'expired' },
      });
      expect(ctx.tx.user.update).toHaveBeenCalledWith({
        where: { id: userId },
        data: {
          currentPlanId: proPlanId,
          subscriptionStartDate: anyValue(Date),
          subscriptionEndDate: anyValue(Date),
        },
      });
      // No code on the purchase, so nothing is redeemed.
      expect(ctx.tx.discountCode.update).not.toHaveBeenCalled();
      // The activation email stays best-effort: no address, no send, and the
      // payment is still recorded.
      expect(ctx.messaging.send).not.toHaveBeenCalled();
    });

    it('refuses verify in production on the test merchant and leaves the row pending (#4)', async () => {
      const ctx = setup();
      (ctx.config as unknown as { get: (key: string) => string }).get = (
        key: string,
      ) =>
        ({
          DEPLOY_PROFILE: 'server-production',
          ZIBAL_MERCHANT_ID: 'zibal',
        })[key] ?? '';
      ctx.prisma.userSubscription.findFirst.mockResolvedValue(pendingSub());
      ctx.prisma.subscriptionPlan.findUnique.mockResolvedValue(planRow());
      ctx.zibal.verifyPayment.mockResolvedValue({
        code: 100,
        refId: 'REF-1',
        amount: 11970000,
      });

      const failure = ctx.service.verify(userId, {
        trackId: '111111',
        success: '1',
      } as never);

      await expect(failure).rejects.toThrow(
        'subscription.payment_gateway_not_configured',
      );
      expect(ctx.zibal.verifyPayment).not.toHaveBeenCalled();
      // No activation, and the pending row is untouched so a correctly
      // configured retry can still settle it.
      expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
      expect(ctx.prisma.userSubscription.updateMany).not.toHaveBeenCalled();
    });

    it('lets a production verify through when a real merchant id is set (#4)', async () => {
      const ctx = setup();
      (ctx.config as unknown as { get: (key: string) => string }).get = (
        key: string,
      ) =>
        ({
          DEPLOY_PROFILE: 'server-production',
          ZIBAL_MERCHANT_ID: 'real-merchant-id',
        })[key] ?? '';
      ctx.prisma.userSubscription.findFirst.mockResolvedValue(pendingSub());
      ctx.prisma.subscriptionPlan.findUnique.mockResolvedValue(planRow());
      ctx.zibal.verifyPayment.mockResolvedValue({
        code: 100,
        refId: 'REF-1',
        amount: 11970000,
      });

      const result = await ctx.service.verify(userId, {
        trackId: '111111',
        success: '1',
      } as never);

      expect(result.planKey).toBe('pro');
      expect(ctx.zibal.verifyPayment).toHaveBeenCalledTimes(1);
    });

    it('audits the activation inside the same transaction', async () => {
      const ctx = setup();
      const sub = pendingSub();
      ctx.prisma.userSubscription.findFirst.mockResolvedValue(sub);
      ctx.prisma.subscriptionPlan.findUnique.mockResolvedValue(planRow());
      ctx.zibal.verifyPayment.mockResolvedValue({
        code: 100,
        refId: 'REF-1',
        amount: 11970000,
      });

      await ctx.service.verify(
        userId,
        { trackId: '111111', success: '1' } as never,
        'req-11',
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
        actorId: userId,
        ownerId: userId,
        action: 'subscription.subscription_activated',
        targetType: 'subscription',
        targetId: sub.id,
        requestId: 'req-11',
      });
      expect(entry.details).toMatchObject({
        planId: proPlanId,
        planKey: 'pro',
        refId: 'REF-1',
      });
      // The row joins the activation transaction, never the base client.
      const auditArgs = ctx.auditService.record.mock.calls[0] as unknown[];
      expect(auditArgs[1]).toBe(ctx.tx);
    });

    it('propagates a failed audit write instead of activating silently', async () => {
      const ctx = setup();
      ctx.prisma.userSubscription.findFirst.mockResolvedValue(pendingSub());
      ctx.prisma.subscriptionPlan.findUnique.mockResolvedValue(planRow());
      ctx.zibal.verifyPayment.mockResolvedValue({
        code: 100,
        refId: 'REF-1',
        amount: 11970000,
      });
      ctx.auditService.record.mockRejectedValue(new Error('audit store down'));

      await expect(
        ctx.service.verify(userId, {
          trackId: '111111',
          success: '1',
        } as never),
      ).rejects.toThrow('audit store down');
    });

    it('writes no audit row when the payment is already completed', async () => {
      const ctx = setup();
      ctx.prisma.userSubscription.findFirst.mockResolvedValue(
        pendingSub({ status: 'completed', refId: 'REF-7' }),
      );

      await ctx.service.verify(userId, {
        trackId: '111111',
        success: '1',
      } as never);

      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });

    it('sends the best-effort activation email when the owner has one', async () => {
      const ctx = setup();
      ctx.prisma.userSubscription.findFirst.mockResolvedValue(pendingSub());
      ctx.prisma.subscriptionPlan.findUnique.mockResolvedValue(planRow());
      ctx.zibal.verifyPayment.mockResolvedValue({
        code: 100,
        refId: 'REF-1',
        amount: 11970000,
      });
      ctx.prisma.user.findUnique.mockResolvedValue({
        email: 'sara@example.com',
      });

      await ctx.service.verify(userId, {
        trackId: '111111',
        success: '1',
      } as never);

      expect(ctx.messaging.send).toHaveBeenCalledWith(
        objectContaining({
          kind: 'promotion',
          channel: 'email',
          address: { to: 'sara@example.com' },
        }),
      );
    });

    it('never expires prior subscriptions when the gateway reports failure', async () => {
      const ctx = setup();
      ctx.prisma.userSubscription.findFirst.mockResolvedValue(pendingSub());

      const failure = ctx.service.verify(userId, {
        trackId: '111111',
        success: '0',
      } as never);

      await expect(failure).rejects.toThrow('subscription.payment_failed');
      expect(ctx.prisma.userSubscription.updateMany).toHaveBeenCalledWith({
        where: { id: subscriptionId, status: 'pending' },
        data: { status: 'failed' },
      });
      expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
      expect(ctx.tx.userSubscription.updateMany).not.toHaveBeenCalled();
      expect(ctx.tx.user.update).not.toHaveBeenCalled();
    });

    it('releases a reserved use once when the gateway callback reports success=0', async () => {
      const ctx = setup();
      ctx.prisma.userSubscription.findFirst.mockResolvedValue(
        pendingSub({ discountCode: 'WELCOME10' }),
      );

      const failure = ctx.service.verify(userId, {
        trackId: '111111',
        success: '0',
      } as never);

      await expect(failure).rejects.toThrow('subscription.payment_failed');
      expect(ctx.prisma.userSubscription.updateMany).toHaveBeenCalledWith({
        where: { id: subscriptionId, status: 'pending' },
        data: { status: 'failed' },
      });
      expect(ctx.prisma.discountCode.updateMany).toHaveBeenCalledTimes(1);
      expect(ctx.prisma.discountCode.updateMany).toHaveBeenCalledWith({
        where: { code: 'WELCOME10', usedCount: { gt: 0 } },
        data: { usedCount: { decrement: 1 } },
      });
      expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
    });

    it('does not release twice when a repeated success=0 callback lost the claim', async () => {
      const ctx = setup();
      ctx.prisma.userSubscription.findFirst.mockResolvedValue(
        pendingSub({ discountCode: 'WELCOME10' }),
      );
      ctx.prisma.userSubscription.updateMany.mockResolvedValue({ count: 0 });

      const failure = ctx.service.verify(userId, {
        trackId: '111111',
        success: '0',
      } as never);

      await expect(failure).rejects.toThrow('subscription.payment_failed');
      expect(ctx.prisma.discountCode.updateMany).not.toHaveBeenCalled();
    });

    it('treats a foreign payment as absent, never as forbidden', async () => {
      const ctx = setup();
      ctx.prisma.userSubscription.findFirst.mockResolvedValue(
        pendingSub({ userId: otherUserId }),
      );

      const failure = ctx.service.verify(userId, {
        trackId: '111111',
      } as never);

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('subscription.payment_not_found');
      // Ownership is the filter itself: nothing is written or charged.
      expect(ctx.prisma.userSubscription.update).not.toHaveBeenCalled();
      expect(ctx.zibal.verifyPayment).not.toHaveBeenCalled();
      expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
    });

    it('reports an unknown trackId as absent', async () => {
      const ctx = setup();
      ctx.prisma.userSubscription.findFirst.mockResolvedValue(null);

      const failure = ctx.service.verify(userId, {
        trackId: '999999999',
      } as never);

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('subscription.payment_not_found');
      expect(ctx.zibal.verifyPayment).not.toHaveBeenCalled();
    });

    it('reports a gateway verification error without writing', async () => {
      const ctx = setup();
      ctx.prisma.userSubscription.findFirst.mockResolvedValue(pendingSub());
      ctx.prisma.subscriptionPlan.findUnique.mockResolvedValue(planRow());
      ctx.zibal.verifyPayment.mockRejectedValue(new Error('gateway down'));

      const failure = ctx.service.verify(userId, {
        trackId: '111111',
      } as never);

      await expect(failure).rejects.toBeInstanceOf(BadRequestException);
      await expect(failure).rejects.toThrow('subscription.zibal_verify_failed');
      // The row stays pending: verify is retryable, so a gateway outage never
      // turns a captured payment into an unrecoverable inactive subscription.
      expect(ctx.prisma.userSubscription.update).not.toHaveBeenCalled();
      expect(ctx.prisma.userSubscription.updateMany).not.toHaveBeenCalled();
      expect(ctx.prisma.discountCode.updateMany).not.toHaveBeenCalled();
      expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
    });

    it('returns the completed record without charging the gateway again', async () => {
      const ctx = setup();
      ctx.prisma.userSubscription.findFirst.mockResolvedValue(
        pendingSub({ status: 'completed', refId: 'REF-7' }),
      );
      ctx.prisma.subscriptionPlan.findUnique.mockResolvedValue(planRow());

      const result = await ctx.service.verify(userId, {
        trackId: '111111',
      } as never);

      expect(result.refId).toBe('REF-7');
      expect(result.planKey).toBe('pro');
      expect(ctx.zibal.verifyPayment).not.toHaveBeenCalled();
      expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
    });

    it.each(['failed', 'expired', 'cancelled'])(
      'rejects a %s row with a conflict instead of a silent success',
      async (status) => {
        const ctx = setup();
        ctx.prisma.userSubscription.findFirst.mockResolvedValue(
          pendingSub({ status }),
        );

        const failure = ctx.service.verify(userId, {
          trackId: '111111',
        } as never);

        await expect(failure).rejects.toBeInstanceOf(ConflictException);
        await expect(failure).rejects.toThrow(
          'subscription.payment_not_pending',
        );
        expect(ctx.i18n.t).toHaveBeenCalledWith(
          'subscription.payment_not_pending',
        );
        // A non-pending row is never charged, claimed or activated.
        expect(ctx.prisma.subscriptionPlan.findUnique).not.toHaveBeenCalled();
        expect(ctx.zibal.verifyPayment).not.toHaveBeenCalled();
        expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
        expect(ctx.tx.user.update).not.toHaveBeenCalled();
      },
    );

    it('marks the row failed and releases the use when the gateway returns a refusal code', async () => {
      const ctx = setup();
      ctx.prisma.userSubscription.findFirst.mockResolvedValue(
        pendingSub({ discountCode: 'WELCOME10' }),
      );
      ctx.prisma.subscriptionPlan.findUnique.mockResolvedValue(planRow());
      ctx.zibal.verifyPayment.mockResolvedValue({ code: -9, refId: '' });

      const failure = ctx.service.verify(userId, {
        trackId: '111111',
      } as never);

      await expect(failure).rejects.toThrow('subscription.payment_failed');
      expect(ctx.prisma.userSubscription.updateMany).toHaveBeenCalledWith({
        where: { id: subscriptionId, status: 'pending' },
        data: { status: 'failed' },
      });
      expect(ctx.prisma.discountCode.updateMany).toHaveBeenCalledWith({
        where: { code: 'WELCOME10', usedCount: { gt: 0 } },
        data: { usedCount: { decrement: 1 } },
      });
      expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
    });

    it('marks the row failed when the verified amount does not match the frozen price', async () => {
      const ctx = setup();
      ctx.prisma.userSubscription.findFirst.mockResolvedValue(
        pendingSub({ discountCode: 'WELCOME10' }),
      );
      ctx.prisma.subscriptionPlan.findUnique.mockResolvedValue(planRow());
      // The row froze 1197000 Toman; the gateway captured one Rial more.
      // A mismatched capture must never activate the plan.
      ctx.zibal.verifyPayment.mockResolvedValue({
        code: 100,
        refId: 'REF-1',
        amount: 11970001,
      });

      const failure = ctx.service.verify(userId, {
        trackId: '111111',
      } as never);

      await expect(failure).rejects.toThrow('subscription.payment_failed');
      expect(ctx.zibal.verifyPayment).toHaveBeenCalledWith({
        trackId: '111111',
      });
      expect(ctx.prisma.userSubscription.updateMany).toHaveBeenCalledWith({
        where: { id: subscriptionId, status: 'pending' },
        data: { status: 'failed' },
      });
      expect(ctx.prisma.discountCode.updateMany).toHaveBeenCalledWith({
        where: { code: 'WELCOME10', usedCount: { gt: 0 } },
        data: { usedCount: { decrement: 1 } },
      });
      expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
      expect(ctx.tx.user.update).not.toHaveBeenCalled();
    });

    it('activates on an already-verified replay (code 201) with the matching amount', async () => {
      const ctx = setup();
      ctx.prisma.userSubscription.findFirst.mockResolvedValue(pendingSub());
      ctx.prisma.subscriptionPlan.findUnique.mockResolvedValue(planRow());
      ctx.zibal.verifyPayment.mockResolvedValue({
        code: 201,
        refId: 'REF-201',
        amount: 11970000,
      });

      const result = await ctx.service.verify(userId, {
        trackId: '111111',
      } as never);

      expect(result.refId).toBe('REF-201');
      expect(result.trackId).toBe('111111');
      expect(result.planKey).toBe('pro');
      expect(ctx.tx.user.update).toHaveBeenCalled();
    });

    it('reports a missing plan as absent before charging the gateway', async () => {
      const ctx = setup();
      ctx.prisma.userSubscription.findFirst.mockResolvedValue(pendingSub());
      ctx.prisma.subscriptionPlan.findUnique.mockResolvedValue(null);

      const failure = ctx.service.verify(userId, {
        trackId: '111111',
      } as never);

      await expect(failure).rejects.toThrow('subscription.plan_not_found');
      expect(ctx.zibal.verifyPayment).not.toHaveBeenCalled();
      expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
    });

    it('never spends a second use in verify: purchase already reserved it', async () => {
      const ctx = setup();
      ctx.prisma.userSubscription.findFirst.mockResolvedValue(
        pendingSub({ discountCode: 'WELCOME10' }),
      );
      ctx.prisma.subscriptionPlan.findUnique.mockResolvedValue(planRow());
      ctx.zibal.verifyPayment.mockResolvedValue({
        code: 100,
        refId: 'REF-1',
        amount: 11970000,
      });

      await ctx.service.verify(userId, {
        trackId: '111111',
      } as never);

      expect(ctx.tx.discountCode.findUnique).not.toHaveBeenCalled();
      expect(ctx.tx.discountCode.update).not.toHaveBeenCalled();
      expect(ctx.prisma.discountCode.updateMany).not.toHaveBeenCalled();
      expect(ctx.tx.user.update).toHaveBeenCalled();
    });

    it('activates a reserved code even when the cap is full at verify time', async () => {
      const ctx = setup();
      ctx.prisma.userSubscription.findFirst.mockResolvedValue(
        pendingSub({ discountCode: 'WELCOME10' }),
      );
      ctx.prisma.subscriptionPlan.findUnique.mockResolvedValue(planRow());
      ctx.zibal.verifyPayment.mockResolvedValue({
        code: 100,
        refId: 'REF-1',
        amount: 11970000,
      });
      // The single use was reserved by this purchase at buy time; a fresh
      // read now sees usedCount == maxUses. Money was captured — the plan must
      // still be activated, never rolled back with discount_used_up.
      ctx.tx.discountCode.findUnique.mockResolvedValue(
        discountRow({ maxUses: 1, usedCount: 1 }),
      );

      const result = await ctx.service.verify(userId, {
        trackId: '111111',
      } as never);

      expect(result.planKey).toBe('pro');
      expect(ctx.tx.userSubscription.updateMany).toHaveBeenCalledWith({
        where: { id: subscriptionId, status: 'pending' },
        data: objectContaining({ status: 'completed' }),
      });
      expect(ctx.tx.user.update).toHaveBeenCalled();
      expect(ctx.tx.discountCode.update).not.toHaveBeenCalled();
    });

    it('reports a row that vanished mid-transaction as absent', async () => {
      const ctx = setup();
      ctx.prisma.userSubscription.findFirst.mockResolvedValue(pendingSub());
      ctx.prisma.subscriptionPlan.findUnique.mockResolvedValue(planRow());
      ctx.zibal.verifyPayment.mockResolvedValue({
        code: 100,
        refId: 'REF-1',
        amount: 11970000,
      });
      ctx.tx.userSubscription.updateMany.mockRejectedValue({ code: 'P2025' });

      const failure = ctx.service.verify(userId, {
        trackId: '111111',
      } as never);

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('subscription.payment_not_found');
    });

    it('locks the user and extends from the committed end so two terms survive', async () => {
      const ctx = setup();
      const firstId = randomUUID();
      const secondId = randomUUID();
      const priorEnd = addMonths(new Date(), 2);
      ctx.prisma.userSubscription.findFirst.mockImplementation(
        ({ where }: { where: { trackId: string } }) =>
          Promise.resolve(
            where.trackId === '100003'
              ? pendingSub({ id: firstId, trackId: '100003' })
              : pendingSub({ id: secondId, trackId: '100004' }),
          ),
      );
      ctx.prisma.subscriptionPlan.findUnique.mockResolvedValue(planRow());
      ctx.zibal.verifyPayment.mockResolvedValue({
        code: 100,
        refId: 'REF-1',
        amount: 11970000,
      });
      // The second transaction only sees the end the first committed once it
      // holds the same user row lock.
      ctx.tx.user.findUnique
        .mockResolvedValueOnce({
          currentPlanId: proPlanId,
          subscriptionEndDate: priorEnd,
        })
        .mockResolvedValueOnce({
          currentPlanId: proPlanId,
          subscriptionEndDate: addMonths(priorEnd, 3),
        });

      await ctx.service.verify(userId, { trackId: '100003' } as never);
      await ctx.service.verify(userId, { trackId: '100004' } as never);

      const updates = ctx.tx.user.update.mock.calls.map(
        (call: unknown[]) =>
          (
            call[0] as {
              data: {
                subscriptionStartDate: Date;
                subscriptionEndDate: Date;
              };
            }
          ).data,
      );
      const [first, second] = updates;
      if (!first || !second) throw new Error('both terms must be activated');
      expect(first.subscriptionStartDate).toEqual(priorEnd);
      expect(first.subscriptionEndDate).toEqual(addMonths(priorEnd, 3));
      // The second term starts where the first ended, instead of overwriting it.
      expect(second.subscriptionStartDate).toEqual(first.subscriptionEndDate);
      expect(second.subscriptionEndDate).toEqual(
        addMonths(first.subscriptionEndDate, 3),
      );
      expect(ctx.tx.$queryRaw).toHaveBeenCalledTimes(2);
      const lockCall = (ctx.tx.$queryRaw.mock.calls as unknown[][])[0];
      const lockSql = String(lockCall?.[0]);
      expect(lockSql).toContain('users');
      expect(lockSql).toContain('FOR UPDATE');
    });

    it('starts an upgrade now instead of extending the old plan window', async () => {
      const ctx = setup();
      const oldEnd = addMonths(new Date(), 2);
      ctx.prisma.userSubscription.findFirst.mockResolvedValue(pendingSub());
      ctx.prisma.subscriptionPlan.findUnique.mockResolvedValue(planRow());
      ctx.zibal.verifyPayment.mockResolvedValue({
        code: 100,
        refId: 'REF-1',
        amount: 11970000,
      });
      // The owner is still on پلاس while verifying a پرو upgrade: its credit
      // already paid for the remaining days, so the window must not also keep
      // them.
      ctx.tx.user.findUnique.mockResolvedValue({
        currentPlanId: plusPlanId,
        subscriptionEndDate: oldEnd,
      });

      await ctx.service.verify(userId, { trackId: '111111' } as never);

      const call = (ctx.tx.user.update.mock.calls as unknown[][])[0]?.[0] as {
        data: Record<string, Date>;
      };
      const startDate = call.data.subscriptionStartDate;
      const endDate = call.data.subscriptionEndDate;
      expect(startDate.getTime()).toBeGreaterThanOrEqual(Date.now() - 1000);
      expect(startDate.getTime()).toBeLessThan(oldEnd.getTime());
      expect(endDate).toEqual(addMonths(startDate, 3));
    });

    it('replays only a completed row when a concurrent verify won the claim', async () => {
      const ctx = setup();
      const storedEnd = new Date('2030-01-01T00:00:00.000Z');
      ctx.prisma.userSubscription.findFirst.mockResolvedValue(pendingSub());
      ctx.prisma.subscriptionPlan.findUnique.mockResolvedValue(planRow());
      ctx.zibal.verifyPayment.mockResolvedValue({
        code: 100,
        refId: 'REF-1',
        amount: 11970000,
      });
      ctx.tx.userSubscription.updateMany.mockResolvedValueOnce({ count: 0 });
      ctx.tx.userSubscription.findUnique.mockResolvedValue(
        pendingSub({ status: 'completed', refId: 'REF-9', endDate: storedEnd }),
      );

      const result = await ctx.service.verify(userId, {
        trackId: '111111',
      } as never);

      expect(result.refId).toBe('REF-9');
      expect(result.endDate).toBe(storedEnd.toISOString());
      expect(ctx.tx.user.update).not.toHaveBeenCalled();
      expect(ctx.tx.discountCode.update).not.toHaveBeenCalled();
    });

    it('conflicts when a lost claim is no longer pending or completed', async () => {
      const ctx = setup();
      ctx.prisma.userSubscription.findFirst.mockResolvedValue(pendingSub());
      ctx.prisma.subscriptionPlan.findUnique.mockResolvedValue(planRow());
      ctx.zibal.verifyPayment.mockResolvedValue({
        code: 100,
        refId: 'REF-1',
        amount: 11970000,
      });
      ctx.tx.userSubscription.updateMany.mockResolvedValueOnce({ count: 0 });
      ctx.tx.userSubscription.findUnique.mockResolvedValue(
        pendingSub({ status: 'failed' }),
      );

      const failure = ctx.service.verify(userId, {
        trackId: '111111',
      } as never);

      await expect(failure).rejects.toBeInstanceOf(ConflictException);
      await expect(failure).rejects.toThrow('subscription.payment_not_pending');
      expect(ctx.tx.user.update).not.toHaveBeenCalled();
    });
  });

  describe('history', () => {
    it("lists only the owner's subscriptions, newest first", async () => {
      const ctx = setup();
      ctx.prisma.userSubscription.findMany.mockResolvedValue([
        completedSub(),
        completedSub(),
      ]);
      ctx.prisma.userSubscription.count.mockResolvedValue(2);

      const result = await ctx.service.history(userId, {
        pageNumber: 1,
        pageSize: 20,
      } as never);

      expect(ctx.prisma.userSubscription.findMany).toHaveBeenCalledWith({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        skip: 0,
        take: 20,
      });
      expect(ctx.prisma.userSubscription.count).toHaveBeenCalledWith({
        where: { userId },
      });
      expect(result.total).toBe(2);
      expect(result.items).toHaveLength(2);
    });

    it('pages from the query instead of scanning the whole ledger', async () => {
      const ctx = setup();
      ctx.prisma.userSubscription.findMany.mockResolvedValue([]);
      ctx.prisma.userSubscription.count.mockResolvedValue(0);

      const result = await ctx.service.history(userId, {
        pageNumber: 2,
        pageSize: 5,
      } as never);

      expect(ctx.prisma.userSubscription.findMany).toHaveBeenCalledWith({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        skip: 5,
        take: 5,
      });
      expect(result).toEqual({ items: [], total: 0, page: 2, limit: 5 });
    });

    it('maps a completed receipt: the price breakdown, coupon and gateway ref', async () => {
      const ctx = setup();
      ctx.prisma.userSubscription.findMany.mockResolvedValue([
        completedSub({
          originalAmount: 1497000,
          discountAmount: 300000,
          discountCode: 'WELCOME10',
          refId: 'REF-208',
          trackId: '100208',
        }),
      ]);
      ctx.prisma.userSubscription.count.mockResolvedValue(1);

      const result = await ctx.service.history(userId, {
        pageNumber: 1,
        pageSize: 20,
      } as never);

      expect(result.items[0]).toEqual({
        id: subscriptionId,
        plan: proPlanId,
        status: 'completed',
        durationInMonths: 3,
        pricePaid: 1197000,
        originalAmount: 1497000,
        discountAmount: 300000,
        discountCode: 'WELCOME10',
        refId: 'REF-208',
        startDate: '2026-01-01T00:00:00.000Z',
        endDate: '2026-04-01T00:00:00.000Z',
        createdAt: '2026-01-01T00:00:00.000Z',
      });
      // `trackId` is the gateway payment token, never a receipt field.
      expect(result.items[0]).not.toHaveProperty('trackId');
    });

    it('reads a legacy row with no receipt columns as null, never zero or empty', async () => {
      const ctx = setup();
      // A row written before the columns existed carries none of them.
      ctx.prisma.userSubscription.findMany.mockResolvedValue([completedSub()]);
      ctx.prisma.userSubscription.count.mockResolvedValue(1);

      const result = await ctx.service.history(userId, {
        pageNumber: 1,
        pageSize: 20,
      } as never);

      // 0 would read as a free plan and '' as a real coupon; null is the only
      // honest "not recorded".
      expect(result.items[0]).toMatchObject({
        originalAmount: null,
        discountAmount: null,
        discountCode: null,
        refId: null,
      });
    });

    it('keeps a recorded zero discount and normalizes an empty gateway ref', async () => {
      const ctx = setup();
      ctx.prisma.userSubscription.findMany.mockResolvedValue([
        completedSub({ discountAmount: 0, refId: '' }),
      ]);
      ctx.prisma.userSubscription.count.mockResolvedValue(1);

      const result = await ctx.service.history(userId, {
        pageNumber: 1,
        pageSize: 20,
      } as never);

      // 0 is "recorded, nothing deducted" and must not collapse into the null
      // that means "not recorded"; an empty stored ref is no reference at all.
      expect(result.items[0].discountAmount).toBe(0);
      expect(result.items[0].refId).toBeNull();
    });
  });

  describe('validateDiscount', () => {
    it('answers the discount amount and what remains payable', async () => {
      const ctx = setup();
      ctx.prisma.subscriptionPlan.findFirst.mockResolvedValue(
        planRow({ key: 'plus', price: 129000, sortOrder: 2 }),
      );
      ctx.prisma.discountCode.findUnique.mockResolvedValue(discountRow());

      const result = await ctx.service.validateDiscount(userId, {
        code: ' welcome10 ',
        planKey: 'plus',
        durationInMonths: 6,
      } as never);

      expect(ctx.prisma.discountCode.findUnique).toHaveBeenCalledWith({
        where: { code: 'WELCOME10' },
      });
      // 129000 * 6 = 774000 less the 10% term discount = 696600; the coupon
      // takes another 10% (69660), so 626940 is payable.
      expect(result).toEqual({
        code: 'WELCOME10',
        type: 'percent',
        value: 10,
        baseAmount: 696600,
        discountAmount: 69660,
        payableAmount: 626940,
      });
    });

    it('rejects the retired 3-month term before reading a code', async () => {
      const ctx = setup();
      ctx.prisma.subscriptionPlan.findFirst.mockResolvedValue(
        planRow({ key: 'plus', price: 129000, sortOrder: 2 }),
      );

      const failure = ctx.service.validateDiscount(userId, {
        code: 'WELCOME10',
        planKey: 'plus',
        durationInMonths: 3,
      } as never);

      // The quote path has the same catalogue guard as purchase: a withdrawn
      // term never reaches the code lookup or returns a base amount.
      await expect(failure).rejects.toThrow('subscription.duration_invalid');
      expect(ctx.prisma.discountCode.findUnique).not.toHaveBeenCalled();
    });

    it('reports an unknown plan as absent without reading a code', async () => {
      const ctx = setup();
      ctx.prisma.subscriptionPlan.findFirst.mockResolvedValue(null);

      const failure = ctx.service.validateDiscount(userId, {
        code: 'WELCOME10',
        planKey: 'plus',
        durationInMonths: 6,
      } as never);

      await expect(failure).rejects.toThrow('subscription.plan_not_found');
      expect(ctx.prisma.discountCode.findUnique).not.toHaveBeenCalled();
    });

    it('rejects a used-up code', async () => {
      const ctx = setup();
      ctx.prisma.subscriptionPlan.findFirst.mockResolvedValue(
        planRow({ key: 'plus', price: 129000, sortOrder: 2 }),
      );
      ctx.prisma.discountCode.findUnique.mockResolvedValue(
        discountRow({ maxUses: 1, usedCount: 1 }),
      );

      const failure = ctx.service.validateDiscount(userId, {
        code: 'WELCOME10',
        planKey: 'plus',
        durationInMonths: 6,
      } as never);

      await expect(failure).rejects.toThrow('subscription.discount_used_up');
    });

    it('rejects an order-only code as a subscription discount', async () => {
      const ctx = setup();
      ctx.prisma.subscriptionPlan.findFirst.mockResolvedValue(
        planRow({ key: 'plus', price: 129000, sortOrder: 2 }),
      );
      // #197: the code exists and is live, but it is scoped to orders.
      ctx.prisma.discountCode.findUnique.mockResolvedValue(
        discountRow({ applicableToOrders: true }),
      );

      const failure = ctx.service.validateDiscount(userId, {
        code: 'WELCOME10',
        planKey: 'plus',
        durationInMonths: 6,
      } as never);

      await expect(failure).rejects.toThrow('subscription.discount_invalid');
    });
  });

  describe('admin discount CRUD', () => {
    it('pages discounts newest-first and maps each row', async () => {
      const ctx = setup();
      ctx.prisma.discountCode.findMany.mockResolvedValue([
        discountRow({ expiresAt: new Date('2026-12-31T00:00:00.000Z') }),
      ]);
      ctx.prisma.discountCode.count.mockResolvedValue(1);

      const result = await ctx.service.listDiscounts({ page: 2, limit: 5 });

      expect(ctx.prisma.discountCode.findMany).toHaveBeenCalledWith({
        orderBy: { createdAt: 'desc' },
        skip: 5,
        take: 5,
      });
      expect(ctx.prisma.discountCode.count).toHaveBeenCalledWith();
      expect(result).toMatchObject({ total: 1, page: 2, limit: 5 });
      expect(result.items).toEqual([
        {
          id: discountId,
          code: 'WELCOME10',
          type: 'percent',
          value: 10,
          maxUses: null,
          usedCount: 0,
          expiresAt: new Date('2026-12-31T00:00:00.000Z').toISOString(),
          applicablePlans: [],
          applicableToOrders: false,
          isActive: true,
        },
      ]);
    });

    it('answers one discount in wire shape', async () => {
      const ctx = setup();
      ctx.prisma.discountCode.findUnique.mockResolvedValue(discountRow());

      const result = await ctx.service.getDiscount(discountId);

      expect(ctx.prisma.discountCode.findUnique).toHaveBeenCalledWith({
        where: { id: discountId },
      });
      expect(result).toMatchObject({ id: discountId, code: 'WELCOME10' });
    });

    it('reports an unknown code as absent', async () => {
      const ctx = setup();
      ctx.prisma.discountCode.findUnique.mockResolvedValue(null);

      const failure = ctx.service.getDiscount(discountId);

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('subscription.discount_not_found');
    });

    it('reports a malformed id as absent without querying', async () => {
      const ctx = setup();

      const failure = ctx.service.getDiscount('not-a-uuid');

      await expect(failure).rejects.toThrow('subscription.discount_not_found');
      expect(ctx.prisma.discountCode.findUnique).not.toHaveBeenCalled();
    });

    it('normalises the code and fills discount defaults', async () => {
      const ctx = setup();
      ctx.prisma.discountCode.findUnique.mockResolvedValue(null);
      ctx.prisma.discountCode.create.mockResolvedValue(
        discountRow({ code: 'SAVE20', value: 20 }),
      );

      const result = await ctx.service.createDiscount({
        code: '  save20 ',
        type: 'percent',
        value: 20,
      } as never);

      // Lookup and write both use the trimmed upper-cased code.
      expect(ctx.prisma.discountCode.findUnique).toHaveBeenCalledWith({
        where: { code: 'SAVE20' },
      });
      expect(ctx.prisma.discountCode.create).toHaveBeenCalledWith({
        data: {
          code: 'SAVE20',
          type: 'percent',
          value: 20,
          maxUses: null,
          usedCount: 0,
          expiresAt: null,
          applicablePlans: [],
          applicableToOrders: false,
          isActive: true,
        },
      });
      expect(result).toMatchObject({ id: discountId, code: 'SAVE20' });
    });

    it('refuses a fractional amount on create before writing', async () => {
      const ctx = setup();

      const failure = ctx.service.createDiscount({
        code: 'SAVE20',
        type: 'amount',
        value: 1000.5,
      } as never);

      await expect(failure).rejects.toBeInstanceOf(BadRequestException);
      await expect(failure).rejects.toThrow(
        'subscription.discount_amount_value_invalid',
      );
      expect(ctx.prisma.discountCode.create).not.toHaveBeenCalled();
    });

    it('refuses a duplicate code and creates nothing', async () => {
      const ctx = setup();
      ctx.prisma.discountCode.findUnique.mockResolvedValue(discountRow());

      const failure = ctx.service.createDiscount({
        code: 'welcome10',
        type: 'percent',
        value: 10,
      } as never);

      await expect(failure).rejects.toBeInstanceOf(ConflictException);
      await expect(failure).rejects.toThrow(
        'subscription.discount_code_exists',
      );
      expect(ctx.prisma.discountCode.create).not.toHaveBeenCalled();
    });

    it('maps a unique collision on insert to the same 409 key', async () => {
      const ctx = setup();
      ctx.prisma.discountCode.findUnique.mockResolvedValue(null);
      ctx.prisma.discountCode.create.mockRejectedValue({
        code: 'P2002',
        meta: { target: ['code'] },
      });

      const failure = ctx.service.createDiscount({
        code: 'welcome10',
        type: 'percent',
        value: 10,
      } as never);

      await expect(failure).rejects.toBeInstanceOf(ConflictException);
      await expect(failure).rejects.toThrow(
        'subscription.discount_code_exists',
      );
    });

    it('reports an unknown discount as absent before any lookup or write', async () => {
      const ctx = setup();
      ctx.prisma.discountCode.findUnique.mockResolvedValue(null);

      const failure = ctx.service.updateDiscount({ id: discountId } as never);

      await expect(failure).rejects.toThrow('subscription.discount_not_found');
      // No row, so no clash lookup and nothing to persist.
      expect(ctx.prisma.discountCode.findUnique).toHaveBeenCalledTimes(1);
      expect(ctx.prisma.discountCode.update).not.toHaveBeenCalled();
    });

    it('refuses a fractional value against a stored amount code even when only value is sent', async () => {
      const ctx = setup();
      ctx.prisma.discountCode.findUnique.mockResolvedValue(
        discountRow({ type: 'amount', value: 1000 }),
      );

      const failure = ctx.service.updateDiscount({
        id: discountId,
        value: 1000.5,
      } as never);

      await expect(failure).rejects.toBeInstanceOf(BadRequestException);
      await expect(failure).rejects.toThrow(
        'subscription.discount_amount_value_invalid',
      );
      // The stored type made the pair invalid: no rename lookup, no write.
      expect(ctx.prisma.discountCode.findUnique).toHaveBeenCalledTimes(1);
      expect(ctx.prisma.discountCode.update).not.toHaveBeenCalled();
    });

    it('refuses a rename onto a taken code and saves nothing', async () => {
      const ctx = setup();
      ctx.prisma.discountCode.findUnique
        .mockResolvedValueOnce(discountRow({ code: 'OLD' }))
        .mockResolvedValueOnce(discountRow({ code: 'NEW' }));

      const failure = ctx.service.updateDiscount({
        id: discountId,
        code: ' new ',
      } as never);

      await expect(failure).rejects.toBeInstanceOf(ConflictException);
      await expect(failure).rejects.toThrow(
        'subscription.discount_code_exists',
      );
      expect(ctx.prisma.discountCode.update).not.toHaveBeenCalled();
    });

    it('renames the code normalised and patches only the fields sent', async () => {
      const ctx = setup();
      ctx.prisma.discountCode.findUnique
        .mockResolvedValueOnce(discountRow({ code: 'OLD' }))
        .mockResolvedValueOnce(null);
      ctx.prisma.discountCode.update.mockResolvedValue(
        discountRow({ code: 'NEW10', value: 25, isActive: false }),
      );

      const result = await ctx.service.updateDiscount({
        id: discountId,
        code: '  new10 ',
        value: 25,
        isActive: false,
      } as never);

      expect(ctx.prisma.discountCode.update).toHaveBeenCalledWith({
        where: { id: discountId },
        data: { code: 'NEW10', value: 25, isActive: false },
      });
      expect(result).toMatchObject({
        id: discountId,
        code: 'NEW10',
        value: 25,
      });
    });

    it('keeps the same code without a clash lookup', async () => {
      const ctx = setup();
      ctx.prisma.discountCode.findUnique.mockResolvedValue(
        discountRow({ code: 'WELCOME10' }),
      );
      ctx.prisma.discountCode.update.mockResolvedValue(
        discountRow({ value: 15 }),
      );

      await ctx.service.updateDiscount({
        id: discountId,
        code: ' welcome10 ',
        value: 15,
      } as never);

      // Normalised back to itself, so no other row can own it: no lookup.
      expect(ctx.prisma.discountCode.findUnique).toHaveBeenCalledTimes(1);
      expect(ctx.prisma.discountCode.update).toHaveBeenCalledWith({
        where: { id: discountId },
        data: { code: 'WELCOME10', value: 15 },
      });
    });

    it('stores expiry as a date and clears it on an empty value', async () => {
      const ctx = setup();
      ctx.prisma.discountCode.findUnique.mockResolvedValue(discountRow());
      ctx.prisma.discountCode.update.mockResolvedValue(discountRow());

      await ctx.service.updateDiscount({
        id: discountId,
        expiresAt: '2026-12-31T00:00:00.000Z',
      } as never);
      await ctx.service.updateDiscount({
        id: discountId,
        expiresAt: '',
      } as never);

      expect(ctx.prisma.discountCode.update).toHaveBeenNthCalledWith(1, {
        where: { id: discountId },
        data: { expiresAt: new Date('2026-12-31T00:00:00.000Z') },
      });
      expect(ctx.prisma.discountCode.update).toHaveBeenNthCalledWith(2, {
        where: { id: discountId },
        data: { expiresAt: null },
      });
    });

    it('maps a unique collision on update to the same 409 key', async () => {
      const ctx = setup();
      ctx.prisma.discountCode.findUnique
        .mockResolvedValueOnce(discountRow({ code: 'OLD' }))
        .mockResolvedValueOnce(null);
      ctx.prisma.discountCode.update.mockRejectedValue({
        code: 'P2002',
        meta: { target: ['code'] },
      });

      const failure = ctx.service.updateDiscount({
        id: discountId,
        code: 'NEW10',
      } as never);

      await expect(failure).rejects.toBeInstanceOf(ConflictException);
      await expect(failure).rejects.toThrow(
        'subscription.discount_code_exists',
      );
    });

    it('maps a vanished row on update to the 404 key', async () => {
      const ctx = setup();
      ctx.prisma.discountCode.findUnique.mockResolvedValue(discountRow());
      ctx.prisma.discountCode.update.mockRejectedValue({ code: 'P2025' });

      const failure = ctx.service.updateDiscount({
        id: discountId,
        value: 25,
      } as never);

      await expect(failure).rejects.toThrow('subscription.discount_not_found');
    });

    it('deletes one discount and answers nothing', async () => {
      const ctx = setup();
      ctx.prisma.discountCode.deleteMany.mockResolvedValue({ count: 1 });

      const result = await ctx.service.deleteDiscount(discountId);

      expect(ctx.prisma.discountCode.deleteMany).toHaveBeenCalledWith({
        where: { id: discountId },
      });
      expect(result).toBeUndefined();
    });

    it('reports an unknown discount as absent', async () => {
      const ctx = setup();
      ctx.prisma.discountCode.deleteMany.mockResolvedValue({ count: 0 });

      const failure = ctx.service.deleteDiscount(discountId);

      await expect(failure).rejects.toThrow('subscription.discount_not_found');
    });

    it('reports a malformed id as absent without deleting', async () => {
      const ctx = setup();

      const failure = ctx.service.deleteDiscount('not-a-uuid');

      await expect(failure).rejects.toThrow('subscription.discount_not_found');
      expect(ctx.prisma.discountCode.deleteMany).not.toHaveBeenCalled();
    });
  });
});
