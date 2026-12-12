import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { CACHE_MANAGER, Cache } from '@nestjs/cache-manager';
import { I18nService } from 'nestjs-i18n';

import { PrismaService } from 'src/prisma/prisma.service';
import { MessagingService } from 'src/messaging/messaging.service';
import { MessageService } from 'src/messaging/services/message.service';

import {
  reminderCacheKey,
  reminderDateKey,
  reminderDayBounds,
} from '../renewal-reminder';

/** Two days: the claim outlives its own day without lingering into the next term. */
export const REMINDER_TTL_MS = 2 * 86_400_000;

/** The timer re-runs the (idempotent) selection every hour. */
export const REMINDER_INTERVAL_MS = 60 * 60 * 1000;

/** The slice of the Redis client an atomic `SET NX` needs (ioredis-compatible). */
interface RedisClaimClient {
  set(key: string, value: string, ...args: string[]): Promise<unknown>;
}

export interface RenewalReminderResult {
  sent: number;
  skipped: number;
}

/**
 * The renewal-day reminder.
 *
 * Renewal is a manual payment in this market, so nothing charges the owner
 * automatically: on the day their paid term ends they get one SMS and one
 * in-app message telling them to renew, and the grace window (see
 * `SUBSCRIPTION_GRACE_DAYS`) keeps the app usable meanwhile.
 *
 * Idempotent by a Redis claim keyed on `(owner, UTC day)`: the hourly timer,
 * a restart mid-day and a manual run all collapse into one send per owner per
 * day. In-app reminders near the due date (before the last day) are the
 * frontend's job; this service only writes the message for the renewal day.
 */
@Injectable()
export class SubscriptionReminderService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(SubscriptionReminderService.name);
  private timer: ReturnType<typeof setInterval> | null = null;
  /** Claims being sent by this process right now, so overlapping runs skip. */
  private readonly inFlight = new Set<string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly messaging: MessagingService,
    private readonly messages: MessageService,
    private readonly i18n: I18nService,
    @Inject(CACHE_MANAGER) private readonly cache: Cache,
  ) {}

  onModuleInit(): void {
    // Only a real deployment schedules itself. Specs and local runs must never
    // start a background loop, so the env check is the switch, not a config.
    if (process.env.NODE_ENV !== 'production') return;
    const tick = () => {
      void this.runRenewalReminders().catch((err: unknown) => {
        this.logger.error(`renewal reminders failed: ${String(err)}`);
      });
    };
    const timer = setInterval(tick, REMINDER_INTERVAL_MS);
    // A reminder loop must never be the reason the process stays alive.
    timer.unref?.();
    this.timer = timer;
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /**
   * Reminds every owner whose term ends on `now`'s UTC day exactly once.
   *
   * The claim is taken **before** the send: a re-run that read the cache
   * between a send and its claim would text the owner twice, and an extra SMS
   * costs money while a missed one is retried tomorrow.
   */
  async runRenewalReminders(
    now: Date = new Date(),
  ): Promise<RenewalReminderResult> {
    const { start, end } = reminderDayBounds(now);
    const dateKey = reminderDateKey(now);
    const owners = await this.prisma.user.findMany({
      where: { subscriptionEndDate: { gte: start, lt: end } },
      select: { id: true, phonenumber: true },
    });

    let sent = 0;
    let skipped = 0;
    for (const owner of owners) {
      const claimKey = reminderCacheKey(owner.id, dateKey);
      // Two overlapping runs in this process (timer + manual) must not both
      // text the same owner; the Redis claim covers other processes.
      if (this.inFlight.has(claimKey) || (await this.cache.get(claimKey))) {
        skipped += 1;
        continue;
      }
      this.inFlight.add(claimKey);
      try {
        if (!(await this.claim(claimKey))) {
          skipped += 1;
          continue;
        }

        const title = this.i18n.t('subscription.reminder_title');
        const body = this.i18n.t('subscription.reminder_body');
        // The promotion strategy compiles `{ title, body, url }` for every
        // channel, and `sms` is the channel the owner actually receives.
        await this.messaging.send({
          kind: 'promotion',
          channel: 'sms',
          address: { to: owner.phonenumber },
          payload: { title, body },
        });
        await this.messages.createMessage(owner.id, {
          title,
          body,
          kind: 'info',
        });
        sent += 1;
      } finally {
        this.inFlight.delete(claimKey);
      }
    }
    return { sent, skipped };
  }

  /**
   * Claims one owner-day. Redis `SET NX` is the cross-process guarantee; the
   * Keyv store keeps its client inside `cache.stores` (the same access
   * `evalAtomic` in auth uses). A cache without a raw client - the in-memory
   * one in tests - cannot do NX, so there the in-flight Set is the only guard
   * and the plain write mirrors the claim.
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
        String(REMINDER_TTL_MS),
        'NX',
      );
      return result === 'OK';
    }
    await this.cache.set(claimKey, '1', REMINDER_TTL_MS);
    return true;
  }
}
