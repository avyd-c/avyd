import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { AuditService } from '../../audit/services/audit.service';
import { isUniqueViolation } from '../../common/prisma/prisma-errors';
import { withWireId, withWireIds } from '../../common/utils/wire';
import { MessagingService } from '../../messaging/messaging.service';
import {
  DEFAULT_INACTIVE_DAYS,
  DISPATCH_STALE_MS,
  MAX_DISPATCH_ATTEMPTS,
  SENDING_STALE_MS,
  type CampaignChannel,
  type CampaignSegment,
  type CampaignStatus,
} from '../campaign.constants';
import { CampaignConsentDto } from '../dto/campaign-consent.dto';
import { CreateCampaignDto } from '../dto/create-campaign.dto';
import { ListCampaignsDto } from '../dto/list-campaigns.dto';
import { PreviewCampaignDto } from '../dto/preview-campaign.dto';
import { ScheduleCampaignDto } from '../dto/schedule-campaign.dto';
import { TestSendCampaignDto } from '../dto/test-send-campaign.dto';
import { UpdateCampaignDto } from '../dto/update-campaign.dto';
import {
  CampaignDispatchRow,
  CampaignRepository,
  CampaignRow,
} from './campaign.repository';
import {
  CampaignRecipient,
  CampaignSegmentService,
} from './campaign-segment.service';
import { PaginationQueryDto } from '../../common/dto/pagination.dto';

/** One campaign on the wire; the tenant key stays internal. */
export interface CampaignResponse {
  id: string;
  name: string;
  channel: CampaignChannel;
  body: string;
  segment: CampaignSegment;
  inactiveDays: number | null;
  status: CampaignStatus;
  scheduledAt: Date | null;
  sentAt: Date | null;
  failedReason: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface CampaignSendResult {
  campaignId: string;
  status: 'sent' | 'failed';
  sent: number;
  failed: number;
  skipped: number;
}

export interface CampaignTestSendResult {
  sent: number;
  failed: number;
}

/**
 * Campaign orchestration (#209): CRUD, segment preview, test send, scheduling
 * and the idempotent dispatch loop.
 *
 * Ownership is reported as absence, never `Forbidden`: every read is
 * tenant-scoped, so another business's campaign id is a 404 with the same key.
 *
 * Dispatch idempotency has two layers. The campaign row is claimed by a
 * compare-and-set to `sending`, so one run owns a send. Each recipient row is
 * then claimed once by the unique `[campaignId, recipient]` index, and a row
 * that already reached `sent` is never sent again: a retry after success is a
 * skip, not a duplicate.
 */
@Injectable()
export class CampaignService {
  private readonly logger = new Logger(CampaignService.name);

  constructor(
    private readonly campaignRepo: CampaignRepository,
    private readonly segments: CampaignSegmentService,
    private readonly messaging: MessagingService,
    private readonly audit: AuditService,
  ) {}

  async create(userId: string, dto: CreateCampaignDto) {
    const inactiveDays = this.normalizeInactiveDays(
      dto.segment,
      dto.inactiveDays,
    );
    const row = await this.campaignRepo.create(userId, {
      name: dto.name.trim(),
      channel: dto.channel ?? 'sms',
      body: dto.body,
      segment: dto.segment,
      inactiveDays,
    });
    return withWireId(this.toResponse(row));
  }

  async list(userId: string, query: ListCampaignsDto) {
    const { items, total } = await this.campaignRepo.list(
      userId,
      {
        ...(query.status ? { status: query.status } : {}),
        ...(query.channel ? { channel: query.channel } : {}),
      },
      (query.pageNumber - 1) * query.pageSize,
      query.pageSize,
    );
    return {
      items: withWireIds(items.map((row) => this.toResponse(row))),
      total,
    };
  }

  async getById(userId: string, id: string) {
    const row = await this.requireOwned(userId, id);
    const dispatchCounts = await this.campaignRepo.dispatchCounts(row.id);
    return withWireId({ ...this.toResponse(row), dispatchCounts });
  }

  async listDispatches(userId: string, id: string, query: PaginationQueryDto) {
    const row = await this.requireOwned(userId, id);
    const { items, total } = await this.campaignRepo.listDispatches(
      row.id,
      (query.pageNumber - 1) * query.pageSize,
      query.pageSize,
    );
    return {
      items: withWireIds(
        items.map((dispatch) => this.toDispatchResponse(dispatch)),
      ),
      total,
    };
  }

