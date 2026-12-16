import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { toUuidOrNull } from '../../common/utils/uuid';
import { KITCHEN_ORDER_STATUSES } from '../kitchen-timing';

/**
 * Exactly what one kitchen ticket renders: the order header, its lines with
 * the station each is routed to, and the status history the elapsed timer is
 * computed from. No prices, no customer phone, no tracking token - a kitchen
 * screen has no use for them.
 */
const KITCHEN_ORDER_SELECT = {
  id: true,
  orderNumber: true,
  type: true,
  table: true,
  customerName: true,
  status: true,
  createdAt: true,
  items: {
    orderBy: { sortOrder: 'asc' as const },
    select: {
      id: true,
      menuItemId: true,
      nameSnapshot: true,
      qty: true,
      menuItem: {
        select: { stationId: true, station: { select: { name: true } } },
      },
    },
  },
  statusHistory: {
    orderBy: [{ at: 'asc' as const }, { id: 'asc' as const }],
    select: { to: true, at: true },
  },
} satisfies Prisma.OrderSelect;

export type KitchenOrderRow = Prisma.OrderGetPayload<{
  select: typeof KITCHEN_ORDER_SELECT;
}>;

export interface KitchenQueueFilter {
  /** Only orders with a line routed here; the service also trims the lines. */
  stationId?: string;
  skip: number;
  take: number;
}

/**
 * Prisma access for the kitchen queue (#203).
 *
 * Pure query layer: tenant scoping is part of the `where`, never a read
 * followed by a check, and the status filter is the kitchen's own vocabulary.
 */
@Injectable()
export class KitchenRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * One page of the tenant's kitchen queue, oldest first (a kitchen works the
   * tickets in arrival order), plus the count for the same filter.
   */
  async findQueue(
    ownerId: string,
    filter: KitchenQueueFilter,
  ): Promise<{ orders: KitchenOrderRow[]; total: number }> {
    const uid = toUuidOrNull(ownerId);
    if (!uid) return { orders: [], total: 0 };
    // A malformed station filter matches nothing; it must never widen to the
    // whole queue (the DTO already 400s it on the wire).
    const stationId =
      filter.stationId === undefined
        ? undefined
        : toUuidOrNull(filter.stationId);
    if (filter.stationId !== undefined && !stationId) {
      return { orders: [], total: 0 };
    }
    const where: Prisma.OrderWhereInput = {
      userId: uid,
      status: { in: [...KITCHEN_ORDER_STATUSES] },
      ...(stationId ? { items: { some: { menuItem: { stationId } } } } : {}),
    };
    const [orders, total] = await Promise.all([
      this.prisma.order.findMany({
        where,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        skip: filter.skip,
        take: filter.take,
        select: KITCHEN_ORDER_SELECT,
      }),
      this.prisma.order.count({ where }),
    ]);
    return { orders, total };
  }
}
