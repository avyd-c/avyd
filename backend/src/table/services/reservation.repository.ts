import { Injectable } from '@nestjs/common';
import type { Prisma, Reservation } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { toUuidOrNull } from '../../common/utils/uuid';
import { blockingReservationStatuses } from '../reservation-status';
import type { ReservationStatus } from '../reservation-status';

/** A reservation row exactly as PostgreSQL stores it. */
export type ReservationRow = Reservation;

/** The tenant's table row a booking is checked against. */
export interface ReservationTableRow {
  id: string;
  capacity: number;
}

/** What a reservation create writes. `userId` is the tenant and is explicit. */
export interface ReservationCreateInput {
  userId: string;
  tableId: string;
  customerName: string;
  customerPhone: string;
  startsAt: Date;
  endsAt: Date;
  partySize: number;
  notes: string;
}

/** What an update may change. Absent fields stay untouched. */
export interface ReservationUpdateInput {
  tableId?: string;
  customerName?: string;
  customerPhone?: string;
  startsAt?: Date;
  endsAt?: Date;
  partySize?: number;
  notes?: string;
  status?: ReservationStatus;
  /**
   * The status the caller read before deciding the transition. Written into the
   * `where` whenever `status` is set, so a concurrent move cannot be overwritten
   * (or a terminal row resurrected). Required alongside `status`.
   */
  expectedStatus?: ReservationStatus;
}

/** One page's filter, always tenant-scoped by the caller's user id. */
export interface ReservationListOptions {
  status?: ReservationStatus;
  tableId?: string;
  skip: number;
  limit: number;
}

/**
 * All Prisma access for the Reservation aggregate (#278).
 *
 * Every read and write puts `userId` (the tenant) in the `where`, so a foreign
 * row comes back as `null`/no rows and the service reports 404. No HTTP
 * exceptions are thrown here.
 */
