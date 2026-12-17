import { CampaignRepository } from './campaign.repository';

const OWNER = '11111111-1111-4111-8111-111111111111';
const CAMPAIGN = '44444444-4444-4444-8444-444444444444';
const DISPATCH = '55555555-5555-4555-8555-555555555555';

function setup() {
  const prisma = {
    campaign: {
      create: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      updateMany: jest.fn<
        Promise<{ count: number }>,
        [Record<string, unknown>]
      >(),
      findUnique: jest.fn(),
      deleteMany: jest.fn(),
    },
    campaignDispatch: {
      findUnique: jest.fn(),
      create: jest.fn(),
      updateMany: jest.fn<
        Promise<{ count: number }>,
        [Record<string, unknown>]
      >(),
      findMany: jest.fn(),
      count: jest.fn(),
      groupBy: jest.fn(),
    },
    customer: { findUnique: jest.fn(), updateMany: jest.fn() },
  };
  const repo = new CampaignRepository(prisma as never);
  return { repo, prisma };
}

describe('CampaignRepository', () => {
  describe('tenant scoping', () => {
    it('reads a campaign by id AND tenant (a foreign row is absent)', async () => {
      const { repo, prisma } = setup();
      prisma.campaign.findFirst.mockResolvedValue(null);

      await expect(repo.findOwnedById(OWNER, CAMPAIGN)).resolves.toBeNull();

      expect(prisma.campaign.findFirst).toHaveBeenCalledWith({
        where: { id: CAMPAIGN, userId: OWNER },
      });
    });

    it('answers a malformed id as absent without querying PostgreSQL', async () => {
      const { repo, prisma } = setup();

      await expect(repo.findOwnedById(OWNER, 'not-a-uuid')).resolves.toBeNull();

      expect(prisma.campaign.findFirst).not.toHaveBeenCalled();
    });

    it('writes consent only on the [tenant, phone] row', async () => {
      const { repo, prisma } = setup();
      prisma.customer.updateMany.mockResolvedValue({ count: 1 });

      await expect(
        repo.setCustomerConsent(OWNER, '09121234567', true),
      ).resolves.toBe(true);

      expect(prisma.customer.updateMany).toHaveBeenCalledWith({
        where: { userId: OWNER, phone: '09121234567' },
        data: { marketingOptOut: true },
      });
    });
  });

  describe('claimForSending', () => {
    it('claims a sendable campaign with a compare-and-set', async () => {
      const { repo, prisma } = setup();
      prisma.campaign.updateMany.mockResolvedValue({ count: 1 });
      const staleBefore = new Date('2026-12-17T09:50:00.000Z');

      await expect(
        repo.claimForSending(OWNER, CAMPAIGN, staleBefore),
      ).resolves.toBe(true);

      const args = prisma.campaign.updateMany.mock.calls[0][0] as {
        where: Record<string, unknown>;
        data: Record<string, unknown>;
      };
      expect(args.where).toEqual({
        id: CAMPAIGN,
        userId: OWNER,
        OR: [
          { status: { in: ['draft', 'scheduled', 'failed'] } },
          { status: 'sending', updatedAt: { lt: staleBefore } },
        ],
      });
      // The schedule is consumed by the send.
      expect(args.data).toEqual({ status: 'sending', scheduledAt: null });
    });

    it('loses the claim when another run holds it', async () => {
      const { repo, prisma } = setup();
      prisma.campaign.updateMany.mockResolvedValue({ count: 0 });

      await expect(
        repo.claimForSending(OWNER, CAMPAIGN, new Date()),
      ).resolves.toBe(false);
    });
  });

  describe('dispatch claims', () => {
    it('claims one recipient through the composite unique key', async () => {
      const { repo, prisma } = setup();

      await repo.findDispatch(CAMPAIGN, '09121234567');

      expect(prisma.campaignDispatch.findUnique).toHaveBeenCalledWith({
        where: {
          campaignId_recipient: {
            campaignId: CAMPAIGN,
            recipient: '09121234567',
          },
        },
      });
    });

    it('re-claims only a failed (or stale pending) row under the attempt cap', async () => {
      const { repo, prisma } = setup();
      prisma.campaignDispatch.updateMany.mockResolvedValue({ count: 1 });
      const staleBefore = new Date('2026-12-17T09:55:00.000Z');

      await expect(
        repo.claimDispatchAttempt(DISPATCH, staleBefore, 3),
      ).resolves.toBe(true);

      expect(prisma.campaignDispatch.updateMany).toHaveBeenCalledWith({
        where: {
          id: DISPATCH,
          attempts: { lt: 3 },
          OR: [
            { status: 'failed' },
            { status: 'pending', updatedAt: { lt: staleBefore } },
          ],
        },
        data: {
          status: 'pending',
          attempts: { increment: 1 },
          errorCode: null,
        },
      });
    });

    it('settles a sent row once, never overwriting it', async () => {
      const { repo, prisma } = setup();
      prisma.campaignDispatch.updateMany.mockResolvedValue({ count: 1 });

      await repo.markDispatchSent(DISPATCH, 'provider-1');

      const args = prisma.campaignDispatch.updateMany.mock.calls[0][0] as {
        where: Record<string, unknown>;
        data: Record<string, unknown>;
      };
      expect(args.where).toEqual({ id: DISPATCH, status: 'pending' });
      expect(args.data).toEqual({
        status: 'sent',
        sentAt: expect.any(Date) as Date,
        providerMessageId: 'provider-1',
      });
    });

    it('stores only the provider error code on a failure', async () => {
      const { repo, prisma } = setup();
      prisma.campaignDispatch.updateMany.mockResolvedValue({ count: 1 });

      await repo.markDispatchFailed(DISPATCH, 'sms_down');

      expect(prisma.campaignDispatch.updateMany).toHaveBeenCalledWith({
        where: { id: DISPATCH, status: 'pending' },
        data: { status: 'failed', errorCode: 'sms_down' },
      });
    });
  });
});
