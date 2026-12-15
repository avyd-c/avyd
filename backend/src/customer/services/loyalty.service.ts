import { Injectable } from '@nestjs/common';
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

/**
 * Tenant loyalty programme (#322).
 *
 * Two jobs, one rule each:
 * - `earnForCompletedOrder` runs inside the order's completion transaction and
 *   is best-effort by business rule: a disabled programme, a zero rate, a
 *   missing customer, a plan without the feature or a replay all just return,
 *   so completing an order is never refused for loyalty.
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
