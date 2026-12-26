import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../../audit/services/audit.service';
import { PlanLimitsService } from '../../subscription/services/plan-limits.service';
import { ListCustomerPointsDto } from '../dto/list-customer-points.dto';
import { CustomerRepository } from './customer.repository';
import { CustomerService } from './customer.service';
import { PointsRepository } from './points.repository';

/** One day in milliseconds; expiry is a whole number of days. */
const MS_PER_DAY = 86_400_000;

/** How far ahead the balance read reports points as "expiring soon". */
const EXPIRING_SOON_DAYS = 30;

/**
 * The order fields earning reads. `OrderRow` satisfies it structurally, so the
 * order module never has to leak its repository type into the loyalty service.
 */
export interface LoyaltyOrderInput {
  id: string;
  userId: string;
  customerId: string | null;
  subtotal: number;
  discount: number;
}

/** One ledger row as the points API renders it. */
export interface PointsEntryResponse {
  id: string;
  delta: number;
  reason: string;
  orderId: string | null;
  /** ISO 8601, or null when the entry never expires. */
  expiresAt: string | null;
  /** ISO 8601, server clock. */
  createdAt: string;
}

/** The owner-scoped balance read (`GET /customer/:id/points`). */
export interface CustomerPointsResponse {
  customerId: string;
  /** SUM(delta) over this customer's ledger rows. */
  balance: number;
  /** min(balance, still-valid earn points expiring within 30 days). */
  expiringSoon: number;
  entries: {
    items: PointsEntryResponse[];
    total: number;
    page: number;
    limit: number;
  };
}

/** What an order asks to redeem (#323): points, never a money amount. */
export interface RedeemOrderInput {
  userId: string;
  /** The order's resolved customer link; null rejects with a 400. */
  customerId: string | null;
  points: number;
  /** The order's net after the promo code: the most it can discount. */
  maxAmount: number;
}

/**
 * One priced redemption (#323), before it is written.
 *
 * `amount` is `points * redemptionValue` and never exceeds the order net:
 * the request is rejected, never silently shrunk. The quote is only valid
 * inside the transaction that produced it (it holds that customer's lock).
 */
export interface RedeemQuote {
  userId: string;
  customerId: string;
  points: number;
  redemptionValue: number;
  amount: number;
}

/**
 * Tenant loyalty programme (#322, #323).
 *
 * Four entry points, one rule each:
 * - `earnForCompletedOrder` runs inside the order's completion transaction and
 *   is best-effort by business rule: a disabled programme, a zero rate, a
 *   missing customer, a plan without the feature or a replay all just return,
 *   so completing an order is never refused for loyalty.
 * - `quoteRedemption` prices a staff order's points inside its creation
 *   transaction and locks the customer; an invalid, over-cap or unaffordable
 *   request is a 400 (never a clamp), so a redemption is all or nothing.
 * - `recordRedemption` writes the guarded debit and its audit row for the
 *   order that was just created, in that same transaction.
 * - `getCustomerPoints` is the owner-scoped read: the plan gate answers 403
 *   first, then the customer is resolved through `CustomerService`'s ownership
 *   check, so a foreign or soft-deleted id is a 404 and its ledger is never
 *   read.
 */
@Injectable()
export class LoyaltyService {
  constructor(
    private readonly pointsRepo: PointsRepository,
    private readonly customerRepo: CustomerRepository,
    private readonly customerService: CustomerService,
    private readonly planLimits: PlanLimitsService,
    private readonly auditService: AuditService,
  ) {}

