import { BadRequestException, Injectable } from '@nestjs/common';
import { OrderService } from '../../order/services/order.service';
import { ListKitchenOrdersDto } from '../dto/list-kitchen-orders.dto';
import { KitchenStatusDto } from '../dto/kitchen-status.dto';
import { kitchenElapsedSeconds, kitchenEnteredAt } from '../kitchen-timing';
import { KitchenRepository } from './kitchen.repository';
import type { KitchenOrderRow } from './kitchen.repository';

/** One order line on a kitchen ticket (#203). */
export interface KitchenOrderItemView {
  id: string;
  menuItemId: string | null;
  name: string;
  qty: number;
  /** Null for an unrouted item: it belongs to no station. */
  stationId: string | null;
  stationName: string | null;
}

/** One kitchen ticket (#203). */
export interface KitchenOrderView {
  id: string;
  orderNumber: string;
  type: string;
  table: string;
  customerName: string;
  status: string;
  /** When the ticket reached the kitchen (earliest kitchen status entry). */
  kitchenEnteredAt: string;
  /** Server-computed seconds since `kitchenEnteredAt`; never from a client clock. */
  elapsedSeconds: number;
  items: KitchenOrderItemView[];
}

/** The queue page plus the server clock it was measured on (#203). */
export interface KitchenQueueResponse {
  /** ISO 8601 server time at which every elapsed value was computed. */
  serverTime: string;
  items: KitchenOrderView[];
  total: number;
}

/**
 * Kitchen display orchestration (#203).
 *
 * The read is a tenant-scoped projection of the order table; the only write is
 * the `preparing → ready` move, delegated to `OrderService` so it shares the
 * order flow's compare-and-set, status history, audit trail and exactly-once
 * ready push. A kitchen token has no route to cancel an order or touch its
 * payment.
 */
@Injectable()
export class KitchenService {
  constructor(
    private readonly kitchenRepo: KitchenRepository,
    private readonly orderService: OrderService,
  ) {}

  async listQueue(
    ownerId: string,
    query: ListKitchenOrdersDto,
  ): Promise<KitchenQueueResponse> {
    const { orders, total } = await this.kitchenRepo.findQueue(ownerId, {
      stationId: query.stationId,
      skip: (query.pageNumber - 1) * query.pageSize,
      take: query.pageSize,
    });
    // ONE server timestamp for the whole page: two tickets read in the same
    // response must not disagree about "now" because the mapping took time.
    const now = new Date();
    return {
      serverTime: now.toISOString(),
      items: orders.map((order) => this.toView(order, now, query.stationId)),
      total,
    };
  }

  /**
   * Marks one order ready. The target is fixed: the DTO already refuses
   * anything else, and this repeats the rule for a direct caller, so a cancel
   * or a payment move can never travel through the kitchen route.
   */
  async markReady(
    ownerId: string,
    dto: KitchenStatusDto,
    actorId?: string,
    requestId?: string,
  ) {
    if (dto.to !== 'ready') {
      throw new BadRequestException('order.invalid_status_transition');
    }
    return this.orderService.changeKitchenStatus(
      ownerId,
      dto.orderId,
      dto.note,
      actorId,
      requestId,
    );
  }

  private toView(
    order: KitchenOrderRow,
    now: Date,
    stationId?: string,
  ): KitchenOrderView {
    const enteredAt = kitchenEnteredAt(order.statusHistory, order.createdAt);
    return {
      id: order.id,
      orderNumber: order.orderNumber,
      type: order.type,
      table: order.table,
      customerName: order.customerName,
      status: order.status,
      kitchenEnteredAt: enteredAt.toISOString(),
      elapsedSeconds: kitchenElapsedSeconds(enteredAt, now),
      // A station screen shows only the lines it is responsible for; an
      // unrouted line stays on the whole-queue view.
      items: order.items
        .filter((line) => !stationId || line.menuItem?.stationId === stationId)
        .map((line) => ({
          id: line.id,
          menuItemId: line.menuItemId ?? null,
          name: line.nameSnapshot,
          qty: line.qty,
          stationId: line.menuItem?.stationId ?? null,
          stationName: line.menuItem?.station?.name ?? null,
        })),
    };
  }
}
