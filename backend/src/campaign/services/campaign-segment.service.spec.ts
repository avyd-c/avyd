import { CampaignSegmentService } from './campaign-segment.service';

const OWNER = '11111111-1111-4111-8111-111111111111';

/** Typed matcher helper: `expect.objectContaining` is typed `any`. */
const objectContaining = (expected: object): unknown =>
  expect.objectContaining(expected);

function customer(overrides: Record<string, unknown> = {}) {
  return {
    id: '22222222-2222-4222-8222-222222222222',
    name: 'سارا',
    phone: '09121234567',
    email: null,
    ...overrides,
  };
}

function setup() {
  const prisma = {
    customer: { count: jest.fn(), findMany: jest.fn() },
    order: { groupBy: jest.fn() },
    customerDebt: { groupBy: jest.fn() },
    pushSubscription: { findMany: jest.fn() },
  };
  const service = new CampaignSegmentService(
    prisma as never,
    {
      t: (key: string) => key,
    } as never,
  );
  return { service, prisma };
}

describe('CampaignSegmentService', () => {
  describe('segmentWhere', () => {
    it('scopes every segment to the tenant and hides soft-deleted customers', async () => {
      const { service } = setup();
      await expect(service.segmentWhere(OWNER, 'all', 30)).resolves.toEqual({
        userId: OWNER,
        deletedAt: null,
      });
    });

    it('reads "inactive" as no order since the cutoff (creation counts as last activity)', async () => {
      const { service } = setup();
      const now = new Date('2026-12-17T00:00:00.000Z');
      const cutoff = new Date('2026-11-17T00:00:00.000Z'); // 30 days

      const where = await service.segmentWhere(OWNER, 'inactive', 30, now);

      expect(where).toEqual({
        userId: OWNER,
        deletedAt: null,
        // A customer created after the cutoff is new, not inactive.
        createdAt: { lt: cutoff },
        // Any order inside the window means recent activity.
        orders: { none: { createdAt: { gte: cutoff } } },
      });
    });

    it('takes "loyal" from real order counts, ignoring cancelled ones', async () => {
      const { service, prisma } = setup();
      prisma.order.groupBy.mockResolvedValue([
        { customerId: 'a', _count: { _all: 3 } },
        { customerId: 'b', _count: { _all: 2 } },
        { customerId: null, _count: { _all: 99 } },
      ]);

      const where = await service.segmentWhere(OWNER, 'loyal', 30);

      expect(prisma.order.groupBy).toHaveBeenCalledWith(
        objectContaining({
          where: objectContaining({
            userId: OWNER,
            customerId: { not: null },
            status: { not: 'cancelled' },
          }),
        }),
      );
      // Exactly the id at the threshold; the 2-order one is not loyal.
      expect(where.id).toEqual({ in: ['a'] });
    });

    it('takes "debtors" from the ledger only when the outstanding sum is positive', async () => {
      const { service, prisma } = setup();
      prisma.customerDebt.groupBy.mockResolvedValue([
        { customerId: 'owed', _sum: { total: 500, paid: 100 } },
        { customerId: 'settled', _sum: { total: 500, paid: 500 } },
        { customerId: 'half-paid', _sum: { total: 500, paid: 600 } },
      ]);

      const where = await service.segmentWhere(OWNER, 'debtors', 30);

      expect(prisma.customerDebt.groupBy).toHaveBeenCalledWith(
        objectContaining({
          where: objectContaining({ userId: OWNER }),
          _sum: { total: true, paid: true },
        }),
      );
      expect(where.id).toEqual({ in: ['owed'] });
    });
  });

  describe('preview', () => {
    it('splits the segment into eligible and opted-out and samples only eligible customers', async () => {
      const { service, prisma } = setup();
      prisma.customer.count
        .mockResolvedValueOnce(50) // eligible
        .mockResolvedValueOnce(1); // opted out
      prisma.customer.findMany.mockResolvedValue([
        customer({ id: 'c1', name: 'علی' }),
      ]);

      const preview = await service.preview(OWNER, 'all', 'sms', 30);

      expect(preview).toEqual({
        segment: 'all',
        channel: 'sms',
        eligible: 50,
        optedOut: 1,
        sample: [{ customerId: 'c1', name: 'علی', address: '09121234567' }],
      });
      // Consent is part of the query, never a second pass.
      expect(prisma.customer.count).toHaveBeenNthCalledWith(
        1,
        objectContaining({
          where: objectContaining({ marketingOptOut: false }),
        }),
      );
      expect(prisma.customer.count).toHaveBeenNthCalledWith(
        2,
        objectContaining({
          where: objectContaining({ marketingOptOut: true }),
        }),
      );
    });

    it('only counts email-addressable customers for the email channel', async () => {
      const { service, prisma } = setup();
      prisma.customer.count.mockResolvedValue(0);
      prisma.customer.findMany.mockResolvedValue([
        customer({ id: 'with-email', email: 'a@b.co' }),
        customer({ id: 'without-email', email: null }),
      ]);

      await service.preview(OWNER, 'all', 'email', 30);

      expect(prisma.customer.findMany).toHaveBeenCalledWith(
        objectContaining({
          where: objectContaining({ email: { not: null } }),
        }),
      );
    });

    it('previews push devices without ever echoing an endpoint', async () => {
      const { service, prisma } = setup();
      prisma.pushSubscription.findMany.mockResolvedValue([
        {
          endpoint: 'https://push.example/abc-SECRET-endpoint-1234',
          p256dh: 'p',
          auth: 'a',
        },
      ]);

      const preview = await service.preview(OWNER, 'all', 'push', 30);

      expect(preview.eligible).toBe(1);
      expect(preview.sample[0].address).toBe('…1234');
      expect(JSON.stringify(preview)).not.toContain('SECRET');
    });
  });

  describe('resolveRecipients', () => {
    it('never returns an opted-out customer (the filter is in the query)', async () => {
      const { service, prisma } = setup();
      prisma.customer.findMany.mockResolvedValue([customer()]);

      const recipients = await service.resolveRecipients(
        OWNER,
        'inactive',
        'sms',
        30,
      );

      expect(prisma.customer.findMany).toHaveBeenCalledWith(
        objectContaining({
          where: objectContaining({
            marketingOptOut: false,
            orders: { none: objectContaining({}) },
          }),
        }),
      );
      expect(recipients).toEqual([
        {
          customerId: '22222222-2222-4222-8222-222222222222',
          address: '09121234567',
          name: 'سارا',
        },
      ]);
    });

    it('skips a customer whose address is blank instead of sending to it', async () => {
      const { service, prisma } = setup();
      prisma.customer.findMany.mockResolvedValue([
        customer({ id: 'blank', phone: '   ' }),
      ]);

      await expect(
        service.resolveRecipients(OWNER, 'all', 'sms', 30),
      ).resolves.toEqual([]);
    });

    it('carries the push subscription keys next to each device endpoint', async () => {
      const { service, prisma } = setup();
      prisma.pushSubscription.findMany.mockResolvedValue([
        { endpoint: 'https://push.example/x', p256dh: 'p', auth: 'a' },
      ]);

      await expect(
        service.resolveRecipients(OWNER, 'all', 'push', 30),
      ).resolves.toEqual([
        {
          customerId: null,
          address: 'https://push.example/x',
          name: 'campaign.push_device',
          subscription: {
            endpoint: 'https://push.example/x',
            p256dh: 'p',
            auth: 'a',
          },
        },
      ]);
    });
  });
});
