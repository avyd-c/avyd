import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { I18nService } from 'nestjs-i18n';

import type { SubscriptionPlan } from 'src/generated/prisma/client';
import { PrismaService } from 'src/prisma/prisma.service';

import { PlanKey, PlanLimitsResponse } from '../dto/plan-response';
import {
  durationPrice,
  SUBSCRIPTION_DURATION_MONTHS,
} from '../subscription.constants';

/** One seed row, before it becomes part of the database schema. */
export interface PlanSeedRow {
  key: PlanKey;
  name: string;
  description: string;
  /** Toman. */
  price: number;
  sortOrder: number;
  isActive: boolean;
  limits: PlanLimitsResponse;
}

/**
 * The three plans a fresh install starts with.
 *
 * `null` is an absent ceiling (پرو) and `0` is a capability the plan does not
 * carry (رایگان) — the whole enforcement layer branches on that difference, so
 * the seed must never blur it. `limits` is the seed-local shape; the columns it
 * is written to are flat (see `SubscriptionPlan`).
 */
export const PLAN_SEED_ROWS: readonly PlanSeedRow[] = [
  {
    key: 'free',
    name: 'پلن رایگان',
    description: 'فقط تعریف منو',
    price: 0,
    sortOrder: 1,
    isActive: true,
    limits: {
      menus: 1,
      categories: 10,
      items: 100,
      orders: false,
      inventory: false,
      receipts: false,
      ai: false,
      // #322: the loyalty club is a paid capability; the migration flips
      // plus/pro on an existing database because this seed is insert-only.
      loyalty: false,
      aiRequestsPerMonth: 0,
      employees: 0,
      cashRegisters: 0,
      storageBytes: 104857600,
    },
  },
  {
    key: 'plus',
    name: 'پلن پلاس',
    description: 'سفارش‌دهی، انبار و رسپی، هوش مصنوعی',
    price: 450000,
    sortOrder: 2,
    isActive: true,
    limits: {
      menus: 3,
      categories: 100,
      items: 300,
      orders: true,
      inventory: true,
      receipts: true,
      ai: true,
      loyalty: true,
      aiRequestsPerMonth: 100,
      employees: 2,
      cashRegisters: 2,
      storageBytes: 1073741824,
    },
  },
  {
    key: 'pro',
    name: 'پلن پرو',
    description: 'همهٔ قابلیت‌ها با سقف نامحدود',
    price: 980000,
    sortOrder: 3,
    isActive: true,
    limits: {
      menus: null,
      categories: null,
      items: null,
      orders: true,
      inventory: true,
      receipts: true,
      ai: true,
      loyalty: true,
      aiRequestsPerMonth: 1000,
      employees: null,
      cashRegisters: null,
      storageBytes: null,
    },
  },
];

/**
 * Puts the three plan rows in place on boot.
 *
 * INSERT-ONLY. `name`, `description`, `price` and `isActive` are the admin's to
 * change, and a boot that wrote them would silently revert every edit on every
 * restart — so each row goes in through an upsert **with an empty `update`**
 * under its own `key`, and an existing row is matched and left exactly as it
 * is. The flat limit columns are insert-only for the same reason.
 *
 * Durations are seeded once per `(planId, durationInMonths)` from the stored
 * plan price, never overwritten afterwards. The pair is unique in the schema,
 * so a concurrent boot races on the constraint and the loser is a no-op.
 *
 * `resolvePlan` falls back to the `free` row and throws `plan_not_found` when it
 * is missing, so a seed that failed leaves every plan check unanswered; the
 * failure is therefore rethrown rather than logged and forgotten.
 */
@Injectable()
export class PlanSeederService implements OnModuleInit {
  private readonly logger = new Logger(PlanSeederService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly i18n: I18nService,
  ) {}

  async onModuleInit(): Promise<void> {
    try {
      // Every row is attempted, and an unordered `Promise.all` matches the old
      // `bulkWrite({ ordered: false })`: one key that cannot be written must not
      // stop the other two from being inserted.
      const stored = await Promise.all(
        PLAN_SEED_ROWS.map((row) => this.upsertPlan(row)),
      );
      await Promise.all(stored.map((plan) => this.ensureDurations(plan)));
    } catch (err) {
      this.logger.error(
        `${this.i18n.t('common.operation_unsuccessful')} plan seed: ${String(err)}`,
      );
      throw err;
    }

    this.logger.log(`plan seed: ${PLAN_SEED_ROWS.length} plan(s) ensured`);
  }

  /** Insert the plan when `key` is absent; never touch an existing row. */
  private upsertPlan(row: PlanSeedRow): Promise<SubscriptionPlan> {
    return this.prisma.subscriptionPlan.upsert({
      where: { key: row.key },
      update: {},
      create: {
        key: row.key,
        name: row.name,
        description: row.description,
        price: row.price,
        sortOrder: row.sortOrder,
        isActive: row.isActive,
        menus: row.limits.menus,
        categories: row.limits.categories,
        items: row.limits.items,
        orders: row.limits.orders,
        inventory: row.limits.inventory,
        receipts: row.limits.receipts,
        ai: row.limits.ai,
        loyalty: row.limits.loyalty,
        aiRequestsPerMonth: row.limits.aiRequestsPerMonth,
        employees: row.limits.employees,
        cashRegisters: row.limits.cashRegisters,
        storageBytes: row.limits.storageBytes,
      },
    });
  }

  /**
   * The purchasable durations for one plan, priced the way the purchase flow
   * charges (`durationPrice`: 6 months 10% off, 12 months 20% off, 1 month at
   * the list rate). Existing rows are left untouched — an admin's price edit
   * must survive the next boot. These rows are a denormalized mirror:
   * `subscription_plans.price` is the authority the purchase, discount-quote
   * and renewal flows charge from.
   */
  private async ensureDurations(plan: SubscriptionPlan): Promise<void> {
    for (const months of SUBSCRIPTION_DURATION_MONTHS) {
      await this.prisma.subscriptionDuration.upsert({
        where: {
          planId_durationInMonths: {
            planId: plan.id,
            durationInMonths: months,
          },
        },
        create: {
          planId: plan.id,
          durationInMonths: months,
          price: durationPrice(plan.price, months),
          isActive: true,
        },
        // An admin's price edit must survive the next boot.
        update: {},
      });
    }
  }
}
