import { Injectable } from '@nestjs/common';
import type { Prisma, Station } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { toUuidOrNull } from '../../common/utils/uuid';

/** One station row as Prisma returns it. */
export type StationRow = Station;

/**
 * A station with the number of menu items routed to it: what the board and
 * the station settings page render in one read (no per-row count query).
 */
export type StationWithCountRow = Prisma.StationGetPayload<{
  include: { _count: { select: { items: true } } };
}>;

const STATION_COUNT_INCLUDE = {
  _count: { select: { items: true } },
} satisfies Prisma.StationInclude;

/** Everything a new station carries. */
export interface StationCreateInput {
  ownerId: string;
  name: string;
  isActive?: boolean;
  sortOrder?: number;
}

/** The mutable columns; every one is optional, absent keeps its value. */
export interface StationUpdateInput {
  name?: string;
  isActive?: boolean;
  sortOrder?: number;
}

/**
 * Prisma access for kitchen stations and their item routing (#203).
 *
 * Pure query layer: no HTTP exceptions, no ownership decisions beyond putting
 * the tenant in the `where` clause (a foreign row simply matches nothing).
 */
@Injectable()
export class StationRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(
    input: StationCreateInput,
    tx?: Prisma.TransactionClient,
  ): Promise<StationRow> {
    const db = tx ?? this.prisma;
    return db.station.create({
      data: {
        ownerId: input.ownerId,
        name: input.name,
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        ...(input.sortOrder !== undefined
          ? { sortOrder: input.sortOrder }
          : {}),
      },
    });
  }

  /** Owner-scoped read: another tenant's station is indistinguishable from a missing one. */
  async findOwnedById(
    ownerId: string,
    id: string,
    tx?: Prisma.TransactionClient,
  ): Promise<StationWithCountRow | null> {
    const oid = toUuidOrNull(ownerId);
    const sid = toUuidOrNull(id);
    if (!oid || !sid) return null;
    const db = tx ?? this.prisma;
    return db.station.findFirst({
      where: { id: sid, ownerId: oid },
      include: STATION_COUNT_INCLUDE,
    });
  }

  /** Exact-name probe for the duplicate check (case-sensitive, like the unique index). */
  async findOwnedByName(
    ownerId: string,
    name: string,
    tx?: Prisma.TransactionClient,
  ): Promise<StationRow | null> {
    const oid = toUuidOrNull(ownerId);
    if (!oid || !name) return null;
    const db = tx ?? this.prisma;
    return db.station.findFirst({ where: { ownerId: oid, name } });
  }

  async list(
    ownerId: string,
    opts: { isActive?: boolean; skip: number; limit: number },
  ): Promise<{ stations: StationWithCountRow[]; total: number }> {
    const oid = toUuidOrNull(ownerId);
    if (!oid) return { stations: [], total: 0 };
    const where: Prisma.StationWhereInput = {
      ownerId: oid,
      ...(opts.isActive !== undefined ? { isActive: opts.isActive } : {}),
    };
    const [stations, total] = await Promise.all([
      this.prisma.station.findMany({
        where,
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
        skip: opts.skip,
        take: opts.limit,
        include: STATION_COUNT_INCLUDE,
      }),
      this.prisma.station.count({ where }),
    ]);
    return { stations, total };
  }

  /**
   * Guarded update: the tenant is in the `where`, so a foreign or vanished row
   * moves nothing and answers `null` instead of a P2025.
   */
  async update(
    ownerId: string,
    id: string,
    input: StationUpdateInput,
    tx?: Prisma.TransactionClient,
  ): Promise<StationWithCountRow | null> {
    const oid = toUuidOrNull(ownerId);
    const sid = toUuidOrNull(id);
    if (!oid || !sid) return null;
    const db = tx ?? this.prisma;
    const { count } = await db.station.updateMany({
      where: { id: sid, ownerId: oid },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        ...(input.sortOrder !== undefined
          ? { sortOrder: input.sortOrder }
          : {}),
      },
    });
    if (count === 0) return null;
    return db.station.findUnique({
      where: { id: sid },
      include: STATION_COUNT_INCLUDE,
    });
  }

  /** Guarded delete: true only when a row of this tenant was removed. */
  async delete(
    ownerId: string,
    id: string,
    tx?: Prisma.TransactionClient,
  ): Promise<boolean> {
    const oid = toUuidOrNull(ownerId);
    const sid = toUuidOrNull(id);
    if (!oid || !sid) return false;
    const db = tx ?? this.prisma;
    const { count } = await db.station.deleteMany({
      where: { id: sid, ownerId: oid },
    });
    return count > 0;
  }

  /**
   * One owned menu item, through its category→menu chain. The tenant is part
   * of the read, so another business's item is absent.
   */
  async findOwnedItem(
    ownerId: string,
    itemId: string,
  ): Promise<{ id: string; stationId: string | null } | null> {
    const oid = toUuidOrNull(ownerId);
    const iid = toUuidOrNull(itemId);
    if (!oid || !iid) return null;
    return this.prisma.item.findFirst({
      where: { id: iid, category: { menu: { userId: oid } } },
      select: { id: true, stationId: true },
    });
  }

  /**
   * Writes the item's single station column (null unroutes it). The ownership
   * chain is in the `where` again, so a concurrent hand-over can never route
   * another tenant's item.
   */
  async assignItem(
    ownerId: string,
    itemId: string,
    stationId: string | null,
  ): Promise<boolean> {
    const oid = toUuidOrNull(ownerId);
    const iid = toUuidOrNull(itemId);
    if (!oid || !iid) return false;
    const { count } = await this.prisma.item.updateMany({
      where: { id: iid, category: { menu: { userId: oid } } },
      data: { stationId },
    });
    return count > 0;
  }
}
