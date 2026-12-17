import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { CACHE_MANAGER, Cache } from '@nestjs/cache-manager';

import {
  CAMPAIGN_BATCH,
  CAMPAIGN_CLAIM_PREFIX,
  CAMPAIGN_CLAIM_TTL_MS,
  CAMPAIGN_TICK_MS,
} from '../campaign.constants';
import { CampaignRepository } from './campaign.repository';
import { CampaignService } from './campaign.service';

/** The slice of the Redis client an atomic `SET NX` needs (ioredis-compatible). */
interface RedisClaimClient {
  set(key: string, value: string, ...args: string[]): Promise<unknown>;
  del?(key: string): Promise<unknown>;
}

export interface CampaignSchedulerResult {
  sent: number;
  skipped: number;
}

/**
 * The campaign timer (#209), modelled on `SubscriptionReminderService`.
 *
 * A scheduled campaign is sent by the same idempotent dispatch a manual send
 * uses, so a restart, an overlapping tick or a retried run never duplicates a
 * message: the campaign compare-and-set and the per-recipient rows are the
 * real guarantees, and the Redis claim only keeps two instances off the same
 * campaign within one tick.
 */
@Injectable()
export class CampaignSchedulerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CampaignSchedulerService.name);
  private timer: ReturnType<typeof setInterval> | null = null;
  /** Claims being processed by this process right now, so overlapping runs skip. */
  private readonly inFlight = new Set<string>();

  constructor(
    private readonly campaignRepo: CampaignRepository,
    private readonly campaigns: CampaignService,
    @Inject(CACHE_MANAGER) private readonly cache: Cache,
  ) {}

  onModuleInit(): void {
    // Only a real deployment schedules itself. Specs and local runs must never
    // start a background loop, so the env check is the switch, not a config.
    if (process.env.NODE_ENV !== 'production') return;
    const tick = () => {
      void this.runDueCampaigns().catch((err: unknown) => {
        this.logger.error(`campaign scheduler failed: ${String(err)}`);
      });
    };
    const timer = setInterval(tick, CAMPAIGN_TICK_MS);
    // A timer must never be the reason the process stays alive.
    timer.unref?.();
    this.timer = timer;
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /**
   * Sends every scheduled campaign that is due. A campaign failing (a vendor
   * outage, an empty segment) is marked failed by the dispatch and does not
   * stop the batch; the owner retries it from the API.
   */
  async runDueCampaigns(
    now: Date = new Date(),
  ): Promise<CampaignSchedulerResult> {
    const due = await this.campaignRepo.findDueScheduled(now, CAMPAIGN_BATCH);
    let sent = 0;
    let skipped = 0;
    for (const campaign of due) {
      const claimKey = `${CAMPAIGN_CLAIM_PREFIX}${campaign.id}`;
      // Two overlapping runs in this process (timer + manual) must not both
      // work the same campaign; the Redis claim covers other processes.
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
        // The owner is the actor of a scheduled send: the audit row needs a
        // real User id, and nobody is present to supply one.
        const result = await this.campaigns.send(
          campaign.userId,
          campaign.id,
          campaign.userId,
        );
        if (result.status === 'sent') {
          sent += 1;
        } else {
          // The dispatch settled it as failed: rescheduling must not wait
          // out the claim TTL, so release it now.
          skipped += 1;
          await this.release(claimKey);
        }
      } catch (err) {
        // A failed run leaves the campaign `failed` (the dispatch settles
        // it), so the next tick does not retry it silently; releasing the
        // claim lets a reschedule run before the TTL expires.
        skipped += 1;
        await this.release(claimKey);
        this.logger.error(
          `campaign ${campaign.id} scheduled send failed: ${String(err)}`,
        );
      } finally {
        this.inFlight.delete(claimKey);
      }
    }
    return { sent, skipped };
  }

  /**
   * Claims one campaign for this tick.
   *
   * Redis `SET NX` is the cross-process guarantee; the Keyv store keeps its
   * client inside `cache.stores` (the same access `evalAtomic` in auth uses).
   * A cache without a raw client - the in-memory one in tests - cannot do NX,
   * so there the in-flight Set is the only guard and the plain write mirrors
   * the claim.
   */
  private async claim(claimKey: string): Promise<boolean> {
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
        String(CAMPAIGN_CLAIM_TTL_MS),
        'NX',
      );
      return result === 'OK';
    }
    await this.cache.set(claimKey, '1', CAMPAIGN_CLAIM_TTL_MS);
    return true;
  }

  /**
   * Releases a claim after a failed send so a reschedule can run before the
   * TTL expires. Best effort: a Redis error only delays the retry.
   */
  private async release(claimKey: string): Promise<void> {
    try {
      const store = this.cache.stores?.[0]?.opts?.store as
        | { client?: RedisClaimClient }
        | undefined;
      const client = store?.client;
      if (client && typeof client.del === 'function') {
        await client.del(claimKey);
        return;
      }
      await this.cache.del(claimKey);
    } catch (err) {
      this.logger.warn(`campaign claim release failed: ${String(err)}`);
    }
  }
}
