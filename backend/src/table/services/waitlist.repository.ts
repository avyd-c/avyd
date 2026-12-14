import { Injectable } from '@nestjs/common';
import type { Prisma, WaitlistEntry } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { toUuidOrNull } from '../../common/utils/uuid';
import type { WaitlistStatus } from '../reservation-status';

/** A waitlist row exactly as PostgreSQL stores it. */
export type WaitlistEntryRow = WaitlistEntry;

/** What a waitlist create writes. `userId` is the tenant and is explicit. */
export interface WaitlistEntryCreateInput {
  userId: string;
  customerName: string;
  customerPhone: string;
  partySize: number;
  notes: string;
}

/** One page's filter, always tenant-scoped by the caller's user id. */
export interface WaitlistEntryListOptions {
  status?: WaitlistStatus;
  skip: number;
  limit: number;
}

/**
 * All Prisma access for the WaitlistEntry aggregate (#278).
 *
 * Same tenancy rule as every other dining-room repository: `userId` is in
 * every `where`, so a foreign row is indistinguishable from a missing one.
 */
@Injectable()
export class WaitlistRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(
    input: WaitlistEntryCreateInput,
    tx?: Prisma.TransactionClient,
  ): Promise<WaitlistEntryRow> {
    const db = tx ?? this.prisma;
    return db.waitlistEntry.create({
      data: {
        userId: input.userId,
        customerName: input.customerName,
        customerPhone: input.customerPhone,
        partySize: input.partySize,
        notes: input.notes,
      },
    });
  }

  async findOwnedById(
    userId: string,
    id: string,
    tx?: Prisma.TransactionClient,
  ): Promise<WaitlistEntryRow | null> {
    const uid = toUuidOrNull(userId);
    const wid = toUuidOrNull(id);
    if (!uid || !wid) return null;
    const db = tx ?? this.prisma;
    return db.waitlistEntry.findFirst({ where: { id: wid, userId: uid } });
  }

  /**
   * Moves one entry of this tenant along the state machine. `updateMany` keeps
   * the ownership guard in the same statement; a foreign or unknown id matches
   * nothing and returns null.
   *
   * `from` joins the `where` as a precondition: the move only lands if the row
   * still carries the status the caller validated against, so a concurrent
   * change can never be overwritten.
   */
  async updateStatus(
    userId: string,
    id: string,
    from: WaitlistStatus,
    to: WaitlistStatus,
    tx?: Prisma.TransactionClient,
  ): Promise<WaitlistEntryRow | null> {
    const uid = toUuidOrNull(userId);
    const wid = toUuidOrNull(id);
    if (!uid || !wid) return null;
    const db = tx ?? this.prisma;
    const { count } = await db.waitlistEntry.updateMany({
      where: { id: wid, userId: uid, status: from },
      data: { status: to },
    });
    if (count === 0) return null;
    return db.waitlistEntry.findFirst({ where: { id: wid, userId: uid } });
  }

  /** Hard delete scoped to the tenant; false when the id was foreign or gone. */
  async delete(
    userId: string,
    id: string,
    tx?: Prisma.TransactionClient,
  ): Promise<boolean> {
    const uid = toUuidOrNull(userId);
    const wid = toUuidOrNull(id);
    if (!uid || !wid) return false;
    const db = tx ?? this.prisma;
    const { count } = await db.waitlistEntry.deleteMany({
      where: { id: wid, userId: uid },
    });
    return count > 0;
  }

  /**
   * One bounded page of the queue, oldest first (the order guests arrived in).
   * `id` breaks `createdAt` ties so pagination is stable.
   */
  async list(
    userId: string,
    opts: WaitlistEntryListOptions,
  ): Promise<{ items: WaitlistEntryRow[]; total: number }> {
    const uid = toUuidOrNull(userId);
    if (!uid) return { items: [], total: 0 };
    const where: Prisma.WaitlistEntryWhereInput = {
      userId: uid,
      ...(opts.status ? { status: opts.status } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.waitlistEntry.findMany({
        where,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        skip: opts.skip,
        take: opts.limit,
      }),
      this.prisma.waitlistEntry.count({ where }),
    ]);
    return { items, total };
  }
}
