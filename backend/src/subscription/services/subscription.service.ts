import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
  ConflictException,
  ServiceUnavailableException,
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
import {
  SubscriptionHistoryResponse,
  UserSubscriptionItem,
} from '../dto/history-response';

import { PlanLimitsService, planLimitsOf } from './plan-limits.service';
import {
  durationPrice,
  pendingSubscriptionCutoff,
  SUBSCRIPTION_DURATION_MONTHS,
  type SubscriptionDurationMonths,
} from '../subscription.constants';
import {
  ZibalService,
  ZIBAL_TEST_MERCHANT,
  type ZibalVerifyResult,
} from './zibal.service';
import { MessagingService } from 'src/messaging/messaging.service';
import { AuditService } from 'src/audit/services/audit.service';
import { calculateUpgradeCredit } from '../upgrade-credit';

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

/** The columns `toUserSubscriptionResponse` reads off a stored row. */
interface UserSubscriptionRow {
  id: string;
  planId: string;
  status: string;
  durationInMonths: number;
  pricePaid: number;
  originalAmount?: number | null;
  discountAmount?: number | null;
  discountCode?: string | null;
  refId?: string | null;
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

/**
 * What activating a pending row did: a fresh term, or a replay of one a
 * concurrent callback had already activated.
 */
type ActivationOutcome =
  | { kind: 'replay'; refId: string | null; endDate: Date }
  | { kind: 'activation'; startDate: Date; endDate: Date };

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
    originalAmount:
      typeof row.originalAmount === 'number' ? row.originalAmount : null,
    discountAmount:
      typeof row.discountAmount === 'number' ? row.discountAmount : null,
    discountCode:
      typeof row.discountCode === 'string' ? row.discountCode : null,
    refId: row.refId ? row.refId : null,
    startDate: isoOrNull(row.startDate),
    endDate: isoOrNull(row.endDate),
    createdAt: isoOrNull(row.createdAt),
  };
}