  async update(userId: string, dto: UpdateCampaignDto) {
    const current = await this.requireOwned(userId, dto.id);
    if (current.status === 'sending' || current.status === 'sent') {
      throw new BadRequestException('campaign.not_editable');
    }
    const segment = (dto.segment ?? current.segment) as CampaignSegment;
    const days =
      dto.inactiveDays !== undefined ? dto.inactiveDays : current.inactiveDays;
    const inactiveDays = this.normalizeInactiveDays(segment, days ?? undefined);
    const row = await this.campaignRepo.update(userId, current.id, {
      ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
      ...(dto.channel !== undefined ? { channel: dto.channel } : {}),
      ...(dto.body !== undefined ? { body: dto.body } : {}),
      segment,
      inactiveDays,
    });
    if (!row) {
      throw new NotFoundException('campaign.campaign_not_found');
    }
    return withWireId(this.toResponse(row));
  }

  async remove(userId: string, id: string): Promise<void> {
    const row = await this.requireOwned(userId, id);
    if (row.status === 'sending') {
      throw new BadRequestException('campaign.not_deletable');
    }
    // A sent campaign owns the delivery history (and its audit trail); the
    // owner keeps it. Drafts, schedules and failed runs are disposable.
    if (row.status === 'sent') {
      throw new BadRequestException('campaign.sent_not_deletable');
    }
    const deleted = await this.campaignRepo.deleteOwned(userId, row.id);
    if (!deleted) {
      throw new NotFoundException('campaign.campaign_not_found');
    }
  }

  /**
   * The live segment count, opt-out split and a sample. Nothing is written:
   * the same resolution the send will run, so the preview never lies.
   */
  async preview(userId: string, dto: PreviewCampaignDto) {
    let segment: CampaignSegment;
    let inactiveDays: number;
    let channel: CampaignChannel = dto.channel ?? 'sms';
    if (dto.campaignId) {
      const campaign = await this.requireOwned(userId, dto.campaignId);
      segment = campaign.segment as CampaignSegment;
      inactiveDays = campaign.inactiveDays ?? DEFAULT_INACTIVE_DAYS;
      channel = campaign.channel;
    } else {
      if (!dto.segment) {
        throw new BadRequestException('campaign.segment_required');
      }
      segment = dto.segment;
      inactiveDays =
        this.normalizeInactiveDays(segment, dto.inactiveDays) ??
        DEFAULT_INACTIVE_DAYS;
    }
    return this.segments.preview(userId, segment, channel, inactiveDays);
  }

  /**
   * Sends the campaign copy to one address the owner typed (or to the
   * business's devices for push). Writes no dispatch rows: a test is not part
   * of the campaign's delivery log and never affects the segment.
   */
  async testSend(
    userId: string,
    dto: TestSendCampaignDto,
  ): Promise<CampaignTestSendResult> {
    const campaign = await this.requireOwned(userId, dto.campaignId);
    const targets = await this.testTargets(campaign, dto.address);

    let sent = 0;
    let failed = 0;
    for (const target of targets) {
      const result = await this.messaging.send({
        kind: 'promotion',
        channel: campaign.channel,
        address: { to: target.address },
        payload: {
          title: campaign.name,
          body: campaign.body,
          ...(target.subscription ? { subscription: target.subscription } : {}),
        },
        meta: { campaignId: campaign.id, test: true },
      });
      if (result.success) {
        sent += 1;
      } else {
        failed += 1;
        // The provider's code only: never the address or the message.
        this.logger.warn(
          `campaign ${campaign.id} test send failed: ${result.error?.code ?? 'unknown_error'}`,
        );
      }
    }
    return { sent, failed };
  }

  /** Schedules (or un-schedules) a campaign; the timer sends it when due. */
  async schedule(userId: string, dto: ScheduleCampaignDto) {
    const campaign = await this.requireOwned(userId, dto.campaignId);
    if (campaign.status === 'sending') {
      throw new BadRequestException('campaign.already_sending');
    }
    if (campaign.status === 'sent') {
      throw new BadRequestException('campaign.already_sent');
    }
    let when: Date | null = null;
    if (dto.scheduledAt) {
      when = new Date(dto.scheduledAt);
      if (Number.isNaN(when.getTime())) {
        throw new BadRequestException('campaign.schedule_invalid');
      }
      if (when.getTime() <= Date.now()) {
        throw new BadRequestException('campaign.schedule_in_past');
      }
    }
    const row = await this.campaignRepo.setSchedule(userId, campaign.id, when);
    if (!row) {
      throw new NotFoundException('campaign.campaign_not_found');
    }
    return withWireId(this.toResponse(row));
  }

