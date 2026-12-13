import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { CACHE_MANAGER, Cache } from '@nestjs/cache-manager';
import { PrismaService } from '../../prisma/prisma.service';
import { PushService } from '../../push/services/push.service';
import type { ExpiringBatch } from '../../push/push.types';

/** How often the expiry sweep runs: batches expire by the day, not the second. */
export const EXPIRY_ALERT_INTERVAL_MS = 6 * 60 * 60 * 1000;

/** The claim outlives its UTC day so a late run cannot re-notify the same day. */
export const EXPIRY_ALERT_CLAIM_TTL_MS = 2 * 86_400_000;

/** A batch expiring inside this many days is worth one alert. */
export const EXPIRY_ALERT_HORIZON_DAYS = 3;

const DAY_MS = 86_400_000;

const CLAIM_PREFIX = 'inventory-expiry-alert:';

/** The slice of the Redis client an atomic `SET NX` needs (ioredis-compatible). */
interface RedisClaimClient {
  set(key: string, value: string, ...args: string[]): Promise<unknown>;
}

export interface ExpiryAlertResult {
  notified: number;
  skipped: number;
}

/** `YYYY-MM-DD` (UTC): the day dimension of the dedupe key. */
export function expiryAlertDateKey(now: Date): string {
  return now.toISOString().slice(0, 10);
}

/**
 * One cache key per owner per day.
 *
 * The day is part of the key so tomorrow's alert is not suppressed by
 * today's, and every sweep on the same day collapses into one push.
 */
export function expiryAlertClaimKey(ownerId: string, dateKey: string): string {
  return `${CLAIM_PREFIX}${ownerId}:${dateKey}`;
}

/**
 * #223: the expiring-batch alert.
 *
 * There is no write event for "a batch got close to its expiry date" — the
 * clock is the trigger — so this sweep is the event source. It mirrors the
 * subscription reminder: a periodic timer in production only, and a Redis
 * `SET NX` claim per owner per UTC day so overlapping instances, restarts and
 * repeated runs all send at most one push to an owner.
 *
 * The sweep is read-only against stock; the push is best effort.
 */
@Injectable()
export class ExpiryAlertService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ExpiryAlertService.name);
  private timer: ReturnType<typeof setInterval> | null = null;
  /** Claims being sent by this process right now, so overlapping runs skip. */
  private readonly inFlight = new Set<string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly pushService: PushService,
    @Inject(CACHE_MANAGER) private readonly cache: Cache,
  ) {}

  onModuleInit(): void {
    // Only a real deployment schedules itself. Specs and local runs must never
    // start a background loop, so the env check is the switch, not a config.
    if (process.env.NODE_ENV !== 'production') return;
    const tick = () => {
      void this.runExpiryAlerts().catch((err: unknown) => {
        this.logger.error(`expiry alerts failed: ${String(err)}`);
      });
    };
    const timer = setInterval(tick, EXPIRY_ALERT_INTERVAL_MS);
    // A sweep must never be the reason the process stays alive.
    timer.unref?.();
    this.timer = timer;
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /**
   * Sends at most one expiring-batch push per owner per UTC day.
   *
   * The claim is taken **before** the push: a re-run that read the cache
   * between a send and its claim would notify twice, and a repeated alert is
   * pure noise while a missed one comes back tomorrow.
   */
  async runExpiryAlerts(now: Date = new Date()): Promise<ExpiryAlertResult> {
    const horizon = new Date(
      now.getTime() + EXPIRY_ALERT_HORIZON_DAYS * DAY_MS,
    );
    const batches = await this.prisma.stockBatch.findMany({
      where: {
        remainingQty: { gt: 0 },
        expiryDate: { not: null, lte: horizon },
        // A soft-deleted item keeps its batches: without this join filter its
        // stock would still surface in expiry alerts (#24).
        item: { isDeleted: false },
      },
      select: {
        userId: true,
        itemId: true,
        remainingQty: true,
        expiryDate: true,
        item: { select: { name: true, baseUnit: true } },
      },
      orderBy: [{ expiryDate: 'asc' }, { id: 'asc' }],
    });

    const byOwner = new Map<string, ExpiringBatch[]>();
    for (const batch of batches) {
      // The `where` already excludes null, but the type is nullable: skipping
      // keeps the mapping honest without a non-null assertion.
      if (!batch.expiryDate) continue;
      const list = byOwner.get(batch.userId) ?? [];
      list.push({
        itemId: batch.itemId,
        itemName: batch.item.name,
        expiryDate: batch.expiryDate,
        remainingQty: batch.remainingQty,
        baseUnit: batch.item.baseUnit,
      });
      byOwner.set(batch.userId, list);
    }

    const dateKey = expiryAlertDateKey(now);
    let notified = 0;
    let skipped = 0;
    for (const [ownerId, items] of byOwner) {
      const claimKey = expiryAlertClaimKey(ownerId, dateKey);
      // Two overlapping runs in this process (timer + manual) must not both
      // push to the same owner; the Redis claim covers other processes.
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
        await this.pushService.notifyExpiringBatches(
          ownerId,
          items,
          EXPIRY_ALERT_HORIZON_DAYS,
        );
        notified += 1;
      } catch (err) {
        // Best effort: a push outage must not stop the sweep or the next owner.
        skipped += 1;
        this.logger.warn(
          `expiry alert failed for owner ${ownerId}: ${String(err)}`,
        );
      } finally {
        this.inFlight.delete(claimKey);
      }
    }
    return { notified, skipped };
  }

  /**
   * Claims one owner-day. Redis `SET NX` is the cross-process guarantee; the
   * Keyv store keeps its client inside `cache.stores` (the same access
   * `evalAtomic` in auth uses). A cache without a raw client - the in-memory
   * one in tests - cannot do NX, so there the in-flight Set is the only guard
   * and the plain write mirrors the claim.
   */
  private async claim(claimKey: string): Promise<boolean> {
    if (await this.cache.get(claimKey)) return false;
    const store = this.cache.stores?.[0]?.opts?.store as
      | { client?: RedisClaimClient }
      | undefined;
    const client = store?.client;
    if (client && typeof client.set === 'function') {
      // 'OK' when this run won the key, null when another one already holds it.
      const result = await client.set(
        claimKey,
        '1',
        'PX',
        String(EXPIRY_ALERT_CLAIM_TTL_MS),
        'NX',
      );
      return result === 'OK';
    }
    await this.cache.set(claimKey, '1', EXPIRY_ALERT_CLAIM_TTL_MS);
    return true;
  }
}
