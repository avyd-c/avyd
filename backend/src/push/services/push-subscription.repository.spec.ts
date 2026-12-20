import { randomUUID } from 'crypto';
import { PushSubscriptionRepository } from './push-subscription.repository';

const userId = randomUUID();

function setup() {
  const pushSubscription = {
    upsert: jest.fn(),
    findMany: jest.fn(),
    findFirst: jest.fn(),
    updateMany: jest.fn(),
  };
  pushSubscription.findMany.mockResolvedValue([]);
  pushSubscription.findFirst.mockResolvedValue(null);
  pushSubscription.updateMany.mockResolvedValue({ count: 1 });

  const prisma = { pushSubscription };
  const repository = new PushSubscriptionRepository(prisma as never);
  return { repository, prisma, pushSubscription };
}

describe('PushSubscriptionRepository', () => {
  describe('upsert', () => {
    it('keys the upsert on the endpoint alone: one browser is one row', async () => {
      const ctx = setup();
      const created = { id: randomUUID(), endpoint: 'https://fcm.example/1' };
      ctx.pushSubscription.upsert.mockResolvedValue(created);

      const result = await ctx.repository.upsert(
        userId,
        'https://fcm.example/1',
        'p256dh',
        'auth',
      );

      expect(ctx.pushSubscription.upsert).toHaveBeenCalledTimes(1);
      const call = (
        ctx.pushSubscription.upsert.mock.calls[0] as unknown as unknown[]
      )[0] as {
        where: unknown;
        create: Record<string, unknown>;
        update: Record<string, unknown>;
      };
      // The endpoint identifies the browser subscription, not the account:
      // a re-subscribe updates that one row instead of duplicating per owner.
      expect(call.where).toEqual({ endpoint: 'https://fcm.example/1' });
      expect(call.create).toMatchObject({
        userId,
        endpoint: 'https://fcm.example/1',
        p256dh: 'p256dh',
        auth: 'auth',
        active: true,
      });
      expect(result).toBe(created);
    });

    it('reactivates an existing endpoint, takes ownership and clears the last error', async () => {
      const ctx = setup();
      ctx.pushSubscription.upsert.mockResolvedValue({ id: randomUUID() });

      await ctx.repository.upsert(
        userId,
        'https://fcm.example/1',
        'new-p256dh',
        'new-auth',
      );

      const call = (
        ctx.pushSubscription.upsert.mock.calls[0] as unknown as unknown[]
      )[0] as {
        update: Record<string, unknown>;
      };
      expect(call.update).toEqual({
        userId,
        p256dh: 'new-p256dh',
        auth: 'new-auth',
        active: true,
        lastErrorAt: null,
      });
      // The update never touches createdAt: the upsert keeps the original row.
      expect(call.update).not.toHaveProperty('createdAt');
    });

    it('moves the row to the caller when another account already subscribed on that browser', async () => {
      const ctx = setup();
      ctx.pushSubscription.upsert.mockResolvedValue({ id: randomUUID() });

      await ctx.repository.upsert(
        userId,
        'https://fcm.example/1',
        'p256dh',
        'auth',
      );

      const call = (
        ctx.pushSubscription.upsert.mock.calls[0] as unknown as unknown[]
      )[0] as {
        where: Record<string, unknown>;
        update: Record<string, unknown>;
      };
      // The previous owner's row is reused, so its userId must be overwritten:
      // otherwise that account's notifications keep reaching this browser.
      expect(call.where).toEqual({ endpoint: 'https://fcm.example/1' });
      expect(call.update.userId).toBe(userId);
    });

    it('updates the user agent only when one is supplied', async () => {
      const ctx = setup();
      ctx.pushSubscription.upsert.mockResolvedValue({ id: randomUUID() });

      await ctx.repository.upsert(
        userId,
        'https://fcm.example/1',
        'p256dh',
        'auth',
        'Mozilla/5.0',
      );

      const call = (
        ctx.pushSubscription.upsert.mock.calls[0] as unknown as unknown[]
      )[0] as {
        create: Record<string, unknown>;
        update: Record<string, unknown>;
      };
      expect(call.create.userAgent).toBe('Mozilla/5.0');
      expect(call.update.userAgent).toBe('Mozilla/5.0');
    });
  });

  describe('findActiveByOwner', () => {
    it('reads only the active subscriptions of that owner, with the fields the payload needs', async () => {
      const ctx = setup();
      const rows = [
        {
          id: randomUUID(),
          endpoint: 'https://fcm.example/1',
          p256dh: 'p',
          auth: 'a',
        },
      ];
      ctx.pushSubscription.findMany.mockResolvedValue(rows);

      const result = await ctx.repository.findActiveByOwner(userId);

      expect(ctx.pushSubscription.findMany).toHaveBeenCalledWith({
        where: { userId, active: true },
        select: { id: true, endpoint: true, p256dh: true, auth: true },
      });
      expect(result).toBe(rows);
    });

    it('returns an empty list for a malformed owner without querying', async () => {
      const ctx = setup();

      const result = await ctx.repository.findActiveByOwner('not-a-uuid');

      expect(result).toEqual([]);
      expect(ctx.pushSubscription.findMany).not.toHaveBeenCalled();
    });
  });

  describe('findByIdAndOwner', () => {
    it('scopes the read by owner, so a foreign id reads as absent', async () => {
      const ctx = setup();
      const id = randomUUID();
      const row = { id, endpoint: 'https://fcm.example/1' };
      ctx.pushSubscription.findFirst.mockResolvedValue(row);

      const result = await ctx.repository.findByIdAndOwner(id, userId);

      expect(ctx.pushSubscription.findFirst).toHaveBeenCalledWith({
        where: { id, userId },
      });
      expect(result).toBe(row);
    });

    it('returns null for a malformed id without querying', async () => {
      const ctx = setup();

      const result = await ctx.repository.findByIdAndOwner(
        'not-a-uuid',
        userId,
      );

      expect(result).toBeNull();
      expect(ctx.pushSubscription.findFirst).not.toHaveBeenCalled();
    });

    it('returns null for a malformed owner without querying', async () => {
      const ctx = setup();

      const result = await ctx.repository.findByIdAndOwner(
        randomUUID(),
        'not-a-uuid',
      );

      expect(result).toBeNull();
      expect(ctx.pushSubscription.findFirst).not.toHaveBeenCalled();
    });
  });

  describe('deactivate', () => {
    it('flips the active flag without deleting the row', async () => {
      const ctx = setup();
      const id = randomUUID();

      await ctx.repository.deactivate(id);

      expect(ctx.pushSubscription.updateMany).toHaveBeenCalledWith({
        where: { id },
        data: { active: false },
      });
    });

    it('is a silent no-op for a malformed id', async () => {
      const ctx = setup();

      await ctx.repository.deactivate('not-a-uuid');

      expect(ctx.pushSubscription.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('toResponse', () => {
    it('maps the row to the wire shape with an ISO createdAt', () => {
      const ctx = setup();
      const id = randomUUID();

      const response = ctx.repository.toResponse({
        id,
        endpoint: 'https://fcm.example/1',
        createdAt: new Date('2026-10-15T08:12:44.301Z'),
      } as never);

      expect(response).toEqual({
        id,
        endpoint: 'https://fcm.example/1',
        createdAt: '2026-10-15T08:12:44.301Z',
      });
    });
  });
});
