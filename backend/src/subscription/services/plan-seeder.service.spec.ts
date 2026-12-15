import { Logger } from '@nestjs/common';
import {
  durationPrice,
  SUBSCRIPTION_DURATION_MONTHS,
} from '../subscription.constants';
import { PLAN_SEED_ROWS, PlanSeederService } from './plan-seeder.service';

/** A stored plan row, as the fake delegate keeps it. */
type SeedPlanRow = Record<string, unknown> & { id: string; key: string };

interface PlanUpsertArgs {
  where: { key: string };
  update: Record<string, unknown>;
  create: Record<string, unknown>;
}

/** A stored duration row, as the fake delegate keeps it. */
interface DurationRow {
  id: string;
  planId: string;
  durationInMonths: number;
  price: number;
  isActive: boolean;
}

/**
 * A plan table that HONOURS the seeder's own write, so idempotence is proven
 * by the fake returning the existing row for an upsert with an empty `update` —
 * not by asserting a mock was not called. A second boot really does find all
 * three rows present and change nothing.
 */
function fakePlanDelegate(rows: SeedPlanRow[] = []) {
  let seq = rows.length;
  const upsert = jest.fn((args: PlanUpsertArgs) => {
    const existing = rows.find((row) => row.key === args.where.key);
    if (existing) return Promise.resolve(existing);
    seq += 1;
    const created = { id: `plan-${seq}`, ...args.create } as SeedPlanRow;
    rows.push(created);
    return Promise.resolve(created);
  });
  return { rows, upsert };
}

/** A duration table keyed on `(planId, durationInMonths)`, like the seeder. */
function fakeDurationDelegate(rows: DurationRow[] = []) {
  const upsert = jest.fn(
    (args: {
      where: {
        planId_durationInMonths: { planId: string; durationInMonths: number };
      };
      create: Omit<DurationRow, 'id'>;
      update: Record<string, unknown>;
    }) => {
      const key = args.where.planId_durationInMonths;
      const existing = rows.find(
        (row) =>
          row.planId === key.planId &&
          row.durationInMonths === key.durationInMonths,
      );
      if (existing) return Promise.resolve(existing);
      const created = { id: `duration-${rows.length + 1}`, ...args.create };
      rows.push(created);
      return Promise.resolve(created);
    },
  );
  return { rows, upsert };
}

function setup(plans: SeedPlanRow[] = [], durations: DurationRow[] = []) {
  const planDelegate = fakePlanDelegate(plans);
  const durationDelegate = fakeDurationDelegate(durations);
  const prisma = {
    subscriptionPlan: { upsert: planDelegate.upsert },
    subscriptionDuration: { upsert: durationDelegate.upsert },
  };
  const i18n = { t: jest.fn((key: string) => key) };
  const error = jest
    .spyOn(Logger.prototype, 'error')
    .mockImplementation(() => undefined);
  const log = jest
    .spyOn(Logger.prototype, 'log')
    .mockImplementation(() => undefined);
  const seeder = new PlanSeederService(prisma as never, i18n as never);
  return {
    seeder,
    prisma,
    plans: planDelegate,
    durations: durationDelegate,
    i18n,
    error,
    log,
  };
}

afterEach(() => {
  jest.restoreAllMocks();
});

/** The rows a completed database already holds, as plain objects. */
function alreadySeeded(): { plans: SeedPlanRow[]; durations: DurationRow[] } {
  const plans: SeedPlanRow[] = PLAN_SEED_ROWS.map((row, index) => ({
    id: `plan-${index + 1}`,
    key: row.key,
    name: row.name,
    description: row.description,
    price: row.price,
    sortOrder: row.sortOrder,
    isActive: row.isActive,
    ...row.limits,
  }));
  const durations: DurationRow[] = [];
  for (const plan of plans) {
    for (const months of SUBSCRIPTION_DURATION_MONTHS) {
      durations.push({
        id: `duration-${plan.id}-${months}`,
        planId: plan.id,
        durationInMonths: months,
        price: durationPrice(plan.price as number, months),
        isActive: true,
      });
    }
  }
  return { plans, durations };
}