@Injectable()
export class SubscriptionService {
  private readonly logger = new Logger(SubscriptionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly planLimits: PlanLimitsService,
    private readonly zibal: ZibalService,
    private readonly i18n: I18nService,
    private readonly config: ConfigService,
    private readonly messaging: MessagingService,
    // #206: activation appends its audit row in the same transaction.
    // Required, like OrderService: a missing AuditModule must fail at
    // bootstrap instead of activating a plan with no audit row.
    private readonly auditService: AuditService,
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
    requestId?: string,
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

    // Tier changes are decided before any write or gateway call. The
    // catalogue's `sortOrder` is the only ranking, and a lower plan is refused
    // outright - there is no downgrade. Resolution already carries the grace
    // window: an owner whose term just ended still counts as the paid plan.
    const currentPlan = await this.planLimits.resolvePlan(userId);
    if (plan.sortOrder < currentPlan.sortOrder) {
      throw new BadRequestException(
        this.i18n.t('subscription.downgrade_not_allowed'),
      );
    }

    // discount: validated before anything is written, so a refused code never
    // leaves a pending subscription behind. The use is then reserved here —
    // before the gateway call — with a conditional increment: two buyers
    // racing for the last use cannot both reach Zibal, and verify only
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

    const callbackBase =
      this.config.get<string>('FRONTEND_URL') ||
      this.config.get<string>('CORS_ORIGIN') ||
      'http://localhost:3000';
    const callbackUrl = `${callbackBase.replace(/\/$/, '')}/subscription/callback`;

    // The period, the credit and the pending row are one unit under a
    // per-owner lock: a second concurrent purchase must see the first one's
    // row before deciding its own credit, or both would spend the same
    // remaining days of the old term. The row keeps the full base price next
    // to what was actually charged, so credit and coupon stay auditable.
    let purchase: { sub: UserSubscription; payable: number };
    try {
      purchase = await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`
          SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE
        `;
        const owner = await tx.user.findUnique({
          where: { id: userId },
          select: { subscriptionEndDate: true },
        });
        const currentEnd = owner?.subscriptionEndDate ?? null;
        const now = new Date();
        const isRenewal = plan.sortOrder === currentPlan.sortOrder;
        let startDate = now;
        let credit = 0;
        if (isRenewal) {
          // A renewal continues the paid window: the next term starts when
          // the current one ends, or now when it already has (including grace).
          if (currentEnd && currentEnd.getTime() > now.getTime()) {
            startDate = currentEnd;
          }
        } else if (currentPlan.key !== 'free') {
          // An upgrade starts now and credits the unused remainder of the
          // period the owner is leaving. رایگان is not a paid period, so
          // nothing is read.
          const currentTerm = await tx.userSubscription.findFirst({
            where: { userId, planId: currentPlan.id, status: 'completed' },
            orderBy: { createdAt: 'desc' },
          });
          // A pending purchase for another plan already holds this term's
          // remaining value: crediting it again would pay the same days
          // twice. The second buyer pays full price instead. Only a live
          // pending row claims: once it is older than the expiry window the
          // sweep closes it (or a verify did), so it must not keep the credit
          // reserved. Both sides read the same cutoff constant.
          const claimant = currentTerm
            ? await tx.userSubscription.findFirst({
                where: {
                  userId,
                  status: 'pending',
                  planId: { not: currentPlan.id },
                  createdAt: { gte: pendingSubscriptionCutoff(now) },
                  startDate: {
                    gte: currentTerm.startDate,
                    lt: currentTerm.endDate,
                  },
                },
                select: { id: true },
              })
            : null;
          if (currentTerm && !claimant) {
            credit = calculateUpgradeCredit({
              pricePaid: currentTerm.pricePaid,
              startDate: currentTerm.startDate,
              endDate: currentTerm.endDate,
              now,
            });
          }
        }

        const payable = Math.max(0, baseAmount - discountAmount - credit);
        const row = await tx.userSubscription.create({
          data: {
            userId,
            planId: plan.id,
            durationInMonths: months,
            pricePaid: payable,
            originalAmount: baseAmount,
            discountAmount: baseAmount - payable,
            discountCode: discountDoc?.code ?? null,
            startDate,
            endDate: addMonths(startDate, months),
            status: 'pending',
          },
        });
        return { sub: row, payable };
      });
    } catch (err) {
      // No pending row means no payment and no future verify: give the
      // reserved use straight back instead of leaking the cap.
      await this.releaseDiscount(reservedCode);
      throw err;
    }
    const { sub, payable } = purchase;

    if (payable === 0) {
      // The credit (and any coupon) covers the whole price, so there is
      // nothing to charge and no gateway trackId to obtain. The pending row
      // is activated exactly like a verified payment. The response keeps its
      // shape with an empty `trackId`/`paymentUrl` and `amount: 0`: callers
      // must branch on `amount === 0`, never redirect to an empty URL.
      try {
        await this.activatePendingTerm(userId, sub, plan, null, requestId);
      } catch (err) {
        // The row can never be verified (no trackId), so it must not stay
        // pending, and its reserved discount use must go back.
        await this.prisma.userSubscription.update({
          where: { id: sub.id },
          data: { status: 'failed' },
        });
        await this.releaseDiscount(sub.discountCode);
        throw err;
      }
      return { trackId: '', amount: 0, paymentUrl: '' };
    }

    let trackId: string;
    let paymentUrl: string;
    try {
      // #4 money boundary, same guard as the order payment flow: on an
      // explicit production profile the test merchant must never start a
      // charge. The fully-credited path above never reaches here (it makes
      // no gateway call), so it stays exempt.
      this.assertPaymentGatewayConfigured();
      const req = await this.zibal.requestPayment({
        amount: payable,
        callbackUrl,
        description: `avyd subscription ${plan.key} ${months}m`,
      });
      trackId = req.trackId;
      paymentUrl = this.zibal.startPayUrl + trackId;
    } catch (err) {
      await this.prisma.userSubscription.update({
        where: { id: sub.id },
        data: { status: 'failed' },
      });
      // No trackId was obtained, so this row can never be verified. The
      // reservation would otherwise burn a use of a capped code for nothing.
      await this.releaseDiscount(sub.discountCode);
      if (err instanceof ServiceUnavailableException) throw err;
      throw new BadRequestException(
        this.i18n.t('subscription.zibal_request_failed'),
      );
    }

    try {
      await this.prisma.userSubscription.update({
        where: { id: sub.id },
        data: { trackId },
      });
    } catch (err) {
      // Without the trackId the row cannot be verified or paid, so its
      // reservation must not survive the failure.
      await this.prisma.userSubscription.update({
        where: { id: sub.id },
        data: { status: 'failed' },
      });
      await this.releaseDiscount(sub.discountCode);
      throw err;
    }

    return { trackId, amount: payable, paymentUrl };
  }

  /**
   * #4 at the subscription money boundary, mirroring the order payment
   * guard: the Zibal test merchant accepts its own verify() as paid, so an
   * explicit `DEPLOY_PROFILE=server-production` process configured with an
   * empty merchant id (or the literal test merchant) must refuse to start
   * or verify a subscription charge. Everywhere else the test merchant is
   * the normal dev/staging state and nothing refuses.
   */
  private assertPaymentGatewayConfigured(): void {
    if (this.config.get<string>('DEPLOY_PROFILE') !== 'server-production') {
      return;
    }
    const merchant = (
      this.config.get<string>('ZIBAL_MERCHANT_ID') ?? ''
    ).trim();
    if (merchant === '' || merchant === ZIBAL_TEST_MERCHANT) {
      this.logger.error(
        'Zibal is using the test merchant (or has no merchant id) under DEPLOY_PROFILE=server-production: refusing to start or verify a subscription payment. Set a real ZIBAL_MERCHANT_ID.',
      );
      throw new ServiceUnavailableException(
        this.i18n.t('subscription.payment_gateway_not_configured'),
      );
    }
  }

  async verify(
    userId: string,
    dto: VerifyPaymentDto,
    requestId?: string,
  ): Promise<VerifyPaymentResponse> {
    const sub = await this.prisma.userSubscription.findFirst({
      where: { trackId: dto.trackId },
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
        trackId: sub.trackId ?? dto.trackId,
        amount: sub.pricePaid,
        planKey: (plan?.key ?? 'free') as PlanKey,
        endDate: sub.endDate.toISOString(),
      };
    }
    // Zibal's callback failure signal: `success=0` means the customer
    // cancelled or the gateway failed the payment before any capture.
    if (dto.success === '0') {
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

    // #4: the same production guard as purchase and the order flow. It
    // leaves the row pending (a correctly configured retry can still
    // settle it) and never reaches the gateway.
    this.assertPaymentGatewayConfigured();

    let verifyRes: ZibalVerifyResult;
    try {
      verifyRes = await this.zibal.verifyPayment({
        trackId: dto.trackId,
      });
    } catch {
      // Keep the row pending: verify is retryable, so a gateway outage never
      // leaves a captured payment on an inactive plan with no path forward.
      // The reserved use stays held until a retry succeeds or the callback
      // reports a definitive failure above.
      throw new BadRequestException(
        this.i18n.t('subscription.zibal_verify_failed'),
      );
    }

    const successCode =
      verifyRes.code === 100 || verifyRes.code === 201;
    // Fail closed when the gateway reports success but omits the captured
    // amount: there is no server-side proof of what was charged, so never
    // activate a plan. Leave the row pending (retryable) and keep the
    // discount reservation.
    if (successCode && verifyRes.amount == null) {
      throw new BadRequestException(
        this.i18n.t('subscription.zibal_verify_failed'),
      );
    }
    // Paid iff the gateway confirms success (100) or an already-verified
    // replay (201), and the captured amount in Rials matches what the row
    // froze in Toman. A mismatch is a decline: never activate a plan for a
    // different sum than was charged.
    const paid =
      successCode && verifyRes.amount === sub.pricePaid * 10;
    if (!paid) {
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
    let outcome: ActivationOutcome;
    try {
      outcome = await this.activatePendingTerm(
        userId,
        sub,
        plan,
        refId,
        requestId,
      );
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
        trackId: sub.trackId ?? dto.trackId,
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
      trackId: dto.trackId,
      amount: sub.pricePaid,
      planKey: plan.key as PlanKey,
      endDate: endDate.toISOString(),
    };
  }

  /**
   * Claims a pending row and switches the owner onto its plan in one
   * transaction, serialized by a lock on the user row.
   *
   * Shared by the gateway callback (`verify`) and the fully-credited purchase
   * that has nothing to charge: both must leave the same rows behind.
   */
  private async activatePendingTerm(
    userId: string,
    sub: UserSubscription,
    plan: SubscriptionPlan,
    refId: string | null,
    requestId?: string,
  ): Promise<ActivationOutcome> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE
      `;

      const current = await tx.user.findUnique({
        where: { id: userId },
        select: { currentPlanId: true, subscriptionEndDate: true },
      });
      const existingEnd = current?.subscriptionEndDate ?? null;
      const now = new Date();
      // A renewal continues the committed window, so two paid terms stack
      // even when both callbacks run. An upgrade replaces it: its credit
      // already paid for the remaining days, so keeping them too would
      // charge for the same period twice.
      const isRenewal = current?.currentPlanId === sub.planId;
      const startDate =
        isRenewal && existingEnd && existingEnd.getTime() > now.getTime()
          ? existingEnd
          : new Date(Math.max(now.getTime(), sub.startDate.getTime()));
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

      // #206: the claim, the owner's plan switch and the audit row are one
      // unit; a replay returned above never writes a second row.
      await this.auditService.record(
        {
          actorId: userId,
          ownerId: userId,
          action: 'subscription.subscription_activated',
          targetType: 'subscription',
          targetId: sub.id,
          details: {
            subscriptionId: sub.id,
            planId: plan.id,
            planKey: plan.key,
            durationInMonths: sub.durationInMonths,
            pricePaid: sub.pricePaid,
            startDate: startDate.toISOString(),
            endDate: endDate.toISOString(),
            ...(refId ? { refId } : {}),
          },
          ...(requestId ? { requestId } : {}),
        },
        tx,
      );

      return { kind: 'activation' as const, startDate, endDate };
    });
  }

  // ---------- Owner lifecycle: history ----------

  /**
   * The owner's own ledger, newest first. Ownership is the filter itself, so
   * a foreign record reads as absent (`NotFound` semantics, never `Forbidden`).
   */
  async history(
    userId: string,
    query: ListSubscriptionsQueryDto,
  ): Promise<SubscriptionHistoryResponse> {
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
    // #197: a code scoped to orders is not a subscription discount at all.
    if (codeDoc.applicableToOrders === true) {
      return { ok: false, reason: 'discount_invalid', discountAmount: 0 };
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
      // #464: the value column is a Float shared with percent codes, but the
      // subscription's Toman columns are Int. Floor rather than round: a
      // discount must never round up, and a legacy fractional row must not
      // 500 a purchase.
      discountAmount = Math.min(Math.floor(codeDoc.value), baseAmount);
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

  /**
   * #464: an amount coupon is Toman, and every column it is written to is Int.
   * A fraction would only surface later as a 500 at the subscription write.
   */
  private assertDiscountValue(type: string, value: number): void {
    if (type === 'amount' && !Number.isInteger(value)) {
      throw new BadRequestException(
        this.i18n.t('subscription.discount_amount_value_invalid'),
      );
    }
  }

  async createDiscount(dto: CreateDiscountDto): Promise<DiscountResponse> {
    this.assertDiscountValue(dto.type, dto.value);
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
    return this.toDiscountResponse(created);
  }

  async updateDiscount(dto: UpdateDiscountDto): Promise<DiscountResponse> {
    const current = await this.findDiscountOrFail(dto.id);
    // An update may send only one half of the pair, so the stored half is
    // what the effective code would keep.
    this.assertDiscountValue(
      dto.type ?? current.type,
      dto.value ?? current.value,
    );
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
      applicableToOrders: d.applicableToOrders === true,
      isActive: d.isActive === true,
    };
  }
}