  /** Opts one tenant customer out of (or back into) marketing messages. */
  async setConsent(userId: string, dto: CampaignConsentDto) {
    const customer = await this.campaignRepo.findCustomerByPhone(
      userId,
      dto.phone,
    );
    if (!customer) {
      // A soft-deleted (or erased) row is not a consent target.
      throw new NotFoundException('customer.customer_not_found');
    }
    const written = await this.campaignRepo.setCustomerConsent(
      userId,
      dto.phone,
      dto.optedOut,
    );
    // The row can vanish between the read and the write; that is still
    // "not found", never a success for a write that matched nothing.
    if (!written) {
      throw new NotFoundException('customer.customer_not_found');
    }
    return { phone: dto.phone, optedOut: dto.optedOut };
  }

  /**
   * Dispatches one campaign now, or retries a failed one.
   *
   * The campaign is claimed first (one run owns it), then every recipient is
   * claimed through its unique row before the provider call. A retry after
   * success finds a `sent` row and skips it; a provider failure leaves a
   * `failed` row that the next run may re-attempt.
   */
  async send(
    userId: string,
    campaignId: string,
    actorId: string = userId,
  ): Promise<CampaignSendResult> {
    const campaign = await this.requireOwned(userId, campaignId);
    const claimed = await this.campaignRepo.claimForSending(
      userId,
      campaign.id,
      new Date(Date.now() - SENDING_STALE_MS),
    );
    if (!claimed) {
      const latest = await this.campaignRepo.findOwnedById(userId, campaign.id);
      if (!latest || latest.status === 'sent') {
        throw new BadRequestException('campaign.already_sent');
      }
      throw new BadRequestException('campaign.already_sending');
    }

    try {
      return await this.dispatchClaimed(campaign, actorId);
    } catch (err) {
      // A run that threw must not stay `sending` forever: the per-recipient
      // rows keep what they achieved, so a retry only re-attempts the rest.
      // The guarded finish is a no-op when the run already settled itself.
      await this.campaignRepo.finishSending(
        campaign.id,
        'failed',
        'campaign.send_failed',
      );
      throw err;
    }
  }

  /** The body of a claimed send; only `send` calls it, after winning the claim. */
  private async dispatchClaimed(
    campaign: CampaignRow,
    actorId: string,
  ): Promise<CampaignSendResult> {
    const recipients = await this.segments.resolveRecipients(
      campaign.userId,
      campaign.segment as CampaignSegment,
      campaign.channel,
      campaign.inactiveDays ?? DEFAULT_INACTIVE_DAYS,
    );
    if (!recipients.length) {
      await this.campaignRepo.finishSending(
        campaign.id,
        'failed',
        'campaign.no_recipients',
      );
      throw new BadRequestException('campaign.no_recipients');
    }

    const counts = { sent: 0, failed: 0, skipped: 0 };
    for (const recipient of recipients) {
      const dispatch = await this.claimRecipient(campaign, recipient);
      if (!dispatch) {
        counts.skipped += 1;
        continue;
      }
      const result = await this.messaging.send({
        kind: 'promotion',
        channel: campaign.channel,
        address: { to: recipient.address },
        payload: {
          title: campaign.name,
          body: campaign.body,
          ...(recipient.subscription
            ? { subscription: recipient.subscription }
            : {}),
        },
        // Stable per campaign+recipient: a provider that honours it can
        // collapse a duplicate, and it identifies the row in provider logs.
        idempotencyKey: `${campaign.id}:${recipient.address}`,
        meta: { campaignId: campaign.id },
      });
      if (result.success) {
        await this.campaignRepo.markDispatchSent(
          dispatch.id,
          result.providerMessageId,
        );
        counts.sent += 1;
      } else {
        const code = result.error?.code ?? 'unknown_error';
        await this.campaignRepo.markDispatchFailed(dispatch.id, code);
        counts.failed += 1;
        // The code only: the adapter already masks the recipient, and this
        // line must never add the address or the message back.
        this.logger.warn(`campaign ${campaign.id} dispatch failed: ${code}`);
      }
    }

    // A retry can skip every remaining recipient (the attempt cap, a fresh
    // in-flight claim) while failed rows still exist. The campaign is `sent`
    // only when nothing is left unsent, so the wire never says «ارسال شد» for
    // a run that delivered nothing.
    const remaining = await this.campaignRepo.dispatchCounts(campaign.id);
    const status: 'sent' | 'failed' =
      remaining.failed > 0 || remaining.pending > 0 ? 'failed' : 'sent';
    await this.campaignRepo.finishSending(
      campaign.id,
      status,
      status === 'failed' ? 'campaign.send_failed' : '',
    );
    // One audit row per send, with counts only (never a recipient). The send
    // has already happened, so a failed audit write is logged, never thrown:
    // the API must not report a failed send that actually went out.
    try {
      await this.audit.record({
        actorId,
        ownerId: campaign.userId,
        action: status === 'sent' ? 'campaign.sent' : 'campaign.send_failed',
        targetType: 'campaign',
        targetId: campaign.id,
        details: { ...counts },
      });
    } catch (err) {
      this.logger.error(
        `campaign ${campaign.id} audit row failed: ${String(err)}`,
      );
    }
    return { campaignId: campaign.id, status, ...counts };
  }