  /**
   * Credits the order's customer once, inside the caller's transaction.
   *
   * Callers invoke this only after the order actually reached `completed`
   * (the status compare-and-set won), and the unique `earn:<orderId>`
   * reference is the second, database-level guarantee: a replay inserts
   * nothing and writes no audit row.
   */
  async earnForCompletedOrder(
    tx: Prisma.TransactionClient,
    order: LoyaltyOrderInput,
  ): Promise<void> {
    const customerId = order.customerId;
    // No customer, no club: an anonymous order earns nothing.
    if (!customerId) return;
    // The tenant is the order's owner, never the actor. A soft-deleted
    // customer is not found (the repository filters `deletedAt: null`), so a
    // deleted customer earns nothing either.
    const customer = await this.customerRepo.findOwnedById(
      order.userId,
      customerId,
      tx,
    );
    if (!customer) return;

    const settings = await tx.user.findUnique({
      where: { id: order.userId },
      select: {
        loyaltyEnabled: true,
        loyaltyEarnRate: true,
        loyaltyExpiryDays: true,
      },
    });
    if (!settings?.loyaltyEnabled || settings.loyaltyEarnRate === 0) return;

    // Non-throwing on purpose: the plan gate decides whether points are
    // earned, never whether the order may complete. `tx` is forwarded so the
    // gate reads (and possibly downgrades) on the transaction's connection
    // instead of opening a second one while it holds a lock.
    if (
      !(await this.planLimits.isFeatureAllowed(order.userId, 'loyalty', tx))
    ) {
      return;
    }

    // Tip, service charge and tax are excluded: only what the customer chose
    // to buy earns points, and a discount reduces that base.
    const base = Math.max(0, order.subtotal - order.discount);
    const points = Math.floor((base * settings.loyaltyEarnRate) / 10000);
    if (points < 1) return;

    const now = new Date();
    const expiresAt =
      settings.loyaltyExpiryDays > 0
        ? new Date(now.getTime() + settings.loyaltyExpiryDays * MS_PER_DAY)
        : null;

    const written = await this.pointsRepo.createEarnOnce(
      {
        userId: order.userId,
        customerId: customer.id,
        orderId: order.id,
        delta: points,
        reference: `earn:${order.id}`,
        expiresAt,
      },
      tx,
    );
    // A replay (or a lost race) inserted nothing: the audit row must describe a
    // real credit, never a skipped one.
    if (written !== 1) return;

    await this.auditService.record(
      {
        actorId: order.userId,
        ownerId: order.userId,
        action: 'customer.loyalty_points_earned',
        targetType: 'customer',
        targetId: customer.id,
        details: {
          orderId: order.id,
          customerId: customer.id,
          points,
          earnRate: settings.loyaltyEarnRate,
          base,
          ...(expiresAt ? { expiresAt: expiresAt.toISOString() } : {}),
        },
      },
      tx,
    );
  }

  /**
   * Prices one order's points redemption and locks the customer (#323).
   *
   * Runs inside the order-creation transaction, after the customer link is
   * resolved and before the order row is written. The client sends points
   * only; the discount is `points * loyaltyRedemptionValue`, priced from the
   * tenant row, and the request is rejected (never clamped) when:
   * - the points are not a positive integer (`order.redeem_points_invalid`);
   * - the order has no customer link (`order.redeem_customer_required`);
   * - the programme is off or the plan lacks loyalty
   *   (`order.loyalty_disabled`);
   * - one point is worth zero (`order.redeem_value_zero`);
   * - the value exceeds the order net (`order.redeem_exceeds_total`);
   * - the customer's balance does not cover the points
   *   (`order.redeem_insufficient_points`).
   *
   * The customer row is locked before the balance is read, so a concurrent
   * redemption of the same customer waits here instead of reading the same
   * balance. The lock lives until the transaction commits or rolls back.
   */
  async quoteRedemption(
    tx: Prisma.TransactionClient,
    input: RedeemOrderInput,
  ): Promise<RedeemQuote> {
    if (!Number.isInteger(input.points) || input.points < 1) {
      throw new BadRequestException('order.redeem_points_invalid');
    }
    const customerId = input.customerId;
    if (!customerId) {
      throw new BadRequestException('order.redeem_customer_required');
    }

    const settings = await tx.user.findUnique({
      where: { id: input.userId },
      select: { loyaltyEnabled: true, loyaltyRedemptionValue: true },
    });
    if (!settings?.loyaltyEnabled) {
      throw new BadRequestException('order.loyalty_disabled');
    }
    // A downgraded tenant keeps the setting row but loses the capability:
    // the same 400 as a switched-off programme, never a 403 mid-order.
    if (
      !(await this.planLimits.isFeatureAllowed(input.userId, 'loyalty', tx))
    ) {
      throw new BadRequestException('order.loyalty_disabled');
    }
    const redemptionValue = settings.loyaltyRedemptionValue ?? 0;
    if (redemptionValue <= 0) {
      throw new BadRequestException('order.redeem_value_zero');
    }
    const amount = input.points * redemptionValue;
    if (amount > input.maxAmount) {
      throw new BadRequestException('order.redeem_exceeds_total');
    }

    if (!(await this.pointsRepo.lockCustomer(input.userId, customerId, tx))) {
      throw new NotFoundException('customer.customer_not_found');
    }
    const balance = await this.pointsRepo.balance(input.userId, customerId, tx);
    if (input.points > balance) {
      throw new BadRequestException('order.redeem_insufficient_points');
    }

    return {
      userId: input.userId,
      customerId,
      points: input.points,
      redemptionValue,
      amount,
    };
  }

