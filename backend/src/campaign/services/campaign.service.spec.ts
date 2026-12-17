import { BadRequestException, NotFoundException } from '@nestjs/common';
import { CampaignService } from './campaign.service';

const OWNER = '11111111-1111-4111-8111-111111111111';
const ACTOR = '33333333-3333-4333-8333-333333333333';
const CAMPAIGN = '44444444-4444-4444-8444-444444444444';

function campaignRow(overrides: Record<string, unknown> = {}) {
  return {
    id: CAMPAIGN,
    userId: OWNER,
    name: 'تخفیف میان‌هفته',
    channel: 'sms',
    body: 'امروز ۲۰٪ تخفیف',
    segment: 'inactive',
    inactiveDays: 30,
    status: 'draft',
    scheduledAt: null,
    sentAt: null,
    failedReason: '',
    createdAt: new Date('2026-12-01T00:00:00.000Z'),
    updatedAt: new Date('2026-12-01T00:00:00.000Z'),
    ...overrides,
  };
}

function recipient(address: string) {
  return { customerId: `customer-${address}`, address, name: 'مشتری' };
}

function setup() {
  const campaignRepo = {
    create: jest.fn(),
    findOwnedById: jest.fn(),
    list: jest.fn(),
    update: jest.fn(),
    deleteOwned: jest.fn(),
    claimForSending: jest.fn(),
    finishSending: jest.fn(),
    setSchedule: jest.fn(),
    findDueScheduled: jest.fn(),
    findDispatch: jest.fn(),
    createDispatch: jest.fn(),
    claimDispatchAttempt: jest.fn(),
    markDispatchSent: jest.fn(),
    markDispatchFailed: jest.fn(),
    listDispatches: jest.fn(),
    dispatchCounts: jest
      .fn()
      .mockResolvedValue({ pending: 0, sent: 0, failed: 0 }),
    findCustomerByPhone: jest.fn(),
    setCustomerConsent: jest.fn(),
  };
  const segments = { preview: jest.fn(), resolveRecipients: jest.fn() };
  const messaging = { send: jest.fn() };
  const audit = {
    record: jest.fn<Promise<{ id: string }>, [Record<string, unknown>]>(),
  };
  audit.record.mockResolvedValue({ id: 'audit-1' });
  const service = new CampaignService(
    campaignRepo as never,
    segments as never,
    messaging as never,
    audit as never,
  );
  return { service, campaignRepo, segments, messaging, audit };
}