  /**
   * The per-recipient claim. A new row is the claim; an existing `sent` row is
   * a permanent skip; an existing `failed` (or stale `pending`) row is
   * re-claimed under the attempt cap.
   */
  private async claimRecipient(
    campaign: CampaignRow,
    recipient: CampaignRecipient,
  ): Promise<CampaignDispatchRow | null> {
    const existing = await this.campaignRepo.findDispatch(
      campaign.id,
      recipient.address,
    );
    if (!existing) {
      try {
        return await this.campaignRepo.createDispatch({
          campaignId: campaign.id,
          userId: campaign.userId,
          customerId: recipient.customerId,
          recipient: recipient.address,
          channel: campaign.channel,
        });
      } catch (err) {
        // A concurrent run created it first; re-read below.
        if (!isUniqueViolation(err)) throw err;
      }
    }
    const row =
      existing ??
      (await this.campaignRepo.findDispatch(campaign.id, recipient.address));
    if (!row || row.status === 'sent') return null;
    const claimed = await this.campaignRepo.claimDispatchAttempt(
      row.id,
      new Date(Date.now() - DISPATCH_STALE_MS),
      MAX_DISPATCH_ATTEMPTS,
    );
    return claimed ? row : null;
  }

  /** The addresses a test send may use, for the campaign's channel. */
  private async testTargets(
    campaign: CampaignRow,
    address?: string,
  ): Promise<CampaignRecipient[]> {
    if (campaign.channel === 'push') {
      const devices = await this.segments.resolveRecipients(
        campaign.userId,
        campaign.segment as CampaignSegment,
        'push',
        campaign.inactiveDays ?? DEFAULT_INACTIVE_DAYS,
      );
      if (!devices.length) {
        throw new BadRequestException('campaign.no_push_devices');
      }
      return devices;
    }
    const to = address?.trim();
    if (!to) {
      throw new BadRequestException('campaign.test_address_required');
    }
    if (campaign.channel === 'sms' && !/^\+?\d{8,15}$/.test(to)) {
      throw new BadRequestException('user.phone_invalid');
    }
    if (
      campaign.channel === 'email' &&
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)
    ) {
      throw new BadRequestException('campaign.test_address_invalid');
    }
    return [{ customerId: null, address: to, name: 'test' }];
  }

  /**
   * The inactive window is required for `inactive`, and ignored (stored null)
   * for every other segment, so a stale value can never silently apply.
   */
  private normalizeInactiveDays(
    segment: CampaignSegment,
    days: number | undefined,
  ): number | null {
    if (segment !== 'inactive') return null;
    if (days === undefined) {
      throw new BadRequestException('campaign.inactive_days_required');
    }
    return days;
  }

  private async requireOwned(userId: string, id: string): Promise<CampaignRow> {
    const row = await this.campaignRepo.findOwnedById(userId, id);
    if (!row) {
      throw new NotFoundException('campaign.campaign_not_found');
    }
    return row;
  }

  private toResponse(row: CampaignRow): CampaignResponse {
    return {
      id: row.id,
      name: row.name,
      channel: row.channel,
      body: row.body,
      segment: row.segment as CampaignSegment,
      inactiveDays: row.inactiveDays,
      status: row.status,
      scheduledAt: row.scheduledAt,
      sentAt: row.sentAt,
      failedReason: row.failedReason,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  /**
   * The delivery-log row. A push endpoint is a capability URL, so it is
   * masked; a phone/email is the owner's own CRM data and stays readable.
   */
  private toDispatchResponse(row: CampaignDispatchRow) {
    return {
      id: row.id,
      customerId: row.customerId,
      recipient:
        row.channel === 'push' ? `…${row.recipient.slice(-4)}` : row.recipient,
      channel: row.channel,
      status: row.status,
      attempts: row.attempts,
      providerMessageId: row.providerMessageId,
      errorCode: row.errorCode,
      sentAt: row.sentAt,
      createdAt: row.createdAt,
    };
  }
}
