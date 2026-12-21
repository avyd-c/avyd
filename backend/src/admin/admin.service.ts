import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { I18nService } from 'nestjs-i18n';

import type {
  DiscountCode,
  Prisma,
  SubscriptionPlan,
  UserSubscription,
} from 'src/generated/prisma/client';
import { AuthService } from 'src/auth/services/auth.service';
import {
  isPrismaCode,
  isUniqueViolation,
  PRISMA_NOT_FOUND,
} from 'src/common/prisma/prisma-errors';
import { toUuidOrNull } from 'src/common/utils/uuid';
import { startOfLocalDay } from 'src/common/utils/date-range';
import { localDayKey } from 'src/reports/reports.breakdowns';
import { PrismaService } from 'src/prisma/prisma.service';
import { AdminUpdateUserDto } from './dto/admin-update-user.dto';
import { ListUsersQueryDto } from 'src/user/dto/list-users.dto';
import { UserService } from 'src/user/services/user.service';
import { PlanResponse, PlanKey } from 'src/subscription/dto/plan-response';
import { toPlanResponse } from 'src/subscription/services/subscription.service';
import {
  DiscountResponse,
  DiscountType,
} from 'src/subscription/dto/discount-response';
import { CreateDiscountDto } from 'src/subscription/dto/create-discount.dto';
import { UpdateDiscountDto } from 'src/subscription/dto/update-discount.dto';
import { ListDiscountsQueryDto } from 'src/subscription/dto/list-discounts.dto';
import { ListSubscriptionsQueryDto } from 'src/subscription/dto/list-subscriptions.dto';
import { AuditService } from 'src/audit/services/audit.service';
import { AdminUpdatePlanDto } from './dto/admin-update-plan.dto';
import { AdminUpdateSubscriptionDto } from './dto/admin-update-subscription.dto';

/** The related rows every admin subscription answer carries. */
const SUBSCRIPTION_INCLUDE = {
  user: { select: { id: true, name: true, phonenumber: true, role: true } },
  plan: { select: { id: true, key: true, name: true, price: true } },
} satisfies Prisma.UserSubscriptionInclude;

/** One subscription row with the two relations the wire shows. */
interface SubscriptionRow {
  id: string;
  durationInMonths: number;
  pricePaid: number;
  originalAmount: number | null;
  discountAmount: number | null;
  discountCode: string | null;
  status: string;
  startDate: Date | string;
  endDate: Date | string;
  authority: string | null;
  refId: string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
  user: {
    id: string;
    name: string | null;
    phonenumber: string | null;
    role: string | null;
  } | null;
  plan: {
    id: string;
    key: string | null;
    name: string | null;
    price: number | null;
  } | null;
}

