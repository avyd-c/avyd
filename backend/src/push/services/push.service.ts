import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MessagingService } from '../../messaging/messaging.service';
import { I18nService } from 'nestjs-i18n';
import { PushSubscriptionRepository } from './push-subscription.repository';
import { OrderCreatedPushPayload } from '../push.types';
import { isAllowedPushEndpoint } from '../push-endpoint.util';

@Injectable()
export class PushService {
  private readonly logger = new Logger(PushService.name);

  constructor(
    private readonly repo: PushSubscriptionRepository,
    private readonly messaging: MessagingService,
    private readonly config: ConfigService,
    private readonly i18n: I18nService,
  ) {}

  /** Resolves VAPID public key at call time (not import time). */
  getVapidPublicKey(): string {
    const key = this.config.get<string>('VAPID_PUBLIC_KEY')?.trim() ?? '';
    return key;
  }

  /** True iff all three required VAPID vars are set. */
  isPushConfigured(): boolean {
    const pub = this.config.get<string>('VAPID_PUBLIC_KEY')?.trim();
    const prv = this.config.get<string>('VAPID_PRIVATE_KEY')?.trim();
    const sub = this.config.get<string>('VAPID_SUBJECT')?.trim();
    return !!pub && !!prv && !!sub;
  }

  /**
   * Subscribe (upsert) a device for the current owner.
   * Returns the response object expected by the frontend.
   */
  async subscribe(
    userId: string,
    endpoint: string,
    p256dh: string,
    auth: string,
    userAgent?: string,
  ): Promise<{ id: string; endpoint: string; createdAt: string }> {
    if (!isAllowedPushEndpoint(endpoint)) {
      throw new BadRequestException('push.invalid_endpoint');
    }
    const doc = await this.repo.upsert(
      userId,
      endpoint,
      p256dh,
      auth,
      userAgent,
    );
    return this.repo.toResponse(doc);
  }

  /**
   * Unsubscribe (deactivate) a device by its id, checking ownership.
   * Throws NotFoundException if the id does not exist or belongs to another user.
   */
  async unsubscribe(subscriptionId: string, userId: string): Promise<void> {
    const doc = await this.repo.findByIdAndOwner(subscriptionId, userId);
    if (!doc) {
      // Ownership is a service concern — report as absent, never 403.
      throw new (await import('@nestjs/common')).NotFoundException(
        this.i18n.t('push.subscription_not_found'),
      );
    }
    await this.repo.deactivate(subscriptionId);
  }

  /**
   * Fan-out order-created push to every active subscription of the owner.
   * One attempt per subscription; deactivation policy on 404/410.
   * Never throws — errors are logged and swallowed so the order flow is unaffected.
   */
  async notifyOrderCreated(
    ownerId: string,
    order: {
      id: string;
      orderNumber: string;
      customerName: string;
      total: number;
      type: string;
      table: string;
    },
  ): Promise<void> {
    const subs = await this.repo.findActiveByOwner(ownerId);

    if (!subs.length) {
      this.logger.debug(`Push: no active subscriptions for owner ${ownerId}`);
      return;
    }

    const payload: OrderCreatedPushPayload = {
      orderNumber: order.orderNumber,
      customerName: order.customerName,
      total: order.total,
      orderType: order.type,
      table: order.table,
      // The adapter reads this to encrypt; never logged.
      subscription: { endpoint: '', p256dh: '', auth: '' },
    };

    const results = await Promise.allSettled(
      subs.map((sub) => {
        const p: OrderCreatedPushPayload = {
          ...payload,
          subscription: {
            endpoint: sub.endpoint,
            p256dh: sub.p256dh,
            auth: sub.auth,
          },
        };
        return this.messaging.send({
          channel: 'push',
          kind: 'transactional',
          address: { to: sub.endpoint },
          payload: p,
          idempotencyKey: order.id,
          meta: { event: 'order_created', ownerId },
        });
      }),
    );

    for (let i = 0; i < results.length; i++) {
      const res = results[i];
      const sub = subs[i];

      if (res.status === 'fulfilled') {
        const sendRes = res.value;
        if (sendRes.success) {
          // 2xx — nothing to do
          continue;
        }
        // Non-success SendResult: inspect error code for deactivation
        const code = sendRes.error?.code;
        if (code === 'push_http_404' || code === 'push_http_410') {
          this.logger.debug(
            `Push: deactivating subscription ${sub.endpoint} (${code})`,
          );
          await this.repo.deactivate(sub.id);
        } else {
          this.logger.warn(
            `Push: send failed for ${sub.endpoint} code=${code} msg=${sendRes.error?.message}`,
          );
        }
      } else {
        // Network/crypto throw
        this.logger.warn(
          `Push: send threw for ${sub.endpoint} err=${String(res.reason)}`,
        );
      }
    }
  }
}
