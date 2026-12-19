import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';

import { PrismaService } from 'src/prisma/prisma.service';

import { pendingSubscriptionCutoff } from '../subscription.constants';

/** How often the sweep looks for abandoned pending purchases. */
export const PENDING_SUBSCRIPTION_EXPIRY_INTERVAL_MS = 5 * 60 * 1000;

/** Rows one tick may expire: a backlog drains over several ticks. */
export const PENDING_SUBSCRIPTION_EXPIRY_BATCH = 100;

export interface PendingSubscriptionExpiryResult {
  expired: number;
  skipped: number;
}

/**
 * #352: the abandoned pending-purchase sweep.
 *
 * `purchase` writes a `pending` row before the gateway redirect - reserving a
 * discount use and claiming the current term's upgrade credit - and only
 * `verify` moves it afterwards. A buyer who closes the payment page leaves the
 * row pending forever, so the reservation is never given back and the next
 * real upgrade pays full price. This sweep closes such rows once they are
 * older than `PENDING_SUBSCRIPTION_EXPIRY_MINUTES` and releases their use.
 *
 * The status compare-and-set is the claim: two runners (or a sweep racing a
 * verify) both see the row, but only the one whose `updateMany` matches a
 * still-pending row releases the discount, and the release shares that
 * transaction. A loser writes nothing.
 */
@Injectable()
export class PendingSubscriptionExpiryService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(PendingSubscriptionExpiryService.name);
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit(): void {
    // Only a real deployment schedules itself. Specs and local runs must never
    // start a background loop, so the env check is the switch, not a config.
    if (process.env.NODE_ENV !== 'production') return;
    const tick = () => {
      void this.expirePendingSubscriptions().catch((err: unknown) => {
        this.logger.error(`pending subscription expiry failed: ${String(err)}`);
      });
    };
    const timer = setInterval(tick, PENDING_SUBSCRIPTION_EXPIRY_INTERVAL_MS);
    // A sweep must never be the reason the process stays alive.
    timer.unref?.();
    this.timer = timer;
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /**
   * Expires pending purchases older than the window, bounded per tick.
   *
   * Each row is claimed with an `updateMany` guarded on `pending` **and** the
   * same age cutoff the read used, and the discount release runs inside the
   * same transaction: a row is never closed without giving its use back, and
   * a failed release rolls the status write back so the next tick retries.
   */
  async expirePendingSubscriptions(
    now: Date = new Date(),
  ): Promise<PendingSubscriptionExpiryResult> {
    const cutoff = pendingSubscriptionCutoff(now);
    const stale = await this.prisma.userSubscription.findMany({
      where: { status: 'pending', createdAt: { lt: cutoff } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: PENDING_SUBSCRIPTION_EXPIRY_BATCH,
      select: { id: true, discountCode: true },
    });

    let expired = 0;
    let skipped = 0;
    for (const row of stale) {
      try {
        const claimed = await this.prisma.$transaction(async (tx) => {
          const claim = await tx.userSubscription.updateMany({
            where: { id: row.id, status: 'pending', createdAt: { lt: cutoff } },
            data: { status: 'failed' },
          });
          if (claim.count === 0) return false;
          // Exactly once: only the runner that moved the row gets here. The
          // `usedCount > 0` guard is the same one every other release uses,
          // so an unexpected second release could never go negative.
          if (row.discountCode) {
            await tx.discountCode.updateMany({
              where: { code: row.discountCode, usedCount: { gt: 0 } },
              data: { usedCount: { decrement: 1 } },
            });
          }
          return true;
        });
        if (claimed) expired += 1;
        else skipped += 1;
      } catch (err) {
        // One row failing (a lock timeout, a database hiccup) must not stop
        // the batch: the transaction rolled back, so it stays pending and is
        // retried next tick.
        skipped += 1;
        this.logger.error(
          `pending subscription expiry failed for ${row.id}: ${String(err)}`,
        );
      }
    }
    if (stale.length > 0) {
      this.logger.log(
        `pending subscription expiry: ${expired} expired, ${skipped} skipped`,
      );
    }
    return { expired, skipped };
  }
}
