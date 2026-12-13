import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { CACHE_MANAGER, Cache } from '@nestjs/cache-manager';
import { I18nService } from 'nestjs-i18n';

import { MessageService } from 'src/messaging/services/message.service';
import { OrderRepository } from './order.repository';
import { OrderService } from './order.service';

/** How often the sweep looks for stale pending orders. */
export const PENDING_ORDER_EXPIRY_INTERVAL_MS = 5 * 60 * 1000;

/**
 * Lifetime of one order's claim: two intervals, so a slow batch cannot let
 * another instance re-claim an order that is still being processed. A crashed
 * run is retried once the claim expires.
 */
export const PENDING_ORDER_EXPIRY_CLAIM_TTL_MS = 10 * 60 * 1000;

/** Rows one tenant may expire per tick: a backlog drains over several ticks. */
export const PENDING_ORDER_EXPIRY_BATCH = 100;

/** One claim per order: the unit of work two instances must not share. */
const CLAIM_PREFIX = 'order:pending-expiry:';

/** The slice of the Redis client an atomic `SET NX` needs (ioredis-compatible). */
interface RedisClaimClient {
  set(key: string, value: string, ...args: string[]): Promise<unknown>;
}

export interface PendingOrderExpiryResult {
  expired: number;
  skipped: number;
}

/**
 * #215: the stale-pending-order sweep.
 *
 * An unauthenticated customer creates a `pending` order that nobody confirms;
 * without this sweep it stays on the board forever and keeps counting as
 * active. Every tenant has a window (`User.pendingOrderTtlMinutes`, zero
 * disables it), and two guarantees make the run safe to repeat: the per-order
 * Redis claim keeps two instances off the same order, and the compare-and-set
 * in `OrderService.expirePendingOrder` makes the cancellation itself
 * idempotent. A restart mid-batch therefore loses nothing and duplicates
 * nothing.
 */
