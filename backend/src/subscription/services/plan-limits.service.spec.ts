import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { PlanLimitExceededException } from '../exceptions/plan-limit-exceeded.exception';
import {
  LIMIT_COUNTERS,
  LIMIT_FEATURES,
  PlanLimitsService,
  currentMonthUtc,
  type LimitCounter,
} from './plan-limits.service';

const userId = randomUUID();
const danglingPlanId = randomUUID();
const plusPlanId = randomUUID();
const freePlanId = randomUUID();

/** `expect.any` is typed `any`; keep the matcher's static type `unknown`. */
const anyValue = (type: unknown): unknown => expect.any(type);

/** Every numeric limit unlimited, every capability on: پرو's promise. */
function planRow(overrides: Record<string, unknown> = {}) {
  return {
    id: plusPlanId,
    key: 'plus',
    name: 'پلاس',
    description: 'سفارش‌دهی، انبار و رسپی، هوش مصنوعی',
    price: 129000,
    sortOrder: 2,
    isActive: true,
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

/** پرو one step above the default `plus` fixture: the upgrade a denial names. */
function proPlanRow(overrides: Record<string, unknown> = {}) {
  return planRow({
    id: randomUUID(),
    key: 'pro',
    name: 'پرو',
    description: 'سقف‌های بالاتر، همه‌چیز نامحدود',
    price: 249000,
    sortOrder: 3,
    ...overrides,
  });
}

/** رایگان: a zero allowance and a denied capability, never an unlimited one. */
function freePlanRow(overrides: Record<string, unknown> = {}) {
  return planRow({
    id: freePlanId,
    key: 'free',
    name: 'رایگان',
    description: 'فقط تعریف منو',
    price: 0,
    sortOrder: 1,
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
    ...overrides,
  });
}

/** The Prisma `where` shape the plan lookups use. */
interface PlanWhere {
  id?: string;
  key?: string;
  isActive?: boolean;
  sortOrder?: { gt?: number };
}

interface PlanArgs {
  where?: PlanWhere;
  orderBy?: { sortOrder?: 'asc' | 'desc' };
}

/**
 * A plan lookup that honours the filter the way the database would, so a wrong
 * filter (a missing `isActive`, a wrong key) fails the test instead of being
 * mocked into agreement. `orderBy` is honoured too — `requiredPlanFor` relies
 * on it to name the cheapest upgrade.
 */
function fakePlanFindFirst(rows: Array<Record<string, unknown>>) {
  return jest.fn((args: PlanArgs = {}) => {
    const where = args.where ?? {};
    const matches = (row: Record<string, unknown>) => {
      if (where.key !== undefined) return row.key === where.key;
      if (where.id !== undefined) {
        if (row.id !== where.id) return false;
        return where.isActive === undefined || row.isActive === where.isActive;
      }
      if (where.isActive !== undefined && row.isActive !== where.isActive) {
        return false;
      }
      const gt = where.sortOrder?.gt;
      if (gt !== undefined && !((row.sortOrder as number) > gt)) return false;
      return true;
    };
    const ranked = rows.filter(matches);
    if (args.orderBy?.sortOrder === 'asc') {
      ranked.sort((a, b) => (a.sortOrder as number) - (b.sortOrder as number));
    }
    return Promise.resolve(ranked[0] ?? null);
  });
}

/**
 * The by-id lookup `resolvePlan` uses for the owner's referenced plan.
 *
 * A row is returned by id whether or not it is still on sale: `isActive` is
 * "is this plan offered", never "does this reference still apply", so a mock
 * that filtered on it would hide exactly the bug this spec pins.
 */
function fakePlanFindUnique(rows: Array<Record<string, unknown>>) {
  return jest.fn((args: { where?: { id?: string } } = {}) => {
    const id = args.where?.id;
    return Promise.resolve(rows.find((row) => row.id === id) ?? null);
  });
}

interface UsageCounts {
  menus?: number;
  categories?: number;
  items?: number;
  employees?: number;
  cashRegisters?: number;
  aiRequestsThisMonth?: number;
  storageBytes?: number;
}

/**
 * `usage` defaults to an empty tenant so a test that is not about counting
 * still gets a working `usageFor`; every field is overridden explicitly by the
 * tests that are about it.
 */
function setup(usage: UsageCounts = {}) {
  const prisma = {
    user: {
      findUnique: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    subscriptionPlan: { findFirst: jest.fn(), findUnique: jest.fn() },
    menu: { count: jest.fn() },
    category: { count: jest.fn() },
    item: { count: jest.fn() },
    employee: { count: jest.fn() },
    cashRegister: { count: jest.fn() },
    aiUsage: {
      findUnique: jest.fn(),
      upsert: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    media: { aggregate: jest.fn() },
  };
  const i18n = { t: jest.fn((key: string) => key) };
  const service = new PlanLimitsService(prisma as never, i18n as never);

  prisma.menu.count.mockResolvedValue(usage.menus ?? 0);
  prisma.category.count.mockResolvedValue(usage.categories ?? 0);
  prisma.item.count.mockResolvedValue(usage.items ?? 0);
  prisma.employee.count.mockResolvedValue(usage.employees ?? 0);
  prisma.cashRegister.count.mockResolvedValue(usage.cashRegisters ?? 0);
  prisma.aiUsage.findUnique.mockResolvedValue({
    count: usage.aiRequestsThisMonth ?? 0,
  });
  prisma.media.aggregate.mockResolvedValue({
    _sum: { size: usage.storageBytes ?? 0 },
  });

  return { service, prisma, i18n };
}

type Ctx = ReturnType<typeof setup>;

/** The owner points at `doc`; `higher` rows sit above it in the catalogue. */
function onActivePlan(
  ctx: Ctx,
  doc: Record<string, unknown> = planRow(),
  higher: Array<Record<string, unknown>> = [],
) {
  ctx.prisma.user.findUnique.mockResolvedValue({ currentPlanId: doc.id });
  // The referenced plan is read by id alone; only the upgrade search below
  // filters on `isActive` and orders by `sortOrder`.
  ctx.prisma.subscriptionPlan.findUnique.mockImplementation(
    fakePlanFindUnique([doc, ...higher]),
  );
  ctx.prisma.subscriptionPlan.findFirst.mockImplementation(
    fakePlanFindFirst(higher),
  );
  return doc;
}

/** The owner has no plan at all, so the seeded رایگان row answers. */
function onFreeFallback(
  ctx: Ctx,
  free: Record<string, unknown> = freePlanRow(),
) {
  ctx.prisma.user.findUnique.mockResolvedValue({ currentPlanId: null });
  ctx.prisma.subscriptionPlan.findFirst.mockImplementation(
    fakePlanFindFirst([free]),
  );
  return free;
}

/**
 * Runs a gate that is expected to deny and hands back the typed refusal, so
 * the test can assert on `requiredPlan` as well as the error shape.
 */
async function denial(
  attempt: Promise<unknown>,
): Promise<PlanLimitExceededException> {
  try {
    await attempt;
  } catch (error) {
    return error as PlanLimitExceededException;
  }
  throw new Error('expected the gate to deny the create');
}

/** Usage with every counter at zero except `counter`, which sits at `n`. */
function usageWith(counter: LimitCounter, n: number): UsageCounts {
  const usage: UsageCounts = {
    menus: 0,
    categories: 0,
    items: 0,
    employees: 0,
    cashRegisters: 0,
    aiRequestsThisMonth: 0,
    storageBytes: 0,
  };
  usage[counter] = n;
  return usage;
}

/** No usage query may run: the gate answered from the plan alone. */
function expectNoUsageQueries(ctx: Ctx) {
  expect(ctx.prisma.menu.count).not.toHaveBeenCalled();
  expect(ctx.prisma.category.count).not.toHaveBeenCalled();
  expect(ctx.prisma.item.count).not.toHaveBeenCalled();
  expect(ctx.prisma.employee.count).not.toHaveBeenCalled();
  expect(ctx.prisma.cashRegister.count).not.toHaveBeenCalled();
  expect(ctx.prisma.aiUsage.findUnique).not.toHaveBeenCalled();
  expect(ctx.prisma.media.aggregate).not.toHaveBeenCalled();
}

/** `currentMonthUtc` at an instant, for pinning the calendar month. */
function monthAt(isoInstant: string): string {
  return currentMonthUtc(new Date(isoInstant));
}

describe('currentMonthUtc', () => {
  it('formats the UTC calendar month as YYYY-MM', () => {
    expect(monthAt('2026-03-09T00:30:00.000Z')).toBe('2026-03');
  });

  it('pads a single-digit month and never runs two digits together', () => {
    expect(monthAt('2026-01-15T12:00:00.000Z')).toBe('2026-01');
    expect(monthAt('2026-12-31T23:59:59.999Z')).toBe('2026-12');
  });

  it('reads UTC, so an evening in Tehran is still the same month', () => {
    // 2026-02-28T21:00Z is already 2026-03-01 in Tehran (+03:30). The counter
    // must roll over with UTC, or one tenant's month is an hour long.
    expect(monthAt('2026-02-28T21:00:00.000Z')).toBe('2026-02');
  });
});

describe('limit vocabulary', () => {
  it('counts only the five entities a create gate can guard', () => {
    expect(LIMIT_COUNTERS).toEqual([
      'menus',
      'categories',
      'items',
      'employees',
      'cashRegisters',
    ]);
  });

  it('gates the five capability flags separately, since a flag is not a count', () => {
    expect(LIMIT_FEATURES).toEqual([
      'orders',
      'inventory',
      'receipts',
      'ai',
      'loyalty',
    ]);
  });
});

describe('PlanLimitsService', () => {
  describe('resolvePlan', () => {
    it('returns the referenced plan as-is when it is active', async () => {
      const ctx = setup();
      const doc = onActivePlan(ctx);

      const resolved = await ctx.service.resolvePlan(userId);

      expect(resolved.id).toBe(doc.id);
      expect(resolved.limits.orders).toBe(true);
      expect(ctx.prisma.user.findUnique).toHaveBeenCalledWith({
        where: { id: userId },
        select: { currentPlanId: true, subscriptionEndDate: true },
      });
      // Only the two plan fields are read: the phone number and the password
      // hash have no business travelling to a limit check.
      expect(ctx.prisma.subscriptionPlan.findUnique).toHaveBeenCalledWith({
        where: { id: plusPlanId },
      });
      // A valid reference never falls through to the seeded plan.
      expect(ctx.prisma.subscriptionPlan.findFirst).not.toHaveBeenCalled();
    });

    it('falls back to the seeded free plan when the owner has no plan', async () => {
      const ctx = setup();
      const free = onFreeFallback(ctx);

      const resolved = await ctx.service.resolvePlan(userId);

      expect(resolved.id).toBe(free.id);
      expect(ctx.prisma.subscriptionPlan.findFirst).toHaveBeenCalledWith({
        where: { key: 'free' },
      });
    });

    it('falls back to the free plan when the user does not exist', async () => {
      const ctx = setup();
      ctx.prisma.user.findUnique.mockResolvedValue(null);
      ctx.prisma.subscriptionPlan.findFirst.mockImplementation(
        fakePlanFindFirst([freePlanRow()]),
      );

      const resolved = await ctx.service.resolvePlan(userId);

      expect(resolved.id).toBe(freePlanId);
      expect(ctx.prisma.subscriptionPlan.findFirst).toHaveBeenCalledWith({
        where: { key: 'free' },
      });
    });

    it('falls back to the free plan when the reference dangles', async () => {
      const ctx = setup();
      ctx.prisma.user.findUnique.mockResolvedValue({
        currentPlanId: danglingPlanId,
      });
      ctx.prisma.subscriptionPlan.findUnique.mockResolvedValue(null);
      ctx.prisma.subscriptionPlan.findFirst.mockImplementation(
        fakePlanFindFirst([freePlanRow()]),
      );

      const resolved = await ctx.service.resolvePlan(userId);

      expect(resolved.id).toBe(freePlanId);
      expect(ctx.prisma.subscriptionPlan.findFirst).toHaveBeenLastCalledWith({
        where: { key: 'free' },
      });
    });

    it('treats a malformed reference as absent, never as a query', async () => {
      const ctx = setup();
      ctx.prisma.user.findUnique.mockResolvedValue({
        currentPlanId: 'not-a-uuid',
      });
      ctx.prisma.subscriptionPlan.findFirst.mockImplementation(
        fakePlanFindFirst([freePlanRow()]),
      );

      const resolved = await ctx.service.resolvePlan(userId);

      // PostgreSQL would raise 22P02 for `where: { id: 'not-a-uuid' }`; the
      // format check turns a dangling legacy value into the free fallback.
      expect(resolved.id).toBe(freePlanId);
      expect(ctx.prisma.subscriptionPlan.findUnique).not.toHaveBeenCalled();
      expect(ctx.prisma.subscriptionPlan.findFirst).toHaveBeenCalledTimes(1);
      expect(ctx.prisma.subscriptionPlan.findFirst).toHaveBeenCalledWith({
        where: { key: 'free' },
      });
    });

    it('keeps a retired plan’s limits while the paid term is unexpired', async () => {
      const ctx = setup();
      const retired = planRow({ isActive: false });
      const free = freePlanRow();
      ctx.prisma.user.findUnique.mockResolvedValue({
        currentPlanId: retired.id,
        subscriptionEndDate: new Date(Date.now() + 10 * 86400000),
      });
      ctx.prisma.subscriptionPlan.findUnique.mockImplementation(
        fakePlanFindUnique([retired, free]),
      );
      ctx.prisma.subscriptionPlan.findFirst.mockImplementation(
        fakePlanFindFirst([free]),
      );

      const resolved = await ctx.service.resolvePlan(userId);

      // `isActive` only says the plan is no longer offered: the owner paid for
      // this term and must keep its ceilings until the end date.
      expect(resolved.id).toBe(retired.id);
      expect(resolved.limits.orders).toBe(true);
      expect(ctx.prisma.subscriptionPlan.findUnique).toHaveBeenCalledWith({
        where: { id: retired.id },
      });
      // Nothing expired, so no downgrade is written and no fallback is read.
      expect(ctx.prisma.user.updateMany).not.toHaveBeenCalled();
      expect(ctx.prisma.subscriptionPlan.findFirst).not.toHaveBeenCalled();
    });

    it('downgrades an inactive plan to free once its term and grace are over', async () => {
      const ctx = setup();
      const retired = planRow({ isActive: false });
      const free = freePlanRow();
      ctx.prisma.user.findUnique.mockResolvedValue({
        currentPlanId: retired.id,
        subscriptionEndDate: new Date(Date.now() - 4 * 86400000),
      });
      ctx.prisma.subscriptionPlan.findUnique.mockImplementation(
        fakePlanFindUnique([retired, free]),
      );
      ctx.prisma.subscriptionPlan.findFirst.mockImplementation(
        fakePlanFindFirst([free]),
      );

      const resolved = await ctx.service.resolvePlan(userId);

      // The same owner after expiry resolves رایگان, and the downgrade is
      // persisted so the next request does not repeat the paid lookup.
      expect(resolved.id).toBe(free.id);
      expect(ctx.prisma.user.updateMany).toHaveBeenCalledWith({
        where: {
          id: userId,
          currentPlanId: retired.id,
          subscriptionEndDate: { lt: anyValue(Date) },
        },
        data: {
          currentPlanId: free.id,
          subscriptionStartDate: null,
          subscriptionEndDate: null,
        },
      });
    });

    it('falls back to free for a retired plan with no recorded term', async () => {
      const ctx = setup();
      const retired = planRow({ isActive: false });
      const free = freePlanRow();
      ctx.prisma.user.findUnique.mockResolvedValue({
        currentPlanId: retired.id,
        subscriptionEndDate: null,
      });
      ctx.prisma.subscriptionPlan.findUnique.mockImplementation(
        fakePlanFindUnique([retired, free]),
      );
      ctx.prisma.subscriptionPlan.findFirst.mockImplementation(
        fakePlanFindFirst([free]),
      );

      const resolved = await ctx.service.resolvePlan(userId);

      // With no end date there is no paid term to grandfather, so a retired
      // plan must not keep enforcing its limits indefinitely.
      expect(resolved.id).toBe(free.id);
      expect(ctx.prisma.subscriptionPlan.findFirst).toHaveBeenLastCalledWith({
        where: { key: 'free' },
      });
      // A read-only fallback: the user row is only rewritten on expiry.
      expect(ctx.prisma.user.updateMany).not.toHaveBeenCalled();
    });

    it('keeps the paid plan inside the grace window after the end date', async () => {
      const ctx = setup();
      // Two days past the end date: still inside the three-day renewal window.
      const justExpired = new Date(Date.now() - 2 * 86400000);
      ctx.prisma.user.findUnique.mockResolvedValue({
        currentPlanId: plusPlanId,
        subscriptionEndDate: justExpired,
      });
      ctx.prisma.subscriptionPlan.findUnique.mockImplementation(
        fakePlanFindUnique([planRow(), freePlanRow()]),
      );

      const resolved = await ctx.service.resolvePlan(userId);

      // Renewal is manual: the owner keeps the paid limits while they can
      // still pay, and nothing is persisted as a downgrade yet.
      expect(resolved.id).toBe(plusPlanId);
      expect(ctx.prisma.user.updateMany).not.toHaveBeenCalled();
    });

    it('downgrades only once the three-day grace period is over', async () => {
      const ctx = setup();
      const pastGrace = new Date(Date.now() - 4 * 86400000);
      ctx.prisma.user.findUnique.mockResolvedValue({
        currentPlanId: plusPlanId,
        subscriptionEndDate: pastGrace,
      });
      ctx.prisma.subscriptionPlan.findUnique.mockImplementation(
        fakePlanFindUnique([planRow(), freePlanRow()]),
      );
      ctx.prisma.subscriptionPlan.findFirst.mockImplementation(
        fakePlanFindFirst([freePlanRow()]),
      );

      const resolved = await ctx.service.resolvePlan(userId);

      expect(resolved.id).toBe(freePlanId);
      expect(ctx.prisma.user.updateMany).toHaveBeenCalledWith({
        where: {
          id: userId,
          currentPlanId: plusPlanId,
          subscriptionEndDate: { lt: anyValue(Date) },
        },
        data: {
          currentPlanId: freePlanId,
          subscriptionStartDate: null,
          subscriptionEndDate: null,
        },
      });
    });

    it('downgrades an expired paid plan to free and persists it', async () => {
      const ctx = setup();
      const expired = new Date('2026-01-01T00:00:00.000Z');
      ctx.prisma.user.findUnique.mockResolvedValue({
        currentPlanId: plusPlanId,
        subscriptionEndDate: expired,
      });
      ctx.prisma.subscriptionPlan.findUnique.mockImplementation(
        fakePlanFindUnique([planRow(), freePlanRow()]),
      );
      ctx.prisma.subscriptionPlan.findFirst.mockImplementation(
        fakePlanFindFirst([freePlanRow()]),
      );

      const resolved = await ctx.service.resolvePlan(userId);

      expect(resolved.id).toBe(freePlanId);
      // The downgrade is conditional on the exact expired state that was read:
      // a plan activated between read and write cannot be cleared.
      expect(ctx.prisma.user.updateMany).toHaveBeenCalledWith({
        where: {
          id: userId,
          currentPlanId: plusPlanId,
          subscriptionEndDate: { lt: anyValue(Date) },
        },
        data: {
          currentPlanId: freePlanId,
          subscriptionStartDate: null,
          subscriptionEndDate: null,
        },
      });
      expect(ctx.prisma.user.update).not.toHaveBeenCalled();
    });

    it('does not clear a plan activated between the read and the downgrade', async () => {
      const ctx = setup();
      const expired = new Date('2026-01-01T00:00:00.000Z');
      ctx.prisma.user.findUnique.mockResolvedValue({
        currentPlanId: plusPlanId,
        subscriptionEndDate: expired,
      });
      ctx.prisma.subscriptionPlan.findUnique.mockImplementation(
        fakePlanFindUnique([planRow(), freePlanRow()]),
      );
      ctx.prisma.subscriptionPlan.findFirst.mockImplementation(
        fakePlanFindFirst([freePlanRow()]),
      );
      // verify committed a fresh paid term after resolvePlan read the stale row:
      // the conditional update matches no row.
      ctx.prisma.user.updateMany.mockResolvedValue({ count: 0 });

      const resolved = await ctx.service.resolvePlan(userId);

      // The caller still gets the safe free-plan limits for this request, but
      // the freshly activated user row is untouched.
      expect(resolved.id).toBe(freePlanId);
      expect(ctx.prisma.user.updateMany).toHaveBeenCalledWith({
        where: {
          id: userId,
          currentPlanId: plusPlanId,
          subscriptionEndDate: { lt: anyValue(Date) },
        },
        data: {
          currentPlanId: freePlanId,
          subscriptionStartDate: null,
          subscriptionEndDate: null,
        },
      });
      expect(ctx.prisma.user.update).not.toHaveBeenCalled();
    });

    it('resolves and downgrades through the caller’s transaction when one is open (#322)', async () => {
      const ctx = setup();
      const expired = new Date('2026-01-01T00:00:00.000Z');
      const tx = {
        user: {
          findUnique: jest.fn().mockResolvedValue({
            currentPlanId: plusPlanId,
            subscriptionEndDate: expired,
          }),
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
        subscriptionPlan: {
          findUnique: fakePlanFindUnique([planRow(), freePlanRow()]),
          findFirst: fakePlanFindFirst([freePlanRow()]),
        },
      };

      const resolved = await ctx.service.resolvePlan(userId, tx as never);

      expect(resolved.id).toBe(freePlanId);
      // Every read and the downgrade write join the open transaction; the
      // root client is never touched (a second connection could exhaust the
      // pool while the interactive transaction holds one).
      expect(tx.user.findUnique).toHaveBeenCalledTimes(1);
      expect(tx.user.updateMany).toHaveBeenCalledWith({
        where: {
          id: userId,
          currentPlanId: plusPlanId,
          subscriptionEndDate: { lt: anyValue(Date) },
        },
        data: {
          currentPlanId: freePlanId,
          subscriptionStartDate: null,
          subscriptionEndDate: null,
        },
      });
      expect(ctx.prisma.user.findUnique).not.toHaveBeenCalled();
      expect(ctx.prisma.subscriptionPlan.findFirst).not.toHaveBeenCalled();
      expect(ctx.prisma.subscriptionPlan.findUnique).not.toHaveBeenCalled();
      expect(ctx.prisma.user.updateMany).not.toHaveBeenCalled();
    });

    it('throws plan_not_found when even the free row is missing', async () => {
      const ctx = setup();
      ctx.prisma.user.findUnique.mockResolvedValue({ currentPlanId: null });
      ctx.prisma.subscriptionPlan.findFirst.mockResolvedValue(null);

      const failure = ctx.service.resolvePlan(userId);

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('subscription.plan_not_found');
      expect(ctx.i18n.t).toHaveBeenCalledWith('subscription.plan_not_found');
      // A read-only service: the failed resolution wrote nothing.
      expect(ctx.prisma.user.update).not.toHaveBeenCalled();
      expect(ctx.prisma.aiUsage.upsert).not.toHaveBeenCalled();
      expect(ctx.prisma.aiUsage.update).not.toHaveBeenCalled();
    });
  });

  describe('assertCanCreate', () => {
    it('rejects a zero allowance with the unified limit error, without counting anything', async () => {
      const ctx = setup();
      onActivePlan(ctx, planRow({ menus: 0 }), [proPlanRow()]);

      const attempt = ctx.service.assertCanCreate(userId, 'menus');

      await expect(attempt).rejects.toBeInstanceOf(PlanLimitExceededException);
      await expect(attempt).rejects.toThrow('subscription.plan_limit_exceeded');
      // A zero allowance denies the capability, so the tenant's own usage is
      // never read — and the refusal names the upgrade that would unlock it.
      expectNoUsageQueries(ctx);
      const err = await denial(attempt);
      expect(err.requiredPlan).toBe('pro');
      // The gate is a gate, not a write: nothing was consumed to find out.
      expect(ctx.prisma.aiUsage.upsert).not.toHaveBeenCalled();
      expect(ctx.prisma.aiUsage.update).not.toHaveBeenCalled();
    });

    it('rejects when one more entity would pass the limit, naming the upgrade', async () => {
      const ctx = setup({ menus: 1 });
      onActivePlan(ctx, planRow({ menus: 1 }), [proPlanRow()]);

      const attempt = ctx.service.assertCanCreate(userId, 'menus');

      await expect(attempt).rejects.toBeInstanceOf(PlanLimitExceededException);
      await expect(attempt).rejects.toThrow('subscription.plan_limit_exceeded');
      const err = await denial(attempt);
      expect(err.requiredPlan).toBe('pro');
      expect(ctx.prisma.aiUsage.upsert).not.toHaveBeenCalled();
      expect(ctx.prisma.aiUsage.update).not.toHaveBeenCalled();
    });

    it('sends requiredPlan null when the owner is already on the top plan', async () => {
      const ctx = setup({ menus: 5 });
      onActivePlan(ctx, proPlanRow({ menus: 5 }));

      const err = await denial(ctx.service.assertCanCreate(userId, 'menus'));

      expect(err).toBeInstanceOf(PlanLimitExceededException);
      expect(err.requiredPlan).toBeNull();
      // The upgrade lookup is an ordered first-above query, not an in-memory
      // scan of the catalogue.
      expect(ctx.prisma.subscriptionPlan.findFirst).toHaveBeenCalledWith({
        where: { isActive: true, sortOrder: { gt: 3 } },
        orderBy: { sortOrder: 'asc' },
      });
    });

    it('skips a retired higher plan when naming the upgrade', async () => {
      const ctx = setup({ menus: 1 });
      const retired = proPlanRow({ isActive: false });
      onActivePlan(ctx, planRow({ menus: 1 }), [retired]);

      const err = await denial(ctx.service.assertCanCreate(userId, 'menus'));

      // A retired row is not for sale, so it must never be named as the way
      // out — and with nothing above, the refusal carries null.
      expect(err.requiredPlan).toBeNull();
      expect(ctx.prisma.subscriptionPlan.findFirst).toHaveBeenCalledWith({
        where: { isActive: true, sortOrder: { gt: 2 } },
        orderBy: { sortOrder: 'asc' },
      });
    });

    it('allows the create that lands exactly on the limit', async () => {
      const ctx = setup({ items: 99 });
      onActivePlan(ctx, planRow({ items: 100 }));

      // 99 + 1 === 100 === the limit: still allowed, and the NEXT one is not.
      await expect(
        ctx.service.assertCanCreate(userId, 'items'),
      ).resolves.toBeUndefined();
    });

    it('counts nothing when the limit is unlimited', async () => {
      const ctx = setup();
      onActivePlan(ctx);

      await expect(
        ctx.service.assertCanCreate(userId, 'categories'),
      ).resolves.toBeUndefined();

      // Unlimited is answered from the plan alone: paying for count queries on
      // every پرو create is a cost with no gate behind it.
      expectNoUsageQueries(ctx);
      // One lookup (the plan itself) — the upgrade search never runs on allow.
      expect(ctx.prisma.subscriptionPlan.findUnique).toHaveBeenCalledTimes(1);
      expect(ctx.prisma.subscriptionPlan.findFirst).not.toHaveBeenCalled();
    });

    it('counts employees and cashRegisters against the plan ceiling', async () => {
      const ctx = setup();
      onActivePlan(ctx, planRow({ employees: 2, cashRegisters: 2 }));
      ctx.prisma.employee.count.mockResolvedValue(0);
      ctx.prisma.cashRegister.count.mockResolvedValue(0);

      await expect(
        ctx.service.assertCanCreate(userId, 'employees'),
      ).resolves.toBeUndefined();
      await expect(
        ctx.service.assertCanCreate(userId, 'cashRegisters'),
      ).resolves.toBeUndefined();

      expect(ctx.prisma.employee.count).toHaveBeenCalled();
      expect(ctx.prisma.cashRegister.count).toHaveBeenCalled();
    });

    it('still rejects a zero employee allowance before that count', async () => {
      const ctx = setup();
      onFreeFallback(ctx);

      const err = await denial(
        ctx.service.assertCanCreate(userId, 'employees'),
      );

      expect(err).toBeInstanceOf(PlanLimitExceededException);
      expect(err.message).toContain('subscription.plan_limit_exceeded');
      expectNoUsageQueries(ctx);
    });

    it('enforces the fallback plan for an owner who never chose one', async () => {
      const ctx = setup({ items: 100 });
      onFreeFallback(ctx);

      // رایگان allows 100 items and this tenant already has 100.
      const err = await denial(ctx.service.assertCanCreate(userId, 'items'));

      expect(err).toBeInstanceOf(PlanLimitExceededException);
      expect(err.requiredPlan).toBeNull();
    });

    describe.each([...LIMIT_COUNTERS])('counter %s', (counter) => {
      it('allows when the plan is unlimited, without counting', async () => {
        const ctx = setup();
        onActivePlan(ctx);

        await expect(
          ctx.service.assertCanCreate(userId, counter),
        ).resolves.toBeUndefined();

        expectNoUsageQueries(ctx);
      });

      it('denies a zero allowance without counting', async () => {
        const ctx = setup();
        onActivePlan(ctx, planRow({ [counter]: 0 }), [proPlanRow()]);

        const err = await denial(ctx.service.assertCanCreate(userId, counter));

        expect(err).toBeInstanceOf(PlanLimitExceededException);
        expect(err.message).toContain('subscription.plan_limit_exceeded');
        expect(err.requiredPlan).toBe('pro');
        expectNoUsageQueries(ctx);
        expect(ctx.prisma.aiUsage.upsert).not.toHaveBeenCalled();
        expect(ctx.prisma.aiUsage.update).not.toHaveBeenCalled();
      });

      it('allows below and exactly on the ceiling', async () => {
        const below = setup(usageWith(counter, 1));
        onActivePlan(below, planRow({ [counter]: 3 }), [proPlanRow()]);

        // 1 + 1 <= 3: room left, no refusal.
        await expect(
          below.service.assertCanCreate(userId, counter),
        ).resolves.toBeUndefined();

        const exact = setup(usageWith(counter, 2));
        onActivePlan(exact, planRow({ [counter]: 3 }), [proPlanRow()]);

        // 2 + 1 === 3 === the limit: still allowed, the NEXT one is not.
        await expect(
          exact.service.assertCanCreate(userId, counter),
        ).resolves.toBeUndefined();
      });

      it('denies above the ceiling with the upgrade target', async () => {
        const ctx = setup(usageWith(counter, 3));
        onActivePlan(ctx, planRow({ [counter]: 3 }), [proPlanRow()]);

        const err = await denial(ctx.service.assertCanCreate(userId, counter));

        // 3 + 1 > 3: no room left, and the refusal names the way out.
        expect(err).toBeInstanceOf(PlanLimitExceededException);
        expect(err.message).toContain('subscription.plan_limit_exceeded');
        expect(err.requiredPlan).toBe('pro');
        expect(ctx.prisma.aiUsage.upsert).not.toHaveBeenCalled();
        expect(ctx.prisma.aiUsage.update).not.toHaveBeenCalled();
      });
    });
  });

  describe('assertFeatureAllowed', () => {
    it('allows a capability the plan includes', async () => {
      const ctx = setup();
      onActivePlan(ctx);

      await expect(
        ctx.service.assertFeatureAllowed(userId, 'orders'),
      ).resolves.toBeUndefined();
    });

    it('rejects a capability the plan does not include, naming the upgrade', async () => {
      const ctx = setup();
      onActivePlan(ctx, planRow({ inventory: false }), [proPlanRow()]);

      const attempt = ctx.service.assertFeatureAllowed(userId, 'inventory');

      await expect(attempt).rejects.toBeInstanceOf(PlanLimitExceededException);
      await expect(attempt).rejects.toThrow('subscription.plan_limit_exceeded');
      const err = await denial(attempt);
      expect(err.requiredPlan).toBe('pro');
      // A flag gate reads the plan, never the tenant's counters.
      expectNoUsageQueries(ctx);
    });

    it('reads the fallback plan when the owner has no plan of their own', async () => {
      const ctx = setup();
      ctx.prisma.user.findUnique.mockResolvedValue({ currentPlanId: null });
      ctx.prisma.subscriptionPlan.findFirst.mockImplementation(
        fakePlanFindFirst([freePlanRow()]),
      );

      // رایگان carries `orders: false`; a default-to-allow would let a free
      // tenant take orders.
      const err = await denial(
        ctx.service.assertFeatureAllowed(userId, 'orders'),
      );

      expect(err).toBeInstanceOf(PlanLimitExceededException);
      expect(err.message).toContain('subscription.plan_limit_exceeded');
      expect(err.requiredPlan).toBeNull();
    });

    it('rejects the loyalty club on رایگان and names the upgrade', async () => {
      const ctx = setup();
      onFreeFallback(ctx);
      ctx.prisma.subscriptionPlan.findFirst.mockImplementation(
        fakePlanFindFirst([freePlanRow(), planRow()]),
      );

      const err = await denial(
        ctx.service.assertFeatureAllowed(userId, 'loyalty'),
      );

      expect(err).toBeInstanceOf(PlanLimitExceededException);
      expect(err.requiredPlan).toBe('plus');
    });
  });

  describe('isFeatureAllowed', () => {
    it('reports true for a capability the plan includes', async () => {
      const ctx = setup();
      onActivePlan(ctx);

      await expect(
        ctx.service.isFeatureAllowed(userId, 'loyalty'),
      ).resolves.toBe(true);
    });

    it('reports false instead of throwing when the plan lacks the capability', async () => {
      const ctx = setup();
      // The default `plus` fixture now carries loyalty, so deny it explicitly.
      onActivePlan(ctx, planRow({ loyalty: false }), [proPlanRow()]);

      // Non-throwing by contract: order completion must never fail for it.
      await expect(
        ctx.service.isFeatureAllowed(userId, 'loyalty'),
      ).resolves.toBe(false);
      expectNoUsageQueries(ctx);
    });

    it('reads the fallback plan when the owner has no plan of their own', async () => {
      const ctx = setup();
      onFreeFallback(ctx);

      await expect(
        ctx.service.isFeatureAllowed(userId, 'loyalty'),
      ).resolves.toBe(false);
    });

    it('forwards the caller’s transaction to the plan read (#322)', async () => {
      const ctx = setup();
      const doc = planRow({ loyalty: false });
      const tx = {
        user: {
          findUnique: jest.fn().mockResolvedValue({ currentPlanId: doc.id }),
        },
        subscriptionPlan: { findUnique: fakePlanFindUnique([doc]) },
      };

      await expect(
        ctx.service.isFeatureAllowed(userId, 'loyalty', tx as never),
      ).resolves.toBe(false);

      expect(tx.user.findUnique).toHaveBeenCalledWith({
        where: { id: userId },
        select: { currentPlanId: true, subscriptionEndDate: true },
      });
      expect(ctx.prisma.user.findUnique).not.toHaveBeenCalled();
      expect(ctx.prisma.subscriptionPlan.findFirst).not.toHaveBeenCalled();
      expect(ctx.prisma.subscriptionPlan.findUnique).not.toHaveBeenCalled();
    });
  });

  describe('consumeAiQuota', () => {
    it('rejects the request when the plan has no AI at all, without touching the counter', async () => {
      const ctx = setup();
      onFreeFallback(ctx);

      const failure = ctx.service.consumeAiQuota(userId);

      await expect(failure).rejects.toBeInstanceOf(ForbiddenException);
      await expect(failure).rejects.toThrow('subscription.plan_limit_exceeded');
      // A refused request must not create a counter row either.
      expect(ctx.prisma.aiUsage.upsert).not.toHaveBeenCalled();
      expect(ctx.prisma.aiUsage.update).not.toHaveBeenCalled();
    });

    it('returns without writing when the monthly quota is unlimited', async () => {
      const ctx = setup();
      onActivePlan(ctx, planRow({ aiRequestsPerMonth: null }));

      await expect(ctx.service.consumeAiQuota(userId)).resolves.toBeUndefined();

      expect(ctx.prisma.aiUsage.upsert).not.toHaveBeenCalled();
      expect(ctx.prisma.aiUsage.update).not.toHaveBeenCalled();
    });

    it('counts the request against the current UTC month, creating the row on first use', async () => {
      const ctx = setup();
      onActivePlan(ctx, planRow({ aiRequestsPerMonth: 100 }));
      ctx.prisma.aiUsage.upsert.mockResolvedValue({ count: 1 });

      await expect(ctx.service.consumeAiQuota(userId)).resolves.toBeUndefined();

      const month = currentMonthUtc();
      expect(ctx.prisma.aiUsage.upsert).toHaveBeenCalledWith({
        where: { userId_month: { userId, month } },
        create: { userId, month, count: 1 },
        update: { count: { increment: 1 } },
      });
      // Inside the quota, nothing is refunded.
      expect(ctx.prisma.aiUsage.update).not.toHaveBeenCalled();
    });

    it('allows the request that lands exactly on the monthly quota', async () => {
      const ctx = setup();
      onActivePlan(ctx, planRow({ aiRequestsPerMonth: 2 }));
      ctx.prisma.aiUsage.upsert.mockResolvedValue({ count: 2 });

      await expect(ctx.service.consumeAiQuota(userId)).resolves.toBeUndefined();
      expect(ctx.prisma.aiUsage.update).not.toHaveBeenCalled();
    });

    it('refunds the request that passes the quota and rejects it', async () => {
      const ctx = setup();
      onActivePlan(ctx, planRow({ aiRequestsPerMonth: 2 }));
      ctx.prisma.aiUsage.upsert.mockResolvedValue({ count: 3 });

      const failure = ctx.service.consumeAiQuota(userId);

      await expect(failure).rejects.toBeInstanceOf(ForbiddenException);
      await expect(failure).rejects.toThrow('subscription.ai_quota_exhausted');
      // Increment first, then refund: a gate that checked before incrementing
      // would let two concurrent requests both take the last unit.
      expect(ctx.prisma.aiUsage.update).toHaveBeenCalledWith({
        where: { userId_month: { userId, month: currentMonthUtc() } },
        data: { count: { decrement: 1 } },
      });
      expect(ctx.prisma.aiUsage.upsert).toHaveBeenCalledTimes(1);
    });
  });

  describe('refundAiQuota', () => {
    it('decrements one charge atomically, floored at zero by the where clause', async () => {
      const ctx = setup();
      ctx.prisma.aiUsage.updateMany.mockResolvedValue({ count: 1 });

      await expect(ctx.service.refundAiQuota(userId)).resolves.toBeUndefined();

      const month = currentMonthUtc();
      expect(ctx.prisma.aiUsage.updateMany).toHaveBeenCalledWith({
        where: { userId, month, count: { gt: 0 } },
        data: { count: { decrement: 1 } },
      });
      // No read-then-write: a concurrent charge cannot be overwritten.
      expect(ctx.prisma.aiUsage.findUnique).not.toHaveBeenCalled();
      expect(ctx.prisma.aiUsage.update).not.toHaveBeenCalled();
    });

    it('tolerates a month with no counter row at all', async () => {
      const ctx = setup();
      ctx.prisma.aiUsage.updateMany.mockResolvedValue({ count: 0 });

      await expect(ctx.service.refundAiQuota(userId)).resolves.toBeUndefined();

      expect(ctx.prisma.aiUsage.updateMany).toHaveBeenCalledTimes(1);
    });
  });

  describe('assertStorageQuota', () => {
    it('allows an upload that fits the plan ceiling', async () => {
      const ctx = setup({ storageBytes: 90 * 1024 * 1024 });
      onActivePlan(ctx, planRow({ storageBytes: 104857600 }));

      await expect(
        ctx.service.assertStorageQuota(userId, 5 * 1024 * 1024),
      ).resolves.toBeUndefined();
      expect(ctx.prisma.media.aggregate).toHaveBeenCalledWith({
        where: { ownerId: userId },
        _sum: { size: true },
      });
    });

    it('denies with the upgrade target when the plan ceiling would break', async () => {
      const ctx = setup({ storageBytes: 104857600 });
      onActivePlan(ctx, planRow({ storageBytes: 104857600 }));
      const pro = proPlanRow();
      ctx.prisma.subscriptionPlan.findFirst.mockImplementation(
        fakePlanFindFirst([planRow({ storageBytes: 104857600 }), pro]),
      );
      ctx.prisma.user.findUnique.mockResolvedValue({
        currentPlanId: plusPlanId,
      });

      const attempt = ctx.service.assertStorageQuota(userId, 1);

      await expect(attempt).rejects.toBeInstanceOf(PlanLimitExceededException);
      const err = await denial(attempt);
      expect(err.requiredPlan).toBe('pro');
    });

    it('falls back to MEDIA_MAX_BYTES_PER_OWNER when the plan is unlimited', async () => {
      const prev = process.env.MEDIA_MAX_BYTES_PER_OWNER;
      process.env.MEDIA_MAX_BYTES_PER_OWNER = String(10 * 1024 * 1024);
      try {
        const ctx = setup({ storageBytes: 9 * 1024 * 1024 });
        onActivePlan(ctx, planRow({ storageBytes: null }));

        await expect(
          ctx.service.assertStorageQuota(userId, 1024),
        ).resolves.toBeUndefined();
      } finally {
        if (prev === undefined) delete process.env.MEDIA_MAX_BYTES_PER_OWNER;
        else process.env.MEDIA_MAX_BYTES_PER_OWNER = prev;
      }
    });

    it('answers 413 when the env fallback ceiling would break', async () => {
      const prev = process.env.MEDIA_MAX_BYTES_PER_OWNER;
      process.env.MEDIA_MAX_BYTES_PER_OWNER = String(10 * 1024 * 1024);
      try {
        const ctx = setup({ storageBytes: 10 * 1024 * 1024 });
        onActivePlan(ctx, planRow({ storageBytes: null }));

        const attempt = ctx.service.assertStorageQuota(userId, 1);

        const { PayloadTooLargeException } = await import('@nestjs/common');
        await expect(attempt).rejects.toBeInstanceOf(PayloadTooLargeException);
        await expect(attempt).rejects.toThrow('media.storage_quota_exceeded');
      } finally {
        if (prev === undefined) delete process.env.MEDIA_MAX_BYTES_PER_OWNER;
        else process.env.MEDIA_MAX_BYTES_PER_OWNER = prev;
      }
    });
  });

  describe('usageFor', () => {
    it('counts menus, their categories and their items through the ownership chain', async () => {
      const ctx = setup({ menus: 2, categories: 7, items: 40 });

      const usage = await ctx.service.usageFor(userId);

      expect(ctx.prisma.menu.count).toHaveBeenCalledWith({
        where: { userId },
      });
      // Categories hang off menus, not off the owner: a category belonging to
      // another tenant's menu must not be counted here.
      expect(ctx.prisma.category.count).toHaveBeenCalledWith({
        where: { menu: { userId } },
      });
      expect(ctx.prisma.item.count).toHaveBeenCalledWith({
        where: { category: { menu: { userId } } },
      });
      expect(ctx.prisma.employee.count).toHaveBeenCalledWith({
        where: { ownerId: userId, isActive: true },
      });
      expect(ctx.prisma.cashRegister.count).toHaveBeenCalledWith({
        where: { ownerId: userId },
      });
      expect(usage).toEqual({
        menus: 2,
        categories: 7,
        items: 40,
        employees: 0,
        cashRegisters: 0,
        aiRequestsThisMonth: 0,
        storageBytes: 0,
      });
    });

    it('reads the AI counter for the current UTC month and nothing else', async () => {
      const ctx = setup({ aiRequestsThisMonth: 12 });

      const usage = await ctx.service.usageFor(userId);

      expect(ctx.prisma.aiUsage.findUnique).toHaveBeenCalledWith({
        where: { userId_month: { userId, month: currentMonthUtc() } },
      });
      expect(usage.aiRequestsThisMonth).toBe(12);
    });

    it('reports zero AI requests when the month has no counter row yet', async () => {
      const ctx = setup();
      ctx.prisma.aiUsage.findUnique.mockResolvedValue(null);

      const usage = await ctx.service.usageFor(userId);

      expect(usage.aiRequestsThisMonth).toBe(0);
    });

    it('sums owned media bytes as the storage quota meter', async () => {
      const ctx = setup({ storageBytes: 123456 });

      const usage = await ctx.service.usageFor(userId);

      expect(ctx.prisma.media.aggregate).toHaveBeenCalledWith({
        where: { ownerId: userId },
        _sum: { size: true },
      });
      expect(usage.storageBytes).toBe(123456);
    });

    it('never throws for a tenant that owns nothing', async () => {
      const ctx = setup();
      ctx.prisma.aiUsage.findUnique.mockResolvedValue(null);

      await expect(ctx.service.usageFor(userId)).resolves.toEqual({
        menus: 0,
        categories: 0,
        items: 0,
        employees: 0,
        cashRegisters: 0,
        aiRequestsThisMonth: 0,
        storageBytes: 0,
      });
    });

    it('reads only — it never consumes quota of its own', async () => {
      const ctx = setup({ aiRequestsThisMonth: 5 });

      await ctx.service.usageFor(userId);

      expect(ctx.prisma.aiUsage.upsert).not.toHaveBeenCalled();
      expect(ctx.prisma.aiUsage.update).not.toHaveBeenCalled();
    });
  });
});
