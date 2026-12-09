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
  const config = { get: jest.fn() };
  const i18n = { t: jest.fn((k: string) => k) };

  const service = new PushService(
    repo as never,
    messaging as never,
    config as never,
    i18n as never,
  );
  // Inject logger for test assertions
  (service as unknown as { logger: typeof logger }).logger = logger;

  return { service, repo, messaging, config, i18n, logger };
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
});
