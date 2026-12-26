import { Injectable } from '@nestjs/common';
import type {
  Campaign,
  CampaignDispatch,
  Prisma,
} from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { toUuidOrNull } from '../../common/utils/uuid';
import type {
  CampaignChannel,
  CampaignDispatchStatus,
  CampaignStatus,
} from '../campaign.constants';

export type CampaignRow = Campaign;
export type CampaignDispatchRow = CampaignDispatch;

export interface CampaignCreateInput {
  name: string;
  channel: CampaignChannel;
  body: string;
  segment: string;
  inactiveDays: number | null;
}

/** Editable columns of a campaign; absent keys stay untouched. */
export interface CampaignUpdateInput {
  name?: string;
  channel?: CampaignChannel;
  body?: string;
  segment?: string;
  inactiveDays?: number | null;
}

export interface CampaignListFilter {
  status?: CampaignStatus;
  channel?: CampaignChannel;
}

export interface DispatchClaimInput {
  campaignId: string;
  userId: string;
  customerId: string | null;
  recipient: string;
  channel: CampaignChannel;
}

/**
 * All Prisma access for the Campaign aggregate (#209).
 *
 * Every request-serving read/write puts `userId` (the tenant) in the `where`,
 * so a foreign row is absent rather than refused. The dispatch claim is the
 * idempotency primitive: the unique `[campaignId, recipient]` index means one
 * row per recipient per campaign, and its status is what a retry checks before
 * sending. Pure data access — no HTTP exceptions.
 */
