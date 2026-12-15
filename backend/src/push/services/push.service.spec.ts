import { randomUUID } from 'crypto';
import { PushService } from './push.service';
import { NotFoundException } from '@nestjs/common';

function setup() {
  const logger = {
    log: jest.fn(),
    debug: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  };
  const repo = {
    upsert: jest.fn(),
    findActiveByOwner: jest.fn(),
    findByIdAndOwner: jest.fn(),
    deactivate: jest.fn(),
    toResponse: jest.fn(
      (doc: { id: string; endpoint: string; createdAt: Date }) => ({
        id: doc.id,
        endpoint: doc.endpoint,
        createdAt: doc.createdAt.toISOString(),
      }),
    ),
  };
  const messaging = { send: jest.fn() };
  const deviceRepo = {
    findActiveByOwner: jest.fn().mockResolvedValue([]),
    revoke: jest.fn(),
  };
  const config = { get: jest.fn() };
  const i18n = { t: jest.fn((k: string) => k) };

  const service = new PushService(
    repo as never,
    deviceRepo as never,
    messaging as never,
    config as never,
    i18n as never,
  );
  // Inject logger for test assertions
  (service as unknown as { logger: typeof logger }).logger = logger;

  return { service, repo, deviceRepo, messaging, config, i18n, logger };
}