@Injectable()
export class PendingOrderExpiryService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(PendingOrderExpiryService.name);
  private timer: ReturnType<typeof setInterval> | null = null;
  /** Claims being processed by this process right now, so overlapping runs skip. */
  private readonly inFlight = new Set<string>();
  /** A down Redis is one event per run, not one warning per order. */
  private claimFailureLogged = false;

  constructor(
    private readonly orderRepo: OrderRepository,
    private readonly orderService: OrderService,
    private readonly messages: MessageService,
    private readonly i18n: I18nService,
    @Inject(CACHE_MANAGER) private readonly cache: Cache,
  ) {}

  onModuleInit(): void {
    // Only a real deployment schedules itself. Specs and local runs must never
    // start a background loop, so the env check is the switch, not a config.
    if (process.env.NODE_ENV !== 'production') return;
    const tick = () => {
      void this.expirePendingOrders().catch((err: unknown) => {
        this.logger.error(`pending-order expiry failed: ${String(err)}`);
      });
    };
    const timer = setInterval(tick, PENDING_ORDER_EXPIRY_INTERVAL_MS);
    // A sweep must never be the reason the process stays alive.
    timer.unref?.();
    this.timer = timer;
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /**
   * Expires every stale pending order of every tenant, bounded per tenant.
   *
   * The claim is taken **before** the cancellation. A run that read the order
   * between another run's claim and its commit would otherwise both try to
   * cancel it: the claim makes the loser skip, and the compare-and-set inside
   * `expirePendingOrder` covers a claim that expired mid-run.
   */
  async expirePendingOrders(
    now: Date = new Date(),
  ): Promise<PendingOrderExpiryResult> {
    this.claimFailureLogged = false;
    const owners = await this.orderRepo.findPendingOrderOwners();
    let expired = 0;
    let skipped = 0;
    for (const owner of owners) {
      const cutoff = pendingExpiryCutoff(now, owner.pendingOrderTtlMinutes);
      // Zero (or a nonsense stored value) disables expiry for this tenant.
      // Defensive: the repository already filters `gt: 0`.
      if (!cutoff) continue;
      const orders = await this.orderRepo.findExpiredPendingOrders(
        owner.id,
        cutoff,
        PENDING_ORDER_EXPIRY_BATCH,
      );
      for (const order of orders) {
        const claimKey = `${CLAIM_PREFIX}${order.id}`;
        // Two overlapping runs in this process (timer + manual) must not both
        // work the same order; the Redis claim covers other processes.
        if (this.inFlight.has(claimKey)) {
          skipped += 1;
          continue;
        }
        this.inFlight.add(claimKey);
        try {
          if (!(await this.claim(claimKey))) {
            skipped += 1;
            continue;
          }
          const cancelled = await this.orderService.expirePendingOrder(
            owner.id,
            order.id,
            this.i18n.t('order.expired_cancel_reason'),
          );
          if (!cancelled) {
            // Another runner (or the owner) already moved it: nothing to
            // announce, and nothing to write.
            skipped += 1;
            continue;
          }
          expired += 1;
          await this.notifyExpired(owner.id);
        } catch (err) {
          // One order failing (a restock error, a vendor outage) must not stop
          // the batch: it stays pending and is retried after the claim expires.
          skipped += 1;
          this.logger.error(
            `pending-order expiry failed for ${order.id}: ${String(err)}`,
          );
        } finally {
          this.inFlight.delete(claimKey);
        }
      }
    }
    return { expired, skipped };
  }

  /**
   * Best-effort inbox entry. The order is already cancelled, so a message
   * failure must not turn a successful expiry into an error (or make the sweep
   * report the order as skipped and retry it forever).
   */
  private async notifyExpired(ownerId: string): Promise<void> {
    try {
      await this.messages.createMessage(ownerId, {
        title: this.i18n.t('order.expired_title'),
        body: this.i18n.t('order.expired_body'),
        kind: 'info',
      });
    } catch (err) {
      this.logger.warn(
        `Pending-order expiry message failed for owner ${ownerId}: ${String(err)}`,
      );
    }
  }

  /**
   * Claims one order, best effort.
   *
   * Redis `SET NX` is the cross-process guarantee; the Keyv store keeps its
   * client inside `cache.stores` (the same access `evalAtomic` in auth uses).
   * The pre-check reads through Keyv (the same Redis in production) while the
   * atomic claim writes through the raw client. A cache without a raw client -
   * the in-memory one in tests - cannot do NX, so there the in-flight Set is
   * the only guard and the plain write mirrors the claim.
   *
   * A cache failure is advisory, not fatal: the status compare-and-set in
   * `OrderService.expirePendingOrder` is the real idempotency guard, so the
   * sweep keeps going (warned once per run) instead of starving while Redis is
   * down. Two runners may then race one order, and the loser rolls its stock
   * credit back.
   */
  private async claim(claimKey: string): Promise<boolean> {
    try {
      if (await this.cache.get(claimKey)) return false;
      const store = this.cache.stores?.[0]?.opts?.store as
        | { client?: RedisClaimClient }
        | undefined;
      const client = store?.client;
      if (client && typeof client.set === 'function') {
        // 'OK' when this run won the key, null when another one holds it.
        const result = await client.set(
          claimKey,
          '1',
          'PX',
          String(PENDING_ORDER_EXPIRY_CLAIM_TTL_MS),
          'NX',
        );
        return result === 'OK';
      }
      await this.cache.set(claimKey, '1', PENDING_ORDER_EXPIRY_CLAIM_TTL_MS);
      return true;
    } catch (err) {
      if (!this.claimFailureLogged) {
        this.claimFailureLogged = true;
        this.logger.warn(
          `pending-order expiry claim unavailable, continuing without it: ${String(err)}`,
        );
      }
      // Fail open: the DB compare-and-set still cancels each order once.
      return true;
    }
  }
}

/**
 * The age boundary for one tenant, or `null` when expiry is disabled.
 *
 * Zero is the documented off switch; a negative or non-finite stored value is
 * treated the same instead of sweeping with a future cutoff (which would expire
 * every pending order at once).
 */
export function pendingExpiryCutoff(
  now: Date,
  ttlMinutes: number,
): Date | null {
  if (!Number.isFinite(ttlMinutes) || ttlMinutes <= 0) return null;
  return new Date(now.getTime() - ttlMinutes * 60_000);
}