@Injectable()
export class ReservationRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(
    input: ReservationCreateInput,
    tx?: Prisma.TransactionClient,
  ): Promise<ReservationRow> {
    const db = tx ?? this.prisma;
    return db.reservation.create({
      data: {
        userId: input.userId,
        tableId: input.tableId,
        customerName: input.customerName,
        customerPhone: input.customerPhone,
        startsAt: input.startsAt,
        endsAt: input.endsAt,
        partySize: input.partySize,
        notes: input.notes,
      },
    });
  }

  /** One reservation of this tenant, or null. A malformed id is absent. */
  async findOwnedById(
    userId: string,
    id: string,
    tx?: Prisma.TransactionClient,
  ): Promise<ReservationRow | null> {
    const uid = toUuidOrNull(userId);
    const rid = toUuidOrNull(id);
    if (!uid || !rid) return null;
    const db = tx ?? this.prisma;
    return db.reservation.findFirst({ where: { id: rid, userId: uid } });
  }

  /**
   * The tenant's table row, or null. The FK alone would prove the id exists,
   * not who owns it, so capacity is always read through `userId`.
   */
  async findOwnedTable(
    userId: string,
    tableId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<ReservationTableRow | null> {
    const uid = toUuidOrNull(userId);
    const tid = toUuidOrNull(tableId);
    if (!uid || !tid) return null;
    const db = tx ?? this.prisma;
    return db.table.findFirst({
      where: { id: tid, userId: uid },
      select: { id: true, capacity: true },
    });
  }

  /**
   * Non-cancelled reservations of one table overlapping [startsAt, endsAt).
   *
   * Half-open on purpose: `existing.startsAt < newEndsAt AND existing.endsAt >
   * newStartsAt`, so a booking that ends exactly when the next begins is
   * allowed while any real overlap is not. `excludeId` lets an update ignore
   * its own row.
   */
  async countOverlapping(
    userId: string,
    tableId: string,
    startsAt: Date,
    endsAt: Date,
    excludeId?: string,
    tx?: Prisma.TransactionClient,
  ): Promise<number> {
    const uid = toUuidOrNull(userId);
    const tid = toUuidOrNull(tableId);
    if (!uid || !tid) return 0;
    const exclude = excludeId ? toUuidOrNull(excludeId) : null;
    const db = tx ?? this.prisma;
    return db.reservation.count({
      where: {
        userId: uid,
        tableId: tid,
        status: { in: blockingReservationStatuses() },
        startsAt: { lt: endsAt },
        endsAt: { gt: startsAt },
        ...(exclude ? { id: { not: exclude } } : {}),
      },
    });
  }

  /**
   * Updates one reservation of this tenant. `updateMany` keeps the ownership
   * guard in the same statement as the write; a foreign or unknown id matches
   * nothing and returns null.
   *
   * When a status is written, `expectedStatus` joins the `where`: the move only
   * lands if the row still carries the status the caller validated against. A
   * lost race matches nothing (null) instead of resurrecting a terminal row.
   */
  async update(
    userId: string,
    id: string,
    input: ReservationUpdateInput,
    tx?: Prisma.TransactionClient,
  ): Promise<ReservationRow | null> {
    const uid = toUuidOrNull(userId);
    const rid = toUuidOrNull(id);
    if (!uid || !rid) return null;
    const db = tx ?? this.prisma;
    // The unchecked input is the one that exposes the FK scalars (`tableId`);
    // the checked `ReservationUpdateManyMutationInput` only offers relation
    // nested writes, which this repository never uses. The tenant guard stays
    // in the `where` below.
    const data: Prisma.ReservationUncheckedUpdateManyInput = {};
    if (input.tableId !== undefined) data.tableId = input.tableId;
    if (input.customerName !== undefined) {
      data.customerName = input.customerName;
    }
    if (input.customerPhone !== undefined) {
      data.customerPhone = input.customerPhone;
    }
    if (input.startsAt !== undefined) data.startsAt = input.startsAt;
    if (input.endsAt !== undefined) data.endsAt = input.endsAt;
    if (input.partySize !== undefined) data.partySize = input.partySize;
    if (input.notes !== undefined) data.notes = input.notes;
    if (input.status !== undefined) data.status = input.status;
    const where: Prisma.ReservationWhereInput = { id: rid, userId: uid };
    if (input.status !== undefined && input.expectedStatus !== undefined) {
      where.status = input.expectedStatus;
    }
    const { count } = await db.reservation.updateMany({ where, data });
    if (count === 0) return null;
    return db.reservation.findFirst({ where: { id: rid, userId: uid } });
  }

  /** Hard delete scoped to the tenant; false when the id was foreign or gone. */
  async delete(
    userId: string,
    id: string,
    tx?: Prisma.TransactionClient,
  ): Promise<boolean> {
    const uid = toUuidOrNull(userId);
    const rid = toUuidOrNull(id);
    if (!uid || !rid) return false;
    const db = tx ?? this.prisma;
    const { count } = await db.reservation.deleteMany({
      where: { id: rid, userId: uid },
    });
    return count > 0;
  }

  /**
   * One bounded page of the tenant's agenda, earliest start first. `id` breaks
   * `startsAt` ties so pagination is stable.
   */
  async list(
    userId: string,
    opts: ReservationListOptions,
  ): Promise<{ items: ReservationRow[]; total: number }> {
    const uid = toUuidOrNull(userId);
    if (!uid) return { items: [], total: 0 };
    const tableId = opts.tableId ? toUuidOrNull(opts.tableId) : undefined;
    // A malformed table filter matches nothing instead of widening the page.
    if (opts.tableId && !tableId) return { items: [], total: 0 };
    const where: Prisma.ReservationWhereInput = {
      userId: uid,
      ...(opts.status ? { status: opts.status } : {}),
      ...(tableId ? { tableId } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.reservation.findMany({
        where,
        orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
        skip: opts.skip,
        take: opts.limit,
      }),
      this.prisma.reservation.count({ where }),
    ]);
    return { items, total };
  }
}