describe('PlanSeederService', () => {
  describe('onModuleInit', () => {
    it('seeds the three catalogue plans, one upsert per key', async () => {
      const ctx = setup();

      await ctx.seeder.onModuleInit();

      const calls = ctx.plans.upsert.mock.calls as [PlanUpsertArgs][];
      expect(calls.map(([args]) => args.where)).toEqual([
        { key: 'free' },
        { key: 'plus' },
        { key: 'pro' },
      ]);
      expect(ctx.plans.rows.map((row) => row.key)).toEqual([
        'free',
        'plus',
        'pro',
      ]);
    });

    it('writes plans insert-only, so an existing row is never overwritten', async () => {
      const ctx = setup();

      await ctx.seeder.onModuleInit();

      const calls = ctx.plans.upsert.mock.calls as [PlanUpsertArgs][];
      for (const [args] of calls) {
        // An empty `update` on the unique key. Anything else would revert an
        // admin's rename, re-price or retirement on the very next boot.
        expect(args.update).toEqual({});
        // The limits are columns, never a nested document.
        expect(args.create.limits).toBeUndefined();
        expect(args.create.menus).toBeDefined();
      }
    });

    it('leaves an admin edit in place on the next boot', async () => {
      const ctx = setup();
      await ctx.seeder.onModuleInit();
      const free = ctx.plans.rows.find((row) => row.key === 'free');
      if (!free) throw new Error('the free row was not seeded');
      // What the admin module would have written.
      free.name = 'رایگان (ویژه)';
      free.price = 49000;
      free.isActive = false;

      await ctx.seeder.onModuleInit();
      await ctx.seeder.onModuleInit();

      expect(free.name).toBe('رایگان (ویژه)');
      expect(free.price).toBe(49000);
      expect(free.isActive).toBe(false);
      // Still three rows: an insert-only pass never duplicates a plan.
      expect(ctx.plans.rows).toHaveLength(3);
    });

    it('seeds رایگان with a denied capability where پرو has an absent ceiling', async () => {
      const ctx = setup();

      await ctx.seeder.onModuleInit();

      const free = ctx.plans.rows.find((row) => row.key === 'free');
      const pro = ctx.plans.rows.find((row) => row.key === 'pro');
      // The two readings must not be confused: 0 denies the capability, null
      // removes the ceiling.
      expect(free).toMatchObject({
        menus: 1,
        orders: false,
        ai: false,
        aiRequestsPerMonth: 0,
        employees: 0,
      });
      expect(pro).toMatchObject({
        menus: null,
        items: null,
        orders: true,
        aiRequestsPerMonth: 1000,
        employees: null,
        cashRegisters: null,
      });
    });

    it('seeds a media storage quota per plan (100MB / 1GB / unlimited)', async () => {
      const ctx = setup();

      await ctx.seeder.onModuleInit();

      const free = ctx.plans.rows.find((row) => row.key === 'free');
      const plus = ctx.plans.rows.find((row) => row.key === 'plus');
      const pro = ctx.plans.rows.find((row) => row.key === 'pro');
      expect(free).toMatchObject({ storageBytes: 104857600 });
      expect(plus).toMatchObject({ storageBytes: 1073741824 });
      expect(pro).toMatchObject({ storageBytes: null });
    });

    it('seeds the loyalty club on the paid plans only', async () => {
      const ctx = setup();

      await ctx.seeder.onModuleInit();

      const free = ctx.plans.rows.find((row) => row.key === 'free');
      const plus = ctx.plans.rows.find((row) => row.key === 'plus');
      const pro = ctx.plans.rows.find((row) => row.key === 'pro');
      // The migration flips plus/pro on an existing database because this seed
      // is insert-only; a fresh one must agree with it.
      expect(free).toMatchObject({ loyalty: false });
      expect(plus).toMatchObject({ loyalty: true });
      expect(pro).toMatchObject({ loyalty: true });
    });

    it('orders the catalogue رایگان, پلاس, پرو and prices it in Toman', async () => {
      const ctx = setup();

      await ctx.seeder.onModuleInit();

      expect(
        ctx.plans.rows.map((row) => [row.key, row.price, row.sortOrder]),
      ).toEqual([
        ['free', 0, 1],
        ['plus', 450000, 2],
        ['pro', 980000, 3],
      ]);
      // Every plan is purchasable on a fresh database.
      expect(ctx.plans.rows.every((row) => row.isActive === true)).toBe(true);
    });

    it('writes nothing on a database that already holds the catalogue', async () => {
      const seeded = alreadySeeded();
      const ctx = setup(seeded.plans, seeded.durations);
      const plansBefore = JSON.stringify(seeded.plans);
      const durationsBefore = JSON.stringify(seeded.durations);

      await ctx.seeder.onModuleInit();

      expect(JSON.stringify(ctx.plans.rows)).toBe(plansBefore);
      expect(JSON.stringify(ctx.durations.rows)).toBe(durationsBefore);
      expect(
        ctx.durations.upsert.mock.calls.every(([args]) => args.update),
      ).toBe(true);
    });

    it('seeds one row per plan per purchasable duration', async () => {
      const ctx = setup();

      await ctx.seeder.onModuleInit();

      expect(ctx.durations.rows).toHaveLength(
        PLAN_SEED_ROWS.length * SUBSCRIPTION_DURATION_MONTHS.length,
      );
      const plus = ctx.plans.rows.find((row) => row.key === 'plus');
      if (!plus) throw new Error('the plus plan was not seeded');
      const plusDurations = ctx.durations.rows.filter(
        (row) => row.planId === plus.id,
      );
      expect(plusDurations.map((row) => row.durationInMonths)).toEqual([
        1, 6, 12,
      ]);
      // The purchase flow charges `durationPrice`: 450000 * 6 = 2700000 less
      // 10% = 2430000, and 450000 * 12 = 5400000 less 20% = 4320000. The
      // seeded rows must agree with that arithmetic.
      expect(plusDurations.map((row) => row.price)).toEqual([
        450000, 2430000, 4320000,
      ]);
      expect(ctx.durations.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            planId_durationInMonths: {
              planId: plus.id,
              durationInMonths: 1,
            },
          },
          update: {},
        }),
      );
    });

    it('never seeds the retired 3-month term', async () => {
      const ctx = setup();

      await ctx.seeder.onModuleInit();

      // 3 months was withdrawn from the catalogue; it is history only, and
      // renewal is the purchase route.
      expect(
        ctx.durations.rows.map((row) => row.durationInMonths),
      ).not.toContain(3);
      for (const plan of ctx.plans.rows) {
        const terms = ctx.durations.rows
          .filter((row) => row.planId === plan.id)
          .map((row) => row.durationInMonths);
        expect(terms).toEqual([1, 6, 12]);
      }
    });

    it('prices رایگان at zero and پرو with the same term discounts', async () => {
      const ctx = setup();

      await ctx.seeder.onModuleInit();

      const pricesOf = (key: string): number[] => {
        const plan = ctx.plans.rows.find((row) => row.key === key);
        if (!plan) throw new Error(`the ${key} plan was not seeded`);
        return ctx.durations.rows
          .filter((row) => row.planId === plan.id)
          .map((row) => row.price);
      };
      expect(pricesOf('free')).toEqual([0, 0, 0]);
      // 980000 * 6 = 5880000 less 10%; 980000 * 12 = 11760000 less 20%.
      expect(pricesOf('pro')).toEqual([980000, 5292000, 9408000]);
    });

    it('prices a duration from the stored plan, never the seed row', async () => {
      const seeded = alreadySeeded();
      const plus = seeded.plans.find((row) => row.key === 'plus');
      if (!plus) throw new Error('the plus fixture is missing');
      // What an admin price edit would have left behind.
      plus.price = 149000;
      const ctx = setup(seeded.plans, []);

      await ctx.seeder.onModuleInit();

      const plusDurations = ctx.durations.rows.filter(
        (row) => row.planId === plus.id,
      );
      // 149000 * 6 = 894000 less 10% = 804600; 149000 * 12 = 1788000 less
      // 20% = 1430400.
      expect(plusDurations.map((row) => row.price)).toEqual([
        149000, 804600, 1430400,
      ]);
    });

    it('never overwrites a duration that already exists', async () => {
      const seeded = alreadySeeded();
      const free = seeded.plans.find((row) => row.key === 'free');
      if (!free) throw new Error('the free fixture is missing');
      free.price = 49000;
      const existing = seeded.durations.filter((row) => row.planId === free.id);
      for (const row of existing) row.price = 7;
      const ctx = setup(seeded.plans, seeded.durations);

      await ctx.seeder.onModuleInit();

      const after = ctx.durations.rows.filter((row) => row.planId === free.id);
      expect(after).toHaveLength(SUBSCRIPTION_DURATION_MONTHS.length);
      expect(after.every((row) => row.price === 7)).toBe(true);
    });

    it('stops the boot when the seed write fails, logging the reason', async () => {
      const ctx = setup();
      ctx.plans.upsert.mockImplementation(() =>
        Promise.reject(new Error('P2002 duplicate key')),
      );

      await expect(ctx.seeder.onModuleInit()).rejects.toThrow(
        'P2002 duplicate key',
      );

      // Without the three rows `resolvePlan` has nothing to fall back to, so the
      // failure must not be swallowed into a running-but-unusable deployment.
      expect(ctx.error).toHaveBeenCalledTimes(1);
      expect(ctx.i18n.t).toHaveBeenCalledWith('common.operation_unsuccessful');
    });

    it('logs one summary line, never one line per plan', async () => {
      const ctx = setup();

      await ctx.seeder.onModuleInit();

      expect(ctx.log).toHaveBeenCalledTimes(1);
    });
  });
});
