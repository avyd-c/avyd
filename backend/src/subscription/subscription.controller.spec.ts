/*
 * Route handlers are read as values here so their decorator metadata can be
 * inspected; the two that are invoked are called directly.
 */
/* eslint-disable @typescript-eslint/unbound-method */
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { ThrottlerGuard } from '@nestjs/throttler';
import { randomUUID } from 'crypto';
import { JwtAuthGuard } from 'src/auth/guards/jwt-auth.guard';
import { ResponseFactory } from 'src/common/response/response.factory';
import { MessageResult } from 'src/common/response/result';
import { SubscriptionController } from './subscription.controller';

const ownerId = randomUUID();
const planId = randomUUID();

function planView(overrides: Record<string, unknown> = {}) {
  return {
    id: planId,
    key: 'plus',
    name: 'پلاس',
    description: 'سفارش‌دهی، انبار و رسپی، هوش مصنوعی',
    price: 129000,
    sortOrder: 2,
    isActive: true,
    limits: {
      menus: null,
      categories: null,
      items: null,
      orders: true,
      inventory: true,
      receipts: true,
      ai: true,
      aiRequestsPerMonth: 100,
      employees: 2,
      cashRegisters: 2,
    },
    ...overrides,
  };
}

function setup() {
  const subscriptionService = {
    listActivePlans: jest.fn(),
    getSnapshot: jest.fn(),
    history: jest.fn(),
    cancel: jest.fn(),
    renew: jest.fn(),
  };
  const results = new ResponseFactory();
  const controller = new SubscriptionController(
    subscriptionService as never,
    results,
  );
  return { controller, subscriptionService };
}

/** `THROTTLER_LIMIT + name` in @nestjs/throttler v6. */
const LIMIT_METADATA = 'THROTTLER:LIMITdefault';
const TTL_METADATA = 'THROTTLER:TTLdefault';