@Injectable()
export class CampaignRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(
    userId: string,
    input: CampaignCreateInput,
  ): Promise<CampaignRow> {
    return this.prisma.campaign.create({
      data: { userId, ...input },
    });
  }

  async findOwnedById(userId: string, id: string): Promise<CampaignRow | null> {
    const uid = toUuidOrNull(userId);
    const cid = toUuidOrNull(id);
    if (!uid || !cid) return null;
    return this.prisma.campaign.findFirst({ where: { id: cid, userId: uid } });
  }

  async list(
    userId: string,
    filter: CampaignListFilter,
    skip: number,
    take: number,
  ): Promise<{ items: CampaignRow[]; total: number }> {
    const uid = toUuidOrNull(userId);
    if (!uid) return { items: [], total: 0 };
    const where: Prisma.CampaignWhereInput = {
      userId: uid,
      ...(filter.status ? { status: filter.status } : {}),
      ...(filter.channel ? { channel: filter.channel } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.campaign.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip,
        take,
      }),
      this.prisma.campaign.count({ where }),
    ]);
    return { items, total };
  }

  /**
   * Updates one campaign of this tenant. A foreign or unknown id matches
   * nothing and returns null. The status guard keeps a send in progress from
   * being edited underneath it.
   */
  async update(
    userId: string,
    id: string,
    input: CampaignUpdateInput,
  ): Promise<CampaignRow | null> {
    const uid = toUuidOrNull(userId);
    const cid = toUuidOrNull(id);
    if (!uid || !cid) return null;
    const { count } = await this.prisma.campaign.updateMany({
      where: { id: cid, userId: uid, status: { notIn: ['sending', 'sent'] } },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.channel !== undefined ? { channel: input.channel } : {}),
        ...(input.body !== undefined ? { body: input.body } : {}),
        ...(input.segment !== undefined ? { segment: input.segment } : {}),
        ...(input.inactiveDays !== undefined
          ? { inactiveDays: input.inactiveDays }
          : {}),
      },
    });
    if (count === 0) return null;
    return this.prisma.campaign.findFirst({ where: { id: cid, userId: uid } });
  }

  /** Deletes one campaign (dispatches cascade). Only a disposable one goes. */
  async deleteOwned(userId: string, id: string): Promise<boolean> {
    const uid = toUuidOrNull(userId);
    const cid = toUuidOrNull(id);
    if (!uid || !cid) return false;
    const { count } = await this.prisma.campaign.deleteMany({
      // A sent campaign's delivery history is kept; a sending one is busy.
      where: {
        id: cid,
        userId: uid,
        status: { in: ['draft', 'scheduled', 'failed'] },
      },
    });
    return count > 0;
  }

  /**
   * The compare-and-set that makes one send own a campaign.
   *
   * Claimable: a sendable status (draft/scheduled/failed), or a `sending` row
   * whose claim is stale (the process that held it is gone). Returns false
   * when another run holds it or it is already sent.
   */
  async claimForSending(
    userId: string,
    id: string,
    staleBefore: Date,
  ): Promise<boolean> {
    const uid = toUuidOrNull(userId);
    const cid = toUuidOrNull(id);
    if (!uid || !cid) return false;
    const { count } = await this.prisma.campaign.updateMany({
      where: {
        id: cid,
        userId: uid,
        OR: [
          { status: { in: ['draft', 'scheduled', 'failed'] } },
          { status: 'sending', updatedAt: { lt: staleBefore } },
        ],
      },
      data: { status: 'sending', scheduledAt: null },
    });
    return count > 0;
  }

  /**
   * Settles a claimed send. Guarded on `sending`, so a run whose claim was
   * recovered by another process cannot overwrite the winner's result.
   */
  async finishSending(
    id: string,
    status: 'sent' | 'failed',
    failedReason = '',
  ): Promise<boolean> {
    const cid = toUuidOrNull(id);
    if (!cid) return false;
    const { count } = await this.prisma.campaign.updateMany({
      where: { id: cid, status: 'sending' },
      // `sentAt` is the delivery instant of a sent campaign; a failed run
      // keeps it null so the wire never shows a send that did not happen.
      data:
        status === 'sent'
          ? { status, failedReason, sentAt: new Date() }
          : { status, failedReason },
    });
    return count > 0;
  }

  /** Puts a not-yet-sent campaign on the schedule, or back to draft. */
  async setSchedule(
    userId: string,
    id: string,
    scheduledAt: Date | null,
  ): Promise<CampaignRow | null> {
    const uid = toUuidOrNull(userId);
    const cid = toUuidOrNull(id);
    if (!uid || !cid) return null;
    const { count } = await this.prisma.campaign.updateMany({
      where: {
        id: cid,
        userId: uid,
        status: { in: ['draft', 'scheduled', 'failed'] },
      },
      data: {
        scheduledAt,
        status: scheduledAt ? 'scheduled' : 'draft',
        failedReason: '',
      },
    });
    if (count === 0) return null;
    return this.prisma.campaign.findFirst({ where: { id: cid, userId: uid } });
  }

  /** The scheduled campaigns that are due, oldest first, bounded per tick. */
  async findDueScheduled(
    now: Date,
    take: number,
  ): Promise<Array<Pick<Campaign, 'id' | 'userId'>>> {
    return this.prisma.campaign.findMany({
      where: { status: 'scheduled', scheduledAt: { lte: now } },
      select: { id: true, userId: true },
      orderBy: [{ scheduledAt: 'asc' }, { id: 'asc' }],
      take,
    });
  }

  // ---------------------------------------------------------------- dispatch

  async findDispatch(
    campaignId: string,
    recipient: string,
  ): Promise<CampaignDispatchRow | null> {
    const cid = toUuidOrNull(campaignId);
    if (!cid || !recipient) return null;
    return this.prisma.campaignDispatch.findUnique({
      where: { campaignId_recipient: { campaignId: cid, recipient } },
    });
  }

  async createDispatch(
    input: DispatchClaimInput,
  ): Promise<CampaignDispatchRow> {
    return this.prisma.campaignDispatch.create({
      data: {
        campaignId: input.campaignId,
        userId: input.userId,
        customerId: input.customerId,
        recipient: input.recipient,
        channel: input.channel,
        status: 'pending',
        attempts: 1,
      },
    });
  }

  /**
   * Re-claims a row left `failed` by a provider error (or `pending` by a
   * crashed attempt older than the stale window). The guard is the attempt
   * cap and the status, so two concurrent retries cannot both win.
   */
  async claimDispatchAttempt(
    id: string,
    staleBefore: Date,
    maxAttempts: number,
  ): Promise<boolean> {
    const did = toUuidOrNull(id);
    if (!did) return false;
    const { count } = await this.prisma.campaignDispatch.updateMany({
      where: {
        id: did,
        attempts: { lt: maxAttempts },
        OR: [
          { status: 'failed' },
          { status: 'pending', updatedAt: { lt: staleBefore } },
        ],
      },
      data: { status: 'pending', attempts: { increment: 1 }, errorCode: null },
    });
    return count > 0;
  }

  /** Records a successful delivery. A row is settled once. */
  async markDispatchSent(
    id: string,
    providerMessageId?: string,
  ): Promise<boolean> {
    const did = toUuidOrNull(id);
    if (!did) return false;
    const { count } = await this.prisma.campaignDispatch.updateMany({
      where: { id: did, status: 'pending' },
      data: {
        status: 'sent',
        sentAt: new Date(),
        ...(providerMessageId ? { providerMessageId } : {}),
      },
    });
    return count > 0;
  }

  /** Records a provider failure by its error CODE only, never its message. */
  async markDispatchFailed(id: string, errorCode: string): Promise<boolean> {
    const did = toUuidOrNull(id);
    if (!did) return false;
    const { count } = await this.prisma.campaignDispatch.updateMany({
      where: { id: did, status: 'pending' },
      data: { status: 'failed', errorCode },
    });
    return count > 0;
  }

  async listDispatches(
    campaignId: string,
    skip: number,
    take: number,
  ): Promise<{ items: CampaignDispatchRow[]; total: number }> {
    const cid = toUuidOrNull(campaignId);
    if (!cid) return { items: [], total: 0 };
    const where: Prisma.CampaignDispatchWhereInput = { campaignId: cid };
    const [items, total] = await Promise.all([
      this.prisma.campaignDispatch.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip,
        take,
      }),
      this.prisma.campaignDispatch.count({ where }),
    ]);
    return { items, total };
  }

  /** Per-status counts of one campaign's dispatch log. */
  async dispatchCounts(
    campaignId: string,
  ): Promise<Record<CampaignDispatchStatus, number>> {
    const counts: Record<CampaignDispatchStatus, number> = {
      pending: 0,
      sent: 0,
      failed: 0,
    };
    const cid = toUuidOrNull(campaignId);
    if (!cid) return counts;
    const rows = await this.prisma.campaignDispatch.groupBy({
      by: ['status'],
      where: { campaignId: cid },
      _count: { _all: true },
    });
    for (const row of rows) {
      counts[row.status] = row._count._all;
    }
    return counts;
  }

  // ----------------------------------------------------------------- consent

  async findCustomerByPhone(userId: string, phone: string) {
    const uid = toUuidOrNull(userId);
    if (!uid || !phone) return null;
    // findFirst, not findUnique: a soft-deleted customer is not a consent
    // target, and the deletedAt filter is part of the read.
    return this.prisma.customer.findFirst({
      where: { userId: uid, phone, deletedAt: null },
    });
  }

  /**
   * Writes the marketing consent of one tenant customer. The pair is the
   * where clause, so another business's row is never touched.
   */
  async setCustomerConsent(
    userId: string,
    phone: string,
    optedOut: boolean,
  ): Promise<boolean> {
    const uid = toUuidOrNull(userId);
    if (!uid || !phone) return false;
    const { count } = await this.prisma.customer.updateMany({
      where: { userId: uid, phone },
      data: { marketingOptOut: optedOut },
    });
    return count > 0;
  }
}
