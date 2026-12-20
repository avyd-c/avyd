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
   * A web-push endpoint identifies one browser subscription, not one account,
   * so `endpoint` alone is the key: a re-subscribe updates the existing row
   * (unchanged `createdAt`) instead of adding a duplicate, flips `active` back
   * on after a prior deactivation, and moves the row to the caller when a
   * different account subscribed on the same browser before.
   */
  async upsert(
    userId: string,
    endpoint: string,
    p256dh: string,
    auth: string,
    userAgent?: string,
  ): Promise<PushSubscription> {
    const update: Prisma.PushSubscriptionUncheckedUpdateInput = {
      // The endpoint is the browser; the owner is whoever subscribed last.
      // Keeping the old userId would deliver this account's notifications to
      // the previous account's browser (and vice versa).
      userId,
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
      where: { endpoint },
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