  /**
   * Writes a quoted redemption for the order that was just created (#323).
   *
   * Called in the same transaction as the order and the quote, so the debit
   * and the order commit or roll back together. The guarded insert can only
   * refuse if the balance moved under the quote (it cannot while the lock from
   * `quoteRedemption` is held): the throw rolls the order back, so a refused
   * redemption never leaves an order or a debit behind.
   */
  async recordRedemption(
    tx: Prisma.TransactionClient,
    orderId: string,
    quote: RedeemQuote,
  ): Promise<void> {
    const written = await this.pointsRepo.createRedeemOnce(
      {
        userId: quote.userId,
        customerId: quote.customerId,
        orderId,
        points: quote.points,
        reference: `redeem:${orderId}`,
      },
      tx,
    );
    if (written !== 1) {
      throw new BadRequestException('order.redeem_insufficient_points');
    }

    await this.auditService.record(
      {
        actorId: quote.userId,
        ownerId: quote.userId,
        action: 'customer.loyalty_points_redeemed',
        targetType: 'customer',
        targetId: quote.customerId,
        details: {
          orderId,
          customerId: quote.customerId,
          points: quote.points,
          redemptionValue: quote.redemptionValue,
          amount: quote.amount,
        },
      },
      tx,
    );
  }

  /**
   * Credits back the points a cancelled order redeemed, idempotently.
   *
   * A no-op when the order never redeemed (no `redeem:<orderId>` row) or was
   * already restored (`restore:<orderId>` present). Runs in the caller's
   * transaction so the credit and the cancellation commit or roll back together.
   */
  async restoreRedemption(
    tx: Prisma.TransactionClient,
    orderId: string,
  ): Promise<void> {
    await this.pointsRepo.createRestoreOnce(orderId, tx);
  }

  /**
   * The owner-scoped balance and ledger page of one live customer.
   *
   * Read-only: the balance is the ledger sum and nothing here writes an expiry
   * row. `expiringSoon` is capped by the balance because a customer who
   * already spent points cannot lose more than they hold.
   */
  async getCustomerPoints(
    userId: string,
    customerId: string,
    query: ListCustomerPointsDto,
  ): Promise<CustomerPointsResponse> {
    await this.planLimits.assertFeatureAllowed(userId, 'loyalty');

    // One ownership rule for the whole module: a foreign, unknown or
    // soft-deleted customer is a 404 from `CustomerService`, never a read.
    const customer = await this.customerService.requireOwned(
      userId,
      customerId,
    );

    const now = new Date();
    const until = new Date(now.getTime() + EXPIRING_SOON_DAYS * MS_PER_DAY);
    const [balance, expiring, page] = await Promise.all([
      this.pointsRepo.balance(userId, customerId),
      this.pointsRepo.expiringBetween(userId, customerId, now, until),
      this.pointsRepo.list(userId, customerId, {
        ...(query.reason ? { reason: query.reason } : {}),
        skip: (query.pageNumber - 1) * query.pageSize,
        limit: query.pageSize,
      }),
    ]);

    return {
      customerId: customer.id,
      balance,
      // Clamped at zero: a negative balance is never a loss the customer can
      // still suffer, and the field means "points at risk", not a signed sum.
      expiringSoon: Math.max(0, Math.min(balance, expiring)),
      entries: {
        items: page.items.map((row) => ({
          id: row.id,
          delta: row.delta,
          reason: row.reason,
          orderId: row.orderId ?? null,
          expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
          createdAt: row.createdAt.toISOString(),
        })),
        total: page.total,
        page: query.pageNumber,
        limit: query.pageSize,
      },
    };
  }
}
