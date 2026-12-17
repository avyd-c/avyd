import { CampaignSchedulerService } from './campaign-scheduler.service';

const OWNER_A = '11111111-1111-4111-8111-111111111111';
const OWNER_B = '22222222-2222-4222-8222-222222222222';

function setup() {
  const campaignRepo = { findDueScheduled: jest.fn() };
  const campaigns = { send: jest.fn() };
  const cache = {
    stores: [] as unknown[],
    get: jest.fn(),
    set: jest.fn().mockResolvedValue(undefined),
    del: jest.fn().mockResolvedValue(undefined),
  };
  const scheduler = new CampaignSchedulerService(
    campaignRepo as never,
    campaigns as never,
    cache as never,
  );
  return { scheduler, campaignRepo, campaigns, cache };
}

describe('CampaignSchedulerService', () => {
  afterEach(() => {
    jest.useRealTimers();
    process.env.NODE_ENV = 'test';
  });

  it('starts the timer only in production', () => {
    jest.useFakeTimers();
    const { scheduler } = setup();

    scheduler.onModuleInit();
    expect(jest.getTimerCount()).toBe(0);

    process.env.NODE_ENV = 'production';
    scheduler.onModuleInit();
    expect(jest.getTimerCount()).toBe(1);

    scheduler.onModuleDestroy();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('sends every due campaign and keeps going when one fails', async () => {
    const { scheduler, campaignRepo, campaigns, cache } = setup();
    const now = new Date('2026-12-17T10:00:00.000Z');
    campaignRepo.findDueScheduled.mockResolvedValue([
      { id: 'c1', userId: OWNER_A },
      { id: 'c2', userId: OWNER_B },
    ]);
    campaigns.send
      .mockResolvedValueOnce({ campaignId: 'c1', status: 'sent', sent: 1 })
      .mockRejectedValueOnce(new Error('provider down'));

    await expect(scheduler.runDueCampaigns(now)).resolves.toEqual({
      sent: 1,
      skipped: 1,
    });
    expect(campaignRepo.findDueScheduled).toHaveBeenCalledWith(now, 50);
    // The owner is the actor of a scheduled send.
    expect(campaigns.send).toHaveBeenNthCalledWith(1, OWNER_A, 'c1', OWNER_A);
    expect(campaigns.send).toHaveBeenNthCalledWith(2, OWNER_B, 'c2', OWNER_B);
    // A failed send releases its claim so a reschedule can run before the TTL.
    expect(cache.del).toHaveBeenCalledTimes(1);
  });

  it('does not count a failed dispatch as sent and releases its claim', async () => {
    const { scheduler, campaignRepo, campaigns, cache } = setup();
    campaignRepo.findDueScheduled.mockResolvedValue([
      { id: 'c1', userId: OWNER_A },
    ]);
    campaigns.send.mockResolvedValue({
      campaignId: 'c1',
      status: 'failed',
      sent: 0,
      failed: 1,
      skipped: 0,
    });

    await expect(scheduler.runDueCampaigns()).resolves.toEqual({
      sent: 0,
      skipped: 1,
    });
    expect(cache.del).toHaveBeenCalledWith('campaign:send:c1');
  });

  it('skips a campaign another process already claimed', async () => {
    const { scheduler, campaignRepo, campaigns, cache } = setup();
    campaignRepo.findDueScheduled.mockResolvedValue([
      { id: 'c1', userId: OWNER_A },
    ]);
    // A raw Redis client whose SET NX loses returns null.
    cache.stores = [
      {
        opts: { store: { client: { set: jest.fn().mockResolvedValue(null) } } },
      },
    ];

    await expect(scheduler.runDueCampaigns()).resolves.toEqual({
      sent: 0,
      skipped: 1,
    });
    expect(campaigns.send).not.toHaveBeenCalled();
  });
});