describe('CampaignService', () => {
  describe('create', () => {
    it('stores the inactive window only for the inactive segment', async () => {
      const { service, campaignRepo } = setup();
      campaignRepo.create.mockResolvedValue(campaignRow());

      await service.create(OWNER, {
        name: ' x ',
        body: 'b',
        segment: 'all',
        inactiveDays: 30,
      } as never);

      expect(campaignRepo.create).toHaveBeenCalledWith(OWNER, {
        name: 'x',
        channel: 'sms',
        body: 'b',
        segment: 'all',
        // A stale window on another segment would silently apply later.
        inactiveDays: null,
      });
    });

    it('rejects the inactive segment without a day window', async () => {
      const { service, campaignRepo } = setup();

      await expect(
        service.create(OWNER, {
          name: 'x',
          body: 'b',
          segment: 'inactive',
        } as never),
      ).rejects.toThrow('campaign.inactive_days_required');
      expect(campaignRepo.create).not.toHaveBeenCalled();
    });
  });

  describe('update', () => {
    it('reports a foreign campaign as absent (404, never 403)', async () => {
      const { service, campaignRepo } = setup();
      campaignRepo.findOwnedById.mockResolvedValue(null);

      const err = await service
        .update(OWNER, { id: CAMPAIGN, name: 'x' } as never)
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(NotFoundException);
      expect((err as Error).message).toBe('campaign.campaign_not_found');
      expect(campaignRepo.update).not.toHaveBeenCalled();
    });

    it('refuses to edit a sent campaign', async () => {
      const { service, campaignRepo } = setup();
      campaignRepo.findOwnedById.mockResolvedValue(
        campaignRow({ status: 'sent' }),
      );

      await expect(
        service.update(OWNER, { id: CAMPAIGN, name: 'x' } as never),
      ).rejects.toThrow('campaign.not_editable');
      expect(campaignRepo.update).not.toHaveBeenCalled();
    });

    it('requires a window when the segment becomes inactive', async () => {
      const { service, campaignRepo } = setup();
      campaignRepo.findOwnedById.mockResolvedValue(
        campaignRow({ segment: 'all', inactiveDays: null }),
      );

      await expect(
        service.update(OWNER, { id: CAMPAIGN, segment: 'inactive' } as never),
      ).rejects.toThrow('campaign.inactive_days_required');
      expect(campaignRepo.update).not.toHaveBeenCalled();
    });
  });

  describe('preview', () => {
    it('resolves a saved campaign with its own segment and channel', async () => {
      const { service, campaignRepo, segments } = setup();
      campaignRepo.findOwnedById.mockResolvedValue(
        campaignRow({ channel: 'email', segment: 'loyal', inactiveDays: null }),
      );
      segments.preview.mockResolvedValue({ eligible: 1 });

      await service.preview(OWNER, { campaignId: CAMPAIGN } as never);

      expect(segments.preview).toHaveBeenCalledWith(
        OWNER,
        'loyal',
        'email',
        30, // the default window when the segment does not use it
      );
    });

    it('rejects an inline preview with no segment', async () => {
      const { service, segments } = setup();

      await expect(service.preview(OWNER, {} as never)).rejects.toThrow(
        'campaign.segment_required',
      );
      expect(segments.preview).not.toHaveBeenCalled();
    });
  });

  describe('list', () => {
    it('pages the tenant campaigns and keeps the wire id', async () => {
      const { service, campaignRepo } = setup();
      campaignRepo.list.mockResolvedValue({
        items: [campaignRow()],
        total: 1,
      });

      const result = await service.list(OWNER, {
        pageNumber: 2,
        pageSize: 10,
      } as never);

      expect(campaignRepo.list).toHaveBeenCalledWith(OWNER, {}, 10, 10);
      expect(result.total).toBe(1);
      expect(result.items[0]).toMatchObject({ id: CAMPAIGN, _id: CAMPAIGN });
      // The tenant key never reaches the wire.
      expect(result.items[0]).not.toHaveProperty('userId');
    });

    it('passes the status and channel filters through', async () => {
      const { service, campaignRepo } = setup();
      campaignRepo.list.mockResolvedValue({ items: [], total: 0 });

      await service.list(OWNER, {
        pageNumber: 1,
        pageSize: 20,
        status: 'scheduled',
        channel: 'email',
      } as never);

      expect(campaignRepo.list).toHaveBeenCalledWith(
        OWNER,
        { status: 'scheduled', channel: 'email' },
        0,
        20,
      );
    });
  });

  describe('getById', () => {
    it('joins the dispatch counts into the detail', async () => {
      const { service, campaignRepo } = setup();
      campaignRepo.findOwnedById.mockResolvedValue(campaignRow());
      campaignRepo.dispatchCounts.mockResolvedValue({
        pending: 1,
        sent: 2,
        failed: 3,
      });

      const detail = await service.getById(OWNER, CAMPAIGN);

      expect(detail).toMatchObject({
        id: CAMPAIGN,
        _id: CAMPAIGN,
        dispatchCounts: { pending: 1, sent: 2, failed: 3 },
      });
    });

    it('reports a foreign campaign as absent without reading its dispatches', async () => {
      const { service, campaignRepo } = setup();
      campaignRepo.findOwnedById.mockResolvedValue(null);

      await expect(service.getById(OWNER, CAMPAIGN)).rejects.toThrow(
        'campaign.campaign_not_found',
      );
      expect(campaignRepo.dispatchCounts).not.toHaveBeenCalled();
    });
  });

  describe('listDispatches', () => {
    function dispatchRow(overrides: Record<string, unknown> = {}) {
      return {
        id: 'd1',
        campaignId: CAMPAIGN,
        userId: OWNER,
        customerId: null,
        recipient: 'https://push.example/secret-endpoint',
        channel: 'push',
        status: 'sent',
        attempts: 1,
        providerMessageId: 'p1',
        errorCode: null,
        sentAt: new Date('2026-12-17T10:00:00.000Z'),
        createdAt: new Date('2026-12-17T09:59:00.000Z'),
        updatedAt: new Date('2026-12-17T10:00:00.000Z'),
        ...overrides,
      };
    }

    it('lists the owned campaign log and masks a push endpoint', async () => {
      const { service, campaignRepo } = setup();
      campaignRepo.findOwnedById.mockResolvedValue(campaignRow());
      campaignRepo.listDispatches.mockResolvedValue({
        items: [dispatchRow()],
        total: 1,
      });

      const result = await service.listDispatches(OWNER, CAMPAIGN, {
        pageNumber: 1,
        pageSize: 20,
      } as never);

      expect(campaignRepo.listDispatches).toHaveBeenCalledWith(CAMPAIGN, 0, 20);
      expect(result.items[0]).toMatchObject({ _id: 'd1', status: 'sent' });
      // A push endpoint is a capability URL: the log may never echo it.
      expect(result.items[0].recipient).not.toContain('secret');
      expect(result.items[0].recipient).toBe('…oint');
    });

    it('keeps a phone readable (the owner’s own CRM data)', async () => {
      const { service, campaignRepo } = setup();
      campaignRepo.findOwnedById.mockResolvedValue(campaignRow());
      campaignRepo.listDispatches.mockResolvedValue({
        items: [dispatchRow({ channel: 'sms', recipient: '09121234567' })],
        total: 1,
      });

      const result = await service.listDispatches(OWNER, CAMPAIGN, {
        pageNumber: 1,
        pageSize: 20,
      } as never);

      expect(result.items[0].recipient).toBe('09121234567');
    });

    it('reports a foreign campaign as absent without reading its log', async () => {
      const { service, campaignRepo } = setup();
      campaignRepo.findOwnedById.mockResolvedValue(null);

      await expect(
        service.listDispatches(OWNER, CAMPAIGN, {
          pageNumber: 1,
          pageSize: 20,
        } as never),
      ).rejects.toThrow('campaign.campaign_not_found');
      expect(campaignRepo.listDispatches).not.toHaveBeenCalled();
    });
  });

  describe('remove', () => {
    it('refuses a campaign that is sending', async () => {
      const { service, campaignRepo } = setup();
      campaignRepo.findOwnedById.mockResolvedValue(
        campaignRow({ status: 'sending' }),
      );

      await expect(service.remove(OWNER, CAMPAIGN)).rejects.toThrow(
        'campaign.not_deletable',
      );
      expect(campaignRepo.deleteOwned).not.toHaveBeenCalled();
    });

    it('keeps a sent campaign and its delivery history', async () => {
      const { service, campaignRepo } = setup();
      campaignRepo.findOwnedById.mockResolvedValue(
        campaignRow({ status: 'sent' }),
      );

      await expect(service.remove(OWNER, CAMPAIGN)).rejects.toThrow(
        'campaign.sent_not_deletable',
      );
      expect(campaignRepo.deleteOwned).not.toHaveBeenCalled();
    });

    it('deletes a draft', async () => {
      const { service, campaignRepo } = setup();
      campaignRepo.findOwnedById.mockResolvedValue(campaignRow());
      campaignRepo.deleteOwned.mockResolvedValue(true);

      await expect(service.remove(OWNER, CAMPAIGN)).resolves.toBeUndefined();
      expect(campaignRepo.deleteOwned).toHaveBeenCalledWith(OWNER, CAMPAIGN);
    });

    it('reports a race as 404 when the row vanishes between read and delete', async () => {
      const { service, campaignRepo } = setup();
      campaignRepo.findOwnedById.mockResolvedValue(campaignRow());
      campaignRepo.deleteOwned.mockResolvedValue(false);

      await expect(service.remove(OWNER, CAMPAIGN)).rejects.toThrow(
        'campaign.campaign_not_found',
      );
    });
  });

  describe('send', () => {
    it('claims the campaign, dispatches every recipient once and audits counts only', async () => {
      const { service, campaignRepo, segments, messaging, audit } = setup();
      campaignRepo.findOwnedById.mockResolvedValue(campaignRow());
      campaignRepo.claimForSending.mockResolvedValue(true);
      segments.resolveRecipients.mockResolvedValue([
        recipient('09120000001'),
        recipient('09120000002'),
      ]);
      campaignRepo.findDispatch.mockResolvedValue(null);
      campaignRepo.createDispatch
        .mockResolvedValueOnce({ id: 'd1' })
        .mockResolvedValueOnce({ id: 'd2' });
      messaging.send.mockResolvedValue({
        success: true,
        providerMessageId: 'p',
      });
      campaignRepo.finishSending.mockResolvedValue(true);
      campaignRepo.dispatchCounts.mockResolvedValue({
        pending: 0,
        sent: 2,
        failed: 0,
      });

      const result = await service.send(OWNER, CAMPAIGN, ACTOR);

      expect(result).toEqual({
        campaignId: CAMPAIGN,
        status: 'sent',
        sent: 2,
        failed: 0,
        skipped: 0,
      });
      expect(messaging.send).toHaveBeenCalledTimes(2);
      expect(messaging.send).toHaveBeenCalledWith(
        expect.objectContaining({
          kind: 'promotion',
          channel: 'sms',
          address: { to: '09120000001' },
          idempotencyKey: `${CAMPAIGN}:09120000001`,
        }),
      );
      expect(campaignRepo.markDispatchSent).toHaveBeenCalledTimes(2);
      expect(campaignRepo.finishSending).toHaveBeenCalledWith(
        CAMPAIGN,
        'sent',
        '',
      );
      expect(audit.record).toHaveBeenCalledWith({
        actorId: ACTOR,
        ownerId: OWNER,
        action: 'campaign.sent',
        targetType: 'campaign',
        targetId: CAMPAIGN,
        details: { sent: 2, failed: 0, skipped: 0 },
      });
      // No recipient ever reaches the audit details.
      expect(JSON.stringify(audit.record.mock.calls[0][0])).not.toContain(
        '0912000000',
      );
    });

    it('counts 49 dispatches when the segment resolves 49 of 50 customers', async () => {
      const { service, campaignRepo, segments, messaging } = setup();
      campaignRepo.findOwnedById.mockResolvedValue(campaignRow());
      campaignRepo.claimForSending.mockResolvedValue(true);
      // The opt-out is applied by the segment query: it hands back 49 of 50.
      segments.resolveRecipients.mockResolvedValue(
        Array.from({ length: 49 }, (_, i) =>
          recipient(`0912000${String(i).padStart(4, '0')}`),
        ),
      );
      campaignRepo.findDispatch.mockResolvedValue(null);
      campaignRepo.createDispatch.mockImplementation(
        ({ recipient: address }: { recipient: string }) =>
          Promise.resolve({ id: `d-${address}` }),
      );
      messaging.send.mockResolvedValue({ success: true });
      campaignRepo.finishSending.mockResolvedValue(true);
      campaignRepo.dispatchCounts.mockResolvedValue({
        pending: 0,
        sent: 49,
        failed: 0,
      });

      const result = await service.send(OWNER, CAMPAIGN);

      expect(result.sent).toBe(49);
      expect(messaging.send).toHaveBeenCalledTimes(49);
    });

    it('never re-sends a recipient whose dispatch already succeeded', async () => {
      const { service, campaignRepo, segments, messaging } = setup();
      campaignRepo.findOwnedById.mockResolvedValue(campaignRow());
      campaignRepo.claimForSending.mockResolvedValue(true);
      segments.resolveRecipients.mockResolvedValue([recipient('09120000001')]);
      campaignRepo.findDispatch.mockResolvedValue({
        id: 'd1',
        status: 'sent',
        attempts: 1,
      });
      campaignRepo.finishSending.mockResolvedValue(true);
      campaignRepo.dispatchCounts.mockResolvedValue({
        pending: 0,
        sent: 1,
        failed: 0,
      });

      const result = await service.send(OWNER, CAMPAIGN);

      expect(result.skipped).toBe(1);
      expect(result.status).toBe('sent');
      expect(messaging.send).not.toHaveBeenCalled();
      expect(campaignRepo.createDispatch).not.toHaveBeenCalled();
      // A replay is a settled send, never a second provider call.
      expect(campaignRepo.markDispatchSent).not.toHaveBeenCalled();
    });

    it('retries a failed dispatch, then stops after the retry succeeds', async () => {
      const { service, campaignRepo, segments, messaging } = setup();
      campaignRepo.findOwnedById.mockResolvedValue(campaignRow());
      campaignRepo.claimForSending.mockResolvedValue(true);
      segments.resolveRecipients.mockResolvedValue([recipient('09120000001')]);
      campaignRepo.createDispatch.mockResolvedValue({ id: 'd1' });
      campaignRepo.markDispatchFailed.mockResolvedValue(true);
      campaignRepo.finishSending.mockResolvedValue(true);
      campaignRepo.dispatchCounts
        .mockResolvedValueOnce({ pending: 0, sent: 0, failed: 1 })
        .mockResolvedValueOnce({ pending: 0, sent: 1, failed: 0 })
        .mockResolvedValueOnce({ pending: 0, sent: 1, failed: 0 });
      // Attempt 1: the provider fails.
      messaging.send.mockResolvedValueOnce({
        success: false,
        error: { code: 'sms_down', message: 'x' },
      });

      const first = await service.send(OWNER, CAMPAIGN);

      expect(first).toEqual({
        campaignId: CAMPAIGN,
        status: 'failed',
        sent: 0,
        failed: 1,
        skipped: 0,
      });
      expect(campaignRepo.markDispatchFailed).toHaveBeenCalledWith(
        'd1',
        'sms_down',
      );

      // Attempt 2: the row is re-claimed, the provider succeeds.
      campaignRepo.findDispatch.mockResolvedValue({
        id: 'd1',
        status: 'failed',
        attempts: 1,
      });
      campaignRepo.claimDispatchAttempt.mockResolvedValue(true);
      messaging.send.mockResolvedValueOnce({ success: true });

      const second = await service.send(OWNER, CAMPAIGN);
      expect(second.sent).toBe(1);
      expect(campaignRepo.markDispatchSent).toHaveBeenCalledWith(
        'd1',
        undefined,
      );

      // Attempt 3: the row is sent, so nothing goes out again.
      campaignRepo.findDispatch.mockResolvedValue({
        id: 'd1',
        status: 'sent',
        attempts: 2,
      });
      const third = await service.send(OWNER, CAMPAIGN);
      expect(third.skipped).toBe(1);
      expect(third.status).toBe('sent');
      expect(messaging.send).toHaveBeenCalledTimes(2); // one failure + one success
    });

    it('reports failed when a retry only skips rows that are still unsent', async () => {
      const { service, campaignRepo, segments, messaging, audit } = setup();
      campaignRepo.findOwnedById.mockResolvedValue(
        campaignRow({ status: 'failed' }),
      );
      campaignRepo.claimForSending.mockResolvedValue(true);
      segments.resolveRecipients.mockResolvedValue([recipient('09120000001')]);
      // The attempt cap or a fresh in-flight claim: nothing may be sent now.
      campaignRepo.findDispatch.mockResolvedValue({
        id: 'd1',
        status: 'failed',
        attempts: 3,
      });
      campaignRepo.claimDispatchAttempt.mockResolvedValue(false);
      campaignRepo.finishSending.mockResolvedValue(true);
      campaignRepo.dispatchCounts.mockResolvedValue({
        pending: 0,
        sent: 0,
        failed: 1,
      });

      const result = await service.send(OWNER, CAMPAIGN);

      // Nothing was delivered, so the wire must not say «ارسال شد».
      expect(result).toMatchObject({ status: 'failed', sent: 0, skipped: 1 });
      expect(messaging.send).not.toHaveBeenCalled();
      expect(campaignRepo.finishSending).toHaveBeenCalledWith(
        CAMPAIGN,
        'failed',
        'campaign.send_failed',
      );
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'campaign.send_failed' }),
      );
    });

    it('reports failed while any dispatch is still pending', async () => {
      const { service, campaignRepo, segments } = setup();
      campaignRepo.findOwnedById.mockResolvedValue(campaignRow());
      campaignRepo.claimForSending.mockResolvedValue(true);
      segments.resolveRecipients.mockResolvedValue([recipient('09120000001')]);
      campaignRepo.findDispatch.mockResolvedValue({
        id: 'd1',
        status: 'pending',
        attempts: 1,
      });
      campaignRepo.claimDispatchAttempt.mockResolvedValue(false);
      campaignRepo.finishSending.mockResolvedValue(true);
      campaignRepo.dispatchCounts.mockResolvedValue({
        pending: 1,
        sent: 0,
        failed: 0,
      });

      await expect(service.send(OWNER, CAMPAIGN)).resolves.toMatchObject({
        status: 'failed',
      });
    });

    it('settles the campaign as failed with a reason when the segment is empty', async () => {
      const { service, campaignRepo, segments, messaging, audit } = setup();
      campaignRepo.findOwnedById.mockResolvedValue(campaignRow());
      campaignRepo.claimForSending.mockResolvedValue(true);
      segments.resolveRecipients.mockResolvedValue([]);
      campaignRepo.finishSending.mockResolvedValue(true);

      await expect(service.send(OWNER, CAMPAIGN)).rejects.toThrow(
        'campaign.no_recipients',
      );

      expect(messaging.send).not.toHaveBeenCalled();
      expect(campaignRepo.finishSending).toHaveBeenCalledWith(
        CAMPAIGN,
        'failed',
        'campaign.no_recipients',
      );
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('answers a lost claim with the campaign state, not a second send', async () => {
      const { service, campaignRepo, segments } = setup();
      campaignRepo.findOwnedById
        .mockResolvedValueOnce(campaignRow())
        .mockResolvedValueOnce(campaignRow({ status: 'sent' }));
      campaignRepo.claimForSending.mockResolvedValue(false);

      await expect(service.send(OWNER, CAMPAIGN)).rejects.toThrow(
        'campaign.already_sent',
      );
      expect(segments.resolveRecipients).not.toHaveBeenCalled();
    });

    it('answers a live claim as already sending', async () => {
      const { service, campaignRepo } = setup();
      campaignRepo.findOwnedById
        .mockResolvedValueOnce(campaignRow())
        .mockResolvedValueOnce(campaignRow({ status: 'sending' }));
      campaignRepo.claimForSending.mockResolvedValue(false);

      const err = await service.send(OWNER, CAMPAIGN).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(BadRequestException);
      expect((err as Error).message).toBe('campaign.already_sending');
    });

    it('does not dispatch a foreign campaign', async () => {
      const { service, campaignRepo, segments, messaging } = setup();
      campaignRepo.findOwnedById.mockResolvedValue(null);

      await expect(service.send(OWNER, CAMPAIGN)).rejects.toThrow(
        'campaign.campaign_not_found',
      );
      expect(campaignRepo.claimForSending).not.toHaveBeenCalled();
      expect(segments.resolveRecipients).not.toHaveBeenCalled();
      expect(messaging.send).not.toHaveBeenCalled();
    });
  });

  describe('schedule', () => {
    it('rejects a time in the past', async () => {
      const { service, campaignRepo } = setup();
      campaignRepo.findOwnedById.mockResolvedValue(campaignRow());

      await expect(
        service.schedule(OWNER, {
          campaignId: CAMPAIGN,
          scheduledAt: '2020-01-01T00:00:00.000Z',
        } as never),
      ).rejects.toThrow('campaign.schedule_in_past');
      expect(campaignRepo.setSchedule).not.toHaveBeenCalled();
    });

    it('cancels the schedule when no time is given', async () => {
      const { service, campaignRepo } = setup();
      campaignRepo.findOwnedById.mockResolvedValue(
        campaignRow({ status: 'scheduled' }),
      );
      campaignRepo.setSchedule.mockResolvedValue(
        campaignRow({ status: 'draft', scheduledAt: null }),
      );

      await service.schedule(OWNER, { campaignId: CAMPAIGN } as never);

      expect(campaignRepo.setSchedule).toHaveBeenCalledWith(
        OWNER,
        CAMPAIGN,
        null,
      );
    });
  });

  describe('testSend', () => {
    it('requires an address for sms/email', async () => {
      const { service, campaignRepo, messaging } = setup();
      campaignRepo.findOwnedById.mockResolvedValue(campaignRow());

      await expect(
        service.testSend(OWNER, { campaignId: CAMPAIGN } as never),
      ).rejects.toThrow('campaign.test_address_required');
      expect(messaging.send).not.toHaveBeenCalled();
    });

    it('rejects a malformed test phone', async () => {
      const { service, campaignRepo, messaging } = setup();
      campaignRepo.findOwnedById.mockResolvedValue(campaignRow());

      await expect(
        service.testSend(OWNER, {
          campaignId: CAMPAIGN,
          address: 'not-a-phone',
        } as never),
      ).rejects.toThrow('user.phone_invalid');
      expect(messaging.send).not.toHaveBeenCalled();
    });

    it('sends the campaign copy to the one address', async () => {
      const { service, campaignRepo, messaging } = setup();
      campaignRepo.findOwnedById.mockResolvedValue(campaignRow());
      messaging.send.mockResolvedValue({ success: true });

      await expect(
        service.testSend(OWNER, {
          campaignId: CAMPAIGN,
          address: '09121234567',
        } as never),
      ).resolves.toEqual({ sent: 1, failed: 0 });

      expect(messaging.send).toHaveBeenCalledWith(
        expect.objectContaining({
          kind: 'promotion',
          channel: 'sms',
          address: { to: '09121234567' },
          payload: { title: 'تخفیف میان‌هفته', body: 'امروز ۲۰٪ تخفیف' },
          meta: { campaignId: CAMPAIGN, test: true },
        }),
      );
    });
  });

  describe('setConsent', () => {
    it('reports an unknown phone as a missing customer', async () => {
      const { service, campaignRepo } = setup();
      campaignRepo.findCustomerByPhone.mockResolvedValue(null);

      await expect(
        service.setConsent(OWNER, {
          phone: '09121234567',
          optedOut: true,
        } as never),
      ).rejects.toThrow('customer.customer_not_found');
      expect(campaignRepo.setCustomerConsent).not.toHaveBeenCalled();
    });

    it('writes the opt-out on the tenant customer', async () => {
      const { service, campaignRepo } = setup();
      campaignRepo.findCustomerByPhone.mockResolvedValue({ id: 'c1' });
      campaignRepo.setCustomerConsent.mockResolvedValue(true);

      await expect(
        service.setConsent(OWNER, {
          phone: '09121234567',
          optedOut: true,
        } as never),
      ).resolves.toEqual({ phone: '09121234567', optedOut: true });
      expect(campaignRepo.setCustomerConsent).toHaveBeenCalledWith(
        OWNER,
        '09121234567',
        true,
      );
    });

    it('reports a consent write that matched nothing as a missing customer', async () => {
      const { service, campaignRepo } = setup();
      campaignRepo.findCustomerByPhone.mockResolvedValue({ id: 'c1' });
      // A concurrent delete between the read and the write.
      campaignRepo.setCustomerConsent.mockResolvedValue(false);

      await expect(
        service.setConsent(OWNER, {
          phone: '09121234567',
          optedOut: true,
        } as never),
      ).rejects.toThrow('customer.customer_not_found');
    });
  });
});