@Injectable()
export class AdminService {
  constructor(
    private readonly userService: UserService,
    private readonly authService: AuthService,
    private readonly i18n: I18nService,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async getUsers(query: ListUsersQueryDto) {
    return await this.userService.getUsers(query);
  }

  async deleteUser(id: string, actorId?: string) {
    await this.userService.deleteUser(id);
    await this.authService.logout(id);
    // The record lands after the mutation succeeded: a failed delete must
    // never leave a "deleted" row, and a failed write must never block the
    // revocation above it — the throw below only fails this call's answer.
    if (actorId !== undefined) {
      await this.audit.record({
        actorId,
        action: 'audit.user_deleted',
        targetType: 'user',
        targetId: id,
      });
    }
  }

  async getUser(id: string) {
    return await this.userService.getUser(id);
  }

  async updateUser(userId: string, dto: AdminUpdateUserDto, actorId?: string) {
    // Deactivating an account that is still active is the one destructive
    // switch an admin can flip by accident, so it needs an explanation. The
    // raw row is read first: an already-inactive account (or an absent one,
    // whose 404 belongs to the write below) has nothing new to explain. The
    // reason is audit metadata only and is never copied onto the user row.
    if (dto.isActive === false) {
      const current = await this.userService.findById(userId);
      if (current && current.isActive !== false && !dto.reason) {
        throw new BadRequestException('admin.deactivation_reason_required');
      }
    }
    const updated = await this.userService.adminUpdateUser(userId, dto);
    // A tenancy suspension and a role change both invalidate access that was
    // granted under the old state: the former closes every employee of the
    // owner, the latter stops a demoted admin from using a stale role claim.
    const revoked = dto.isActive === false || dto.role !== undefined;
    if (revoked) {
      await this.authService.revokeAllSessions(userId);
    }
    if (dto.isActive === false) {
      await this.authService.suspendTenant(userId);
    } else if (dto.isActive === true) {
      // #511: revocation wins over reactivation. `revokeAllSessions` writes the
      // account-wide `bl_user` cutoff, so clearing it here would delete that
      // cutoff and hand the revoked access tokens back until they expire.
      // `restoreTenant` is a different key and still runs.
      if (!revoked) {
        await this.authService.clearAccountBlacklist(userId);
      }
      await this.authService.restoreTenant(userId);
    }
    if (actorId !== undefined) {
      // `undefined` means "the admin did not send this field": JSON has no
      // undefined, so writing one into the audit row would record a decision
      // that was never made. Only the fields actually sent are kept.
      const details = Object.fromEntries(
        Object.entries(dto as unknown as Record<string, unknown>).filter(
          ([, value]) => value !== undefined,
        ),
      );
      await this.audit.record({
        actorId,
        action: 'audit.user_updated',
        targetType: 'user',
        targetId: userId,
        details,
      });
    }
    return updated;
  }

  /**
   * The whole catalogue for the admin UI, ordered as the storefront orders it.
   *
   * Unlike `SubscriptionService.listActivePlans` there is no `isActive` filter:
   * a retired plan stays a row in the database, and an admin can only bring it
   * back if they can see it. Three rows — no pagination.
   */
  async getPlans(): Promise<PlanResponse[]> {
    const plans = await this.prisma.subscriptionPlan.findMany({
      orderBy: { sortOrder: 'asc' },
    });
    return plans.map((plan) => toPlanResponse(plan));
  }

  /**
   * Edits the copy of one plan: name, description, price and whether it is
   * offered. Nothing else on a plan is an admin's to change — see
   * `AdminUpdatePlanDto`, which is where that decision is recorded.
   */
  async updatePlan(
    dto: AdminUpdatePlanDto,
    actorId?: string,
  ): Promise<PlanResponse> {
    const planId = toUuidOrNull(dto.id);
    const plan = planId
      ? await this.prisma.subscriptionPlan.findUnique({
          where: { id: planId },
        })
      : null;
    // A plan belongs to no tenant, so there is no ownership to fail a
    // permission check for: a wrong id is simply an absent resource.
    if (!plan)
      throw new NotFoundException(this.i18n.t('subscription.plan_not_found'));

    // `undefined` means "the admin did not touch this field", so it must stay
    // out of the write. `key`, `sortOrder` and `limits` are never copied: the
    // global pipe's `whitelist + forbidNonWhitelisted` has already answered a
    // 400 for a body that carried them, so there is nothing here to strip.
    const patch: Record<string, unknown> = {};
    if (dto.name !== undefined) patch.name = dto.name;
    if (dto.description !== undefined) patch.description = dto.description;
    if (dto.price !== undefined) patch.price = dto.price;
    if (dto.isActive !== undefined) patch.isActive = dto.isActive;

    let updated: SubscriptionPlan;
    try {
      updated = await this.prisma.subscriptionPlan.update({
        where: { id: plan.id },
        data: patch as Prisma.SubscriptionPlanUncheckedUpdateInput,
      });
    } catch (err) {
      throw this.notFoundWriteError(err);
    }
    if (actorId !== undefined) {
      await this.audit.record({
        actorId,
        action: 'audit.plan_updated',
        targetType: 'plan',
        targetId: dto.id,
        details: { ...patch },
      });
    }
    return toPlanResponse(updated);
  }

  async getSubscriptions(query: ListSubscriptionsQueryDto): Promise<{
    items: Record<string, unknown>[];
    total: number;
    page: number;
    limit: number;
  }> {
    const page = query.pageNumber;
    const limit = query.pageSize;
    const skip = (page - 1) * limit;
    const [items, total] = await Promise.all([
      this.prisma.userSubscription.findMany({
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        include: SUBSCRIPTION_INCLUDE,
      }),
      this.prisma.userSubscription.count(),
    ]);
    return {
      items: items.map((doc) => this.toSubscriptionResponse(doc)),
      total,
      page,
      limit,
    };
  }

  async deleteSubscription(id: string, actorId?: string): Promise<void> {
    const uuid = toUuidOrNull(id);
    const res = uuid
      ? await this.prisma.userSubscription.deleteMany({ where: { id: uuid } })
      : { count: 0 };
    if (res.count === 0) {
      throw new NotFoundException(
        this.i18n.t('subscription.payment_not_found'),
      );
    }
    if (actorId !== undefined) {
      await this.audit.record({
        actorId,
        action: 'audit.subscription_deleted',
        targetType: 'subscription',
        targetId: id,
      });
    }
  }

  async updateSubscription(
    dto: AdminUpdateSubscriptionDto,
    actorId?: string,
  ): Promise<Record<string, unknown>> {
    const subId = toUuidOrNull(dto.id);
    const sub = subId
      ? await this.prisma.userSubscription.findUnique({ where: { id: subId } })
      : null;
    if (!sub) {
      throw new NotFoundException(
        this.i18n.t('subscription.payment_not_found'),
      );
    }
    if (dto.planId !== undefined) {
      const planId = toUuidOrNull(dto.planId);
      const plan = planId
        ? await this.prisma.subscriptionPlan.findUnique({
            where: { id: planId },
          })
        : null;
      if (!plan) {
        throw new NotFoundException(this.i18n.t('subscription.plan_not_found'));
      }
    }

    // `undefined` means "untouched" and stays out of the write; the unchecked
    // variant lets the plan FK be swapped by id without a relation wrapper.
    const data: Prisma.UserSubscriptionUncheckedUpdateInput = {};
    if (dto.planId !== undefined) data.planId = dto.planId;
    if (dto.durationInMonths !== undefined) {
      data.durationInMonths = dto.durationInMonths;
    }
    if (dto.pricePaid !== undefined) data.pricePaid = dto.pricePaid;
    if (dto.status !== undefined) {
      data.status = dto.status as UserSubscription['status'];
    }
    if (dto.startDate !== undefined) data.startDate = dto.startDate;
    if (dto.endDate !== undefined) data.endDate = dto.endDate;

    let updated: SubscriptionRow;
    try {
      updated = await this.prisma.userSubscription.update({
        where: { id: sub.id },
        data,
        include: SUBSCRIPTION_INCLUDE,
      });
    } catch (err) {
      throw this.notFoundWriteError(err, 'subscription.payment_not_found');
    }
    if (actorId !== undefined) {
      const changed = { ...(dto as unknown as Record<string, unknown>) };
      delete changed.id;
      await this.audit.record({
        actorId,
        action: 'audit.subscription_updated',
        targetType: 'subscription',
        targetId: dto.id,
        details: changed,
      });
    }
    return this.toSubscriptionResponse(updated);
  }

  private toSubscriptionResponse(
    doc: SubscriptionRow,
  ): Record<string, unknown> {
    const toIso = (v: Date | string | null | undefined): string | null =>
      v ? new Date(v).toISOString() : null;
    return {
      id: doc.id,
      user: doc.user
        ? {
            id: doc.user.id,
            name: doc.user.name ?? null,
            phonenumber: doc.user.phonenumber ?? null,
            role: doc.user.role ?? null,
          }
        : null,
      plan: doc.plan
        ? {
            id: doc.plan.id,
            key: doc.plan.key ?? null,
            name: doc.plan.name ?? null,
            price: doc.plan.price ?? null,
          }
        : null,
      planKey: doc.plan?.key ?? null,
      durationInMonths: doc.durationInMonths ?? null,
      pricePaid: doc.pricePaid ?? null,
      originalAmount: doc.originalAmount ?? null,
      discountAmount: doc.discountAmount ?? null,
      discountCode: doc.discountCode ?? null,
      status: doc.status ?? null,
      startDate: toIso(doc.startDate),
      endDate: toIso(doc.endDate),
      authority: doc.authority ?? null,
      refId: doc.refId ?? null,
      createdAt: toIso(doc.createdAt),
      updatedAt: toIso(doc.updatedAt),
    };
  }

  async getDiscounts(query: ListDiscountsQueryDto) {
    const page = query.pageNumber;
    const limit = query.pageSize;
    const skip = (page - 1) * limit;
    const [items, total] = await Promise.all([
      this.prisma.discountCode.findMany({
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.discountCode.count(),
    ]);
    return {
      items: items.map((d) => this.toDiscountResponse(d)),
      total,
      page,
      limit,
    };
  }

  async getDiscount(id: string): Promise<DiscountResponse> {
    const uuid = toUuidOrNull(id);
    const d = uuid
      ? await this.prisma.discountCode.findUnique({ where: { id: uuid } })
      : null;
    if (!d)
      throw new NotFoundException(
        this.i18n.t('subscription.discount_not_found'),
      );
    return this.toDiscountResponse(d);
  }

  async createDiscount(
    dto: CreateDiscountDto,
    actorId?: string,
  ): Promise<DiscountResponse> {
    const code = dto.code.trim().toUpperCase();
    const existing = await this.prisma.discountCode.findUnique({
      where: { code },
    });
    if (existing) {
      throw new ConflictException(
        this.i18n.t('subscription.discount_code_exists'),
      );
    }
    let created: DiscountCode;
    try {
      created = await this.prisma.discountCode.create({
        data: {
          code,
          type: dto.type as DiscountCode['type'],
          value: dto.value,
          maxUses: dto.maxUses ?? null,
          usedCount: 0,
          expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null,
          applicablePlans: dto.applicablePlans ?? [],
          applicableToOrders: dto.applicableToOrders ?? false,
          isActive: dto.isActive ?? true,
        },
      });
    } catch (err) {
      throw this.discountWriteError(err);
    }
    if (actorId !== undefined) {
      await this.audit.record({
        actorId,
        action: 'audit.discount_created',
        targetType: 'discount',
        targetId: created.id,
        details: { ...(dto as unknown as Record<string, unknown>) },
      });
    }
    return this.toDiscountResponse(created);
  }

  async updateDiscount(
    dto: UpdateDiscountDto,
    actorId?: string,
  ): Promise<DiscountResponse> {
    const current = await this.findDiscountOrFail(dto.id);
    const effectiveType = dto.type ?? current.type;
    const effectiveValue = dto.value ?? current.value;
    if (effectiveType === 'amount' && !Number.isInteger(effectiveValue)) {
      throw new BadRequestException(
        this.i18n.t('subscription.discount_amount_value_invalid'),
      );
    }
    const code =
      dto.code !== undefined ? dto.code.trim().toUpperCase() : undefined;
    if (code !== undefined && code !== current.code) {
      const exists = await this.prisma.discountCode.findUnique({
        where: { code },
      });
      if (exists) {
        throw new ConflictException(
          this.i18n.t('subscription.discount_code_exists'),
        );
      }
    }

    const data: Prisma.DiscountCodeUncheckedUpdateInput = {};
    if (code !== undefined) data.code = code;
    if (dto.type !== undefined) data.type = dto.type as DiscountCode['type'];
    if (dto.value !== undefined) data.value = dto.value;
    if (dto.maxUses !== undefined) data.maxUses = dto.maxUses;
    if (dto.expiresAt !== undefined) {
      data.expiresAt = dto.expiresAt ? new Date(dto.expiresAt) : null;
    }
    if (dto.applicablePlans !== undefined) {
      data.applicablePlans = dto.applicablePlans;
    }
    if (dto.applicableToOrders !== undefined) {
      data.applicableToOrders = dto.applicableToOrders;
    }
    if (dto.isActive !== undefined) data.isActive = dto.isActive;

    let updated: DiscountCode;
    try {
      updated = await this.prisma.discountCode.update({
        where: { id: current.id },
        data,
      });
    } catch (err) {
      throw this.discountWriteError(err);
    }
    if (actorId !== undefined) {
      const changed = { ...(dto as unknown as Record<string, unknown>) };
      delete changed.id;
      await this.audit.record({
        actorId,
        action: 'audit.discount_updated',
        targetType: 'discount',
        targetId: dto.id,
        details: changed,
      });
    }
    return this.toDiscountResponse(updated);
  }

  async deleteDiscount(id: string, actorId?: string): Promise<void> {
    const uuid = toUuidOrNull(id);
    const res = uuid
      ? await this.prisma.discountCode.deleteMany({ where: { id: uuid } })
      : { count: 0 };
    if (res.count === 0) {
      throw new NotFoundException(
        this.i18n.t('subscription.discount_not_found'),
      );
    }
    if (actorId !== undefined) {
      await this.audit.record({
        actorId,
        action: 'audit.discount_deleted',
        targetType: 'discount',
        targetId: id,
      });
    }
  }

  private async findDiscountOrFail(id: string): Promise<DiscountCode> {
    const uuid = toUuidOrNull(id);
    const d = uuid
      ? await this.prisma.discountCode.findUnique({ where: { id: uuid } })
      : null;
    if (!d) {
      throw new NotFoundException(
        this.i18n.t('subscription.discount_not_found'),
      );
    }
    return d;
  }

  /** A unique collision on `code` is the caller's clash, never a 500. */
  private discountWriteError(err: unknown): unknown {
    if (isUniqueViolation(err)) {
      return new ConflictException(
        this.i18n.t('subscription.discount_code_exists'),
      );
    }
    if (isPrismaCode(err, PRISMA_NOT_FOUND)) {
      return new NotFoundException(
        this.i18n.t('subscription.discount_not_found'),
      );
    }
    return err;
  }

  /** `P2025` means the row vanished between the read and the write. */
  private notFoundWriteError(
    err: unknown,
    notFoundKey = 'subscription.plan_not_found',
  ): unknown {
    if (isPrismaCode(err, PRISMA_NOT_FOUND)) {
      return new NotFoundException(this.i18n.t(notFoundKey));
    }
    return err;
  }

  private toDiscountResponse(d: DiscountCode): DiscountResponse {
    return {
      id: d.id,
      code: d.code,
      type: d.type as DiscountType,
      value: d.value,
      maxUses: d.maxUses ?? null,
      usedCount: d.usedCount ?? 0,
      expiresAt: d.expiresAt ? d.expiresAt.toISOString() : null,
      applicablePlans: (d.applicablePlans ?? []) as PlanKey[],
      applicableToOrders: d.applicableToOrders === true,
      isActive: d.isActive === true,
    };
  }

  async getAnalytics() {
    const now = new Date();
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    // The same helper the reports module uses, so "today" and the daily bucket
    // key cannot disagree about where a local day begins.
    const startOfToday = startOfLocalDay(now);

    const [
      userCount,
      activeUsers,
      newUsers7d,
      orderCount,
      ordersToday,
      orders7d,
      revenueAgg,
      statusAgg,
      trendOrders,
      topCustomerRows,
      subscriptions,
      discountsTotal,
      discountsActive,
    ] = await Promise.all([
      this.prisma.user.count(),
      this.prisma.user.count({ where: { isActive: true } }),
      this.prisma.user.count({ where: { createdAt: { gte: sevenDaysAgo } } }),
      // "Order" figures share revenue's definition: a cancelled order is not
      // a business order, wherever a count appears in this response.
      this.prisma.order.count({ where: { status: { not: 'cancelled' } } }),
      this.prisma.order.count({
        where: {
          createdAt: { gte: startOfToday },
          status: { not: 'cancelled' },
        },
      }),
      this.prisma.order.count({
        where: {
          createdAt: { gte: sevenDaysAgo },
          status: { not: 'cancelled' },
        },
      }),
      this.prisma.order.aggregate({
        where: { status: { not: 'cancelled' } },
        _sum: { total: true },
        _count: { _all: true },
      }),
      this.prisma.order.groupBy({
        by: ['status'],
        _count: { _all: true },
      }),
      // One bounded window read. Bucketing happens on the local calendar day
      // with the same helper that derives `startOfToday`; a UTC `date_trunc`
      // would file a Tehran evening under the previous day and disagree with
      // "today". Only the columns the trend needs are selected.
      this.prisma.order.findMany({
        where: { createdAt: { gte: sevenDaysAgo } },
        select: { createdAt: true, total: true, status: true },
      }),
      this.prisma.order.groupBy({
        by: ['userId'],
        where: { status: { not: 'cancelled' } },
        _count: { _all: true },
        _sum: { total: true },
        orderBy: { _sum: { total: 'desc' } },
        take: 5,
      }),
      this.prisma.userSubscription.findMany({
        select: {
          status: true,
          pricePaid: true,
          plan: { select: { key: true } },
        },
      }),
      this.prisma.discountCode.count(),
      this.prisma.discountCode.count({ where: { isActive: true } }),
    ]);

    const revenue = revenueAgg._sum.total ?? 0;
    const nonCancelledCount = revenueAgg._count?._all ?? 0;
    const averageOrder =
      nonCancelledCount > 0
        ? Math.round(revenue / Math.max(1, nonCancelledCount))
        : 0;

    const byStatus: Record<string, number> = {};
    for (const row of statusAgg) {
      byStatus[row.status] = row._count._all;
    }

    const buckets = new Map<
      string,
      { date: string; orders: number; revenue: number }
    >();
    for (const order of trendOrders) {
      if (order.status === 'cancelled') continue;
      const date = localDayKey(order.createdAt);
      const bucket = buckets.get(date) ?? { date, orders: 0, revenue: 0 };
      bucket.orders += 1;
      bucket.revenue += order.total;
      buckets.set(date, bucket);
    }
    const daily = [...buckets.values()].sort((left, right) =>
      left.date < right.date ? -1 : left.date > right.date ? 1 : 0,
    );

    const customerIds = topCustomerRows.map((row) => row.userId);
    const customers =
      customerIds.length > 0
        ? await this.prisma.user.findMany({
            where: { id: { in: customerIds } },
            select: { id: true, name: true, phonenumber: true },
          })
        : [];
    const byCustomerId = new Map(customers.map((user) => [user.id, user]));
    const topCustomers = topCustomerRows.map((row) => ({
      userId: row.userId,
      name: byCustomerId.get(row.userId)?.name ?? '—',
      phonenumber: byCustomerId.get(row.userId)?.phonenumber ?? null,
      orderCount: row._count._all,
      revenue: row._sum.total ?? 0,
    }));

    const subscriptionsTotal = subscriptions.length;
    const subscriptionsActive = subscriptions.filter(
      (s) => s.status === 'completed',
    ).length;
    const subscriptionRevenue = subscriptions.reduce(
      (sum, s) =>
        s.status === 'completed'
          ? sum + (typeof s.pricePaid === 'number' ? s.pricePaid : 0)
          : sum,
      0,
    );

    const byPlan: Record<string, number> = {};
    for (const sub of subscriptions) {
      const planKey =
        sub.plan && typeof sub.plan.key === 'string' ? sub.plan.key : 'unknown';
      byPlan[planKey] = (byPlan[planKey] ?? 0) + 1;
    }

    return {
      users: {
        total: userCount,
        active: activeUsers,
        newLast7Days: newUsers7d,
      },
      orders: {
        total: orderCount,
        today: ordersToday,
        last7Days: orders7d,
        byStatus,
      },
      revenue: {
        total: revenue,
        averageOrder,
      },
      subscriptions: {
        total: subscriptionsTotal,
        active: subscriptionsActive,
        revenue: subscriptionRevenue,
        byPlan,
      },
      discounts: {
        total: discountsTotal,
        active: discountsActive,
      },
      topCustomers,
      daily,
    };
  }
}
