import {
  ForbiddenException,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common';
import { I18nService } from 'nestjs-i18n';

import type { Prisma, SubscriptionPlan } from 'src/generated/prisma/client';
import { toUuidOrNull } from 'src/common/utils/uuid';
import { PrismaService } from 'src/prisma/prisma.service';

import {
  PlanLimitsResponse,
  PlanUsageResponse,
  type PlanKey,
} from '../dto/plan-response';
import { SUBSCRIPTION_GRACE_DAYS } from '../subscription.constants';
import { PlanLimitExceededException } from '../exceptions/plan-limit-exceeded.exception';

/**
 * The countable entities a create gate can guard. Employees and cash registers
 * are counted from their own tables, exactly like menus, categories and items.
 */
export const LIMIT_COUNTERS = [
  'menus',
  'categories',
  'items',
  'employees',
  'cashRegisters',
] as const;
export type LimitCounter = (typeof LIMIT_COUNTERS)[number];

/** The on/off capabilities. A flag is never a count — `0` is not "unlimited". */
export const LIMIT_FEATURES = [
  'orders',
  'inventory',
  'receipts',
  'ai',
  // #322: the loyalty programme. An on/off capability, never a counter.
  'loyalty',
] as const;
export type LimitFeature = (typeof LIMIT_FEATURES)[number];

/**
 * The calendar month a counter covers, `'YYYY-MM'` in UTC.
 *
 * Exported so the spec can pin it: the seeder writes no counter, so this is the
 * only place the spelling of a month is decided, and `AiUsage`'s unique index
 * is keyed on it.
 */
export function currentMonthUtc(now: Date = new Date()): string {
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

/** The flat columns that hold one plan's limits (see `SubscriptionPlan`). */
export type PlanLimitColumns = Pick<
  SubscriptionPlan,
  | 'menus'
  | 'categories'
  | 'items'
  | 'orders'
  | 'inventory'
  | 'receipts'
  | 'ai'
  | 'loyalty'
  | 'aiRequestsPerMonth'
  | 'employees'
  | 'cashRegisters'
  | 'storageBytes'
>;

/**
 * Rebuilds the nested `limits` object the wire (and every caller) reads from
 * the ten flat columns the database stores.
 *
 * The two readings are never interchangeable and must not be blurred here:
 * `null` means unlimited (پرو) and `0` means the capability is not part of the
 * plan (رایگان). `PlanLimitsService` branches on exactly that difference.
 */
export function planLimitsOf(plan: PlanLimitColumns): PlanLimitsResponse {
  return {
    menus: plan.menus ?? null,
    categories: plan.categories ?? null,
    items: plan.items ?? null,
    orders: plan.orders === true,
    inventory: plan.inventory === true,
    receipts: plan.receipts === true,
    ai: plan.ai === true,
    loyalty: plan.loyalty === true,
    aiRequestsPerMonth: plan.aiRequestsPerMonth ?? null,
    employees: plan.employees ?? null,
    cashRegisters: plan.cashRegisters ?? null,
    storageBytes: plan.storageBytes ?? null,
  };
}

/**
 * A stored plan plus the derived `limits` view.
 *
 * `resolvePlan` stays the public read every other module uses, and
 * `menu.service` reads `plan.limits.orders` off it, so the nested shape is
 * attached at this boundary instead of leaking the columns outward.
 */
export type PlanWithLimits = SubscriptionPlan & {
  limits: PlanLimitsResponse;
};

export function withPlanLimits(plan: SubscriptionPlan): PlanWithLimits {
  return { ...plan, limits: planLimitsOf(plan) };
}

/**
 * Every plan-limit decision in the product goes through this service.
 *
 * It is the only place that knows the difference between `null` (unlimited) and
 * `0` (the capability is not part of the plan), and it is deliberately
 * read-only apart from `consumeAiQuota`: a limit gate that consumed anything of
 * its own would double-count against the caller's own write.
 *
 * Counting happens against the tenant tables directly (`count` with an owner
 * filter) rather than by importing their modules: a plan gate needs a number,
 * not a service graph.
 */
@Injectable()
export class PlanLimitsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly i18n: I18nService,
  ) {}

  /**
   * The plan whose limits apply to this owner.
   *
   * Falls back to the seeded `free` row for every reason a reference can fail —
   * absent user, absent reference, malformed id, dangling id, a retired plan
   * with no recorded term, an expired term past its grace window — so an owner
   * is never left without a plan to enforce. Only a missing `free` row is
   * fatal: that means the seeder never ran, and guessing a ceiling would hand
   * a deployment free use of everything it is meant to meter.
   *
   * `isActive` never invalidates a live reference: it means "this plan is
   * still offered", not "this owner's reference is still valid". A retired
   * plan keeps applying to its existing subscribers until `subscriptionEndDate`
   * (plus the grace window) ends their term; only a retired plan with no term
   * recorded at all falls back to free. The catalogue and purchase paths are
   * where the flag belongs, and they still filter on it.
   *
   * `db` is the caller's transaction when this runs inside one (#322): the
   * interactive transaction already holds a connection, so opening a second
   * one from the root client can exhaust the pool, and the downgrade write
   * below must join the caller's unit instead of committing on its own.
   */
  async resolvePlan(
    userId: string,
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<PlanWithLimits> {
    const userUuid = toUuidOrNull(userId);
    const user = userUuid
      ? await db.user.findUnique({
          where: { id: userUuid },
          select: { currentPlanId: true, subscriptionEndDate: true },
        })
      : null;

    // `currentPlan` is a scalar FK now (`currentPlanId`). There is no
    // populated document to unwrap, only a nullable UUID to validate.
    const referencedId = toUuidOrNull(user?.currentPlanId);
    // By id alone: `isActive` is "is this plan still offered", never "is this
    // reference still valid". A plan an admin retired keeps applying to the
    // owners who already paid for it until their term ends.
    const referenced = referencedId
      ? await db.subscriptionPlan.findUnique({
          where: { id: referencedId },
        })
      : null;

    if (referenced) {
      // Subscription expiry: the paid plan survives SUBSCRIPTION_GRACE_DAYS
      // after the end date (renewal is manual, so the owner needs a window to
      // pay), then falls back to free - and the downgrade is persisted so the
      // next request is consistent.
      const end = user?.subscriptionEndDate ?? null;
      const now = new Date();
      const graceCutoff = new Date(
        now.getTime() - SUBSCRIPTION_GRACE_DAYS * 86_400_000,
      );
      if (
        userUuid &&
        end &&
        end.getTime() < graceCutoff.getTime() &&
        referenced.key !== 'free'
      ) {
        const free = await this.findFreePlan(db);
        if (free) {
          // The expired state that justified the downgrade must still be live
          // at write time. If verify activated a fresh term between the read
          // and here, this matches no row and the paid plan survives.
          await db.user.updateMany({
            where: {
              id: userUuid,
              currentPlanId: referenced.id,
              subscriptionEndDate: { lt: graceCutoff },
            },
            data: {
              currentPlanId: free.id,
              subscriptionStartDate: null,
              subscriptionEndDate: null,
            },
          });
          return free;
        }
      }
      // A retired plan is grandfathered only while a term is recorded: with
      // no end date there is no paid period to keep, so the free plan answers.
      // Read-only, like the old fallback - only an expiry rewrites the row.
      if (referenced.isActive === false && !end && referenced.key !== 'free') {
        const free = await this.findFreePlan(db);
        if (free) return free;
      }
      return withPlanLimits(referenced);
    }

    const free = await this.findFreePlan(db);
    if (!free) {
      throw new NotFoundException(this.i18n.t('subscription.plan_not_found'));
    }
    return free;
  }

  private async findFreePlan(
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<PlanWithLimits | null> {
    const free = await db.subscriptionPlan.findFirst({
      where: { key: 'free' },
    });
    return free ? withPlanLimits(free) : null;
  }

  /**
   * The cheapest upgrade that would unlock a denied request: the lowest
   * `sortOrder` above the current plan that is still on sale, else `null`
   * when the owner is already on the top plan. One query — the catalogue is
   * a handful of rows, so a second lookup would cost more than it could
   * ever save.
   */
  private async requiredPlanFor(
    plan: SubscriptionPlan,
  ): Promise<PlanKey | null> {
    const next = await this.prisma.subscriptionPlan.findFirst({
      where: { isActive: true, sortOrder: { gt: plan.sortOrder } },
      orderBy: { sortOrder: 'asc' },
    });
    return next?.key ?? null;
  }

  /**
   * The gate a create route calls before writing anything.
   *
   * Resolves when one more `counter` is inside the plan's ceiling, throws
   * otherwise. It counts nothing itself — the caller performs the write, so the
   * count and the write are two separate calls and a concurrent create can slip
   * between them; that is accepted here because a plan ceiling is a commercial
   * guard, not an accounting ledger.
   */
  async assertCanCreate(userId: string, counter: LimitCounter): Promise<void> {
    const plan = await this.resolvePlan(userId);
    const limit = plan.limits[counter];

    // Unlimited: answered from the plan alone. An unlimited plan must not pay
    // for count queries on every create.
    if (limit === null || limit === undefined) return;

    // A zero allowance is a denied capability, not an exhausted one, and it is
    // answered without reading the tenant's usage.
    if (limit === 0) {
      throw new PlanLimitExceededException(await this.requiredPlanFor(plan));
    }

    const usage = await this.usageFor(userId);
    // `+ 1` for the create being attempted: at the limit there is no room left.
    if (usage[counter] + 1 > limit) {
      throw new PlanLimitExceededException(await this.requiredPlanFor(plan));
    }
  }

  /**
   * The gate for one more upload of `incomingBytes`. Resolves when the owner's
   * stored Media bytes plus the incoming file fit the plan's `storageBytes`
   * ceiling; a `null` ceiling falls back to `MEDIA_MAX_BYTES_PER_OWNER`, and
   * an empty env means unlimited. Over-quota answers 403 with the upgrade
   * target (plan ceiling) or 413 for a pure env ceiling — never a silent write.
   */
  async assertStorageQuota(
    userId: string,
    incomingBytes: number,
  ): Promise<void> {
    const plan = await this.resolvePlan(userId);
    let limit = plan.limits.storageBytes;
    let planCeiling = true;
    if (limit === null || limit === undefined) {
      const env = Number(process.env.MEDIA_MAX_BYTES_PER_OWNER);
      if (Number.isFinite(env) && env > 0) {
        limit = env;
        planCeiling = false;
      } else {
        return;
      }
    }
    if (limit === 0) {
      throw new PlanLimitExceededException(await this.requiredPlanFor(plan));
    }
    const used = await this.prisma.media.aggregate({
      where: { ownerId: userId },
      _sum: { size: true },
    });
    if ((used._sum.size ?? 0) + incomingBytes > limit) {
      if (!planCeiling) {
        throw new PayloadTooLargeException('media.storage_quota_exceeded');
      }
      throw new PlanLimitExceededException(await this.requiredPlanFor(plan));
    }
  }

  /** The gate for a capability that is on/off rather than counted. */
  async assertFeatureAllowed(
    userId: string,
    feature: LimitFeature,
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<void> {
    const plan = await this.resolvePlan(userId, db);
    if (!plan.limits[feature]) {
      throw new PlanLimitExceededException(await this.requiredPlanFor(plan));
    }
  }

  /**
   * The non-throwing sibling of `assertFeatureAllowed` (#322).
   *
   * Used where a missed capability must skip optional work instead of refusing
   * the request: completing an order credits loyalty points only when the plan
   * carries the feature, but the completion itself must never fail for it.
   * A flag is on/off, so this is exactly `limits[feature] === true`.
   *
   * `db` is the caller's transaction when one is already open (#322); the
   * default keeps every existing caller on the root client.
   */
  async isFeatureAllowed(
    userId: string,
    feature: LimitFeature,
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<boolean> {
    const plan = await this.resolvePlan(userId, db);
    return plan.limits[feature] === true;
  }

  /**
   * Charges one request against the owner's monthly AI quota, or throws.
   *
   * Increment first, refund second. The unique `(userId, month)` row is
   * incremented atomically by the upsert and the over-limit request is handed
   * back in the same call: a gate that checked before incrementing would let
   * two concurrent requests both take the last unit, and the counter must never
   * record a request that was refused.
   */
  async consumeAiQuota(userId: string): Promise<void> {
    const plan = await this.resolvePlan(userId);
    if (plan.limits.ai === false) {
      throw new PlanLimitExceededException(await this.requiredPlanFor(plan));
    }

    const limit = plan.limits.aiRequestsPerMonth;
    if (limit === null) return;

    const month = currentMonthUtc();
    const row = await this.prisma.aiUsage.upsert({
      where: { userId_month: { userId, month } },
      create: { userId, month, count: 1 },
      update: { count: { increment: 1 } },
    });

    if (row.count > limit) {
      await this.prisma.aiUsage.update({
        where: { userId_month: { userId, month } },
        data: { count: { decrement: 1 } },
      });
      throw new ForbiddenException(
        this.i18n.t('subscription.ai_quota_exhausted'),
      );
    }
  }

  /**
   * Give back one charge after a request the server could not complete.
   *
   * W0-09: an upstream failure, a vendor timeout or a failed write is not a
   * service the owner received, so it must not spend the monthly quota. One
   * conditional `updateMany` is both atomic and floored at zero: a concurrent
   * charge cannot be overwritten by a stale read, and two refunds cannot give
   * back more than was charged. A missing row simply matches no rows.
   */
  async refundAiQuota(userId: string): Promise<void> {
    await this.prisma.aiUsage.updateMany({
      where: {
        userId,
        month: currentMonthUtc(),
        count: { gt: 0 },
      },
      data: { count: { decrement: 1 } },
    });
  }

  /**
   * How much of the plan the owner has already used, for the dashboard and for
   * the limit check. Non-throwing by contract: a dashboard must render a
   * degraded number rather than fail.
   *
   * Categories and items hang off the menu tree, not off the owner, so they are
   * counted through the relation filter — a category belonging to another
   * tenant's menu must never be counted here.
   */
  async usageFor(userId: string): Promise<PlanUsageResponse> {
    const [menus, categories, items, employees, cashRegisters, ai, media] =
      await Promise.all([
        this.prisma.menu.count({ where: { userId } }),
        this.prisma.category.count({ where: { menu: { userId } } }),
        this.prisma.item.count({ where: { category: { menu: { userId } } } }),
        this.prisma.employee.count({
          where: { ownerId: userId, isActive: true },
        }),
        this.prisma.cashRegister.count({ where: { ownerId: userId } }),
        this.prisma.aiUsage.findUnique({
          where: { userId_month: { userId, month: currentMonthUtc() } },
        }),
        this.prisma.media.aggregate({
          where: { ownerId: userId },
          _sum: { size: true },
        }),
      ]);

    return {
      menus,
      categories,
      items,
      employees,
      cashRegisters,
      aiRequestsThisMonth: ai?.count ?? 0,
      storageBytes: media._sum.size ?? 0,
    };
  }
}
