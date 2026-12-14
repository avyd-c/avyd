import { Injectable } from '@nestjs/common';
import type {
  FloorSection,
  Prisma,
  Table,
} from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { toUuidOrNull } from '../../common/utils/uuid';
import { activeOrderStatuses } from '../../order/order-status';
import { blockingReservationStatuses } from '../reservation-status';

/** A table row exactly as PostgreSQL stores it. */
export type TableRow = Table;

/** A floor-section row exactly as PostgreSQL stores it. */
export type FloorSectionRow = FloorSection;

/** What a table create writes. `userId` is the tenant and is always explicit. */
export interface TableCreateInput {
  userId: string;
  label: string;
  capacity: number;
  isActive?: boolean;
  floorSectionId?: string;
}

/** What a table update may change. Absent fields stay untouched. */
export interface TableUpdateInput {
  label?: string;
  capacity?: number;
  isActive?: boolean;
  /** `null` ungroups the table; `undefined` leaves the group as it is. */
  floorSectionId?: string | null;
}

/** One page's filter, always tenant-scoped by the caller's user id. */
export interface TableListOptions {
  isActive?: boolean;
  floorSectionId?: string;
  search?: string;
  skip: number;
  limit: number;
}

export interface FloorSectionCreateInput {
  userId: string;
  name: string;
  sortOrder?: number;
}

export interface FloorSectionUpdateInput {
  name?: string;
  sortOrder?: number;
}

export interface FloorSectionListOptions {
  search?: string;
  skip: number;
  limit: number;
}

/**
 * Canonical key for matching an order's free `table` string to a table label:
 * trimmed and case-insensitive, so " t4 " and "T4" are the same table.
 */
export function normalizeTableLabel(label: string): string {
  return label.trim().toLowerCase();
}

/**
 * All Prisma access for the dining-room map (#277).
 *
 * Every read and write is tenant-scoped by putting `userId` in the `where`, so
 * a foreign row comes back as `null`/no rows and the service reports 404. No
 * HTTP exceptions are thrown here.
 *
 * Occupancy is a read over the Order aggregate: a table is occupied while a
 * non-final order names it. It lives here (not in OrderService) because the
 * dependency runs one way — OrderModule imports TableModule to validate a
 * submitted table, so TableModule must never import OrderModule back.
 */
@Injectable()
export class TableRepository {
  constructor(private readonly prisma: PrismaService) {}

  // ---------------------------------------------------------------- tables

  async create(
    input: TableCreateInput,
    tx?: Prisma.TransactionClient,
  ): Promise<TableRow> {
    const db = tx ?? this.prisma;
    return db.table.create({
      data: {
        userId: input.userId,
        label: input.label,
        // Derived here, never by a caller: the unique index and every lookup
        // use this key, so a forgotten normalisation would be a 500.
        labelKey: normalizeTableLabel(input.label),
        capacity: input.capacity,
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        ...(input.floorSectionId
          ? { floorSectionId: input.floorSectionId }
          : {}),
      },
    });
  }

  /** One table of this tenant, or null. A malformed id is absent, never a 500. */
  async findOwnedById(
    userId: string,
    id: string,
    tx?: Prisma.TransactionClient,
  ): Promise<TableRow | null> {
    const uid = toUuidOrNull(userId);
    const tid = toUuidOrNull(id);
    if (!uid || !tid) return null;
    const db = tx ?? this.prisma;
    return db.table.findFirst({ where: { id: tid, userId: uid } });
  }

  /**
   * The tenant's table carrying this label, by its normalised key. Used by the
   * duplicate check before a write; the unique index on the same key is what
   * closes the race.
   */
  async findByLabelKey(
    userId: string,
    label: string,
    tx?: Prisma.TransactionClient,
  ): Promise<TableRow | null> {
    const uid = toUuidOrNull(userId);
    const key = normalizeTableLabel(label);
    if (!uid || !key) return null;
    const db = tx ?? this.prisma;
    return db.table.findUnique({
      where: { userId_labelKey: { userId: uid, labelKey: key } },
    });
  }

