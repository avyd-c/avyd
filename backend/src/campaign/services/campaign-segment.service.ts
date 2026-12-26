import { Injectable } from '@nestjs/common';
import { I18nService } from 'nestjs-i18n';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  LOYAL_MIN_ORDERS,
  PREVIEW_SAMPLE_SIZE,
  type CampaignChannel,
  type CampaignSegment,
} from '../campaign.constants';

/** The customer columns a segment resolution needs. */
export interface CampaignCustomer {
  id: string;
  name: string;
  phone: string;
  email: string | null;
}

/** One resolved address the dispatcher can send to. */
export interface CampaignRecipient {
  /** The CRM customer, or null for a push device (which belongs to the business). */
  customerId: string | null;
  /** What is claimed uniquely per campaign: phone, email or push endpoint. */
  address: string;
  /** Display name for the preview only; never logged. */
  name: string;
  /** Web Push needs the subscription keys next to the endpoint. */
  subscription?: { endpoint: string; p256dh: string; auth: string };
}

export interface CampaignPreview {
  segment: CampaignSegment;
  channel: CampaignChannel;
  /** Addresses that will actually receive the message (opt-outs excluded). */
  eligible: number;
  /** Customers of the segment that are excluded by their opt-out flag. */
  optedOut: number;
  /** A few recipients for the owner to eyeball, in dispatch order. */
  sample: Array<{ customerId: string | null; name: string; address: string }>;
}

const DAY_MS = 86_400_000;

/** Only what a send needs; never the whole customer graph. */
const CUSTOMER_SELECT = {
  id: true,
  name: true,
  phone: true,
  email: true,
} satisfies Prisma.CustomerSelect;

/**
 * Turns a segment definition into the current recipient list (#209).
 *
 * A segment is a query, not a stored list: every preview and every send
 * re-resolves it from customer/order data, so a campaign always targets who
 * matches *now*. All reads are tenant-scoped, and the opt-out flag is part of
 * the customer filter itself (never a second pass that could be forgotten).
 *
 * The one exception is `push`: customers have no push identity in this
 * codebase (push subscriptions belong to the business's own User), so a push
 * campaign fans out to the tenant's registered devices. The segment still
 * shapes the message, but the recipient count for push is the device count.
 */
