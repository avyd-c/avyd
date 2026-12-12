import { randomUUID } from 'crypto';
import {
  REMINDER_INTERVAL_MS,
  REMINDER_TTL_MS,
  SubscriptionReminderService,
} from './subscription-reminder.service';

const ownerId = randomUUID();
const otherOwnerId = randomUUID();
const phone = '09121234567';

/** Typed matcher helper: `expect.objectContaining` is typed `any`. */
const objectContaining = (expected: object): unknown =>
  expect.objectContaining(expected);

function ownerRow(overrides: Record<string, unknown> = {}) {
  return { id: ownerId, phonenumber: phone, ...overrides };
}

/** A fixed instant: the day the term ends is what the run selects on. */
const NOW = new Date('2026-12-12T15:00:00.000Z');
const DATE_KEY = '2026-12-12';
const CACHE_KEY = `subscription-reminder:${ownerId}:${DATE_KEY}`;

function setup() {
  const prisma = {
    user: { findMany: jest.fn().mockResolvedValue([]) },
  };
  const messaging = { send: jest.fn().mockResolvedValue({ success: true }) };
  const messages = {
    createMessage: jest.fn().mockResolvedValue({ id: randomUUID() }),
  };
  const i18n = { t: jest.fn((key: string) => key) };
  const cache = {
    get: jest.fn().mockResolvedValue(undefined),
    set: jest.fn().mockResolvedValue(undefined),
    // What a Keyv/Redis store exposes; empty for the in-memory default.
    stores: [] as Array<{ opts?: { store?: { client?: { set: jest.Mock } } } }>,
  };
  const service = new SubscriptionReminderService(
    prisma as never,
    messaging as never,
    messages as never,
    i18n as never,
    cache as never,
  );
  return { service, prisma, messaging, messages, i18n, cache };
}

type Ctx = ReturnType<typeof setup>;

function onEndingToday(ctx: Ctx, rows: Array<Record<string, unknown>> = []) {
  ctx.prisma.user.findMany.mockResolvedValue(rows.length ? rows : [ownerRow()]);
}