  /** One page of the tenant's tables, by label, plus the filtered count. */
  async list(
    userId: string,
    opts: TableListOptions,
  ): Promise<{ items: TableRow[]; total: number }> {
    const uid = toUuidOrNull(userId);
    if (!uid) return { items: [], total: 0 };
    const sectionId = opts.floorSectionId
      ? toUuidOrNull(opts.floorSectionId)
      : undefined;
    // A malformed section filter matches nothing instead of widening to the
    // whole tenant.
    if (opts.floorSectionId && !sectionId) return { items: [], total: 0 };
    const search = opts.search?.trim();
    const where: Prisma.TableWhereInput = {
      userId: uid,
      ...(opts.isActive !== undefined ? { isActive: opts.isActive } : {}),
      ...(sectionId ? { floorSectionId: sectionId } : {}),
      ...(search
        ? { label: { contains: search, mode: 'insensitive' as const } }
        : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.table.findMany({
        where,
        orderBy: [{ label: 'asc' }, { id: 'asc' }],
        skip: opts.skip,
        take: opts.limit,
      }),
      this.prisma.table.count({ where }),
    ]);
    return { items, total };
  }

  /**
   * Updates one table of this tenant. `updateMany` keeps the ownership guard in
   * the same statement as the write; a foreign or unknown id matches nothing
   * and returns null. A unique collision is left to bubble (`P2002`) so the
   * service can translate it.
   */
  async update(
    userId: string,
    id: string,
    input: TableUpdateInput,
    tx?: Prisma.TransactionClient,
  ): Promise<TableRow | null> {
    const uid = toUuidOrNull(userId);
    const tid = toUuidOrNull(id);
    if (!uid || !tid) return null;
    const db = tx ?? this.prisma;
    const { count } = await db.table.updateMany({
      where: { id: tid, userId: uid },
      data: {
        ...(input.label !== undefined
          ? {
              label: input.label,
              labelKey: normalizeTableLabel(input.label),
            }
          : {}),
        ...(input.capacity !== undefined ? { capacity: input.capacity } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        ...(input.floorSectionId !== undefined
          ? { floorSectionId: input.floorSectionId }
          : {}),
      },
    });
    if (count === 0) return null;
    return db.table.findFirst({ where: { id: tid, userId: uid } });
  }

  /** Hard delete (orders keep the label as text, no FK). False when absent. */
  async delete(
    userId: string,
    id: string,
    tx?: Prisma.TransactionClient,
  ): Promise<boolean> {
    const uid = toUuidOrNull(userId);
    const tid = toUuidOrNull(id);
    if (!uid || !tid) return false;
    const db = tx ?? this.prisma;
    const { count } = await db.table.deleteMany({
      where: { id: tid, userId: uid },
    });
    return count > 0;
  }

  // -------------------------------------------------------------- occupancy

  /**
   * Open orders per table label for one tenant, keyed by
   * `normalizeTableLabel`.
   *
   * "Open" is `activeOrderStatuses()`: the complement of the final statuses
   * from `order-status.ts`. A cancelled or completed order therefore stops
   * counting the moment its status moves, with no release write at all.
   */
  async activeOrderCountsByLabel(
    userId: string,
    labels: readonly string[],
  ): Promise<Map<string, number>> {
    const uid = toUuidOrNull(userId);
    const stored = [...new Set(labels.map((label) => label.trim()))].filter(
      Boolean,
    );
    if (!uid || stored.length === 0) return new Map();
    const rows = await this.prisma.order.groupBy({
      by: ['table'],
      where: {
        userId: uid,
        status: { in: activeOrderStatuses() },
        table: { in: stored },
      },
      _count: { _all: true },
    });
    const counts = new Map<string, number>();
    for (const row of rows) {
      const key = normalizeTableLabel(row.table);
      counts.set(key, (counts.get(key) ?? 0) + row._count._all);
    }
    return counts;
  }

  /**
   * Tables of the tenant whose table window is held RIGHT NOW by a
   * non-cancelled reservation (#278): `startsAt <= now < endsAt`.
   *
   * Additive to occupancy, never a replacement: an open order still makes a
   * table `occupied`, and this independent flag says a booking also holds it.
   * The status list is the same one the overlap guard blocks on, so the two
   * can never disagree; a booking for next month does not flag the table
   * today. One grouped query serves the whole page.
   */
  async reservedTableIds(
    userId: string,
    tableIds: readonly string[],
    now: Date = new Date(),
  ): Promise<Set<string>> {
    const uid = toUuidOrNull(userId);
    const ids = [
      ...new Set(
        tableIds
          .map((id) => toUuidOrNull(id))
          .filter((id): id is string => id !== null),
      ),
    ];
    if (!uid || ids.length === 0) return new Set();
    const rows = await this.prisma.reservation.groupBy({
      by: ['tableId'],
      where: {
        userId: uid,
        tableId: { in: ids },
        status: { in: blockingReservationStatuses() },
        // Half-open window contains `now`: started already, not ended yet.
        startsAt: { lte: now },
        endsAt: { gt: now },
      },
    });
    return new Set(
      rows.map((row) => row.tableId).filter((id): id is string => id !== null),
    );
  }

  // ---------------------------------------------------- order table lookup

  /** How many ACTIVE tables the tenant has mapped. */
  async countActiveForTenant(
    userId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<number> {
    const uid = toUuidOrNull(userId);
    if (!uid) return 0;
    const db = tx ?? this.prisma;
    return db.table.count({ where: { userId: uid, isActive: true } });
  }

  /**
   * An ACTIVE table of this tenant named by `value`, either its label
   * (through the normalised key) or its UUID. Inactive and foreign tables are
   * absent.
   */
  async findActiveByLabelOrId(
    userId: string,
    value: string,
  ): Promise<TableRow | null> {
    const uid = toUuidOrNull(userId);
    const text = value.trim();
    if (!uid || !text) return null;
    const id = toUuidOrNull(text);
    return this.prisma.table.findFirst({
      where: {
        userId: uid,
        isActive: true,
        OR: [{ labelKey: normalizeTableLabel(text) }, ...(id ? [{ id }] : [])],
      },
      orderBy: [{ label: 'asc' }, { id: 'asc' }],
    });
  }

  /**
   * Open orders naming one table label (case-insensitive, because an order's
   * table string predates canonical labels). A rename or delete that would
   * orphan them is refused by the service.
   */
  async countActiveOrdersByLabel(
    userId: string,
    label: string,
    tx?: Prisma.TransactionClient,
  ): Promise<number> {
    const uid = toUuidOrNull(userId);
    const text = label.trim();
    if (!uid || !text) return 0;
    const db = tx ?? this.prisma;
    return db.order.count({
      where: {
        userId: uid,
        status: { in: activeOrderStatuses() },
        table: { equals: text, mode: 'insensitive' },
      },
    });
  }

  // --------------------------------------------------------- floor sections

  async createFloorSection(
    input: FloorSectionCreateInput,
    tx?: Prisma.TransactionClient,
  ): Promise<FloorSectionRow> {
    const db = tx ?? this.prisma;
    return db.floorSection.create({
      data: {
        userId: input.userId,
        name: input.name,
        ...(input.sortOrder !== undefined
          ? { sortOrder: input.sortOrder }
          : {}),
      },
    });
  }

  async findOwnedFloorSectionById(
    userId: string,
    id: string,
    tx?: Prisma.TransactionClient,
  ): Promise<FloorSectionRow | null> {
    const uid = toUuidOrNull(userId);
    const sid = toUuidOrNull(id);
    if (!uid || !sid) return null;
    const db = tx ?? this.prisma;
    return db.floorSection.findFirst({ where: { id: sid, userId: uid } });
  }

  async listFloorSections(
    userId: string,
    opts: FloorSectionListOptions,
  ): Promise<{ items: FloorSectionRow[]; total: number }> {
    const uid = toUuidOrNull(userId);
    if (!uid) return { items: [], total: 0 };
    const search = opts.search?.trim();
    const where: Prisma.FloorSectionWhereInput = {
      userId: uid,
      ...(search
        ? { name: { contains: search, mode: 'insensitive' as const } }
        : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.floorSection.findMany({
        where,
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
        skip: opts.skip,
        take: opts.limit,
      }),
      this.prisma.floorSection.count({ where }),
    ]);
    return { items, total };
  }

  async updateFloorSection(
    userId: string,
    id: string,
    input: FloorSectionUpdateInput,
    tx?: Prisma.TransactionClient,
  ): Promise<FloorSectionRow | null> {
    const uid = toUuidOrNull(userId);
    const sid = toUuidOrNull(id);
    if (!uid || !sid) return null;
    const db = tx ?? this.prisma;
    const { count } = await db.floorSection.updateMany({
      where: { id: sid, userId: uid },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.sortOrder !== undefined
          ? { sortOrder: input.sortOrder }
          : {}),
      },
    });
    if (count === 0) return null;
    return db.floorSection.findFirst({ where: { id: sid, userId: uid } });
  }

  /** Hard delete; the FK turns its tables' `floorSectionId` to NULL. */
  async deleteFloorSection(
    userId: string,
    id: string,
    tx?: Prisma.TransactionClient,
  ): Promise<boolean> {
    const uid = toUuidOrNull(userId);
    const sid = toUuidOrNull(id);
    if (!uid || !sid) return false;
    const db = tx ?? this.prisma;
    const { count } = await db.floorSection.deleteMany({
      where: { id: sid, userId: uid },
    });
    return count > 0;
  }
}
