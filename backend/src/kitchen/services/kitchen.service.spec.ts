import { BadRequestException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { KitchenService } from './kitchen.service';

const ownerId = randomUUID();
const now = new Date('2026-12-16T10:10:00.000Z');
const stationA = randomUUID();
const stationB = randomUUID();

/** One order line with the station it is routed to. */
function line(overrides: Record<string, unknown> = {}) {
  return {
    id: randomUUID(),
    menuItemId: randomUUID(),
    nameSnapshot: 'برگر',
    qty: 2,
    menuItem: { stationId: null, station: null },
    ...overrides,
  };
}

/** One selected kitchen order row. */
function orderRow(overrides: Record<string, unknown> = {}) {
  return {
    id: randomUUID(),
    orderNumber: 'A-1001',
    type: 'dine_in',
    table: 'T-4',
    customerName: 'علی',
    status: 'preparing',
    createdAt: new Date('2026-12-16T10:00:00.000Z'),
    items: [] as Record<string, unknown>[],
    statusHistory: [] as Record<string, unknown>[],
    ...overrides,
  };
}

function setup() {
  const kitchenRepo = {
    findQueue: jest.fn().mockResolvedValue({ orders: [], total: 0 }),
  };
  const orderService = { changeKitchenStatus: jest.fn() };
  const service = new KitchenService(
    kitchenRepo as never,
    orderService as never,
  );
  return { service, kitchenRepo, orderService };
}

function query(overrides: Record<string, unknown> = {}) {
  return { pageNumber: 1, pageSize: 20, ...overrides } as never;
}

describe('KitchenService', () => {
  beforeEach(() => {
    jest.useFakeTimers({ now });
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  describe('listQueue', () => {
    it('measures elapsed time from the status history on the server clock', async () => {
      const { service, kitchenRepo } = setup();
      kitchenRepo.findQueue.mockResolvedValue({
        orders: [
          orderRow({
            statusHistory: [
              { to: 'confirmed', at: new Date('2026-12-16T10:01:00.000Z') },
              { to: 'preparing', at: new Date('2026-12-16T10:04:00.000Z') },
            ],
          }),
        ],
        total: 1,
      });

      const res = await service.listQueue(ownerId, query());

      // 9 minutes since the ticket reached the kitchen, not 6 since the last
      // move, and not anything a client sent: the DTO carries no clock.
      expect(res.items[0]).toMatchObject({
        kitchenEnteredAt: '2026-12-16T10:01:00.000Z',
        elapsedSeconds: 540,
      });
    });

    it('falls back to the creation time when a legacy order has no history', async () => {
      const { service, kitchenRepo } = setup();
      kitchenRepo.findQueue.mockResolvedValue({
        orders: [orderRow({ createdAt: new Date('2026-12-16T10:05:00.000Z') })],
        total: 1,
      });

      const res = await service.listQueue(ownerId, query());

      expect(res.items[0]).toMatchObject({
        kitchenEnteredAt: '2026-12-16T10:05:00.000Z',
        elapsedSeconds: 300,
      });
    });

    it('measures every ticket of a page against the same now', async () => {
      const { service, kitchenRepo } = setup();
      kitchenRepo.findQueue.mockResolvedValue({
        orders: [
          orderRow({
            statusHistory: [
              { to: 'confirmed', at: new Date('2026-12-16T10:01:00.000Z') },
            ],
          }),
          orderRow({
            statusHistory: [
              { to: 'confirmed', at: new Date('2026-12-16T10:03:00.000Z') },
            ],
          }),
        ],
        total: 2,
      });

      const res = await service.listQueue(ownerId, query());

      expect(res.items.map((item) => item.elapsedSeconds)).toEqual([540, 420]);
      // 9 min vs 7 min: the 2-minute gap is exactly the difference between the
      // two entry times, so both were measured against one `now`.
      expect(
        new Date(res.items[1].kitchenEnteredAt).getTime() -
          new Date(res.items[0].kitchenEnteredAt).getTime(),
      ).toBe((540 - 420) * 1000);
    });

    it('pages from the DTO bounds', async () => {
      const { service, kitchenRepo } = setup();

      await service.listQueue(ownerId, query({ pageNumber: 3, pageSize: 10 }));

      expect(kitchenRepo.findQueue).toHaveBeenCalledWith(ownerId, {
        stationId: undefined,
        skip: 20,
        take: 10,
      });
    });

    it('keeps only the station’s lines when a station filter is given', async () => {
      const { service, kitchenRepo } = setup();
      kitchenRepo.findQueue.mockResolvedValue({
        orders: [
          orderRow({
            items: [
              line({
                menuItem: {
                  stationId: stationA,
                  station: { name: 'Grill' },
                },
              }),
              line({
                menuItem: {
                  stationId: stationB,
                  station: { name: 'Bar' },
                },
              }),
              line(),
            ],
          }),
        ],
        total: 1,
      });

      const res = await service.listQueue(
        ownerId,
        query({ stationId: stationA }),
      );

      expect(kitchenRepo.findQueue).toHaveBeenCalledWith(
        ownerId,
        expect.objectContaining({ stationId: stationA }),
      );
      expect(res.items[0].items).toHaveLength(1);
      expect(res.items[0].items[0]).toMatchObject({
        stationId: stationA,
        stationName: 'Grill',
      });
    });

    it('shows every line, routed or not, without a station filter', async () => {
      const { service, kitchenRepo } = setup();
      kitchenRepo.findQueue.mockResolvedValue({
        orders: [
          orderRow({
            items: [
              line({
                menuItem: { stationId: stationA, station: { name: 'Grill' } },
              }),
              line(),
            ],
          }),
        ],
        total: 1,
      });

      const res = await service.listQueue(ownerId, query());

      expect(res.items[0].items).toHaveLength(2);
      expect(res.items[0].items[1]).toMatchObject({
        stationId: null,
        stationName: null,
      });
    });
  });

  describe('markReady', () => {
    it('delegates the only allowed move with the calling employee', async () => {
      const { service, orderService } = setup();
      const orderId = randomUUID();
      const employeeId = randomUUID();
      orderService.changeKitchenStatus.mockResolvedValue({ id: orderId });

      await service.markReady(
        ownerId,
        { orderId, to: 'ready' } as never,
        employeeId,
        'req-1',
      );

      expect(orderService.changeKitchenStatus).toHaveBeenCalledWith(
        ownerId,
        orderId,
        undefined,
        employeeId,
        'req-1',
      );
    });

    it('refuses a cancel or any other target without touching the order', async () => {
      const { service, orderService } = setup();

      for (const to of ['cancelled', 'served', 'completed', 'preparing']) {
        await expect(
          service.markReady(ownerId, { orderId: randomUUID(), to } as never),
        ).rejects.toThrow(BadRequestException);
      }

      expect(orderService.changeKitchenStatus).not.toHaveBeenCalled();
    });
  });
});
