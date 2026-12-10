import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { I18nService } from 'nestjs-i18n';

import type {
  DiscountCode,
  Prisma,
  SubscriptionPlan,
  UserSubscription,
} from 'src/generated/prisma/client';
import {
  isPrismaCode,
  isUniqueViolation,
  PRISMA_NOT_FOUND,
} from 'src/common/prisma/prisma-errors';
import { toUuidOrNull } from 'src/common/utils/uuid';
import { PrismaService } from 'src/prisma/prisma.service';

import {
  PlanResponse,
  PlanSnapshotResponse,
  type PlanKey,
  type PlanSubscriptionResponse,
} from '../dto/plan-response';
import {
  PaymentResponse,
  VerifyPaymentResponse,
} from '../dto/payment-response';
import {
  DiscountResponse,
  ValidateDiscountResponse,
  DiscountType,
} from '../dto/discount-response';

import { PlanLimitsService, planLimitsOf } from './plan-limits.service';
import {
  durationPrice,
  SUBSCRIPTION_DURATION_MONTHS,
  type SubscriptionDurationMonths,
} from '../subscription.constants';
import { ZarinpalService } from './zarinpal.service';
import { MessagingService } from 'src/messaging/messaging.service';

import { PurchaseSubscriptionDto } from '../dto/purchase-subscription.dto';
import { VerifyPaymentDto } from '../dto/verify-payment.dto';
import { ValidateDiscountDto } from '../dto/validate-discount.dto';
import { ListSubscriptionsQueryDto } from '../dto/list-subscriptions.dto';
import { CreateDiscountDto } from '../dto/create-discount.dto';
import { UpdateDiscountDto } from '../dto/update-discount.dto';

/**
 * One stored plan row → the wire shape.
 *
 * The database keeps the ten limits as columns, so the nested `limits` object
 * is rebuilt here through `planLimitsOf` — the single place that knows `null`
 * (unlimited) from `0` (not included).
 */
export function toPlanResponse(plan: SubscriptionPlan): PlanResponse {
  return {
    id: plan.id,
    key: plan.key,
    name: plan.name,
    description: plan.description,
    price: plan.price,
    sortOrder: plan.sortOrder,
    isActive: plan.isActive === true,
    limits: planLimitsOf(plan),
  };
}

export function addMonths(date: Date, months: number): Date {
  const d = new Date(date.getTime());
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const lastDay = new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0),
  ).getUTCDate();
  d.setUTCDate(Math.min(day, lastDay));
  return d;
}

/** The owner-facing subscription row for history/cancel/renew. */
export interface UserSubscriptionItem {
  id: string;
  /** The plan id; the row is read without a relation, so no key/name here. */
  plan: string;
  status: string;
  durationInMonths: number;
  /** Toman actually paid. */
  pricePaid: number;
  startDate: string | null;
  endDate: string | null;
  createdAt: string | null;
}

/** The columns `toUserSubscriptionResponse` reads off a stored row. */
interface UserSubscriptionRow {
  id: string;
  planId: string;
  status: string;
  durationInMonths: number;
  pricePaid: number;
  startDate: Date | string | null;
  endDate: Date | string | null;
  createdAt: Date | string | null;
}

