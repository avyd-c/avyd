import { randomUUID } from 'crypto';
import { PurchaseOrderRepository } from './purchase-order.repository';

const ownerId = randomUUID();

function delegate() {
  return {
    findFirst: jest.fn(),
    findMany: jest.fn(),
    count: jest.fn(),
    create: jest.fn(),
    updateMany: jest.fn(),
    deleteMany: jest.fn(),
  };
}

function setup() {
  const tx = {
    $queryRaw: jest.fn(),
    $executeRaw: jest.fn(),
    purchaseOrder: delegate(),
    purchaseOrderItem: { findMany: jest.fn() },
    purchaseOrderReceipt: {
      create: jest.fn(),
      update: jest.fn(),
      findUnique: jest.fn(),
    },
  };
  const prisma = {
    purchaseOrder: delegate(),
    inventoryItem: { findFirst: jest.fn() },
    purchaseOrderReceipt: { findUnique: jest.fn() },
  };
  const repository = new PurchaseOrderRepository(prisma as never);
  return { repository, prisma, tx };
}

describe('PurchaseOrderRepository', () => {
  describe('findOwnedById', () => {
    it('keeps the tenant in the where clause and loads the ordered lines', async () => {
      const { repository, prisma } = setup();
      const id = randomUUID();
      prisma.purchaseOrder.findFirst.mockResolvedValue({ id });

      await repository.findOwnedById(ownerId, id);

      expect(prisma.purchaseOrder.findFirst).toHaveBeenCalledWith({
        where: { id, ownerId },
        include: { items: { orderBy: { sortOrder: 'asc' } } },
      });
    });

    it('treats a malformed id as absent instead of querying', async () => {
      const { repository, prisma } = setup();

      await expect(
        repository.findOwnedById(ownerId, 'not-a-uuid'),
      ).resolves.toBeNull();
      expect(prisma.purchaseOrder.findFirst).not.toHaveBeenCalled();
    });
  });

  describe('claimStatus', () => {
    it('makes the expected status part of the write (the atomic gate)', async () => {
      const { repository, prisma } = setup();
      const id = randomUUID();
      prisma.purchaseOrder.updateMany.mockResolvedValue({ count: 1 });

      await expect(
        repository.claimStatus(ownerId, id, ['draft'], { status: 'approved' }),
      ).resolves.toBe(1);
      expect(prisma.purchaseOrder.updateMany).toHaveBeenCalledWith({
        where: { id, ownerId, status: { in: ['draft'] } },
        data: { status: 'approved' },
      });
    });
  });

  describe('updateDraftHeader', () => {
    it('only matches a draft of the tenant', async () => {
      const { repository, prisma } = setup();
      const id = randomUUID();
      prisma.purchaseOrder.updateMany.mockResolvedValue({ count: 0 });

      await expect(
        repository.updateDraftHeader(ownerId, id, { notes: 'x' }),
      ).resolves.toBeNull();
      expect(prisma.purchaseOrder.updateMany).toHaveBeenCalledWith({
        where: { id, ownerId, status: 'draft' },
        data: { notes: 'x' },
      });
    });
  });

  describe('findInventoryItem', () => {
    it('scopes the item probe to the tenant and hides soft-deleted rows', async () => {
      const { repository, prisma } = setup();
      const itemId = randomUUID();
      prisma.inventoryItem.findFirst.mockResolvedValue({ id: itemId });

      await repository.findInventoryItem(ownerId, itemId);

      expect(prisma.inventoryItem.findFirst).toHaveBeenCalledWith({
        where: { id: itemId, userId: ownerId, isDeleted: false },
        select: { id: true, name: true, baseUnit: true },
      });
    });
  });

  describe('lockPurchaseOrder', () => {
    it('takes the row lock before any quantity is read', async () => {
      const { repository, tx } = setup();
      const id = randomUUID();
      tx.$queryRaw.mockResolvedValue([{ id }]);

      await repository.lockPurchaseOrder(id, tx as never);

      const [strings, ...values] = tx.$queryRaw.mock.calls[0] as [
        TemplateStringsArray,
        ...unknown[],
      ];
      expect(strings.join('?')).toContain('FOR UPDATE');
      expect(values).toEqual([id]);
    });
  });

  describe('incrementReceived', () => {
    it('guards the increment so received never exceeds ordered', async () => {
      const { repository, tx } = setup();
      const lineId = randomUUID();
      tx.$executeRaw.mockResolvedValue(1);

      await expect(
        repository.incrementReceived(lineId, 6, tx as never),
      ).resolves.toBe(1);

      const [strings, ...values] = tx.$executeRaw.mock.calls[0] as [
        TemplateStringsArray,
        ...unknown[],
      ];
      const sql = strings.join('?');
      expect(sql).toContain('"receivedQty" + ? <= "orderedQty"');
      // SET qty, WHERE line id, WHERE qty guard.
      expect(values).toEqual([6, lineId, 6]);
    });
  });

  describe('findReceipt', () => {
    it('reads the replay key by its compound unique', async () => {
      const { repository, prisma } = setup();
      const orderId = randomUUID();
      prisma.purchaseOrderReceipt.findUnique.mockResolvedValue(null);

      await repository.findReceipt(orderId, 'delivery-1');

      expect(prisma.purchaseOrderReceipt.findUnique).toHaveBeenCalledWith({
        where: {
          purchaseOrderId_idempotencyKey: {
            purchaseOrderId: orderId,
            idempotencyKey: 'delivery-1',
          },
        },
      });
    });

    it('reads through the caller transaction when one is given', async () => {
      const { repository, prisma, tx } = setup();
      const orderId = randomUUID();
      tx.purchaseOrderReceipt.findUnique.mockResolvedValue(null);

      await repository.findReceipt(orderId, 'delivery-1', tx as never);

      expect(tx.purchaseOrderReceipt.findUnique).toHaveBeenCalledTimes(1);
      expect(prisma.purchaseOrderReceipt.findUnique).not.toHaveBeenCalled();
    });
  });

  describe('createReceipt', () => {
    it('claims the [order, key] pair inside the caller transaction', async () => {
      const { repository, tx } = setup();
      const orderId = randomUUID();
      tx.purchaseOrderReceipt.create.mockResolvedValue({ id: randomUUID() });

      await repository.createReceipt(orderId, 'delivery-1', tx as never);

      expect(tx.purchaseOrderReceipt.create).toHaveBeenCalledWith({
        data: { purchaseOrderId: orderId, idempotencyKey: 'delivery-1' },
      });
    });
  });

  describe('finishReceipt', () => {
    it('freezes the applied lines on the receipt row', async () => {
      const { repository, tx } = setup();
      const receiptId = randomUUID();
      const lines = [{ purchaseOrderItemId: randomUUID(), qty: 6 }];
      tx.purchaseOrderReceipt.update.mockResolvedValue({ id: receiptId });

      await repository.finishReceipt(receiptId, lines as never, tx as never);

      expect(tx.purchaseOrderReceipt.update).toHaveBeenCalledWith({
        where: { id: receiptId },
        data: { lines },
      });
    });
  });

  describe('list', () => {
    it('scopes the page to the tenant and applies the filters', async () => {
      const { repository, prisma } = setup();
      prisma.purchaseOrder.findMany.mockResolvedValue([]);
      prisma.purchaseOrder.count.mockResolvedValue(0);

      await repository.list(ownerId, {
        status: 'draft',
        skip: 10,
        limit: 5,
      });

      expect(prisma.purchaseOrder.findMany).toHaveBeenCalledWith({
        where: { ownerId, status: 'draft' },
        include: { items: { orderBy: { sortOrder: 'asc' } } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: 10,
        take: 5,
      });
      expect(prisma.purchaseOrder.count).toHaveBeenCalledWith({
        where: { ownerId, status: 'draft' },
      });
    });

    it('returns an empty page for a malformed tenant instead of querying', async () => {
      const { repository, prisma } = setup();

      await expect(
        repository.list('not-a-uuid', { skip: 0, limit: 10 }),
      ).resolves.toEqual({ items: [], total: 0 });
      expect(prisma.purchaseOrder.findMany).not.toHaveBeenCalled();
    });
  });

  describe('deleteDraft', () => {
    it('deletes only a draft of the tenant', async () => {
      const { repository, prisma } = setup();
      const id = randomUUID();
      prisma.purchaseOrder.deleteMany.mockResolvedValue({ count: 1 });

      await expect(repository.deleteDraft(ownerId, id)).resolves.toBe(true);
      expect(prisma.purchaseOrder.deleteMany).toHaveBeenCalledWith({
        where: { id, ownerId, status: 'draft' },
      });
    });

    it('reports a foreign id as not deleted', async () => {
      const { repository, prisma } = setup();
      prisma.purchaseOrder.deleteMany.mockResolvedValue({ count: 0 });

      await expect(repository.deleteDraft(ownerId, randomUUID())).resolves.toBe(
        false,
      );
    });
  });

  describe('listItems', () => {
    it('reads the lines of one order in their entered order', async () => {
      const { repository, tx } = setup();
      const orderId = randomUUID();
      tx.purchaseOrderItem.findMany.mockResolvedValue([]);

      await repository.listItems(orderId, tx as never);

      expect(tx.purchaseOrderItem.findMany).toHaveBeenCalledWith({
        where: { purchaseOrderId: orderId },
        orderBy: { sortOrder: 'asc' },
      });
    });
  });

  describe('updateStatus', () => {
    it('writes the recomputed status and the extra lifecycle fields', async () => {
      const { repository, tx } = setup();
      const orderId = randomUUID();
      const receivedAt = new Date('2026-01-03T00:00:00.000Z');
      tx.purchaseOrder.updateMany.mockResolvedValue({ count: 1 });

      await expect(
        repository.updateStatus(
          orderId,
          'received',
          { receivedAt },
          tx as never,
        ),
      ).resolves.toBe(1);
      expect(tx.purchaseOrder.updateMany).toHaveBeenCalledWith({
        where: { id: orderId },
        data: { status: 'received', receivedAt },
      });
    });
  });
});
