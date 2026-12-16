import { randomUUID } from 'crypto';
import { KitchenRepository } from './kitchen.repository';

const ownerId = randomUUID();
const stationId = randomUUID();

function setup() {
  const order = {
    findMany: jest.fn().mockResolvedValue([]),
    count: jest.fn().mockResolvedValue(0),
  };
  const prisma = { order };
  const repository = new KitchenRepository(prisma as never);
  return { repository, order };
}

/** The single argument of the first call to a mock. */
function firstArg(mock: jest.Mock): Record<string, unknown> {
  return (mock.mock.calls[0] as unknown as unknown[])[0] as Record<
    string,
    unknown
  >;
}

describe('KitchenRepository', () => {
  it('reads one tenant, only the kitchen statuses, oldest ticket first', async () => {
    const { repository, order } = setup();

    await repository.findQueue(ownerId, { skip: 0, take: 20 });

    const args = firstArg(order.findMany);
    expect(args.where).toEqual({
      userId: ownerId,
      status: { in: ['confirmed', 'preparing', 'ready'] },
    });
    expect(args.orderBy).toEqual([{ createdAt: 'asc' }, { id: 'asc' }]);
    expect(args.take).toBe(20);
    // The projection never carries prices, phone or the tracking token.
    // `toMatchObject` matches nested objects as subsets, so no nested
    // `expect.objectContaining` (which is typed `any` and trips the lint rule).
    expect(args.select).toMatchObject({
      id: true,
      orderNumber: true,
      items: { orderBy: { sortOrder: 'asc' } },
      statusHistory: { select: { to: true, at: true } },
    });
    expect(firstArg(order.count)).toEqual({ where: args.where });
  });

  it('narrows to orders with a line routed to the station', async () => {
    const { repository, order } = setup();

    await repository.findQueue(ownerId, { stationId, skip: 0, take: 20 });

    expect(firstArg(order.findMany).where).toMatchObject({
      items: { some: { menuItem: { stationId } } },
    });
  });

  it('matches nothing for a malformed station filter instead of widening', async () => {
    const { repository, order } = setup();

    await expect(
      repository.findQueue(ownerId, { stationId: 'nope', skip: 0, take: 20 }),
    ).resolves.toEqual({ orders: [], total: 0 });
    expect(order.findMany).not.toHaveBeenCalled();
  });

  it('reads nothing for a malformed tenant instead of querying', async () => {
    const { repository, order } = setup();

    await expect(
      repository.findQueue('nope', { skip: 0, take: 20 }),
    ).resolves.toEqual({ orders: [], total: 0 });
    expect(order.findMany).not.toHaveBeenCalled();
    expect(order.count).not.toHaveBeenCalled();
  });
});
