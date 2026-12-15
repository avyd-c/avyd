import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MessagingService } from '../../messaging/messaging.service';
import { I18nService } from 'nestjs-i18n';
import { PushSubscriptionRepository } from './push-subscription.repository';
import { DeviceRepository } from './device.repository';
import { ExpiringBatch } from '../push.types';
import { isAllowedPushEndpoint } from '../push-endpoint.util';

type PushCopy = { title: string; body: string };

/**
 * i18n key pair rendered for one order-status push.
 *
 * Only the statuses the owner cares about between placements are listed:
 * `pending`/`confirmed`/`preparing` are the owner's own mid-flow moves, while
 * `ready`/`served`/`completed`/`cancelled` are the ones another device (or the
 * customer cancelling) should hear about. A const record, not a TS `enum`.
 */
const ORDER_STATUS_PUSH_KEYS: Record<string, PushCopy> = {
  ready: { title: 'push.order_ready_title', body: 'push.order_ready_body' },
  served: { title: 'push.order_served_title', body: 'push.order_served_body' },
  completed: {
    title: 'push.order_completed_title',
    body: 'push.order_completed_body',
  },
  cancelled: {
    title: 'push.order_cancelled_title',
    body: 'push.order_cancelled_body',
  },
};

@Injectable()
export class PushService {
  private readonly logger = new Logger(PushService.name);

  constructor(
    private readonly repo: PushSubscriptionRepository,
    private readonly deviceRepo: DeviceRepository,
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
   * Fan-out order-created push to every live target of the owner: browser
   * subscriptions and registered devices. One attempt per target;
   * deactivation policy on 404/410 (Web Push) and UNREGISTERED (FCM).
   * Never throws — errors are logged and swallowed so the order flow is
   * unaffected.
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
    await this.fanOut(ownerId, 'order_created', order.id, {
      orderNumber: order.orderNumber,
      customerName: order.customerName,
      total: order.total,
      orderType: order.type,
      table: order.table,
      // Deep link for the app: the order id is what a notification tap opens.
      data: { orderId: order.id },
    });
  }

  /**
   * Push for one committed order-status move.
   *
   * Exactly once per transition: the only callers are the order service's
   * compare-and-set paths, which reach this method only when the status write
   * actually matched. A retried request is rejected before the call, so it can
   * never send a second notification for the same move.
   *
   * A status outside the announced set (the owner's own mid-flow moves) is a
   * silent no-op. Never throws: the order write has already committed.
   */
  async notifyOrderStatusChanged(
    ownerId: string,
    order: { id: string; orderNumber: string; status: string },
  ): Promise<void> {
    const keys = ORDER_STATUS_PUSH_KEYS[order.status];
    if (!keys) {
      this.logger.debug(
        `Push: no status notification for ${order.status} (order ${order.id})`,
      );
      return;
    }
    const args = { orderNumber: order.orderNumber };
    await this.fanOut(
      ownerId,
      `order_${order.status}`,
      `${order.id}:${order.status}`,
      {
        title: this.i18n.t(keys.title, { args }),
        body: this.i18n.t(keys.body, { args }),
        // A newer status collapses the older notification on the device.
        tag: `order-${order.id}`,
        data: { orderId: order.id, status: order.status },
      },
    );
  }

  /**
   * Push for one low-stock crossing, after the stock transaction committed.
   *
   * The crossing (not the level) is decided by the inventory service, so an
   * item that stays below its minimum does not nag on every sale. Never
   * throws: the stock write is already durable.
   */
  async notifyLowStock(
    ownerId: string,
    item: {
      id: string;
      name: string;
      currentStock: number;
      minStock: number;
      baseUnit: string;
    },
  ): Promise<void> {
    const args = {
      itemName: item.name,
      currentStock: item.currentStock,
      minStock: item.minStock,
      unit: item.baseUnit,
    };
    await this.fanOut(ownerId, 'low_stock', `${item.id}:low-stock`, {
      title: this.i18n.t('push.low_stock_title'),
      body: this.i18n.t('push.low_stock_body', { args }),
      tag: `stock-${item.id}`,
      data: { itemId: item.id },
    });
  }

