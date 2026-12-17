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
    customer: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      updateMany: jest.fn(),
    },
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

  describe('lifecycle', () => {
    it('finishes only a claimed send and stamps sentAt only on success', async () => {
      const { repo, prisma } = setup();
      prisma.campaign.updateMany.mockResolvedValue({ count: 1 });

      await repo.finishSending(CAMPAIGN, 'failed', 'campaign.send_failed');
      expect(prisma.campaign.updateMany).toHaveBeenLastCalledWith({
        where: { id: CAMPAIGN, status: 'sending' },
        // A failed run is not a delivery: no sentAt.
        data: { status: 'failed', failedReason: 'campaign.send_failed' },
      });

      await repo.finishSending(CAMPAIGN, 'sent');
      expect(prisma.campaign.updateMany).toHaveBeenLastCalledWith({
        where: { id: CAMPAIGN, status: 'sending' },
        data: {
          status: 'sent',
          failedReason: '',
          sentAt: expect.any(Date) as Date,
        },
      });
    });

    it('schedules a not-yet-sent campaign and returns it', async () => {
      const { repo, prisma } = setup();
      const when = new Date('2026-12-20T00:00:00.000Z');
      prisma.campaign.updateMany.mockResolvedValue({ count: 1 });
      prisma.campaign.findUnique.mockResolvedValue({ id: CAMPAIGN });

      await expect(repo.setSchedule(OWNER, CAMPAIGN, when)).resolves.toEqual({
        id: CAMPAIGN,
      });

      expect(prisma.campaign.updateMany).toHaveBeenCalledWith({
        where: {
          id: CAMPAIGN,
          userId: OWNER,
          status: { in: ['draft', 'scheduled', 'failed'] },
        },
        data: { scheduledAt: when, status: 'scheduled', failedReason: '' },
      });
    });

    it('cancels a schedule back to draft', async () => {
      const { repo, prisma } = setup();
      prisma.campaign.updateMany.mockResolvedValue({ count: 1 });
      prisma.campaign.findUnique.mockResolvedValue({ id: CAMPAIGN });

      await repo.setSchedule(OWNER, CAMPAIGN, null);

      expect(prisma.campaign.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { scheduledAt: null, status: 'draft', failedReason: '' },
        }),
      );
    });

    it('deletes only a disposable campaign of the tenant', async () => {
      const { repo, prisma } = setup();
      prisma.campaign.deleteMany.mockResolvedValue({ count: 1 });

      await expect(repo.deleteOwned(OWNER, CAMPAIGN)).resolves.toBe(true);

      expect(prisma.campaign.deleteMany).toHaveBeenCalledWith({
        where: {
          id: CAMPAIGN,
          userId: OWNER,
          status: { in: ['draft', 'scheduled', 'failed'] },
        },
      });
    });
  });

  describe('reads', () => {
    it('pages the tenant campaigns newest first', async () => {
      const { repo, prisma } = setup();
      prisma.campaign.findMany.mockResolvedValue([]);
      prisma.campaign.count.mockResolvedValue(0);

      await repo.list(OWNER, { status: 'draft' }, 20, 10);

      expect(prisma.campaign.findMany).toHaveBeenCalledWith({
        where: { userId: OWNER, status: 'draft' },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: 20,
        take: 10,
      });
      expect(prisma.campaign.count).toHaveBeenCalledWith({
        where: { userId: OWNER, status: 'draft' },
      });
    });

    it('reads only due scheduled campaigns, oldest first', async () => {
      const { repo, prisma } = setup();
      const now = new Date('2026-12-17T10:00:00.000Z');
      prisma.campaign.findMany.mockResolvedValue([]);

      await repo.findDueScheduled(now, 50);

      expect(prisma.campaign.findMany).toHaveBeenCalledWith({
        where: { status: 'scheduled', scheduledAt: { lte: now } },
        select: { id: true, userId: true },
        orderBy: [{ scheduledAt: 'asc' }, { id: 'asc' }],
        take: 50,
      });
    });

    it('summarises the dispatch states of one campaign', async () => {
      const { repo, prisma } = setup();
      prisma.campaignDispatch.groupBy.mockResolvedValue([
        { status: 'pending', _count: { _all: 1 } },
        { status: 'sent', _count: { _all: 2 } },
      ]);

      await expect(repo.dispatchCounts(CAMPAIGN)).resolves.toEqual({
        pending: 1,
        sent: 2,
        failed: 0,
      });
    });

    it('pages one campaign dispatch log', async () => {
      const { repo, prisma } = setup();
      prisma.campaignDispatch.findMany.mockResolvedValue([]);
      prisma.campaignDispatch.count.mockResolvedValue(0);

      await repo.listDispatches(CAMPAIGN, 0, 20);

      expect(prisma.campaignDispatch.findMany).toHaveBeenCalledWith({
        where: { campaignId: CAMPAIGN },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: 0,
        take: 20,
      });
    });

    it('reads a consent target only when the customer is live', async () => {
      const { repo, prisma } = setup();
      prisma.customer.findFirst.mockResolvedValue(null);

      await expect(
        repo.findCustomerByPhone(OWNER, '09121234567'),
      ).resolves.toBeNull();

      expect(prisma.customer.findFirst).toHaveBeenCalledWith({
        where: { userId: OWNER, phone: '09121234567', deletedAt: null },
      });
    });
  });
});
