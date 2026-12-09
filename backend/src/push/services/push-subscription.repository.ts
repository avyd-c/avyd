import { Injectable } from '@nestjs/common';
import type { Prisma, PushSubscription } from '../../generated/prisma/client';
import { toUuidOrNull } from '../../common/utils/uuid';
import { PrismaService } from '../../prisma/prisma.service';
import { PushSubscriptionResponse } from '../push.types';

/** The columns a fan-out needs; never the whole subscription graph. */
export interface ActivePushSubscription {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

@Injectable()
export class PushSubscriptionRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Upserts a subscription for the given owner.
   * The unique `(userId, endpoint)` pair is the key: a re-subscribe updates the
   * existing row (unchanged `createdAt`) instead of adding a duplicate, and
   * flips `active` back on after a prior deactivation.
   */
  async upsert(
    userId: string,
    endpoint: string,
    p256dh: string,
    auth: string,
    userAgent?: string,
  ): Promise<PushSubscription> {
    const update: Prisma.PushSubscriptionUpdateInput = {
      p256dh,
      auth,
      active: true,
      // A fresh subscribe is the owner saying "this device works again".
      lastErrorAt: null,
      ...(userAgent !== undefined ? { userAgent } : {}),
    };
    const create: Prisma.PushSubscriptionUncheckedCreateInput = {
      userId,
      endpoint,
      p256dh,
      auth,
      active: true,
      ...(userAgent !== undefined ? { userAgent } : {}),
    };

    return this.prisma.pushSubscription.upsert({
      where: { userId_endpoint: { userId, endpoint } },
      create,
      update,
    });
  }

  async findActiveByOwner(userId: string): Promise<ActivePushSubscription[]> {
    const ownerId = toUuidOrNull(userId);
    if (!ownerId) return [];
    return this.prisma.pushSubscription.findMany({
      where: { userId: ownerId, active: true },
      select: { id: true, endpoint: true, p256dh: true, auth: true },
    });
  }

  /** Ownership is part of the `where` clause: a foreign id reads as absent. */
  async findByIdAndOwner(
    id: string,
    userId: string,
  ): Promise<PushSubscription | null> {
    const subscriptionId = toUuidOrNull(id);
    const ownerId = toUuidOrNull(userId);
    if (!subscriptionId || !ownerId) return null;
    return this.prisma.pushSubscription.findFirst({
      where: { id: subscriptionId, userId: ownerId },
    });
  }

  /** `updateMany` keeps the old "already gone is not an error" behaviour. */
  async deactivate(id: string): Promise<void> {
    const subscriptionId = toUuidOrNull(id);
    if (!subscriptionId) return;
    await this.prisma.pushSubscription.updateMany({
      where: { id: subscriptionId },
      data: { active: false },
    });
  }

  toResponse(doc: PushSubscription): PushSubscriptionResponse {
    return {
      id: doc.id,
      endpoint: doc.endpoint,
      createdAt: doc.createdAt.toISOString(),
    };
  }
}
