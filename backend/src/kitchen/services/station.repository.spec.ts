import { randomUUID } from 'crypto';
import { StationRepository } from './station.repository';

const ownerId = randomUUID();

function setup() {
  const station = {
    create: jest.fn(),
    findFirst: jest.fn(),
    findMany: jest.fn().mockResolvedValue([]),
    count: jest.fn().mockResolvedValue(0),
    updateMany: jest.fn(),
    findUnique: jest.fn(),
    deleteMany: jest.fn(),
  };
  const item = {
    findFirst: jest.fn(),
    updateMany: jest.fn(),
  };
  const prisma = { station, item };
  const repository = new StationRepository(prisma as never);
  return { repository, station, item };
}

/** The single argument of the first call to a mock. */
function firstArg(mock: jest.Mock): Record<string, unknown> {
  return (mock.mock.calls[0] as unknown as unknown[])[0] as Record<
    string,
    unknown
  >;
}

describe('StationRepository', () => {
  it('writes the tenant and drops unset optional columns', async () => {
    const { repository, station } = setup();
    station.create.mockResolvedValue({ id: randomUUID() });

    await repository.create({ ownerId, name: 'Grill' });

    expect(firstArg(station.create)).toEqual({
      data: { ownerId, name: 'Grill' },
    });
  });

  it('scopes the read to the tenant and counts routed items', async () => {
    const { repository, station } = setup();
    const id = randomUUID();
    station.findFirst.mockResolvedValue(null);

    await repository.findOwnedById(ownerId, id);

    expect(firstArg(station.findFirst)).toMatchObject({
      where: { id, ownerId },
      include: { _count: { select: { items: true } } },
    });
  });

  it('treats a malformed id as absent without querying', async () => {
    const { repository, station } = setup();

    await expect(repository.findOwnedById(ownerId, 'nope')).resolves.toBeNull();
    expect(station.findFirst).not.toHaveBeenCalled();
  });

  it('probes an exact name inside the tenant', async () => {
    const { repository, station } = setup();
    station.findFirst.mockResolvedValue(null);

    await repository.findOwnedByName(ownerId, 'Grill');

    expect(firstArg(station.findFirst)).toEqual({
      where: { ownerId, name: 'Grill' },
    });
  });

  it('short-circuits an empty name or malformed owner without querying', async () => {
    const { repository, station } = setup();

    await expect(repository.findOwnedByName(ownerId, '')).resolves.toBeNull();
    await expect(
      repository.findOwnedByName('nope', 'Grill'),
    ).resolves.toBeNull();
    expect(station.findFirst).not.toHaveBeenCalled();
  });

  it('lists one tenant, ordered for the board', async () => {
    const { repository, station } = setup();

    await repository.list(ownerId, { isActive: true, skip: 20, limit: 10 });

    expect(firstArg(station.findMany)).toMatchObject({
      where: { ownerId, isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
      skip: 20,
      take: 10,
    });
    expect(firstArg(station.count)).toEqual({
      where: { ownerId, isActive: true },
    });
  });

  it('updates only inside the tenant and reports a lost row as null', async () => {
    const { repository, station } = setup();
    const id = randomUUID();
    station.updateMany.mockResolvedValue({ count: 0 });

    await expect(
      repository.update(ownerId, id, { name: 'Bar' }),
    ).resolves.toBeNull();

    expect(firstArg(station.updateMany)).toMatchObject({
      where: { id, ownerId },
      data: { name: 'Bar' },
    });
    // Nothing moved: no follow-up read of another tenant's row.
    expect(station.findUnique).not.toHaveBeenCalled();
  });

  it('reads the updated row back with its routed-item count', async () => {
    const { repository, station } = setup();
    const id = randomUUID();
    const row = {
      id,
      ownerId,
      name: 'Bar',
      isActive: true,
      sortOrder: 0,
      createdAt: new Date('2026-12-16T10:00:00.000Z'),
      updatedAt: new Date('2026-12-16T10:05:00.000Z'),
      _count: { items: 2 },
    };
    station.updateMany.mockResolvedValue({ count: 1 });
    station.findUnique.mockResolvedValue(row);

    await expect(repository.update(ownerId, id, { name: 'Bar' })).resolves.toBe(
      row,
    );
    expect(station.findUnique).toHaveBeenCalledWith({
      where: { id },
      include: { _count: { select: { items: true } } },
    });
  });

  it('deletes only inside the tenant', async () => {
    const { repository, station } = setup();
    const id = randomUUID();
    station.deleteMany.mockResolvedValue({ count: 1 });

    await expect(repository.delete(ownerId, id)).resolves.toBe(true);
    expect(firstArg(station.deleteMany)).toEqual({ where: { id, ownerId } });
  });

  it('reads an item through its menu ownership chain', async () => {
    const { repository, item } = setup();
    const itemId = randomUUID();
    item.findFirst.mockResolvedValue(null);

    await repository.findOwnedItem(ownerId, itemId);

    expect(firstArg(item.findFirst)).toMatchObject({
      where: { id: itemId, category: { menu: { userId: ownerId } } },
      select: { id: true, stationId: true },
    });
  });

  it('writes the single station column with ownership in the where', async () => {
    const { repository, item } = setup();
    const itemId = randomUUID();
    const stationId = randomUUID();
    item.updateMany.mockResolvedValue({ count: 1 });

    await expect(
      repository.assignItem(ownerId, itemId, stationId),
    ).resolves.toBe(true);
    expect(firstArg(item.updateMany)).toEqual({
      where: { id: itemId, category: { menu: { userId: ownerId } } },
      data: { stationId },
    });
  });
});
