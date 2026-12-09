import { NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { PushController } from './push.controller';
import { ResponseFactory } from 'src/common/response/response.factory';
import { DataResult, MessageResult } from 'src/common/response/result';
import { SubscribePushDto } from '../dto/subscribe-push.dto';
import { PushSubscriptionIdParamDto } from '../dto/push-subscription-id.param.dto';

const ownerId = randomUUID();
const subscriptionId = randomUUID();

function setup() {
  const push = {
    getVapidPublicKey: jest.fn(),
    subscribe: jest.fn(),
    unsubscribe: jest.fn(),
  };
  const controller = new PushController(push as never, new ResponseFactory());
  return { controller, push };
}

describe('PushController', () => {
  describe('getVapidKey', () => {
    it('returns DataResult with public key from service', () => {
      const { controller, push } = setup();
      push.getVapidPublicKey.mockReturnValue('BNb_...');

      const result = controller.getVapidKey();

      expect(push.getVapidPublicKey).toHaveBeenCalled();
      expect(result).toBeInstanceOf(DataResult);
      expect(result.data).toEqual({ publicKey: 'BNb_...' });
    });

    it('returns DataResult with empty string when push not configured', () => {
      const { controller, push } = setup();
      push.getVapidPublicKey.mockReturnValue('');

      const result = controller.getVapidKey();

      expect(result).toBeInstanceOf(DataResult);
      expect(result.data).toEqual({ publicKey: '' });
    });
  });

  describe('subscribe', () => {
    it('calls service.subscribe and returns MessageResult with subscribed key', async () => {
      const { controller, push } = setup();
      const body: SubscribePushDto = {
        endpoint: 'https://fcm.example.com/abc',
        p256dh: 'p256dh-value',
        auth: 'auth-value',
        userAgent: 'Mozilla/5.0',
      };
      push.subscribe.mockResolvedValue({
        id: subscriptionId,
        endpoint: body.endpoint,
        createdAt: '2026-10-15T08:12:44.301Z',
      });

      const result = await controller.subscribe({ userId: ownerId }, body);

      expect(push.subscribe).toHaveBeenCalledWith(
        ownerId,
        body.endpoint,
        body.p256dh,
        body.auth,
        body.userAgent,
      );
      expect(result).toBeInstanceOf(MessageResult);
      expect(result.messageKey).toBe('push.subscribed');
      expect(result.data).toMatchObject({
        id: subscriptionId,
        endpoint: body.endpoint,
      });
    });
  });

  describe('unsubscribe', () => {
    it('calls service.unsubscribe and returns MessageResult with unsubscribed key', async () => {
      const { controller, push } = setup();
      const param: PushSubscriptionIdParamDto = { id: subscriptionId };
      push.unsubscribe.mockResolvedValue(undefined);

      const result = await controller.unsubscribe({ userId: ownerId }, param);

      expect(push.unsubscribe).toHaveBeenCalledWith(subscriptionId, ownerId);
      expect(result).toBeInstanceOf(MessageResult);
      expect(result.messageKey).toBe('push.unsubscribed');
      expect(result.data).toBeNull();
    });

    it('propagates NotFoundException when service throws', async () => {
      const { controller, push } = setup();
      const param: PushSubscriptionIdParamDto = { id: subscriptionId };
      push.unsubscribe.mockRejectedValue(
        new NotFoundException('push.subscription_not_found'),
      );

      const failure = controller.unsubscribe({ userId: ownerId }, param);

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('push.subscription_not_found');
    });
  });
});