  /**
   * Push summarising the batches of one owner that are expired or about to
   * expire. One notification per owner per run, with the soonest batch as the
   * deep-link target. Never throws.
   */
  async notifyExpiringBatches(
    ownerId: string,
    batches: ExpiringBatch[],
    horizonDays: number,
  ): Promise<void> {
    if (!batches.length) return;
    const soonest = batches[0];
    const expiryDay = soonest.expiryDate.toISOString().slice(0, 10);
    const args = { count: batches.length, days: horizonDays };
    await this.fanOut(
      ownerId,
      'expiring_batches',
      `expiry:${ownerId}:${soonest.itemId}:${expiryDay}`,
      {
        title: this.i18n.t('push.expiring_title'),
        body: this.i18n.t('push.expiring_body', { args }),
        tag: 'expiry',
        data: {
          itemId: soonest.itemId,
          itemIds: batches.map((batch) => batch.itemId),
        },
      },
    );
  }

  /**
   * One event to every live target of the owner: browser subscriptions and
   * native devices.
   *
   * The two transports are independent and both best effort: a failing
   * lookup or send on one never stops the other, and nothing here throws.
   * The caller decides the idempotency key; a repeated key means a repeated
   * business event, which this layer does not suppress on its own.
   */
  private async fanOut(
    ownerId: string,
    event: string,
    idempotencyKey: string,
    payload: Record<string, unknown>,
  ): Promise<void> {
    const outcomes = await Promise.allSettled([
      this.fanOutSubscriptions(ownerId, event, idempotencyKey, payload),
      this.fanOutDevices(ownerId, event, idempotencyKey, payload),
    ]);
    for (const outcome of outcomes) {
      if (outcome.status === 'rejected') {
        this.logger.warn(
          `Push: fan-out failed for owner ${ownerId} event=${event}: ${String(outcome.reason)}`,
        );
      }
    }
  }

  /** The browser half: one Web Push attempt per active subscription. */
  private async fanOutSubscriptions(
    ownerId: string,
    event: string,
    idempotencyKey: string,
    payload: Record<string, unknown>,
  ): Promise<void> {
    const subs = await this.repo.findActiveByOwner(ownerId);

    if (!subs.length) {
      this.logger.debug(`Push: no active subscriptions for owner ${ownerId}`);
      return;
    }

    const results = await Promise.allSettled(
      subs.map((sub) =>
        this.messaging.send({
          channel: 'push',
          kind: 'transactional',
          address: { to: sub.endpoint },
          payload: {
            ...payload,
            // The adapter reads this to encrypt; never logged.
            subscription: {
              endpoint: sub.endpoint,
              p256dh: sub.p256dh,
              auth: sub.auth,
            },
          },
          idempotencyKey,
          meta: { event, ownerId },
        }),
      ),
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
          // The endpoint is a capability URL: log the row id, never the URL.
          this.logger.debug(
            `Push: deactivating subscription ${sub.id} (${code})`,
          );
          await this.repo.deactivate(sub.id);
        } else {
          this.logger.warn(
            `Push: send failed for subscription ${sub.id} code=${code} msg=${sendRes.error?.message}`,
          );
        }
      } else {
        // Network/crypto throw
        this.logger.warn(
          `Push: send threw for subscription ${sub.id} err=${String(res.reason)}`,
        );
      }
    }
  }

  /**
   * The native half: one FCM message per live device token.
   *
   * A token FCM reports as unregistered is revoked on the spot - that is the
   * device saying it will never receive again - while every other failure
   * only warns: a transient FCM outage must not unregister a phone.
   */
  private async fanOutDevices(
    ownerId: string,
    event: string,
    idempotencyKey: string,
    payload: Record<string, unknown>,
  ): Promise<void> {
    const devices = await this.deviceRepo.findActiveByOwner(ownerId);
    if (!devices.length) {
      this.logger.debug(`Push: no active devices for owner ${ownerId}`);
      return;
    }

    const results = await Promise.allSettled(
      devices.map((device) =>
        this.messaging.send({
          channel: 'fcm',
          kind: 'transactional',
          // The token is a capability: never logged, only sent to FCM.
          address: { to: device.token },
          payload,
          idempotencyKey,
          meta: { event, ownerId },
        }),
      ),
    );

    for (let i = 0; i < results.length; i++) {
      const res = results[i];
      const device = devices[i];

      if (res.status === 'fulfilled') {
        const sendRes = res.value;
        if (sendRes.success) continue;
        const code = sendRes.error?.code;
        if (code === 'push_unregistered') {
          this.logger.debug(`Push: revoking device ${device.id} (${code})`);
          await this.deviceRepo.revoke(device.id, ownerId);
        } else {
          this.logger.warn(
            `Push: FCM send failed for device ${device.id} code=${code} msg=${sendRes.error?.message}`,
          );
        }
      } else {
        this.logger.warn(
          `Push: FCM send threw for device ${device.id} err=${String(res.reason)}`,
        );
      }
    }
  }
}