function isoOrNull(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const date = value instanceof Date ? value : new Date(value as string);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

export function toUserSubscriptionResponse(
  row: UserSubscriptionRow,
): UserSubscriptionItem {
  return {
    id: row.id,
    plan: row.planId,
    status: typeof row.status === 'string' ? row.status : '',
    durationInMonths:
      typeof row.durationInMonths === 'number' ? row.durationInMonths : 0,
    pricePaid: typeof row.pricePaid === 'number' ? row.pricePaid : 0,
    startDate: isoOrNull(row.startDate),
    endDate: isoOrNull(row.endDate),
    createdAt: isoOrNull(row.createdAt),
  };
}

@Injectable()
export class SubscriptionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly planLimits: PlanLimitsService,
    private readonly zarinpal: ZarinpalService,
    private readonly i18n: I18nService,
    private readonly config: ConfigService,
    private readonly messaging: MessagingService,
  ) {}

  /** The purchasable catalogue, free first. A retired plan is not offered. */
  async listActivePlans(): Promise<PlanResponse[]> {
    const plans = await this.prisma.subscriptionPlan.findMany({
      where: { isActive: true },
      orderBy: { sortOrder: 'asc' },
    });
    return plans.map((plan) => toPlanResponse(plan));
  }

  /**
   * `{ plan, usage, subscription }` for the signed-in owner, for the plan
   * dashboard.
   */
  async getSnapshot(userId: string): Promise<PlanSnapshotResponse> {
    const userUuid = toUuidOrNull(userId);
    const [plan, usage, user, latest] = await Promise.all([
      this.planLimits.resolvePlan(userId),
      this.planLimits.usageFor(userId),
      userUuid
        ? this.prisma.user.findUnique({
            where: { id: userUuid },
            select: {
              subscriptionStartDate: true,
              subscriptionEndDate: true,
            },
          })
        : Promise.resolve(null),
      // The term that counts is the newest payment for the plan the owner is
      // actually on. `cancelled` stays in the lookup because the paid window
      // (and the plan) survives a cancellation until `endDate`; a row for a
      // previous plan or an admin-assigned plan with no payment must not be
      // presented as the current term.
      userUuid
        ? this.prisma.userSubscription.findFirst({
            where: {
              userId: userUuid,
              status: { in: ['completed', 'cancelled'] },
            },
            orderBy: { createdAt: 'desc' },
            select: { planId: true, durationInMonths: true, pricePaid: true },
          })
        : Promise.resolve(null),
    ]);
    const endDate = user?.subscriptionEndDate ?? null;
    const startDate = user?.subscriptionStartDate
      ? user.subscriptionStartDate.toISOString()
      : null;
    const daysRemaining =
      endDate !== null
        ? Math.ceil((endDate.getTime() - Date.now()) / 86400000)
        : null;
    const isExpiringSoon =
      endDate !== null &&
      daysRemaining !== null &&
      daysRemaining >= 0 &&
      daysRemaining <= 7;
    const currentTerm = latest?.planId === plan.id ? latest : null;
    const subscription: PlanSubscriptionResponse = {
      startDate,
      endDate: endDate ? endDate.toISOString() : null,
      daysRemaining,
      isExpiringSoon,
      durationInMonths: currentTerm?.durationInMonths ?? null,
      pricePaid: currentTerm?.pricePaid ?? null,
    };
    return {
      plan: toPlanResponse(plan),
      usage,
      subscription,
    };
  }

  // ---------- Purchase flow ----------

  async purchase(
    userId: string,
    dto: PurchaseSubscriptionDto,
  ): Promise<PaymentResponse> {
    if (!dto || !dto.planKey) {
      throw new BadRequestException(
        this.i18n.t('subscription.plan_not_purchasable'),
      );
    }
    const plan = await this.prisma.subscriptionPlan.findFirst({
      where: { key: dto.planKey as SubscriptionPlan['key'], isActive: true },
    });
    if (!plan) {
      throw new NotFoundException(this.i18n.t('subscription.plan_not_found'));
    }
    if (plan.key === 'free' || plan.price <= 0) {
      throw new BadRequestException(
        this.i18n.t('subscription.plan_not_purchasable'),
      );
    }
    const months = SUBSCRIPTION_DURATION_MONTHS.includes(
      dto.durationInMonths as SubscriptionDurationMonths,
    )
      ? dto.durationInMonths
      : 0;
    if (!months) {
      throw new BadRequestException(
        this.i18n.t('subscription.duration_invalid'),
      );
    }

    const baseAmount = durationPrice(plan.price, months);

    // discount: validated before anything is written, so a refused code never
    // leaves a pending subscription behind. The use is then reserved here —
    // before the gateway call — with a conditional increment: two buyers
    // racing for the last use cannot both reach Zarinpal, and verify only
    // activates what purchase already reserved.
    let discountDoc: DiscountCode | null = null;
    let discountAmount = 0;
    let reservedCode: string | null = null;
    if (dto.discountCode) {
      const code = dto.discountCode.trim().toUpperCase();
      discountDoc = await this.prisma.discountCode.findUnique({
        where: { code },
      });
      const validation = this.validateDiscountDoc(
        discountDoc,
        plan.key,
        baseAmount,
      );
      if (!validation.ok || !discountDoc) {
        throw new BadRequestException(
          this.i18n.t(
            `subscription.${validation.reason ?? 'discount_invalid'}`,
          ),
        );
      }
      discountAmount = validation.discountAmount;
      const where: Prisma.DiscountCodeWhereInput = {
        code,
        isActive: true,
        ...(discountDoc.maxUses !== null
          ? { usedCount: { lt: discountDoc.maxUses } }
          : {}),
      };
      const reserved = await this.prisma.discountCode.updateMany({
        where,
        data: { usedCount: { increment: 1 } },
      });
      if (reserved.count === 0) {
        // Another purchase took the last use between the validation read and
        // this write. Reject before creating a row or calling the gateway.
        throw new BadRequestException(
          this.i18n.t('subscription.discount_used_up'),
        );
      }
      reservedCode = code;
    }

    const payable = baseAmount - discountAmount;
    if (payable <= 0) {
      throw new BadRequestException(
        this.i18n.t('subscription.discount_invalid'),
      );
    }

    const callbackBase =
      this.config.get<string>('FRONTEND_URL') ||
      this.config.get<string>('CORS_ORIGIN') ||
      'http://localhost:3000';
    const callbackUrl = `${callbackBase.replace(/\/$/, '')}/subscription/callback`;

    // create pending subscription
    const startDate = new Date();
    let sub: UserSubscription;
    try {
      sub = await this.prisma.userSubscription.create({
        data: {
          userId,
          planId: plan.id,
          durationInMonths: months,
          pricePaid: payable,
          originalAmount: baseAmount,
          discountAmount,
          discountCode: discountDoc?.code ?? null,
          startDate,
          endDate: addMonths(startDate, months),
          status: 'pending',
        },
      });
    } catch (err) {
      // No pending row means no payment and no future verify: give the
      // reserved use straight back instead of leaking the cap.
      await this.releaseDiscount(reservedCode);
      throw err;
    }

    let authority: string;
    let paymentUrl: string;
    try {
      const req = await this.zarinpal.requestPayment({
        amount: payable,
        callbackUrl,
        description: `avyd subscription ${plan.key} ${months}m`,
      });
      authority = req.authority;
      paymentUrl = this.zarinpal.startPayUrl + authority;
    } catch {
      await this.prisma.userSubscription.update({
        where: { id: sub.id },
        data: { status: 'failed' },
      });
      // No authority was obtained, so this row can never be verified. The
      // reservation would otherwise burn a use of a capped code for nothing.
      await this.releaseDiscount(sub.discountCode);
      throw new BadRequestException(
        this.i18n.t('subscription.zarinpal_request_failed'),
      );
    }

    try {
      await this.prisma.userSubscription.update({
        where: { id: sub.id },
        data: { authority },
      });
    } catch (err) {
      // Without the authority the row cannot be verified or paid, so its
      // reservation must not survive the failure.
      await this.prisma.userSubscription.update({
        where: { id: sub.id },
        data: { status: 'failed' },
      });
      await this.releaseDiscount(sub.discountCode);
      throw err;
    }

    return { authority, amount: payable, paymentUrl };
  }

  async verify(
    userId: string,
    dto: VerifyPaymentDto,
  ): Promise<VerifyPaymentResponse> {
    const sub = await this.prisma.userSubscription.findFirst({
      where: { authority: dto.authority },
    });
    if (!sub) {
      throw new NotFoundException(
        this.i18n.t('subscription.payment_not_found'),
      );
    }
    if (sub.userId !== userId) {
      throw new NotFoundException(
        this.i18n.t('subscription.payment_not_found'),
      );
    }
    if (sub.status !== 'pending' && sub.status !== 'completed') {
      // A failed/expired/cancelled row can never be activated by a callback.
      // A success-shaped answer here took money without granting a plan.
      throw new ConflictException(
        this.i18n.t('subscription.payment_not_pending'),
      );
    }
    if (sub.status === 'completed') {
      const plan = await this.prisma.subscriptionPlan.findUnique({
        where: { id: sub.planId },
      });
      return {
        refId: sub.refId ?? '',
        authority: sub.authority ?? dto.authority,
        amount: sub.pricePaid,
        planKey: (plan?.key ?? 'free') as PlanKey,
        endDate: sub.endDate.toISOString(),
      };
    }
    if (dto.status && dto.status.toUpperCase() === 'NOK') {
      // Claim the transition conditionally: only the callback that actually
      // closes a pending row releases its reservation, so a repeated callback
      // cannot decrement the counter twice.
      const closed = await this.prisma.userSubscription.updateMany({
        where: { id: sub.id, status: 'pending' },
        data: { status: 'failed' },
      });
      if (closed.count > 0) await this.releaseDiscount(sub.discountCode);
      throw new BadRequestException(this.i18n.t('subscription.payment_failed'));
    }

    const plan = await this.prisma.subscriptionPlan.findUnique({
      where: { id: sub.planId },
    });
    if (!plan) {
      throw new NotFoundException(this.i18n.t('subscription.plan_not_found'));
    }

    let verifyRes: { code: number; refId: string | number };
    try {
      verifyRes = await this.zarinpal.verifyPayment({
        amount: sub.pricePaid,
        authority: dto.authority,
      });
    } catch {
      // Keep the row pending: verify is retryable, so a gateway outage never
      // leaves a captured payment on an inactive plan with no path forward.
      // The reserved use stays held until a retry succeeds or the callback
      // reports a definitive failure above.
      throw new BadRequestException(
        this.i18n.t('subscription.zarinpal_verify_failed'),
      );
    }

    if (verifyRes.code !== 100 && verifyRes.code !== 101) {
      const closed = await this.prisma.userSubscription.updateMany({
        where: { id: sub.id, status: 'pending' },
        data: { status: 'failed' },
      });
      if (closed.count > 0) await this.releaseDiscount(sub.discountCode);
      throw new BadRequestException(this.i18n.t('subscription.payment_failed'));
    }

    const refId = String(verifyRes.refId ?? '');

    // The email is best-effort only. The term is recomputed inside the
    // transaction after the user row is locked — a stale read here would let a
    // second callback overwrite the first one's extension.
    const userDoc = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { email: true },
    });

    // The subscription claim and the user's plan switch are one unit, so a
    // partial activation can never be observed. The discount was already
    // reserved by purchase; redeeming it again here would double-spend the
    // cap after the money was captured. The user row is locked first, so both
    // the claim and the term calculation are serialized per owner.
    let outcome:
      | { kind: 'replay'; refId: string | null; endDate: Date }
      | { kind: 'activation'; startDate: Date; endDate: Date };
    try {
      outcome = await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`
          SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE
        `;

        const current = await tx.user.findUnique({
          where: { id: userId },
          select: { subscriptionEndDate: true },
        });
        const existingEnd = current?.subscriptionEndDate ?? null;
        const now = new Date();
        const startDate =
          existingEnd && existingEnd.getTime() > now.getTime()
            ? existingEnd
            : now;
        const endDate = addMonths(startDate, sub.durationInMonths);

        const claim = await tx.userSubscription.updateMany({
          where: { id: sub.id, status: 'pending' },
          data: { status: 'completed', refId, startDate, endDate },
        });
        if (claim.count === 0) {
          // A concurrent callback claimed the row. Only a completed record may
          // replay; any other transition is a real conflict, never a 200.
          const fresh = await tx.userSubscription.findUnique({
            where: { id: sub.id },
            select: { status: true, refId: true, endDate: true },
          });
          if (fresh?.status === 'completed' && fresh.endDate) {
            return {
              kind: 'replay' as const,
              refId: fresh.refId,
              endDate: fresh.endDate,
            };
          }
          throw new ConflictException(
            this.i18n.t('subscription.payment_not_pending'),
          );
        }

        // Single live record: every prior completed subscription for this
        // owner closes as expired. The record just completed is excluded so it
        // is not expired by its own verification; corrections stay new rows,
        // never edits.
        await tx.userSubscription.updateMany({
          where: { userId, status: 'completed', id: { not: sub.id } },
          data: { status: 'expired' },
        });

        await tx.user.update({
          where: { id: userId },
          data: {
            currentPlanId: plan.id,
            subscriptionStartDate: startDate,
            subscriptionEndDate: endDate,
          },
        });

        return { kind: 'activation' as const, startDate, endDate };
      });
    } catch (err) {
      // The row vanished between the read and the write: absent, not a 500.
      if (isPrismaCode(err, PRISMA_NOT_FOUND)) {
        throw new NotFoundException(
          this.i18n.t('subscription.payment_not_found'),
        );
      }
      throw err;
    }

    if (outcome.kind === 'replay') {
      // The concurrent callback already activated the plan: return its stored
      // result without charging the gateway or writing anything again.
      return {
        refId: outcome.refId ?? sub.refId ?? '',
        authority: sub.authority ?? dto.authority,
        amount: sub.pricePaid,
        planKey: plan.key as PlanKey,
        endDate: outcome.endDate.toISOString(),
      };
    }
    const { endDate } = outcome;

    // Best-effort activation email: the payment is already committed in the
    // subscription and user rows above, so a delivery failure must never roll
    // back a paid plan. Failures are swallowed on purpose (MessagingService
    // already logs them).
    try {
      const email = userDoc?.email;
      if (email) {
        const frontendBase =
          this.config.get<string>('FRONTEND_URL') ||
          this.config.get<string>('CORS_ORIGIN') ||
          'http://localhost:3000';
        await this.messaging.send({
          kind: 'promotion',
          channel: 'email',
          address: { to: email },
          payload: {
            title: 'اشتراک شما فعال شد',
            body: `پلن ${plan.name} با موفقیت فعال شد. اعتبار تا ${endDate.toLocaleDateString('fa-IR')}.`,
            url: `${frontendBase.replace(/\/$/, '')}/dashboard/settings/billing`,
          },
        });
      }
    } catch {
      // Delivery failures are logged by MessagingService; never fail verify.
    }

    return {
      refId: verifyRes.refId ?? '',
      authority: dto.authority,
      amount: sub.pricePaid,
      planKey: plan.key as PlanKey,
      endDate: endDate.toISOString(),
    };
  }

  // ---------- Owner lifecycle: history, cancel, renew ----------

  /**
   * The owner's own ledger, newest first. Ownership is the filter itself, so
   * a foreign record reads as absent (`NotFound` semantics, never `Forbidden`).
   */
  async history(
    userId: string,
    query: ListSubscriptionsQueryDto,
  ): Promise<{
    items: UserSubscriptionItem[];
    total: number;
    page: number;
    limit: number;
  }> {
    const page = query.pageNumber;
    const limit = query.pageSize;
    const skip = (page - 1) * limit;
    const where: Prisma.UserSubscriptionWhereInput = { userId };
    const [items, total] = await Promise.all([
      this.prisma.userSubscription.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.userSubscription.count({ where }),
    ]);
    return {
      items: items.map(toUserSubscriptionResponse),
      total,
      page,
      limit,
    };
  }

  /**
   * Gives up the owner's latest completed subscription. The record is closed
   * as `cancelled`, never deleted: the ledger stays append-only.
   */
  async cancel(userId: string): Promise<UserSubscriptionItem> {
    const latest = await this.prisma.userSubscription.findFirst({
      where: { userId, status: 'completed' },
      orderBy: { createdAt: 'desc' },
    });
    if (!latest) {
      throw new NotFoundException('subscription.no_active_subscription');
    }
    let cancelled: UserSubscription;
    try {
      cancelled = await this.prisma.userSubscription.update({
        where: { id: latest.id },
        data: { status: 'cancelled' },
      });
    } catch (err) {
      // The row vanished between the read and the write: absent, not a 500.
      if (isPrismaCode(err, PRISMA_NOT_FOUND)) {
        throw new NotFoundException('subscription.no_active_subscription');
      }
      throw err;
    }
    return toUserSubscriptionResponse(cancelled);
  }

  /**
   * Opens a pending extension on the same plan and duration as the owner's
   * latest completed subscription. Payment still goes through the purchase
   * flow: no gateway call and no plan switch happen here.
   */
  async renew(userId: string): Promise<UserSubscriptionItem> {
    const latest = await this.prisma.userSubscription.findFirst({
      where: { userId, status: 'completed' },
      orderBy: { createdAt: 'desc' },
    });
    if (!latest) {
      throw new NotFoundException('subscription.no_active_subscription');
    }
    const plan = await this.prisma.subscriptionPlan.findUnique({
      where: { id: latest.planId },
    });
    if (!plan) {
      throw new NotFoundException('subscription.plan_not_found');
    }
    const now = new Date();
    const startDate =
      latest.endDate && new Date(latest.endDate).getTime() > now.getTime()
        ? new Date(latest.endDate)
        : now;
    const amount = durationPrice(plan.price, latest.durationInMonths);
    const created = await this.prisma.userSubscription.create({
      data: {
        userId,
        planId: plan.id,
        durationInMonths: latest.durationInMonths,
        pricePaid: amount,
        originalAmount: amount,
        discountAmount: 0,
        startDate,
        endDate: addMonths(startDate, latest.durationInMonths),
        status: 'pending',
      },
    });
    return toUserSubscriptionResponse(created);
  }

  // ---------- Discount validation ----------

  async validateDiscount(
    userId: string,
    dto: ValidateDiscountDto,
  ): Promise<ValidateDiscountResponse> {
    const plan = await this.prisma.subscriptionPlan.findFirst({
      where: { key: dto.planKey as SubscriptionPlan['key'], isActive: true },
    });
    if (!plan) {
      throw new NotFoundException(this.i18n.t('subscription.plan_not_found'));
    }
    if (plan.price <= 0 || plan.key === 'free') {
      throw new BadRequestException(
        this.i18n.t('subscription.plan_not_purchasable'),
      );
    }
    const months = SUBSCRIPTION_DURATION_MONTHS.includes(
      dto.durationInMonths as SubscriptionDurationMonths,
    )
      ? dto.durationInMonths
      : 0;
    if (!months) {
      throw new BadRequestException(
        this.i18n.t('subscription.duration_invalid'),
      );
    }
    const baseAmount = durationPrice(plan.price, months);
    const codeDoc = await this.prisma.discountCode.findUnique({
      where: { code: dto.code.trim().toUpperCase() },
    });
    const result = this.validateDiscountDoc(codeDoc, plan.key, baseAmount);
    if (!result.ok || !codeDoc) {
      throw new BadRequestException(
        this.i18n.t(`subscription.${result.reason}`),
      );
    }
    return {
      code: codeDoc.code,
      type: codeDoc.type as DiscountType,
      value: codeDoc.value,
      baseAmount,
      discountAmount: result.discountAmount,
      payableAmount: baseAmount - result.discountAmount,
    };
  }

  private validateDiscountDoc(
    codeDoc: DiscountCode | null,
    planKey: string,
    baseAmount: number,
  ): { ok: boolean; reason?: string; discountAmount: number } {
    if (!codeDoc || codeDoc.isActive !== true) {
      return { ok: false, reason: 'discount_invalid', discountAmount: 0 };
    }
    if (codeDoc.expiresAt && codeDoc.expiresAt.getTime() < Date.now()) {
      return { ok: false, reason: 'discount_expired', discountAmount: 0 };
    }
    if (codeDoc.maxUses !== null && codeDoc.usedCount >= codeDoc.maxUses) {
      return { ok: false, reason: 'discount_used_up', discountAmount: 0 };
    }
    if (
      codeDoc.applicablePlans &&
      codeDoc.applicablePlans.length > 0 &&
      !codeDoc.applicablePlans.includes(planKey)
    ) {
      return {
        ok: false,
        reason: 'discount_not_applicable',
        discountAmount: 0,
      };
    }
    let discountAmount = 0;
    if (codeDoc.type === 'percent') {
      discountAmount = Math.round((baseAmount * codeDoc.value) / 100);
    } else {
      discountAmount = Math.min(codeDoc.value, baseAmount);
    }
    if (discountAmount >= baseAmount) {
      // leave at least 1 toman payable
      discountAmount = baseAmount - 1;
    }
    return { ok: true, discountAmount };
  }

  /**
   * Give a reserved use back after a purchase that can never activate.
   * The `usedCount > 0` guard keeps the counter at zero even against an
   * unexpected repeated release; callers additionally claim the row's
   * transition so a single reservation is released at most once.
   */
  private async releaseDiscount(code: string | null): Promise<void> {
    if (!code) return;
    await this.prisma.discountCode.updateMany({
      where: { code, usedCount: { gt: 0 } },
      data: { usedCount: { decrement: 1 } },
    });
  }

  // ---------- Admin discount CRUD ----------

  async listDiscounts(query: { page?: number; limit?: number }) {
    const page = Math.max(1, Number(query?.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query?.limit) || 20));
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

  async createDiscount(dto: CreateDiscountDto): Promise<DiscountResponse> {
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
          isActive: dto.isActive ?? true,
        },
      });
    } catch (err) {
      throw this.discountWriteError(err);
    }
    return this.toDiscountResponse(created);
  }

  async updateDiscount(dto: UpdateDiscountDto): Promise<DiscountResponse> {
    const current = await this.findDiscountOrFail(dto.id);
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

    // `undefined` means "the admin did not touch this field", so it must stay
    // out of the write.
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
    return this.toDiscountResponse(updated);
  }

  async deleteDiscount(id: string): Promise<void> {
    const uuid = toUuidOrNull(id);
    const res = uuid
      ? await this.prisma.discountCode.deleteMany({ where: { id: uuid } })
      : { count: 0 };
    if (res.count === 0) {
      throw new NotFoundException(
        this.i18n.t('subscription.discount_not_found'),
      );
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
      isActive: d.isActive === true,
    };
  }
}