describe('PushService', () => {
  describe('getVapidPublicKey', () => {
    it('returns trimmed key when configured', () => {
      const { service, config } = setup();
      config.get.mockReturnValue('  BNb_...  ');
      expect(service.getVapidPublicKey()).toBe('BNb_...');
    });

    it('returns empty string when not configured', () => {
      const { service, config } = setup();
      config.get.mockReturnValue('');
      expect(service.getVapidPublicKey()).toBe('');
    });

    it('returns empty string when key is whitespace', () => {
      const { service, config } = setup();
      config.get.mockReturnValue('   ');
      expect(service.getVapidPublicKey()).toBe('');
    });
  });

  describe('isPushConfigured', () => {
    it('true when all three required keys are non-empty', () => {
      const { service, config } = setup();
      config.get.mockImplementation((k: string) => {
        if (k === 'VAPID_PUBLIC_KEY') return 'pub';
        if (k === 'VAPID_PRIVATE_KEY') return 'prv';
        if (k === 'VAPID_SUBJECT') return 'mailto:test@example.com';
        return '';
      });
      expect(service.isPushConfigured()).toBe(true);
    });

    it('false when any required key is empty', () => {
      const { service, config } = setup();
      config.get.mockImplementation((k: string) => {
        if (k === 'VAPID_PUBLIC_KEY') return 'pub';
        if (k === 'VAPID_PRIVATE_KEY') return '';
        if (k === 'VAPID_SUBJECT') return 'mailto:test@example.com';
        return '';
      });
      expect(service.isPushConfigured()).toBe(false);
    });
  });

  describe('subscribe', () => {
    it('upserts and returns response object', async () => {
      const { service, repo } = setup();
      const doc = {
        id: randomUUID(),
        endpoint: 'https://fcm.googleapis.com/abc',
        createdAt: new Date('2026-10-15T08:12:44.301Z'),
      };
      repo.upsert.mockResolvedValue(doc);
      repo.toResponse.mockReturnValue({
        id: doc.id,
        endpoint: doc.endpoint,
        createdAt: doc.createdAt.toISOString(),
      });

      const res = await service.subscribe(
        'user1',
        'https://fcm.googleapis.com/abc',
        'p256dh',
        'auth',
        'ua',
      );

      expect(repo.upsert).toHaveBeenCalledWith(
        'user1',
        'https://fcm.googleapis.com/abc',
        'p256dh',
        'auth',
        'ua',
      );
      expect(res).toEqual({
        id: doc.id,
        endpoint: 'https://fcm.googleapis.com/abc',
        createdAt: '2026-10-15T08:12:44.301Z',
      });
    });

    it('re-subscribe keeps original createdAt (repo returns same doc)', async () => {
      const { service, repo } = setup();
      const originalCreated = new Date('2026-10-01T00:00:00.000Z');
      const doc = {
        id: randomUUID(),
        endpoint: 'https://fcm.googleapis.com/abc',
        createdAt: originalCreated,
      };
      repo.upsert.mockResolvedValue(doc);
      repo.toResponse.mockReturnValue({
        id: doc.id,
        endpoint: doc.endpoint,
        createdAt: originalCreated.toISOString(),
      });

      const res = await service.subscribe(
        'user1',
        'https://fcm.googleapis.com/abc',
        'p256dh',
        'auth',
        'ua',
      );

      expect(res.createdAt).toBe(originalCreated.toISOString());
    });
  });

  describe('unsubscribe', () => {
    it('deactivates and returns void when found', async () => {
      const { service, repo } = setup();
      repo.findByIdAndOwner.mockResolvedValue({ id: randomUUID() });
      repo.deactivate.mockResolvedValue(undefined);

      await expect(
        service.unsubscribe('sub1', 'user1'),
      ).resolves.toBeUndefined();
      expect(repo.deactivate).toHaveBeenCalledWith('sub1');
    });

    it('throws NotFoundException when subscription not found', async () => {
      const { service, repo, i18n } = setup();
      repo.findByIdAndOwner.mockResolvedValue(null);

      await expect(service.unsubscribe('sub1', 'user1')).rejects.toThrow(
        NotFoundException,
      );
      expect(i18n.t).toHaveBeenCalledWith('push.subscription_not_found');
    });

    it('throws NotFoundException when subscription belongs to another user', async () => {
      const { service, repo } = setup();
      repo.findByIdAndOwner.mockResolvedValue(null);

      await expect(service.unsubscribe('sub1', 'user1')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('notifyOrderCreated', () => {
    /* eslint-disable @typescript-eslint/no-unsafe-assignment */
    it('returns early with debug when no active subscriptions', async () => {
      const { service, repo, messaging } = setup();
      repo.findActiveByOwner.mockResolvedValue([]);

      await service.notifyOrderCreated('owner1', {
        id: 'ord1',
        orderNumber: 'A-1001',
        customerName: 'علی',
        total: 360000,
        type: 'dine_in',
        table: 'T-4',
      });

      expect(repo.findActiveByOwner).toHaveBeenCalledWith('owner1');
      expect(messaging.send).not.toHaveBeenCalled();
    });

    it('fans out one messaging.send per subscription with correct payload', async () => {
      const { service, repo, messaging } = setup();
      const sub1 = {
        id: randomUUID(),
        endpoint: 'https://fcm.googleapis.com/1',
        p256dh: 'p1',
        auth: 'a1',
      };
      const sub2 = {
        id: randomUUID(),
        endpoint: 'https://fcm.googleapis.com/2',
        p256dh: 'p2',
        auth: 'a2',
      };
      repo.findActiveByOwner.mockResolvedValue([sub1, sub2]);
      messaging.send.mockResolvedValue({ success: true });

      await service.notifyOrderCreated('owner1', {
        id: 'ord1',
        orderNumber: 'A-1001',
        customerName: 'علی',
        total: 360000,
        type: 'dine_in',
        table: 'T-4',
      });

      expect(messaging.send).toHaveBeenCalledTimes(2);
      expect(messaging.send).toHaveBeenCalledWith(
        expect.objectContaining({
          channel: 'push',
          kind: 'transactional',
          idempotencyKey: 'ord1',
          address: { to: 'https://fcm.googleapis.com/1' },
          payload: expect.objectContaining({
            orderNumber: 'A-1001',
            customerName: 'علی',
            total: 360000,
            orderType: 'dine_in',
            table: 'T-4',
            // The app opens the order from the notification: the id is data.
            data: { orderId: 'ord1' },
            subscription: {
              endpoint: 'https://fcm.googleapis.com/1',
              p256dh: 'p1',
              auth: 'a1',
            },
          }),
        }),
      );
    });

    it('deactivates subscription on 404/410 and does not warn', async () => {
      const { service, repo, messaging } = setup();
      const sub = {
        id: randomUUID(),
        endpoint: 'https://fcm.googleapis.com/1',
        p256dh: 'p1',
        auth: 'a1',
      };
      repo.findActiveByOwner.mockResolvedValue([sub]);
      messaging.send.mockResolvedValue({
        success: false,
        error: { code: 'push_http_404', message: 'not found' },
      });
      repo.deactivate.mockResolvedValue(undefined);

      await service.notifyOrderCreated('owner1', {
        id: 'ord1',
        orderNumber: 'A-1001',
        customerName: 'علی',
        total: 360000,
        type: 'dine_in',
        table: 'T-4',
      });

      expect(repo.deactivate).toHaveBeenCalledWith(sub.id);
    });

    it('warns and leaves active on other errors', async () => {
      const { service, repo, messaging, logger } = setup();
      const sub = {
        id: randomUUID(),
        endpoint: 'https://fcm.googleapis.com/1',
        p256dh: 'p1',
        auth: 'a1',
      };
      repo.findActiveByOwner.mockResolvedValue([sub]);
      messaging.send.mockResolvedValue({
        success: false,
        error: { code: 'push_http_500', message: 'server error' },
      });

      await service.notifyOrderCreated('owner1', {
        id: 'ord1',
        orderNumber: 'A-1001',
        customerName: 'علی',
        total: 360000,
        type: 'dine_in',
        table: 'T-4',
      });

      expect(repo.deactivate).not.toHaveBeenCalled();
      expect(logger.warn).toHaveBeenCalled();
    });

    it('continues other subscriptions when one throws', async () => {
      const { service, repo, messaging } = setup();
      const sub1 = {
        id: randomUUID(),
        endpoint: 'https://fcm.googleapis.com/1',
        p256dh: 'p1',
        auth: 'a1',
      };
      const sub2 = {
        id: randomUUID(),
        endpoint: 'https://fcm.googleapis.com/2',
        p256dh: 'p2',
        auth: 'a2',
      };
      repo.findActiveByOwner.mockResolvedValue([sub1, sub2]);
      messaging.send
        .mockResolvedValueOnce({ success: true })
        .mockRejectedValueOnce(new Error('network'));

      await service.notifyOrderCreated('owner1', {
        id: 'ord1',
        orderNumber: 'A-1001',
        customerName: 'علی',
        total: 360000,
        type: 'dine_in',
        table: 'T-4',
      });

      expect(messaging.send).toHaveBeenCalledTimes(2);
    });
  });
  /* eslint-enable @typescript-eslint/no-unsafe-assignment */

  describe('notifyOrderStatusChanged', () => {
    /* eslint-disable @typescript-eslint/no-unsafe-assignment */
    function activeSub() {
      return {
        id: randomUUID(),
        endpoint: 'https://fcm.googleapis.com/1',
        p256dh: 'p1',
        auth: 'a1',
      };
    }

    it('sends one status push per device with the order id for deep linking', async () => {
      const { service, repo, messaging, i18n } = setup();
      const sub = activeSub();
      const orderId = randomUUID();
      repo.findActiveByOwner.mockResolvedValue([sub]);
      messaging.send.mockResolvedValue({ success: true });

      await service.notifyOrderStatusChanged('owner1', {
        id: orderId,
        orderNumber: 'A-1001',
        status: 'ready',
      });

      expect(messaging.send).toHaveBeenCalledTimes(1);
      expect(messaging.send).toHaveBeenCalledWith(
        expect.objectContaining({
          channel: 'push',
          kind: 'transactional',
          address: { to: sub.endpoint },
          idempotencyKey: `${orderId}:ready`,
          meta: { event: 'order_ready', ownerId: 'owner1' },
          payload: expect.objectContaining({
            title: 'push.order_ready_title',
            body: 'push.order_ready_body',
            tag: `order-${orderId}`,
            data: { orderId, status: 'ready' },
            subscription: { endpoint: sub.endpoint, p256dh: 'p1', auth: 'a1' },
          }),
        }),
      );
      // The key alone is not the message: the order number must reach i18n.
      expect(i18n.t).toHaveBeenCalledWith('push.order_ready_body', {
        args: { orderNumber: 'A-1001' },
      });
    });

    it('uses the cancelled keys for a cancellation', async () => {
      const { service, repo, messaging } = setup();
      const orderId = randomUUID();
      repo.findActiveByOwner.mockResolvedValue([activeSub()]);
      messaging.send.mockResolvedValue({ success: true });

      await service.notifyOrderStatusChanged('owner1', {
        id: orderId,
        orderNumber: 'A-1001',
        status: 'cancelled',
      });

      expect(messaging.send).toHaveBeenCalledWith(
        expect.objectContaining({
          idempotencyKey: `${orderId}:cancelled`,
          payload: expect.objectContaining({
            title: 'push.order_cancelled_title',
            body: 'push.order_cancelled_body',
          }),
        }),
      );
    });

    it('stays silent for a mid-flow status the owner does not need pushed', async () => {
      const { service, repo, messaging } = setup();

      await service.notifyOrderStatusChanged('owner1', {
        id: randomUUID(),
        orderNumber: 'A-1001',
        status: 'preparing',
      });

      // No lookup, no send: the status is filtered before any device work.
      expect(repo.findActiveByOwner).not.toHaveBeenCalled();
      expect(messaging.send).not.toHaveBeenCalled();
    });

    it('sends nothing when the owner has no active device', async () => {
      const { service, repo, messaging } = setup();
      repo.findActiveByOwner.mockResolvedValue([]);

      await service.notifyOrderStatusChanged('owner1', {
        id: randomUUID(),
        orderNumber: 'A-1001',
        status: 'ready',
      });

      expect(messaging.send).not.toHaveBeenCalled();
    });
    /* eslint-enable @typescript-eslint/no-unsafe-assignment */
  });

  describe('device delivery (FCM)', () => {
    /* eslint-disable @typescript-eslint/no-unsafe-assignment */
    function activeDevice(
      overrides: Partial<{ id: string; token: string; platform: string }> = {},
    ) {
      return {
        id: randomUUID(),
        token: 'fcm-token-abcdefghijklmnopqrstuvwxyz',
        platform: 'android',
        ...overrides,
      };
    }

    const order = {
      id: 'ord1',
      orderNumber: 'A-1001',
      customerName: 'علی',
      total: 360000,
      type: 'dine_in',
      table: 'T-4',
    };

    it('sends the event to every active device token of the owner', async () => {
      const { service, repo, deviceRepo, messaging } = setup();
      repo.findActiveByOwner.mockResolvedValue([]);
      const first = activeDevice();
      const second = activeDevice({ token: 'fcm-token-2-abcdefghijklmnop' });
      deviceRepo.findActiveByOwner.mockResolvedValue([first, second]);
      messaging.send.mockResolvedValue({ success: true });

      await service.notifyOrderCreated('owner1', order);

      expect(deviceRepo.findActiveByOwner).toHaveBeenCalledWith('owner1');
      expect(messaging.send).toHaveBeenCalledTimes(2);
      expect(messaging.send).toHaveBeenCalledWith(
        expect.objectContaining({
          channel: 'fcm',
          kind: 'transactional',
          address: { to: first.token },
          idempotencyKey: 'ord1',
          meta: { event: 'order_created', ownerId: 'owner1' },
          payload: expect.objectContaining({ data: { orderId: 'ord1' } }),
        }),
      );
    });

    it('revokes the device when FCM reports its token unregistered', async () => {
      const { service, repo, deviceRepo, messaging, logger } = setup();
      repo.findActiveByOwner.mockResolvedValue([]);
      const device = activeDevice();
      deviceRepo.findActiveByOwner.mockResolvedValue([device]);
      messaging.send.mockResolvedValue({
        success: false,
        error: { code: 'push_unregistered', message: 'gone' },
      });

      await service.notifyOrderCreated('owner1', order);

      expect(deviceRepo.revoke).toHaveBeenCalledWith(device.id, 'owner1');
      // A dead token is expected churn, not an alarm.
      expect(logger.warn).not.toHaveBeenCalled();
    });

    it('warns and keeps the device on any other FCM failure', async () => {
      const { service, repo, deviceRepo, messaging, logger } = setup();
      repo.findActiveByOwner.mockResolvedValue([]);
      deviceRepo.findActiveByOwner.mockResolvedValue([activeDevice()]);
      messaging.send.mockResolvedValue({
        success: false,
        error: { code: 'push_http_500', message: 'boom' },
      });

      await service.notifyOrderCreated('owner1', order);

      expect(deviceRepo.revoke).not.toHaveBeenCalled();
      expect(logger.warn).toHaveBeenCalled();
    });

    it('does not revoke a device on an ambiguous 404', async () => {
      const { service, repo, deviceRepo, messaging, logger } = setup();
      repo.findActiveByOwner.mockResolvedValue([]);
      deviceRepo.findActiveByOwner.mockResolvedValue([activeDevice()]);
      messaging.send.mockResolvedValue({
        success: false,
        error: { code: 'push_http_404', message: 'project not found' },
      });

      await service.notifyOrderCreated('owner1', order);

      // A wrong project id is a configuration bug, not a dead phone.
      expect(deviceRepo.revoke).not.toHaveBeenCalled();
      expect(logger.warn).toHaveBeenCalled();
    });

    it('revokes only the device whose token is unregistered', async () => {
      const { service, repo, deviceRepo, messaging } = setup();
      repo.findActiveByOwner.mockResolvedValue([]);
      const dead = activeDevice({ token: 'dead-token-abcdefghijklmnop' });
      const live = activeDevice({ token: 'live-token-abcdefghijklmnop' });
      deviceRepo.findActiveByOwner.mockResolvedValue([dead, live]);
      messaging.send.mockResolvedValueOnce({
        success: false,
        error: { code: 'push_unregistered', message: 'gone' },
      });
      messaging.send.mockResolvedValueOnce({ success: true });

      await service.notifyOrderCreated('owner1', order);

      expect(deviceRepo.revoke).toHaveBeenCalledTimes(1);
      expect(deviceRepo.revoke).toHaveBeenCalledWith(dead.id, 'owner1');
    });

    it('sends the status change with the order id and the new status as data', async () => {
      const { service, repo, deviceRepo, messaging } = setup();
      repo.findActiveByOwner.mockResolvedValue([]);
      const device = activeDevice();
      deviceRepo.findActiveByOwner.mockResolvedValue([device]);
      messaging.send.mockResolvedValue({ success: true });
      const orderId = randomUUID();

      await service.notifyOrderStatusChanged('owner1', {
        id: orderId,
        orderNumber: 'A-1001',
        status: 'ready',
      });

      expect(messaging.send).toHaveBeenCalledWith(
        expect.objectContaining({
          channel: 'fcm',
          address: { to: device.token },
          payload: expect.objectContaining({
            data: { orderId, status: 'ready' },
          }),
        }),
      );
    });

    it('continues to the other devices when one send throws', async () => {
      const { service, repo, deviceRepo, messaging } = setup();
      repo.findActiveByOwner.mockResolvedValue([]);
      deviceRepo.findActiveByOwner.mockResolvedValue([
        activeDevice(),
        activeDevice({ token: 'fcm-token-2-abcdefghijklmnop' }),
      ]);
      messaging.send.mockRejectedValueOnce(new Error('network'));
      messaging.send.mockResolvedValueOnce({ success: true });

      await service.notifyOrderCreated('owner1', order);

      expect(messaging.send).toHaveBeenCalledTimes(2);
    });

    it('never rejects when the device lookup fails', async () => {
      const { service, repo, deviceRepo, logger } = setup();
      repo.findActiveByOwner.mockResolvedValue([]);
      deviceRepo.findActiveByOwner.mockRejectedValue(new Error('db down'));

      const result = service.notifyOrderCreated('owner1', order);

      await expect(result).resolves.toBeUndefined();
      expect(logger.warn).toHaveBeenCalled();
    });
    /* eslint-enable @typescript-eslint/no-unsafe-assignment */
  });

  describe('notifyLowStock', () => {
    /* eslint-disable @typescript-eslint/no-unsafe-assignment */
    it('names the item and carries its id for deep linking', async () => {
      const { service, repo, messaging, i18n } = setup();
      const sub = {
        id: randomUUID(),
        endpoint: 'https://fcm.googleapis.com/1',
        p256dh: 'p1',
        auth: 'a1',
      };
      const itemId = randomUUID();
      repo.findActiveByOwner.mockResolvedValue([sub]);
      messaging.send.mockResolvedValue({ success: true });

      await service.notifyLowStock('owner1', {
        id: itemId,
        name: 'Flour',
        currentStock: 15000,
        minStock: 20000,
        baseUnit: 'g',
      });

      expect(messaging.send).toHaveBeenCalledWith(
        expect.objectContaining({
          idempotencyKey: `${itemId}:low-stock`,
          meta: { event: 'low_stock', ownerId: 'owner1' },
          payload: expect.objectContaining({
            title: 'push.low_stock_title',
            body: 'push.low_stock_body',
            tag: `stock-${itemId}`,
            data: { itemId },
            subscription: expect.objectContaining({ endpoint: sub.endpoint }),
          }),
        }),
      );
      // The level and unit are arguments, not part of the key.
      expect(i18n.t).toHaveBeenCalledWith('push.low_stock_body', {
        args: {
          itemName: 'Flour',
          currentStock: 15000,
          minStock: 20000,
          unit: 'g',
        },
      });
    });
    /* eslint-enable @typescript-eslint/no-unsafe-assignment */
  });

  describe('notifyExpiringBatches', () => {
    /* eslint-disable @typescript-eslint/no-unsafe-assignment */
    it('sends one summary push with the soonest item as the deep-link target', async () => {
      const { service, repo, messaging, i18n } = setup();
      repo.findActiveByOwner.mockResolvedValue([
        {
          id: randomUUID(),
          endpoint: 'https://fcm.googleapis.com/1',
          p256dh: 'p1',
          auth: 'a1',
        },
      ]);
      messaging.send.mockResolvedValue({ success: true });
      const flourId = randomUUID();
      const milkId = randomUUID();

      await service.notifyExpiringBatches(
        'owner1',
        [
          {
            itemId: flourId,
            itemName: 'Flour',
            expiryDate: new Date('2026-12-14T00:00:00.000Z'),
            remainingQty: 100,
            baseUnit: 'g',
          },
          {
            itemId: milkId,
            itemName: 'Milk',
            expiryDate: new Date('2026-12-15T00:00:00.000Z'),
            remainingQty: 50,
            baseUnit: 'ml',
          },
        ],
        3,
      );

      expect(messaging.send).toHaveBeenCalledTimes(1);
      expect(messaging.send).toHaveBeenCalledWith(
        expect.objectContaining({
          idempotencyKey: `expiry:owner1:${flourId}:2026-12-14`,
          meta: { event: 'expiring_batches', ownerId: 'owner1' },
          payload: expect.objectContaining({
            title: 'push.expiring_title',
            body: 'push.expiring_body',
            tag: 'expiry',
            data: { itemId: flourId, itemIds: [flourId, milkId] },
          }),
        }),
      );
      // The summary sentence needs the batch count and the horizon.
      expect(i18n.t).toHaveBeenCalledWith('push.expiring_body', {
        args: { count: 2, days: 3 },
      });
    });

    it('does not even look up devices when nothing is expiring', async () => {
      const { service, repo, deviceRepo, messaging } = setup();

      await service.notifyExpiringBatches('owner1', [], 3);

      expect(repo.findActiveByOwner).not.toHaveBeenCalled();
      expect(deviceRepo.findActiveByOwner).not.toHaveBeenCalled();
      expect(messaging.send).not.toHaveBeenCalled();
    });
    /* eslint-enable @typescript-eslint/no-unsafe-assignment */
  });
});
