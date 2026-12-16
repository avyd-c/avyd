import { randomUUID } from 'crypto';
import { InventoryCountRepository } from './inventory-count.repository';

function delegate() {
  return {
    findFirst: jest.fn(),
    findMany: jest.fn(),
    create: jest.fn(),
    count: jest.fn(),
    updateMany: jest.fn(),
    deleteMany: jest.fn(),
  };
}

function setup() {
  const prisma = {
    inventoryCount: delegate(),
    inventoryCountLine: delegate(),
    inventoryItem: delegate(),
  };
  const repo = new InventoryCountRepository(prisma as never);
  return { repo, prisma };
}

const ownerId = randomUUID();

describe('InventoryCountRepository', () => {
  it('creates the count with its lines in one nested write', async () => {
    const { repo, prisma } = setup();
    const itemId = randomUUID();
    prisma.inventoryCount.create.mockResolvedValue({ id: 'c1', lines: [] });

    await repo.create({
      ownerId,
      notes: 'monthly',
      lines: [
        {
          itemId,
          itemNameSnapshot: 'Flour',
          baseUnit: 'g',
          systemQty: 100,
          countedQty: 98,
          variance: -2,
        },
      ],
    });

    expect(prisma.inventoryCount.create).toHaveBeenCalledWith({
      data: {
        ownerId,
        notes: 'monthly',
        lines: {
          create: [
            {
              itemId,
              itemNameSnapshot: 'Flour',
              baseUnit: 'g',
              systemQty: 100,
              countedQty: 98,
              variance: -2,
            },
          ],
        },
      },
      include: {
        lines: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
      },
    });
  });

  it('reads one count scoped to its tenant, malformed ids absent without a query', async () => {
    const { repo, prisma } = setup();
    const id = randomUUID();
    prisma.inventoryCount.findFirst.mockResolvedValue({ id, lines: [] });

    await repo.findOwnedById(ownerId, id);

    expect(prisma.inventoryCount.findFirst).toHaveBeenCalledWith({
      where: { id, ownerId },
      include: {
        lines: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
      },
    });

    await expect(repo.findOwnedById(ownerId, 'not-a-uuid')).resolves.toBeNull();
    expect(prisma.inventoryCount.findFirst).toHaveBeenCalledTimes(1);
  });

  it('runs the read on the caller transaction when one is given', async () => {
    const { repo } = setup();
    const id = randomUUID();
    const tx = {
      inventoryCount: { findFirst: jest.fn().mockResolvedValue(null) },
    };

    await repo.findOwnedById(ownerId, id, tx as never);

    expect(tx.inventoryCount.findFirst).toHaveBeenCalledTimes(1);
  });

  it('lists one bounded page of the tenant, newest first', async () => {
    const { repo, prisma } = setup();
    prisma.inventoryCount.findMany.mockResolvedValue([{ id: 'c1' }]);
    prisma.inventoryCount.count.mockResolvedValue(1);

    const out = await repo.list(ownerId, {
      status: 'draft',
      skip: 20,
      limit: 10,
    });

    expect(prisma.inventoryCount.findMany).toHaveBeenCalledWith({
      where: { ownerId, status: 'draft' },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: 20,
      take: 10,
      include: {
        lines: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
      },
    });
    expect(prisma.inventoryCount.count).toHaveBeenCalledWith({
      where: { ownerId, status: 'draft' },
    });
    expect(out).toEqual({ items: [{ id: 'c1' }], total: 1 });
  });

  it('claims a lifecycle transition only from the allowed statuses of this tenant', async () => {
    const { repo, prisma } = setup();
    const id = randomUUID();
    prisma.inventoryCount.updateMany.mockResolvedValue({ count: 1 });

    const claimed = await repo.claimStatus(ownerId, id, ['counted'], {
      status: 'approved',
    });

    expect(claimed).toBe(1);
    expect(prisma.inventoryCount.updateMany).toHaveBeenCalledWith({
      where: { id, ownerId, status: { in: ['counted'] } },
      data: { status: 'approved' },
    });
  });

  it('updates a line only inside its own draft count', async () => {
    const { repo, prisma } = setup();
    const countId = randomUUID();
    const lineId = randomUUID();
    prisma.inventoryCountLine.updateMany.mockResolvedValue({ count: 1 });

    await expect(
      repo.updateDraftLine(ownerId, countId, lineId, {
        countedQty: 5,
        variance: -2,
      }),
    ).resolves.toBe(true);

    expect(prisma.inventoryCountLine.updateMany).toHaveBeenCalledWith({
      where: {
        id: lineId,
        countId,
        count: { ownerId, status: 'draft' },
      },
      data: { countedQty: 5, variance: -2 },
    });
  });

  it('deletes only a draft of this tenant', async () => {
    const { repo, prisma } = setup();
    const id = randomUUID();
    prisma.inventoryCount.deleteMany.mockResolvedValue({ count: 1 });

    await expect(repo.deleteDraft(ownerId, id)).resolves.toBe(true);

    expect(prisma.inventoryCount.deleteMany).toHaveBeenCalledWith({
      where: { id, ownerId, status: 'draft' },
    });
  });

  it('finds an item of this tenant, hiding soft-deleted rows', async () => {
    const { repo, prisma } = setup();
    const itemId = randomUUID();
    prisma.inventoryItem.findFirst.mockResolvedValue({ id: itemId });

    await repo.findOwnedItem(ownerId, itemId);

    expect(prisma.inventoryItem.findFirst).toHaveBeenCalledWith({
      where: { id: itemId, userId: ownerId, isDeleted: false },
      select: {
        id: true,
        name: true,
        baseUnit: true,
        currentStock: true,
      },
    });

    await expect(repo.findOwnedItem(ownerId, 'nope')).resolves.toBeNull();
    expect(prisma.inventoryItem.findFirst).toHaveBeenCalledTimes(1);
  });
});
