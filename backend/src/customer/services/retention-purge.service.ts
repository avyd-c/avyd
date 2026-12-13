import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { CACHE_MANAGER, Cache } from '@nestjs/cache-manager';
import { AuditService } from '../../audit/services/audit.service';
import { PrismaService } from '../../prisma/prisma.service';
import type { RetentionCategory } from '../dto/retention-policy.dto';
import { CustomerDataRepository } from './customer-data.repository';

/** How often the purge looks for expired data. */
export const RETENTION_PURGE_INTERVAL_MS = 6 * 60 * 60 * 1000;

/**
 * Lifetime of one claim: two intervals, so a slow batch cannot let another
 * instance re-claim work that is still being processed. A crashed run is
 * retried once the claim expires.
 */
export const RETENTION_PURGE_CLAIM_TTL_MS = 30 * 60 * 1000;

/** Rows one tenant/category may purge per tick: a backlog drains over ticks. */
export const RETENTION_PURGE_BATCH = 200;

/** One claim per tenant and category: the unit two instances must not share. */
const CLAIM_PREFIX = 'customer:retention-purge:';

/** The slice of the Redis client an atomic `SET NX` needs (ioredis-compatible). */
interface RedisClaimClient {
  set(key: string, value: string, ...args: string[]): Promise<unknown>;
}

export interface RetentionPurgeResult {
  purged: number;
  skipped: number;
}

/**
 * #229: the retention sweep.
 *
 * An owner configures a window per category (`RetentionPolicy`); this service
 * turns those windows into deletions of old assistant threads and tombstones
 * of personal data on finalized orders. Nothing financial is ever deleted.
 *
 * Two guarantees make the run safe to repeat: the per-tenant/category Redis
 * claim keeps two instances apart, and both writes are self-guarding (a
 * deleted thread is gone; an already-tombstoned order no longer matches). A
 * restart mid-batch therefore loses nothing and duplicates nothing.
 */
@Injectable()
export class RetentionPurgeService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RetentionPurgeService.name);
  private timer: ReturnType<typeof setInterval> | null = null;
  /** Claims being processed by this process right now, so runs skip. */
  private readonly inFlight = new Set<string>();
  /** A down Redis is one event per run, not one warning per tenant. */
  private claimFailureLogged = false;

  constructor(
    private readonly customerDataRepo: CustomerDataRepository,
    private readonly auditService: AuditService,
    private readonly prisma: PrismaService,
    @Inject(CACHE_MANAGER) private readonly cache: Cache,
  ) {}

  onModuleInit(): void {
    // Only a real deployment schedules itself. Specs and local runs must never
    // start a background loop, so the env check is the switch, not a config.
    if (process.env.NODE_ENV !== 'production') return;
    const tick = () => {
      void this.purgeExpiredData().catch((err: unknown) => {
        this.logger.error(`retention purge failed: ${String(err)}`);
      });
    };
    const timer = setInterval(tick, RETENTION_PURGE_INTERVAL_MS);
    // A sweep must never be the reason the process stays alive.
    timer.unref?.();
    this.timer = timer;
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /**
   * Purges every configured window, bounded per tenant and category.
   *
   * The claim is taken before the write, and each write is idempotent, so a
   * lost claim only skips this tick and an expired claim only lets a second
   * runner find nothing left to do.
   */
  async purgeExpiredData(
    now: Date = new Date(),
  ): Promise<RetentionPurgeResult> {
    this.claimFailureLogged = false;
    const policies = await this.customerDataRepo.findActiveRetentionPolicies();
    let purged = 0;
    let skipped = 0;
    for (const policy of policies) {
      // A stored nonsense value is treated like zero: never sweep with a
      // future cutoff.
      const cutoff = retentionCutoff(now, policy.retentionDays);
      if (!cutoff) continue;
      const claimKey = `${CLAIM_PREFIX}${policy.userId}:${policy.category}`;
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
        const changed = await this.purgeOne(
          policy.userId,
          policy.category,
          cutoff,
        );
        if (changed > 0) purged += changed;
        else skipped += 1;
      } catch (err) {
        // One tenant failing must not stop the rest of the run: the next
        // tick retries after the claim expires.
        skipped += 1;
        this.logger.error(
          `retention purge failed for ${policy.userId}/${policy.category}: ${String(err)}`,
        );
      } finally {
        this.inFlight.delete(claimKey);
      }
    }
    return { purged, skipped };
  }

  /**
   * One tenant/category batch. The write and its audit row commit together:
   * a crash between them would otherwise leave anonymized rows with no
   * record, and the next run finds nothing to audit.
   */
  private async purgeOne(
    userId: string,
    category: RetentionCategory,
    cutoff: Date,
  ): Promise<number> {
    if (category === 'assistant_conversations') {
      const ids = await this.customerDataRepo.findStaleConversationIds(
        userId,
        cutoff,
        RETENTION_PURGE_BATCH,
      );
      if (ids.length === 0) return 0;
      return this.prisma.$transaction(async (tx) => {
        const deleted = await this.customerDataRepo.deleteConversations(
          userId,
          ids,
          tx,
        );
        if (deleted > 0) {
          await this.auditService.record(
            {
              actorId: userId,
              ownerId: userId,
              action: 'customer.retention_purged',
              targetType: 'user',
              targetId: userId,
              source: 'scheduler',
              details: { category, deleted },
            },
            tx,
          );
        }
        return deleted;
      });
    }

    const ids = await this.customerDataRepo.findStaleOrderIds(
      userId,
      cutoff,
      RETENTION_PURGE_BATCH,
    );
    if (ids.length === 0) return 0;
    return this.prisma.$transaction(async (tx) => {
      const anonymized = await this.customerDataRepo.anonymizeOrdersByIds(
        userId,
        ids,
        tx,
      );
      if (anonymized > 0) {
        await this.auditService.record(
          {
            actorId: userId,
            ownerId: userId,
            action: 'customer.retention_purged',
            targetType: 'user',
            targetId: userId,
            source: 'scheduler',
            details: { category, anonymized },
          },
          tx,
        );
      }
      return anonymized;
    });
  }

  /**
   * Claims one tenant/category, best effort.
   *
   * Redis `SET NX` is the cross-process guarantee; the Keyv store keeps its
   * client inside `cache.stores`. A cache without a raw client - the
   * in-memory one in tests - cannot do NX, so there the in-flight Set is the
   * only guard and the plain write mirrors the claim.
   *
   * A cache failure is advisory, not fatal: both writes are idempotent, so
   * the sweep keeps going (warned once per run) instead of starving while
   * Redis is down.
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
          String(RETENTION_PURGE_CLAIM_TTL_MS),
          'NX',
        );
        return result === 'OK';
      }
      await this.cache.set(claimKey, '1', RETENTION_PURGE_CLAIM_TTL_MS);
      return true;
    } catch (err) {
      if (!this.claimFailureLogged) {
        this.claimFailureLogged = true;
        this.logger.warn(
          `retention purge claim unavailable, continuing without it: ${String(err)}`,
        );
      }
      // Fail open: both writes are idempotent on their own.
      return true;
    }
  }
}

/**
 * The age boundary for one policy, or `null` when the window is off.
 *
 * Zero is the documented off switch; a negative or non-finite stored value is
 * treated the same instead of sweeping with a future cutoff (which would
 * purge everything at once).
 */
export function retentionCutoff(now: Date, retentionDays: number): Date | null {
  if (!Number.isFinite(retentionDays) || retentionDays <= 0) return null;
  return new Date(now.getTime() - retentionDays * 24 * 60 * 60 * 1000);
}