describe('SubscriptionReminderService', () => {
  describe('runRenewalReminders', () => {
    it('selects only the owners whose term ends inside the current UTC day', async () => {
      const ctx = setup();

      await ctx.service.runRenewalReminders(NOW);

      expect(ctx.prisma.user.findMany).toHaveBeenCalledWith({
        where: {
          subscriptionEndDate: {
            gte: new Date('2026-12-12T00:00:00.000Z'),
            lt: new Date('2026-12-13T00:00:00.000Z'),
          },
        },
        select: { id: true, phonenumber: true },
      });
    });

    it('texts one SMS and writes one in-app message to an owner ending today', async () => {
      const ctx = setup();
      onEndingToday(ctx);

      const result = await ctx.service.runRenewalReminders(NOW);

      expect(ctx.messaging.send).toHaveBeenCalledTimes(1);
      expect(ctx.messaging.send).toHaveBeenCalledWith(
        objectContaining({
          kind: 'promotion',
          channel: 'sms',
          address: { to: phone },
          payload: objectContaining({
            title: 'subscription.reminder_title',
            body: 'subscription.reminder_body',
          }),
        }),
      );
      expect(ctx.i18n.t).toHaveBeenCalledWith('subscription.reminder_title');
      expect(ctx.i18n.t).toHaveBeenCalledWith('subscription.reminder_body');
      expect(ctx.messages.createMessage).toHaveBeenCalledTimes(1);
      expect(ctx.messages.createMessage).toHaveBeenCalledWith(
        ownerId,
        objectContaining({
          title: 'subscription.reminder_title',
          body: 'subscription.reminder_body',
          kind: 'info',
        }),
      );
      expect(result).toEqual({ sent: 1, skipped: 0 });
    });

    it('claims the day before sending, with a two-day TTL', async () => {
      const ctx = setup();
      onEndingToday(ctx);

      await ctx.service.runRenewalReminders(NOW);

      expect(ctx.cache.set).toHaveBeenCalledWith(
        CACHE_KEY,
        '1',
        REMINDER_TTL_MS,
      );
      const setOrder = ctx.cache.set.mock.invocationCallOrder[0];
      const sendOrder = ctx.messaging.send.mock.invocationCallOrder[0];
      expect(setOrder).toBeLessThan(sendOrder);
    });

    it('uses SET NX on the Redis client when the store exposes one', async () => {
      const ctx = setup();
      onEndingToday(ctx);
      const client = { set: jest.fn().mockResolvedValue('OK') };
      ctx.cache.stores = [{ opts: { store: { client } } }];

      const result = await ctx.service.runRenewalReminders(NOW);

      // The atomic claim is the write: one round trip, the TTL on the key.
      expect(client.set).toHaveBeenCalledWith(
        CACHE_KEY,
        '1',
        'PX',
        String(REMINDER_TTL_MS),
        'NX',
      );
      expect(ctx.cache.set).not.toHaveBeenCalled();
      expect(result).toEqual({ sent: 1, skipped: 0 });
    });

    it('skips the owner when the atomic claim is already held', async () => {
      const ctx = setup();
      onEndingToday(ctx);
      const client = { set: jest.fn().mockResolvedValue(null) };
      ctx.cache.stores = [{ opts: { store: { client } } }];

      const result = await ctx.service.runRenewalReminders(NOW);

      // Another process won the NX: no second SMS, no second message.
      expect(result).toEqual({ sent: 0, skipped: 1 });
      expect(ctx.messaging.send).not.toHaveBeenCalled();
      expect(ctx.messages.createMessage).not.toHaveBeenCalled();
    });

    it('sends nothing on a repeated run the same day', async () => {
      const ctx = setup();
      onEndingToday(ctx);
      ctx.cache.get.mockResolvedValueOnce(undefined).mockResolvedValueOnce('1');

      const first = await ctx.service.runRenewalReminders(NOW);
      const second = await ctx.service.runRenewalReminders(NOW);

      expect(first).toEqual({ sent: 1, skipped: 0 });
      // The hourly timer runs this method again and again: the day's claim is
      // what keeps one SMS per owner per day.
      expect(second).toEqual({ sent: 0, skipped: 1 });
      expect(ctx.messaging.send).toHaveBeenCalledTimes(1);
      expect(ctx.messages.createMessage).toHaveBeenCalledTimes(1);
      expect(ctx.cache.set).toHaveBeenCalledTimes(1);
    });

    it('reminds each owner independently: a claimed day is skipped, the other is sent', async () => {
      const ctx = setup();
      onEndingToday(ctx, [
        ownerRow(),
        ownerRow({ id: otherOwnerId, phonenumber: '09351112233' }),
      ]);
      // The first owner was already reminded today. The claim is keyed per
      // owner, so answering by key is what proves the second one is not
      // suppressed by the first one's claim (and vice versa).
      const claimed = new Set([`subscription-reminder:${ownerId}:${DATE_KEY}`]);
      ctx.cache.get.mockImplementation((key: string) =>
        Promise.resolve(claimed.has(key) ? '1' : undefined),
      );

      const result = await ctx.service.runRenewalReminders(NOW);

      // One owner already claimed their day; the other still gets theirs.
      expect(result).toEqual({ sent: 1, skipped: 1 });
      expect(ctx.messaging.send).toHaveBeenCalledTimes(1);
      expect(ctx.messaging.send).toHaveBeenCalledWith(
        objectContaining({ address: { to: '09351112233' } }),
      );
      // The claim is only written for the owner who was actually sent to.
      expect(ctx.cache.set).toHaveBeenCalledTimes(1);
      expect(ctx.cache.set).toHaveBeenCalledWith(
        `subscription-reminder:${otherOwnerId}:${DATE_KEY}`,
        '1',
        REMINDER_TTL_MS,
      );
    });

    it('sends nothing when no term ends today', async () => {
      const ctx = setup();

      const result = await ctx.service.runRenewalReminders(NOW);

      expect(result).toEqual({ sent: 0, skipped: 0 });
      expect(ctx.messaging.send).not.toHaveBeenCalled();
      expect(ctx.messages.createMessage).not.toHaveBeenCalled();
      expect(ctx.cache.set).not.toHaveBeenCalled();
    });
  });

  describe('scheduling', () => {
    function withNodeEnv<T>(value: string | undefined, run: () => T): T {
      const previous = process.env.NODE_ENV;
      if (value === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = value;
      try {
        return run();
      } finally {
        if (previous === undefined) delete process.env.NODE_ENV;
        else process.env.NODE_ENV = previous;
      }
    }

    it('never starts a timer outside production', () => {
      const ctx = setup();
      jest.useFakeTimers();
      try {
        withNodeEnv('test', () => ctx.service.onModuleInit());
        expect(jest.getTimerCount()).toBe(0);
      } finally {
        jest.useRealTimers();
      }
    });

    it('starts one hourly timer in production and clears it on destroy', () => {
      const ctx = setup();
      jest.useFakeTimers();
      try {
        withNodeEnv('production', () => ctx.service.onModuleInit());
        expect(jest.getTimerCount()).toBe(1);
        expect(REMINDER_INTERVAL_MS).toBe(60 * 60 * 1000);

        ctx.service.onModuleDestroy();
        expect(jest.getTimerCount()).toBe(0);

        // Destroy is idempotent: a second call must not throw on a null timer.
        ctx.service.onModuleDestroy();
      } finally {
        jest.useRealTimers();
      }
    });
  });
});