@Injectable()
export class CampaignSegmentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly i18n: I18nService,
  ) {}

  /** The customer filter of one segment, before consent and channel filters. */
  async segmentWhere(
    userId: string,
    segment: CampaignSegment,
    inactiveDays: number,
    now: Date = new Date(),
  ): Promise<Prisma.CustomerWhereInput> {
    const base: Prisma.CustomerWhereInput = { userId, deletedAt: null };
    switch (segment) {
      case 'all':
        return base;
      case 'loyal':
        return { ...base, id: { in: await this.loyalCustomerIds(userId) } };
      case 'inactive': {
        // Last activity is the newest order, or the customer's own creation
        // when they never ordered. "No order since the cutoff" excludes both
        // a recent order and a customer created after the cutoff.
        const cutoff = new Date(now.getTime() - inactiveDays * DAY_MS);
        return {
          ...base,
          createdAt: { lt: cutoff },
          orders: { none: { createdAt: { gte: cutoff } } },
        };
      }
      case 'debtors':
        return { ...base, id: { in: await this.debtorCustomerIds(userId) } };
    }
  }

  /**
   * Counts and samples what a send would reach, without writing anything.
   * Opted-out customers are counted separately so the owner sees why the
   * eligible number is lower than the customer list.
   */
  async preview(
    userId: string,
    segment: CampaignSegment,
    channel: CampaignChannel,
    inactiveDays: number,
    now: Date = new Date(),
  ): Promise<CampaignPreview> {
    if (channel === 'push') {
      const devices = await this.activePushSubscriptions(userId);
      return {
        segment,
        channel,
        eligible: devices.length,
        optedOut: 0,
        sample: devices.slice(0, PREVIEW_SAMPLE_SIZE).map((device) => ({
          customerId: null,
          // A device has no customer name; the label is translated (the
          // service must not hardcode Persian into an English response).
          name: String(this.i18n.t('campaign.push_device')),
          // An endpoint is a capability URL: the preview may never echo it.
          address: maskEndpoint(device.endpoint),
        })),
      };
    }

    const where = await this.segmentWhere(userId, segment, inactiveDays, now);
    const addressWhere: Prisma.CustomerWhereInput =
      channel === 'email' ? { email: { not: null } } : {};
    const [eligible, optedOut, sample] = await Promise.all([
      this.prisma.customer.count({
        where: { ...where, ...addressWhere, marketingOptOut: false },
      }),
      this.prisma.customer.count({
        where: { ...where, ...addressWhere, marketingOptOut: true },
      }),
      this.prisma.customer.findMany({
        where: { ...where, ...addressWhere, marketingOptOut: false },
        select: CUSTOMER_SELECT,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: PREVIEW_SAMPLE_SIZE,
      }),
    ]);
    const sampleRecipients: CampaignPreview['sample'] = [];
    for (const customer of sample) {
      const address = this.addressOf(customer, channel);
      if (!address) continue;
      sampleRecipients.push({
        customerId: customer.id,
        name: customer.name,
        address,
      });
    }
    return { segment, channel, eligible, optedOut, sample: sampleRecipients };
  }

  /**
   * The addresses a send claims. Opted-out customers are absent by
   * construction: the query filters `marketingOptOut: false`.
   */
  async resolveRecipients(
    userId: string,
    segment: CampaignSegment,
    channel: CampaignChannel,
    inactiveDays: number,
    now: Date = new Date(),
  ): Promise<CampaignRecipient[]> {
    if (channel === 'push') {
      const devices = await this.activePushSubscriptions(userId);
      return devices.map((device) => ({
        customerId: null,
        address: device.endpoint,
        name: String(this.i18n.t('campaign.push_device')),
        subscription: {
          endpoint: device.endpoint,
          p256dh: device.p256dh,
          auth: device.auth,
        },
      }));
    }

    const where = await this.segmentWhere(userId, segment, inactiveDays, now);
    const customers = await this.prisma.customer.findMany({
      where: {
        ...where,
        ...(channel === 'email' ? { email: { not: null } } : {}),
        marketingOptOut: false,
      },
      select: CUSTOMER_SELECT,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    const recipients: CampaignRecipient[] = [];
    for (const customer of customers) {
      const address = this.addressOf(customer, channel);
      // A blank/normalised-away address is not a recipient; skipping it is
      // what keeps a malformed phone out of the provider call.
      if (!address) continue;
      recipients.push({
        customerId: customer.id,
        address,
        name: customer.name,
      });
    }
    return recipients;
  }

  /**
   * The tenant's active browser push subscriptions. This is the only push
   * identity the system has; the endpoint is a capability, so it never
   * leaves the service unmasked.
   */
  private async activePushSubscriptions(userId: string) {
    return this.prisma.pushSubscription.findMany({
      where: { userId, active: true },
      select: { endpoint: true, p256dh: true, auth: true },
      orderBy: { createdAt: 'asc' },
    });
  }

  /** The channel address of one customer, or null when it has none. */
  private addressOf(
    customer: CampaignCustomer,
    channel: CampaignChannel,
  ): string | null {
    if (channel === 'email') {
      const email = customer.email?.trim();
      return email ? email : null;
    }
    const phone = customer.phone?.trim();
    return phone ? phone : null;
  }

  /** Customers with at least LOYAL_MIN_ORDERS non-cancelled orders. */
  private async loyalCustomerIds(userId: string): Promise<string[]> {
    const rows = await this.prisma.order.groupBy({
      by: ['customerId'],
      where: {
        userId,
        customerId: { not: null },
        status: { not: 'cancelled' },
      },
      _count: { _all: true },
    });
    return rows
      .filter((row) => row.customerId && row._count._all >= LOYAL_MIN_ORDERS)
      .map((row) => row.customerId as string);
  }

  /** Customers whose debt ledger still has a positive outstanding balance. */
  private async debtorCustomerIds(userId: string): Promise<string[]> {
    const rows = await this.prisma.customerDebt.groupBy({
      by: ['customerId'],
      where: { userId, customerId: { not: null } },
      _sum: { total: true, paid: true },
    });
    return rows
      .filter(
        (row) =>
          row.customerId && (row._sum.total ?? 0) - (row._sum.paid ?? 0) > 0,
      )
      .map((row) => row.customerId as string);
  }
}

/** Keeps the last 4 characters of a capability URL; enough to tell devices apart. */
function maskEndpoint(endpoint: string): string {
  return `…${endpoint.slice(-4)}`;
}