describe('SubscriptionController', () => {
  describe('listPlans', () => {
    it('serves the catalogue to a signed-out visitor, throttled 60/min', () => {
      const handler = SubscriptionController.prototype.listPlans;

      // Public by design: the pricing page is rendered before an account
      // exists. Throttling needs BOTH halves — `@Throttle` metadata alone is
      // read by the global skip guard, which never sees it.
      const guards = Reflect.getMetadata(GUARDS_METADATA, handler) as
        | unknown[]
        | undefined;
      expect(guards).toEqual(expect.arrayContaining([ThrottlerGuard]));
      expect(guards).not.toEqual(expect.arrayContaining([JwtAuthGuard]));
      expect(Reflect.getMetadata(LIMIT_METADATA, handler) as unknown).toBe(60);
      expect(Reflect.getMetadata(TTL_METADATA, handler) as unknown).toBe(60000);
    });

    it('returns the active plans with the plans_fetched key', async () => {
      const { controller, subscriptionService } = setup();
      const plans = [planView()];
      subscriptionService.listActivePlans.mockResolvedValue(plans);

      const result = await controller.listPlans();

      expect(subscriptionService.listActivePlans).toHaveBeenCalledWith();
      expect(result).toBeInstanceOf(MessageResult);
      expect(result.messageKey).toBe('subscription.plans_fetched');
      expect(result.data).toEqual(plans);
    });
  });

  describe('getMyPlan', () => {
    it('requires a signed-in owner and forwards the token identity', () => {
      const handler = SubscriptionController.prototype.getMyPlan;

      const guards = Reflect.getMetadata(GUARDS_METADATA, handler) as
        | unknown[]
        | undefined;
      expect(guards).toEqual(expect.arrayContaining([JwtAuthGuard]));
    });

    it('takes the identity from the token payload, never from the request body', async () => {
      const { controller, subscriptionService } = setup();
      subscriptionService.getSnapshot.mockResolvedValue({
        plan: planView(),
        usage: {
          menus: 1,
          categories: 4,
          items: 30,
          aiRequestsThisMonth: 2,
        },
      });

      const result = await controller.getMyPlan({ userId: ownerId } as never);

      // Identity comes from `@User()` alone: a body-supplied userId would let a
      // caller read another tenant's plan.
      expect(subscriptionService.getSnapshot).toHaveBeenCalledWith(ownerId);
      expect(result).toBeInstanceOf(MessageResult);
      expect(result.messageKey).toBe('subscription.current_plan_fetched');
      expect(result.data).toEqual({
        plan: planView(),
        usage: {
          menus: 1,
          categories: 4,
          items: 30,
          aiRequestsThisMonth: 2,
        },
      });
    });
  });

  describe('history', () => {
    it('is owner-scoped and throttled, with both throttle halves', () => {
      const handler = SubscriptionController.prototype.history;

      // Throttling needs BOTH halves — `@Throttle` metadata alone is read by
      // the global skip guard, which never sees it.
      const guards = Reflect.getMetadata(GUARDS_METADATA, handler) as
        | unknown[]
        | undefined;
      expect(guards).toEqual(expect.arrayContaining([JwtAuthGuard]));
      expect(guards).toEqual(expect.arrayContaining([ThrottlerGuard]));
      expect(Reflect.getMetadata(LIMIT_METADATA, handler) as unknown).toBe(60);
      expect(Reflect.getMetadata(TTL_METADATA, handler) as unknown).toBe(60000);
    });

    it('returns the owner ledger with the history_fetched key', async () => {
      const { controller, subscriptionService } = setup();
      const query = { pageNumber: 1, pageSize: 20 };
      const page = { items: [], total: 0, page: 1, limit: 20 };
      subscriptionService.history.mockResolvedValue(page);

      const result = await controller.history(
        { userId: ownerId } as never,
        query as never,
      );

      // Paging travels untouched: bounds live in the DTO, never here.
      expect(subscriptionService.history).toHaveBeenCalledWith(ownerId, query);
      expect(result).toBeInstanceOf(MessageResult);
      expect(result.messageKey).toBe('subscription.history_fetched');
      expect(result.data).toEqual(page);
    });
  });

  describe('cancel', () => {
    it('is owner-scoped and throttled, with both throttle halves', () => {
      const handler = SubscriptionController.prototype.cancel;

      const guards = Reflect.getMetadata(GUARDS_METADATA, handler) as
        | unknown[]
        | undefined;
      expect(guards).toEqual(expect.arrayContaining([JwtAuthGuard]));
      expect(guards).toEqual(expect.arrayContaining([ThrottlerGuard]));
      expect(Reflect.getMetadata(LIMIT_METADATA, handler) as unknown).toBe(20);
      expect(Reflect.getMetadata(TTL_METADATA, handler) as unknown).toBe(60000);
    });

    it('cancels from the token identity with the subscription_cancelled key', async () => {
      const { controller, subscriptionService } = setup();
      const cancelled = { id: randomUUID(), status: 'cancelled' };
      subscriptionService.cancel.mockResolvedValue(cancelled);

      const result = await controller.cancel({ userId: ownerId } as never);

      // Identity comes from `@User()` alone: a body-supplied userId would let
      // a caller cancel another tenant's subscription.
      expect(subscriptionService.cancel).toHaveBeenCalledWith(ownerId);
      expect(result).toBeInstanceOf(MessageResult);
      expect(result.messageKey).toBe('subscription.subscription_cancelled');
      expect(result.data).toEqual(cancelled);
    });
  });

  describe('renew', () => {
    it('is owner-scoped and throttled, with both throttle halves', () => {
      const handler = SubscriptionController.prototype.renew;

      const guards = Reflect.getMetadata(GUARDS_METADATA, handler) as
        | unknown[]
        | undefined;
      expect(guards).toEqual(expect.arrayContaining([JwtAuthGuard]));
      expect(guards).toEqual(expect.arrayContaining([ThrottlerGuard]));
      expect(Reflect.getMetadata(LIMIT_METADATA, handler) as unknown).toBe(20);
      expect(Reflect.getMetadata(TTL_METADATA, handler) as unknown).toBe(60000);
    });

    it('renews from the token identity with the subscription_renewed key', async () => {
      const { controller, subscriptionService } = setup();
      const pending = { id: randomUUID(), status: 'pending' };
      subscriptionService.renew.mockResolvedValue(pending);

      const result = await controller.renew({ userId: ownerId } as never);

      expect(subscriptionService.renew).toHaveBeenCalledWith(ownerId);
      expect(result).toBeInstanceOf(MessageResult);
      expect(result.messageKey).toBe('subscription.subscription_renewed');
      expect(result.data).toEqual(pending);
    });
  });
});
