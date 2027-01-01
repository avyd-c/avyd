import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { InventoryService } from './inventory.service';

/**
 * Typed matcher helpers. `expect.any`/`expect.objectContaining` are typed
 * `any`, and assigning that into an expected object trips the strict
 * `no-unsafe-assignment` rule. The matcher itself is unchanged; only the
 * static type is `unknown`, which is what the comparison actually accepts.
 */
const objectContaining = (expected: object): unknown =>
  expect.objectContaining(expected);

type AsyncMock = jest.Mock<Promise<unknown>, unknown[]>;

function delegate() {
  return {
    findFirst: jest.fn<Promise<unknown>, unknown[]>(),
    findMany: jest.fn<Promise<unknown>, unknown[]>(),
    create: jest.fn<Promise<unknown>, unknown[]>(),
    createMany: jest.fn<Promise<unknown>, unknown[]>(),
    update: jest.fn<Promise<unknown>, unknown[]>(),
    updateMany: jest.fn<Promise<unknown>, unknown[]>(),
    deleteMany: jest.fn<Promise<unknown>, unknown[]>(),
    count: jest.fn<Promise<unknown>, unknown[]>(),
  };
}

interface TxRow {
  qtyBase: number;
  unitCost: number;
  totalCost: number;
  groupId: string | null;
  type: string;
  direction: string;
  balanceAfter: number;
  batchId: string | null;
  itemNameSnapshot: string;
  originalQty: number;
  originalUnit: string;
  referenceId: string;
  referenceType: string;
}

function ledgerRows(mockFn: AsyncMock): TxRow[] {
  return (
    (mockFn.mock.calls[0] as unknown as unknown[])[0] as { data: TxRow[] }
  ).data;
}

function setup() {
  const tx = {
    $queryRaw: jest.fn<Promise<unknown>, unknown[]>(),
    inventoryItem: delegate(),
    stockBatch: delegate(),
    inventoryTransaction: delegate(),
    stockProposal: delegate(),
  };
  const prisma = {
    $queryRaw: jest.fn<Promise<unknown>, unknown[]>(),
    $transaction: jest.fn<Promise<unknown>, unknown[]>(),
    inventoryItem: delegate(),
    stockBatch: delegate(),
    inventoryTransaction: delegate(),
    stockProposal: delegate(),
  };
  prisma.$transaction.mockImplementation((arg: unknown): Promise<unknown> => {
    if (typeof arg === 'function') {
      return (arg as (client: unknown) => Promise<unknown>)(tx);
    }
    return Promise.resolve(arg);
  });
  // A stub, not a real plan lookup: the plan itself is another service's
  // contract, and every test here states what the gate answers.
  const planLimits = {
    assertFeatureAllowed: jest.fn(),
    consumeAiQuota: jest.fn(),
  };
  const messageService = {
    createMessage: jest.fn().mockResolvedValue({}),
  };
  // #223: the low-stock push shares the post-commit flush with the inbox row.
  const pushService = {
    notifyLowStock: jest.fn().mockResolvedValue(undefined),
  };
  const auditService = { record: jest.fn() };
  const service = new InventoryService(
    prisma as never,
    planLimits as never,
    auditService as never,
    messageService as never,
    pushService as never,
  );
  return {
    service,
    prisma,
    tx,
    planLimits,
    messageService,
    pushService,
    auditService,
  };
}

const userId = randomUUID();

function itemRow(overrides: Record<string, unknown> = {}) {
  return {
    id: randomUUID(),
    userId,
    name: 'Flour',
    unitType: 'MASS',
    baseUnit: 'g',
    currentStock: 0,
    minStock: 0,
    isActive: true,
    isDeleted: false,
    description: '',
    allowNegative: false,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  };
}

function batchRow(overrides: Record<string, unknown> = {}) {
  return {
    id: randomUUID(),
    userId,
    itemId: randomUUID(),
    batchNumber: '',
    initialQty: 10000,
    remainingQty: 10000,
    originalQty: 10,
    originalUnit: 'kg',
    unitCost: 0.1,
    totalCost: 1000,
    receivedAt: new Date('2024-10-01'),
    expiryDate: null,
    notes: '',
    isDepleted: false,
    createdAt: new Date('2024-10-01'),
    updatedAt: new Date('2024-10-01'),
    ...overrides,
  };
}

describe('InventoryService', () => {
  describe('createItem', () => {
    it('derives unit type/base unit and converts minStock to base', async () => {
      const { service, prisma } = setup();
      const created = itemRow();
      prisma.inventoryItem.create.mockResolvedValue(created);

      const result = await service.createItem(userId, {
        name: 'Flour',
        unit: 'kg',
        minStock: 5,
      } as never);

      expect(prisma.inventoryItem.create).toHaveBeenCalledWith({
        data: objectContaining({
          userId,
          name: 'Flour',
          unitType: 'MASS',
          baseUnit: 'g',
          minStock: 5000,
        }),
      });
      // The wire keeps `_id` on root objects.
      expect(result._id).toBe(created.id);
    });

    it('stores a zero minStock as zero instead of rejecting it as a quantity', async () => {
      const { service, prisma } = setup();
      prisma.inventoryItem.create.mockResolvedValue(itemRow());

      await service.createItem(userId, {
        name: 'Flour',
        unit: 'kg',
        minStock: 0,
      } as never);

      // `toBaseQuantity(0)` rejects a non-positive quantity; a zero threshold
      // is valid and must not turn the create into a 500.
      expect(prisma.inventoryItem.create).toHaveBeenCalledWith({
        data: objectContaining({ minStock: 0 }),
      });
    });

    it('rejects unknown units with a 400 key and without creating a row', async () => {
      const { service, prisma } = setup();

      const err = await service
        .createItem(userId, { name: 'X', unit: 'box' } as never)
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(BadRequestException);
      expect((err as Error).message).toBe('inventory.invalid_unit');
      expect(prisma.inventoryItem.create).not.toHaveBeenCalled();
    });

    it('rejects a threshold unit from another family without creating a row', async () => {
      const { service, prisma } = setup();

      const err = await service
        .createItem(userId, {
          name: 'Milk',
          unit: 'liter',
          minStock: 1,
          minStockUnit: 'kg',
        } as never)
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(BadRequestException);
      expect((err as Error).message).toBe('inventory.unit_mismatch');
      expect(prisma.inventoryItem.create).not.toHaveBeenCalled();
    });
  });

  describe('stockIn', () => {
    it('creates a batch with base-converted qty and per-base unitCost', async () => {
      const { service, prisma, tx } = setup();
      const item = itemRow({ currentStock: 0 });
      prisma.inventoryItem.findFirst.mockResolvedValue(item);
      tx.$queryRaw.mockResolvedValue([{ currentStock: 0 }]);
      tx.stockBatch.create.mockResolvedValue(batchRow({ itemId: item.id }));
      tx.inventoryTransaction.create.mockResolvedValue({
        id: randomUUID(),
      });

      // 10kg @ 100 per kg  => 10000g @ 0.1 per g
      const result = await service.stockIn(userId, {
        itemId: item.id,
        qty: 10,
        unit: 'kg',
        unitPrice: 100,
      } as never);

      expect(tx.stockBatch.create).toHaveBeenCalledTimes(1);
      const batchArg = (
        tx.stockBatch.create.mock.calls[0] as unknown as unknown[]
      )[0] as {
        data: {
          initialQty: number;
          remainingQty: number;
          unitCost: number;
          totalCost: number;
        };
      };
      expect(batchArg.data.initialQty).toBe(10000);
      expect(batchArg.data.remainingQty).toBe(10000);
      expect(batchArg.data.unitCost).toBeCloseTo(0.1, 10);
      expect(batchArg.data.totalCost).toBeCloseTo(1000, 8);
      expect(tx.inventoryTransaction.create).toHaveBeenCalledWith({
        data: objectContaining({
          type: 'STOCK_IN',
          direction: 'IN',
          qtyBase: 10000,
          balanceAfter: 10000,
          createdBy: userId,
        }),
      });
      expect(tx.inventoryItem.update).toHaveBeenCalledWith({
        where: { id: item.id },
        data: { currentStock: { increment: 10000 } },
      });
      expect(result.balanceAfter).toBe(10000);
      expect(result.batch._id).toBeTruthy();
    });

    it('stores an employee actor in the employee FK, never in the users FK', async () => {
      const { service, prisma, tx } = setup();
      const employeeId = randomUUID();
      const item = itemRow({ currentStock: 0 });
      prisma.inventoryItem.findFirst.mockResolvedValue(item);
      tx.$queryRaw.mockResolvedValue([{ currentStock: 0 }]);
      tx.stockBatch.create.mockResolvedValue(batchRow({ itemId: item.id }));
      tx.inventoryTransaction.create.mockResolvedValue({ id: randomUUID() });

      await service.stockIn(
        userId,
        { itemId: item.id, qty: 1, unit: 'kg', unitPrice: 10 } as never,
        employeeId,
      );

      expect(tx.inventoryTransaction.create).toHaveBeenCalledWith({
        data: objectContaining({
          createdBy: null,
          createdByEmployeeId: employeeId,
        }),
      });
    });

    it('links a purchase-order receipt to its ordered line and ledger reference', async () => {
      const { service, prisma, tx } = setup();
      const item = itemRow({ currentStock: 0 });
      const purchaseOrderItemId = randomUUID();
      const purchaseOrderId = randomUUID();
      prisma.inventoryItem.findFirst.mockResolvedValue(item);
      tx.$queryRaw.mockResolvedValue([{ currentStock: 0 }]);
      tx.stockBatch.create.mockResolvedValue(batchRow({ itemId: item.id }));
      tx.inventoryTransaction.create.mockResolvedValue({ id: randomUUID() });

      await service.stockIn(
        userId,
        { itemId: item.id, qty: 1, unit: 'kg', unitPrice: 10 } as never,
        userId,
        tx as never,
        {
          purchaseOrderItemId,
          referenceType: 'PURCHASE_ORDER',
          referenceId: purchaseOrderId,
        },
      );

      expect(tx.stockBatch.create).toHaveBeenCalledWith({
        data: objectContaining({ purchaseOrderItemId }),
      });
      expect(tx.inventoryTransaction.create).toHaveBeenCalledWith({
        data: objectContaining({
          referenceType: 'PURCHASE_ORDER',
          referenceId: purchaseOrderId,
        }),
      });
    });

    it('rejects stock-in for missing or foreign items without opening a transaction', async () => {
      const { service, prisma, tx } = setup();
      prisma.inventoryItem.findFirst.mockResolvedValue(null);

      await expect(
        service.stockIn(userId, {
          itemId: randomUUID(),
          qty: 1,
          unit: 'kg',
          unitPrice: 10,
        } as never),
      ).rejects.toThrow('inventory.item_not_found');
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(tx.stockBatch.create).not.toHaveBeenCalled();
    });

    it('rejects unit-type mismatch (ml into a gram item) before any write', async () => {
      const { service, prisma, tx } = setup();
      prisma.inventoryItem.findFirst.mockResolvedValue(
        itemRow({ unitType: 'MASS' }),
      );

      const err = await service
        .stockIn(userId, {
          itemId: randomUUID(),
          qty: 1,
          unit: 'liter',
          unitPrice: 10,
        } as never)
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(BadRequestException);
      expect((err as Error).message).toBe('inventory.unit_mismatch');
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(tx.stockBatch.create).not.toHaveBeenCalled();
    });

    it('rejects an unsupported unit as a 400 key, never a 500', async () => {
      const { service, prisma, tx } = setup();
      prisma.inventoryItem.findFirst.mockResolvedValue(itemRow());

      const err = await service
        .stockIn(userId, {
          itemId: randomUUID(),
          qty: 1,
          unit: 'box',
          unitPrice: 10,
        } as never)
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(BadRequestException);
      expect((err as Error).message).toBe('inventory.invalid_unit');
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(tx.stockBatch.create).not.toHaveBeenCalled();
    });
  });

  describe('consume (FIFO)', () => {
    function consumeSetup() {
      const ctx = setup();
      const item = itemRow({ currentStock: 30000 });
      ctx.prisma.inventoryItem.findFirst.mockResolvedValue(item);
      const a = batchRow({
        initialQty: 10000,
        remainingQty: 10000,
        unitCost: 0.1,
        receivedAt: new Date('2024-10-01'),
      });
      const b = batchRow({
        initialQty: 20000,
        remainingQty: 20000,
        unitCost: 0.12,
        receivedAt: new Date('2024-10-05'),
      });
      ctx.tx.$queryRaw.mockResolvedValue([{ currentStock: item.currentStock }]);
      ctx.tx.stockBatch.findMany.mockResolvedValue([a, b]);
      ctx.tx.inventoryTransaction.createMany.mockResolvedValue({ count: 2 });
      return { ...ctx, item, a, b };
    }

    it('splits 15kg across batches A(10) + B(5) with FIFO cost 1600', async () => {
      const { service, tx, item } = consumeSetup();

      const result = await service.consume(userId, {
        itemId: randomUUID(),
        qty: 15,
        unit: 'kg',
        type: 'STOCK_OUT',
      } as never);

      expect(result.totalQtyBase).toBe(15000);
      expect(result.totalCost).toBeCloseTo(1600, 8);
      expect(result.allocations).toHaveLength(2);
      // One transaction row per consumed batch, sharing one groupId.
      expect(tx.inventoryTransaction.createMany).toHaveBeenCalledTimes(1);
      const rows = ledgerRows(tx.inventoryTransaction.createMany);
      expect(rows).toHaveLength(2);
      expect(rows[0].qtyBase).toBe(10000);
      expect(rows[0].unitCost).toBeCloseTo(0.1, 10);
      expect(rows[1].qtyBase).toBe(5000);
      expect(rows[1].unitCost).toBeCloseTo(0.12, 10);
      expect(rows[0].groupId).toBeTruthy();
      expect(rows[0].groupId).toBe(rows[1].groupId);
      // Batches decremented, item decremented atomically.
      expect(tx.stockBatch.update).toHaveBeenCalledTimes(2);
      expect(tx.stockBatch.update).toHaveBeenCalledWith({
        where: { id: rows[0].batchId },
        data: { remainingQty: { decrement: 10000 }, isDepleted: true },
      });
      expect(tx.inventoryItem.update).toHaveBeenCalledWith({
        where: { id: item.id },
        data: { currentStock: { decrement: 15000 } },
      });
    });

    it('keeps the consumed batch price snapshot (100, immune to later 150)', async () => {
      const { service, tx } = consumeSetup();

      await service.consume(userId, {
        itemId: randomUUID(),
        qty: 5,
        unit: 'kg',
        type: 'WASTE',
      } as never);

      const rows = ledgerRows(tx.inventoryTransaction.createMany);
      // 5kg from batch A @ 0.1/g (i.e. 100/kg at stock-in time).
      expect(rows).toHaveLength(1);
      expect(rows[0].unitCost).toBeCloseTo(0.1, 10);
      expect(rows[0].totalCost).toBeCloseTo(500, 8);
    });

    it('refuses to oversell and writes nothing when stock is short', async () => {
      const { service, tx } = consumeSetup();

      await expect(
        service.consume(userId, {
          itemId: randomUUID(),
          qty: 100,
          unit: 'kg',
          type: 'STOCK_OUT',
        } as never),
      ).rejects.toThrow('inventory.insufficient_stock');

      expect(tx.inventoryTransaction.createMany).not.toHaveBeenCalled();
      expect(tx.stockBatch.update).not.toHaveBeenCalled();
      expect(tx.inventoryItem.update).not.toHaveBeenCalled();
    });

    it('allows oversell only when the item opts into allowNegative', async () => {
      const ctx = setup();
      const item = itemRow({ currentStock: 4000, allowNegative: true });
      ctx.prisma.inventoryItem.findFirst.mockResolvedValue(item);
      const a = batchRow({
        remainingQty: 4000,
        initialQty: 4000,
        unitCost: 0.1,
      });
      ctx.tx.$queryRaw.mockResolvedValue([{ currentStock: 4000 }]);
      ctx.tx.stockBatch.findMany.mockResolvedValue([a]);
      ctx.tx.inventoryTransaction.createMany.mockResolvedValue({ count: 2 });

      const result = await ctx.service.consume(userId, {
        itemId: randomUUID(),
        qty: 10,
        unit: 'kg',
        type: 'STOCK_OUT',
      } as never);

      expect(result.totalQtyBase).toBe(10000);
      const rows = ledgerRows(ctx.tx.inventoryTransaction.createMany);
      expect(rows[rows.length - 1].balanceAfter).toBeLessThan(0);
      // The deficit is priced at the newest batch but carries no batch id:
      // the negative stock lives on the item's `currentStock`, not the batch.
      expect(ctx.tx.stockBatch.update).toHaveBeenCalledTimes(1);
      expect(ctx.tx.stockBatch.update).toHaveBeenCalledWith({
        where: { id: a.id },
        data: { remainingQty: { decrement: 4000 }, isDepleted: true },
      });
      expect(ctx.tx.inventoryItem.update).toHaveBeenCalledWith({
        where: { id: item.id },
        data: { currentStock: { decrement: 10000 } },
      });
    });

    it('books an oversell deficit without a batch id so cancel cannot over-credit the batch', async () => {
      const ctx = setup();
      const item = itemRow({ currentStock: 5000, allowNegative: true });
      ctx.prisma.inventoryItem.findFirst.mockResolvedValue(item);
      const a = batchRow({
        remainingQty: 5000,
        initialQty: 5000,
        unitCost: 0.1,
      });
      ctx.tx.$queryRaw.mockResolvedValue([{ currentStock: 5000 }]);
      ctx.tx.stockBatch.findMany.mockResolvedValue([a]);
      ctx.tx.inventoryTransaction.createMany.mockResolvedValue({ count: 2 });

      const result = await ctx.service.consume(userId, {
        itemId: randomUUID(),
        qty: 10,
        unit: 'kg',
        type: 'STOCK_OUT',
      } as never);

      // Only 5kg really left the batch; the other 5kg is negative
      // `currentStock`. A batch id on the deficit would make cancel credit 10kg
      // to a batch that only ever lost 5.
      expect(result.allocations).toEqual([
        objectContaining({ batchId: a.id, qtyBase: 5000, unitCost: 0.1 }),
        objectContaining({ batchId: null, qtyBase: 5000, unitCost: 0.1 }),
      ]);
      expect(ctx.tx.stockBatch.update).toHaveBeenCalledTimes(1);
      expect(ctx.tx.stockBatch.update).toHaveBeenCalledWith({
        where: { id: a.id },
        data: { remainingQty: { decrement: 5000 }, isDepleted: true },
      });
      expect(ctx.tx.inventoryItem.update).toHaveBeenCalledWith({
        where: { id: item.id },
        data: { currentStock: { decrement: 10000 } },
      });
      const rows = ledgerRows(ctx.tx.inventoryTransaction.createMany);
      expect(rows[1].batchId).toBeNull();
    });

    it('rejects an unsupported unit as a 400 key, never a 500', async () => {
      const { service, prisma, tx } = setup();
      prisma.inventoryItem.findFirst.mockResolvedValue(itemRow());

      const err = await service
        .consume(userId, {
          itemId: randomUUID(),
          qty: 1,
          unit: 'box',
          type: 'STOCK_OUT',
        } as never)
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(BadRequestException);
      expect((err as Error).message).toBe('inventory.invalid_unit');
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(tx.inventoryTransaction.createMany).not.toHaveBeenCalled();
      expect(tx.inventoryItem.update).not.toHaveBeenCalled();
    });

    it('rejects a cross-family unit as a 400 mismatch, writing nothing', async () => {
      const { service, prisma, tx } = setup();
      prisma.inventoryItem.findFirst.mockResolvedValue(
        itemRow({ baseUnit: 'g' }),
      );

      const err = await service
        .consume(userId, {
          itemId: randomUUID(),
          qty: 1,
          unit: 'liter',
          type: 'STOCK_OUT',
        } as never)
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(BadRequestException);
      expect((err as Error).message).toBe('inventory.unit_mismatch');
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(tx.inventoryTransaction.createMany).not.toHaveBeenCalled();
      expect(tx.inventoryItem.update).not.toHaveBeenCalled();
    });
  });

  describe('low-stock inbox', () => {
    function lowStockSetup(minStock = 20000) {
      const ctx = setup();
      // 30kg on hand: a 15kg sale crosses below a 20kg minimum.
      const item = itemRow({ currentStock: 30000, minStock });
      ctx.prisma.inventoryItem.findFirst.mockResolvedValue(item);
      const a = batchRow({
        initialQty: 30000,
        remainingQty: 30000,
        unitCost: 0.1,
      });
      ctx.tx.$queryRaw.mockResolvedValue([{ currentStock: 30000 }]);
      ctx.tx.stockBatch.findMany.mockResolvedValue([a]);
      ctx.tx.inventoryTransaction.createMany.mockResolvedValue({ count: 1 });
      return { ...ctx, item };
    }

    function consumeDto() {
      return {
        itemId: randomUUID(),
        qty: 15,
        unit: 'kg',
        type: 'STOCK_OUT',
      } as never;
    }

    function consumeBaseInput(itemId: string) {
      return {
        itemId,
        qtyBase: 15000,
        originalQty: 15,
        originalUnit: 'kg',
        type: 'STOCK_OUT',
        createdBy: userId,
      } as never;
    }

    it('files one inbox message naming the item when a decrease crosses below minStock', async () => {
      const { service, messageService } = lowStockSetup();

      const result = await service.consume(userId, consumeDto());

      // 30kg - 15kg = 15kg, below the 20kg minimum.
      expect(result.balanceAfter).toBe(15000);
      expect(messageService.createMessage).toHaveBeenCalledTimes(1);
      const inboxCalls = messageService.createMessage.mock.calls as Array<
        [string, { body: string; kind: string }]
      >;
      expect(inboxCalls).toHaveLength(1);
      expect(inboxCalls[0][0]).toBe(userId);
      expect(inboxCalls[0][1].kind).toBe('info');
      expect(inboxCalls[0][1].body).toContain('Flour');
    });

    it('fires on the adjust path too, including the at-or-below boundary', async () => {
      const { service, item, messageService } = lowStockSetup();

      // -10kg lands on exactly 20kg: at-or-below still counts as crossing.
      const result = await service.adjust(userId, {
        itemId: item.id,
        delta: -10,
        unit: 'kg',
      } as never);

      expect(result.balanceAfter).toBe(20000);
      expect(messageService.createMessage).toHaveBeenCalledTimes(1);
      const adjustInboxCalls = messageService.createMessage.mock.calls as Array<
        [string, { body: string; kind: string }]
      >;
      expect(adjustInboxCalls).toHaveLength(1);
      expect(adjustInboxCalls[0][0]).toBe(userId);
      expect(adjustInboxCalls[0][1].kind).toBe('info');
      expect(adjustInboxCalls[0][1].body).toContain('Flour');
    });

    it('stays quiet when a decrease stays above minStock', async () => {
      const { service, tx, messageService } = lowStockSetup(10000);

      const result = await service.consume(userId, consumeDto());

      // 15kg left, still above the 10kg minimum: the sale wrote, no message.
      expect(result.balanceAfter).toBe(15000);
      expect(tx.inventoryTransaction.createMany).toHaveBeenCalled();
      expect(messageService.createMessage).not.toHaveBeenCalled();
    });

    it('stays quiet on stock increases', async () => {
      const { service, prisma, tx, messageService } = setup();
      const item = itemRow({ currentStock: 1000, minStock: 5000 });
      prisma.inventoryItem.findFirst.mockResolvedValue(item);
      tx.$queryRaw.mockResolvedValue([{ currentStock: 1000 }]);
      tx.stockBatch.create.mockResolvedValue(batchRow({ itemId: item.id }));
      tx.inventoryTransaction.create.mockResolvedValue({ id: randomUUID() });

      await service.adjust(userId, {
        itemId: item.id,
        delta: 3,
        unit: 'kg',
      } as never);

      expect(tx.stockBatch.create).toHaveBeenCalled();
      expect(messageService.createMessage).not.toHaveBeenCalled();
    });

    it('still completes the consumption when the inbox write fails', async () => {
      const { service, tx, messageService } = lowStockSetup();
      // The inbox is best-effort: its failure must never fail the stock write.
      messageService.createMessage.mockRejectedValue(new Error('inbox down'));

      const result = await service.consume(userId, consumeDto());

      expect(result.balanceAfter).toBe(15000);
      expect(tx.inventoryTransaction.createMany).toHaveBeenCalled();
      expect(messageService.createMessage).toHaveBeenCalledTimes(1);
    });

    it('holds the low-stock message while a transaction is open', async () => {
      const { service, item, tx, messageService } = lowStockSetup();

      await service.consumeBase(userId, consumeBaseInput(item.id), tx as never);

      // The stock write happened, but the transaction has not committed: a
      // later rollback must leave no «low stock» message behind (#24).
      expect(tx.inventoryTransaction.createMany).toHaveBeenCalled();
      expect(messageService.createMessage).not.toHaveBeenCalled();
    });

    it('sends the held message after the transaction commits', async () => {
      const { service, item, tx, messageService } = lowStockSetup();

      await service.consumeBase(userId, consumeBaseInput(item.id), tx as never);
      service.flushLowStockInbox(tx as never);

      expect(messageService.createMessage).toHaveBeenCalledTimes(1);
    });

    it('never sends a held message after a rollback', async () => {
      const { service, item, tx, messageService } = lowStockSetup();

      await service.consumeBase(userId, consumeBaseInput(item.id), tx as never);
      // A rollback drops the transaction client; only a different, committed
      // client is flushed and it has no queued notice of its own.
      service.flushLowStockInbox({} as never);

      expect(messageService.createMessage).not.toHaveBeenCalled();
    });

    it('queues nothing when a decrease stays above minStock', async () => {
      const { service, item, tx, messageService } = lowStockSetup(10000);

      await service.consumeBase(userId, consumeBaseInput(item.id), tx as never);
      service.flushLowStockInbox(tx as never);

      expect(messageService.createMessage).not.toHaveBeenCalled();
    });

    it('pushes one low-stock alert with the item id when a decrease crosses below minStock', async () => {
      const { service, item, pushService } = lowStockSetup();

      await service.consume(userId, consumeDto());

      expect(pushService.notifyLowStock).toHaveBeenCalledTimes(1);
      expect(pushService.notifyLowStock).toHaveBeenCalledWith(userId, {
        id: item.id,
        name: 'Flour',
        currentStock: 15000,
        minStock: 20000,
        baseUnit: 'g',
      });
    });

    it('holds the low-stock push while a transaction is open, then sends it on commit', async () => {
      const { service, item, tx, pushService } = lowStockSetup();

      await service.consumeBase(userId, consumeBaseInput(item.id), tx as never);
      // Same rule as the inbox row: a rollback must leave no push behind.
      expect(pushService.notifyLowStock).not.toHaveBeenCalled();

      service.flushLowStockInbox(tx as never);
      expect(pushService.notifyLowStock).toHaveBeenCalledTimes(1);
    });

    it('never pushes a held alert after a rollback', async () => {
      const { service, item, tx, pushService } = lowStockSetup();

      await service.consumeBase(userId, consumeBaseInput(item.id), tx as never);
      service.flushLowStockInbox({} as never);

      expect(pushService.notifyLowStock).not.toHaveBeenCalled();
    });

    it('stays quiet when a decrease stays above minStock', async () => {
      const { service, pushService } = lowStockSetup(10000);

      await service.consume(userId, consumeDto());

      expect(pushService.notifyLowStock).not.toHaveBeenCalled();
    });

    it('stays quiet once the item is already below the minimum', async () => {
      const { service, tx, pushService } = lowStockSetup();
      // The locked level is already low: this sale is a level, not a crossing.
      tx.$queryRaw.mockResolvedValue([{ currentStock: 15000 }]);
      tx.stockBatch.findMany.mockResolvedValue([
        batchRow({ initialQty: 15000, remainingQty: 15000, unitCost: 0.1 }),
      ]);

      await service.consume(userId, consumeDto());

      expect(pushService.notifyLowStock).not.toHaveBeenCalled();
    });

    it('still completes the consumption when the push fails', async () => {
      const { service, tx, pushService } = lowStockSetup();
      pushService.notifyLowStock.mockRejectedValue(new Error('push down'));

      const result = await service.consume(userId, consumeDto());

      expect(result.balanceAfter).toBe(15000);
      expect(tx.inventoryTransaction.createMany).toHaveBeenCalled();
      expect(pushService.notifyLowStock).toHaveBeenCalledTimes(1);
    });
  });

  describe('returnAllocations (stock given back)', () => {
    /**
     * State right after a 15kg sale taken from batch A (now empty) and batch B
     * (5kg left). The reversal must name those batches, not re-run FIFO — the
     * depleted batch A is invisible to a `remainingQty > 0` query, which is
     * exactly why re-deriving it would strand the stock.
     */
    function returnSetup() {
      const ctx = setup();
      const item = itemRow({ currentStock: 15000 });
      ctx.prisma.inventoryItem.findFirst.mockResolvedValue(item);
      const a = batchRow({
        initialQty: 10000,
        remainingQty: 0,
        isDepleted: true,
        unitCost: 0.1,
        receivedAt: new Date('2024-10-01'),
      });
      const b = batchRow({
        initialQty: 20000,
        remainingQty: 5000,
        unitCost: 0.12,
        receivedAt: new Date('2024-10-05'),
      });
      a.itemId = item.id;
      b.itemId = item.id;
      // Ownership check: both named batches belong to this item.
      ctx.prisma.stockBatch.findMany.mockResolvedValue([
        { id: a.id },
        { id: b.id },
      ]);
      ctx.tx.stockBatch.findMany.mockResolvedValue([
        { id: a.id, remainingQty: a.remainingQty },
        { id: b.id, remainingQty: b.remainingQty },
      ]);
      ctx.tx.$queryRaw.mockResolvedValue([{ currentStock: 15000 }]);
      ctx.tx.inventoryTransaction.createMany.mockResolvedValue({ count: 2 });
      // Default reversal: exactly what the 15kg sale took — 10kg from the now
      // empty batch A at 0.1, 5kg from batch B at 0.12.
      const returnInput = (over: Record<string, unknown> = {}) =>
        ({
          itemId: item.id,
          allocations: [
            { batchId: a.id, qtyBase: 10000, unitCost: 0.1 },
            { batchId: b.id, qtyBase: 5000, unitCost: 0.12 },
          ],
          originalQty: 15,
          originalUnit: 'kg',
          referenceType: 'ORDER_CANCEL',
          referenceId: 'recipe-1:v2:sale-9',
          createdBy: userId,
          ...over,
        }) as never;
      return { ...ctx, item, a, b, returnInput };
    }

    it('credits the named batches at their recorded prices, reviving a depleted one', async () => {
      const { service, tx, item, returnInput } = returnSetup();

      const result = await service.returnAllocations(userId, returnInput());

      expect(result.totalQtyBase).toBe(15000);
      expect(result.totalCost).toBeCloseTo(1600, 8);
      // One immutable row per credited batch, sharing one groupId.
      expect(tx.inventoryTransaction.createMany).toHaveBeenCalledTimes(1);
      const rows = ledgerRows(tx.inventoryTransaction.createMany);
      expect(rows).toHaveLength(2);
      expect(rows[0]).toMatchObject({
        type: 'RETURN',
        direction: 'IN',
        qtyBase: 10000,
        // The price the SALE row charged, not today's price.
        unitCost: 0.1,
        totalCost: 1000,
        balanceAfter: 25000,
        itemNameSnapshot: 'Flour',
        // Points back at the sale it reverses, so the ledger nets out.
        referenceId: 'recipe-1:v2:sale-9',
        referenceType: 'ORDER_CANCEL',
      });
      expect(rows[0].groupId).toBeTruthy();
      expect(rows[0].groupId).toBe(rows[1].groupId);
      expect(rows[1].balanceAfter).toBe(30000);

      // A depleted batch is revived, not refused.
      expect(tx.stockBatch.update).toHaveBeenCalledTimes(2);
      expect(tx.stockBatch.update).toHaveBeenCalledWith({
        where: { id: rows[0].batchId },
        data: { remainingQty: { increment: 10000 }, isDepleted: false },
      });
      expect(tx.inventoryItem.update).toHaveBeenCalledWith({
        where: { id: item.id },
        data: { currentStock: { increment: 15000 } },
      });
    });

    it('restores a batchless oversell allocation to currentStock only', async () => {
      const { service, tx, item, returnInput } = returnSetup();

      const result = await service.returnAllocations(
        userId,
        returnInput({
          allocations: [{ batchId: null, qtyBase: 5000, unitCost: 0.1 }],
        }),
      );

      expect(result.totalQtyBase).toBe(5000);
      const rows = ledgerRows(tx.inventoryTransaction.createMany);
      expect(rows).toHaveLength(1);
      expect(rows[0].batchId).toBeNull();
      expect(tx.stockBatch.update).not.toHaveBeenCalled();
      expect(tx.inventoryItem.update).toHaveBeenCalledWith({
        where: { id: item.id },
        data: { currentStock: { increment: 5000 } },
      });
    });

    it('reverses an oversell split exactly: batch credited, deficit to currentStock only', async () => {
      const { service, tx, item, a, returnInput } = returnSetup();

      const result = await service.returnAllocations(
        userId,
        returnInput({
          allocations: [
            { batchId: a.id, qtyBase: 5000, unitCost: 0.1 },
            { batchId: null, qtyBase: 5000, unitCost: 0.1 },
          ],
        }),
      );

      expect(result.totalQtyBase).toBe(10000);
      expect(tx.stockBatch.update).toHaveBeenCalledTimes(1);
      expect(tx.stockBatch.update).toHaveBeenCalledWith({
        where: { id: a.id },
        data: { remainingQty: { increment: 5000 }, isDepleted: false },
      });
      expect(tx.inventoryItem.update).toHaveBeenCalledWith({
        where: { id: item.id },
        data: { currentStock: { increment: 10000 } },
      });
    });

    it('credits more than the batches currently hold, because credits are additive', async () => {
      // The bug this replaces re-ran FIFO and refused when the batches held
      // less than the returning quantity — which is the normal state right
      // after a sale, and left the order permanently uncancellable.
      const { service, tx, a, returnInput } = returnSetup();

      await expect(
        service.returnAllocations(
          userId,
          returnInput({
            allocations: [{ batchId: a.id, qtyBase: 999999, unitCost: 0.1 }],
          }),
        ),
      ).resolves.toBeDefined();
      expect(tx.inventoryTransaction.createMany).toHaveBeenCalledTimes(1);
      expect(tx.stockBatch.update).toHaveBeenCalledTimes(1);
      expect(tx.inventoryItem.update).toHaveBeenCalledTimes(1);
    });

    it('never rewrites or deletes an existing ledger row', async () => {
      const { service, tx, returnInput } = returnSetup();

      await service.returnAllocations(userId, returnInput());

      // The ledger is append-only: corrections are new rows, never updates.
      expect(tx.inventoryTransaction.deleteMany).not.toHaveBeenCalled();
      expect(tx.inventoryTransaction.update).not.toHaveBeenCalled();
      expect(tx.inventoryTransaction.updateMany).not.toHaveBeenCalled();
    });

    it('refuses a batch that does not belong to the item', async () => {
      const { service, tx, returnInput } = returnSetup();
      // The ownership check finds no batch for this item: the allocation points
      // at foreign or deleted stock and must not be credited.
      tx.stockBatch.findMany.mockResolvedValue([]);

      await expect(
        service.returnAllocations(userId, returnInput()),
      ).rejects.toThrow('inventory.item_not_found');
      expect(tx.inventoryTransaction.createMany).not.toHaveBeenCalled();
      expect(tx.stockBatch.update).not.toHaveBeenCalled();
      expect(tx.inventoryItem.update).not.toHaveBeenCalled();
    });

    it('reports a malformed batch id as absent, never as a crash', async () => {
      const { service, tx } = returnSetup();

      await expect(
        service.returnAllocations(userId, {
          itemId: randomUUID(),
          allocations: [{ batchId: 'not-a-uuid', qtyBase: 10, unitCost: 1 }],
          createdBy: userId,
        } as never),
      ).rejects.toThrow('inventory.item_not_found');
      expect(tx.inventoryTransaction.createMany).not.toHaveBeenCalled();
    });

    it('resolves the item without the soft-delete filter, so a deleted ingredient can still be credited', async () => {
      // Soft-deleting an ingredient must not strand the stock a live order
      // already consumed, or that order could never be cancelled. Every other
      // write path filters `isDeleted: false`; a reversal must not.
      const { service, prisma, tx, returnInput } = returnSetup();

      await service.returnAllocations(userId, returnInput());

      const usedFilter = (
        prisma.inventoryItem.findFirst.mock.calls[0] as unknown as unknown[]
      )[0] as {
        where: Record<string, unknown>;
      };
      expect(usedFilter.where).not.toHaveProperty('isDeleted');
      expect(tx.inventoryTransaction.createMany).toHaveBeenCalledTimes(1);
    });

    it('never credits an item belonging to another tenant', async () => {
      const { service, prisma, tx, returnInput } = returnSetup();
      prisma.inventoryItem.findFirst.mockResolvedValue(null);

      await expect(
        service.returnAllocations(userId, returnInput()),
      ).rejects.toThrow('inventory.item_not_found');
      expect(tx.inventoryTransaction.createMany).not.toHaveBeenCalled();
      expect(tx.stockBatch.update).not.toHaveBeenCalled();
    });

    it('rejects an empty allocation list before touching inventory', async () => {
      const { service, prisma, tx, returnInput } = returnSetup();

      await expect(
        service.returnAllocations(userId, returnInput({ allocations: [] })),
      ).rejects.toThrow('inventory.invalid_quantity');
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(tx.inventoryTransaction.createMany).not.toHaveBeenCalled();
      expect(tx.stockBatch.update).not.toHaveBeenCalled();
      expect(tx.inventoryItem.update).not.toHaveBeenCalled();
    });

    it('falls back to the base-unit truth for the display columns', async () => {
      // The caller (the order service) does not know the display columns, so
      // an omitted pair must still produce a complete ledger row.
      const { service, tx, returnInput } = returnSetup();
      await service.returnAllocations(
        userId,
        returnInput({ originalQty: undefined, originalUnit: undefined }),
      );
      const row = ledgerRows(tx.inventoryTransaction.createMany)[0];

      expect(row.originalQty).toBe(15000);
      expect(row.originalUnit).toBe('g');
    });

    it('runs every write inside one transaction and locks the item first', async () => {
      const { service, prisma, tx, returnInput } = returnSetup();

      await service.returnAllocations(userId, returnInput());

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
      // The writes use the transaction client, never a second connection.
      expect(prisma.inventoryTransaction.createMany).not.toHaveBeenCalled();
      expect(prisma.stockBatch.update).not.toHaveBeenCalled();
      expect(prisma.inventoryItem.update).not.toHaveBeenCalled();
    });
  });

  describe('adjust', () => {
    it('routes negative deltas through FIFO as ADJUSTMENT', async () => {
      const { service, prisma, tx } = setup();
      const item = itemRow({ currentStock: 5000 });
      prisma.inventoryItem.findFirst.mockResolvedValue(item);
      const a = batchRow({
        remainingQty: 5000,
        initialQty: 5000,
        unitCost: 0.2,
      });
      tx.$queryRaw.mockResolvedValue([{ currentStock: 5000 }]);
      tx.stockBatch.findMany.mockResolvedValue([a]);
      tx.inventoryTransaction.createMany.mockResolvedValue({ count: 1 });

      await service.adjust(userId, {
        itemId: item.id,
        delta: -2,
        unit: 'kg',
      } as never);

      const rows = ledgerRows(tx.inventoryTransaction.createMany);
      expect(rows[0].type).toBe('ADJUSTMENT');
      expect(rows[0].direction).toBe('OUT');
      expect(rows[0].unitCost).toBeCloseTo(0.2, 10);
    });

    it('creates a zero-cost batch for positive deltas', async () => {
      const { service, prisma, tx } = setup();
      const item = itemRow({ currentStock: 0 });
      prisma.inventoryItem.findFirst.mockResolvedValue(item);
      tx.$queryRaw.mockResolvedValue([{ currentStock: 0 }]);
      tx.stockBatch.create.mockResolvedValue(batchRow({ itemId: item.id }));
      tx.inventoryTransaction.create.mockResolvedValue({ id: randomUUID() });

      await service.adjust(userId, {
        itemId: item.id,
        delta: 3,
        unit: 'kg',
      } as never);

      expect(tx.stockBatch.create).toHaveBeenCalledWith({
        data: objectContaining({
          initialQty: 3000,
          remainingQty: 3000,
        }),
      });
    });

    it('audits a positive adjustment with the new balance in the same transaction', async () => {
      const { service, prisma, tx, auditService } = setup();
      const item = itemRow({ currentStock: 0 });
      prisma.inventoryItem.findFirst.mockResolvedValue(item);
      tx.$queryRaw.mockResolvedValue([{ currentStock: 0 }]);
      tx.stockBatch.create.mockResolvedValue(batchRow({ itemId: item.id }));
      tx.inventoryTransaction.create.mockResolvedValue({ id: randomUUID() });

      await service.adjust(
        userId,
        { itemId: item.id, delta: 3, unit: 'kg' } as never,
        undefined,
        undefined,
        'req-5',
      );

      expect(auditService.record).toHaveBeenCalledTimes(1);
      const entry = (
        auditService.record.mock.calls[0] as unknown as unknown[]
      )[0] as {
        actorId: string;
        ownerId: string;
        action: string;
        targetType: string;
        targetId: string;
        requestId?: string;
        details: Record<string, unknown>;
      };
      expect(entry).toMatchObject({
        actorId: userId,
        ownerId: userId,
        action: 'inventory.adjust_done',
        targetType: 'inventory',
        targetId: item.id,
        requestId: 'req-5',
      });
      expect(entry.details).toMatchObject({
        itemId: item.id,
        delta: 3,
        qtyBase: 3000,
        balanceAfter: 3000,
      });
      // The row joins the stock transaction, never the base client.
      const auditArgs = auditService.record.mock.calls[0] as unknown[];
      expect(auditArgs[1]).toBe(tx);
    });

    it('audits a FIFO decrease with the remaining balance', async () => {
      const { service, prisma, tx, auditService } = setup();
      const item = itemRow({ currentStock: 5000 });
      prisma.inventoryItem.findFirst.mockResolvedValue(item);
      tx.$queryRaw.mockResolvedValue([{ currentStock: 5000 }]);
      tx.stockBatch.findMany.mockResolvedValue([
        batchRow({ remainingQty: 5000, initialQty: 5000, unitCost: 0.2 }),
      ]);
      tx.inventoryTransaction.createMany.mockResolvedValue({ count: 1 });

      await service.adjust(userId, {
        itemId: item.id,
        delta: -2,
        unit: 'kg',
      } as never);

      expect(auditService.record).toHaveBeenCalledTimes(1);
      const entry = (
        auditService.record.mock.calls[0] as unknown as unknown[]
      )[0] as { details: Record<string, unknown> };
      expect(entry.details).toMatchObject({ delta: -2, qtyBase: 2000 });
    });

    it('propagates a failed audit write instead of committing the adjustment', async () => {
      const { service, prisma, tx, auditService } = setup();
      const item = itemRow({ currentStock: 0 });
      prisma.inventoryItem.findFirst.mockResolvedValue(item);
      tx.$queryRaw.mockResolvedValue([{ currentStock: 0 }]);
      tx.stockBatch.create.mockResolvedValue(batchRow({ itemId: item.id }));
      tx.inventoryTransaction.create.mockResolvedValue({ id: randomUUID() });
      auditService.record.mockRejectedValue(new Error('audit store down'));

      await expect(
        service.adjust(userId, {
          itemId: item.id,
          delta: 3,
          unit: 'kg',
        } as never),
      ).rejects.toThrow('audit store down');
    });

    it('writes no audit row when the stock move fails', async () => {
      const { service, prisma, tx, auditService } = setup();
      const item = itemRow({ currentStock: 5000 });
      prisma.inventoryItem.findFirst.mockResolvedValue(item);
      tx.$queryRaw.mockResolvedValue([{ currentStock: 5000 }]);
      // No batches, so FIFO cannot cover the decrease.
      tx.stockBatch.findMany.mockResolvedValue([]);

      await expect(
        service.adjust(userId, {
          itemId: item.id,
          delta: -2,
          unit: 'kg',
        } as never),
      ).rejects.toBeInstanceOf(BadRequestException);

      expect(auditService.record).not.toHaveBeenCalled();
    });

    it('rejects a cross-family unit before adjusting anything', async () => {
      const { service, prisma } = setup();
      prisma.inventoryItem.findFirst.mockResolvedValue(
        itemRow({ baseUnit: 'g' }),
      );

      const err = await service
        .adjust(userId, {
          itemId: randomUUID(),
          delta: 2,
          unit: 'liter',
        } as never)
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(BadRequestException);
      expect((err as Error).message).toBe('inventory.unit_mismatch');
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(prisma.stockBatch.create).not.toHaveBeenCalled();
      expect(prisma.inventoryItem.update).not.toHaveBeenCalled();
    });

    it('rejects an unsupported unit before adjusting anything', async () => {
      const { service, prisma } = setup();
      prisma.inventoryItem.findFirst.mockResolvedValue(itemRow());

      const err = await service
        .adjust(userId, {
          itemId: randomUUID(),
          delta: 2,
          unit: 'box',
        } as never)
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(BadRequestException);
      expect((err as Error).message).toBe('inventory.invalid_unit');
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(prisma.stockBatch.create).not.toHaveBeenCalled();
    });
  });

  describe('applyCountAdjustment (stock counts)', () => {
    it('writes exactly ONE ADJUSTMENT row when a shortage spans several batches', async () => {
      const { service, tx } = setup();
      const itemId = randomUUID();
      // Batches (3000 + 4000) equal the item's stock column, as in real data.
      tx.inventoryItem.findFirst.mockResolvedValue(
        itemRow({ id: itemId, currentStock: 7000 }),
      );
      tx.$queryRaw.mockResolvedValue([{ currentStock: 7000 }]);
      tx.stockBatch.findMany.mockResolvedValue([
        batchRow({
          itemId,
          remainingQty: 3000,
          unitCost: 0.2,
          receivedAt: new Date('2024-01-01'),
        }),
        batchRow({
          itemId,
          remainingQty: 4000,
          unitCost: 0.5,
          receivedAt: new Date('2024-02-01'),
        }),
      ]);
      tx.inventoryTransaction.create.mockResolvedValue({ id: randomUUID() });

      const result = await service.applyCountAdjustment(tx as never, {
        ownerId: userId,
        itemId,
        deltaBase: -4000,
        countId: randomUUID(),
        groupId: 'count-group-1',
        notes: 'cyc count',
        createdBy: userId,
      });

      // The whole variance is ONE ledger row, never one per batch.
      expect(tx.inventoryTransaction.create).toHaveBeenCalledTimes(1);
      const row = (
        tx.inventoryTransaction.create.mock.calls[0] as unknown as unknown[]
      )[0] as { data: Record<string, unknown> };
      expect(row.data).toMatchObject({
        type: 'ADJUSTMENT',
        direction: 'OUT',
        qtyBase: 4000,
        balanceAfter: 3000,
        groupId: 'count-group-1',
        referenceType: 'INVENTORY_COUNT',
        notes: 'cyc count',
        // The owner is its own tenant: the users FK keeps the id.
        createdBy: userId,
        createdByEmployeeId: null,
      });
      // Weighted cost of exactly what FIFO took: (3000×0.2 + 1000×0.5) / 4000.
      expect(row.data.unitCost).toBeCloseTo(0.275, 10);
      expect(row.data.totalCost).toBeCloseTo(1100, 10);
      // Both batches really lost their stock, so batches stay equal to
      // currentStock even though the ledger is aggregated.
      expect(tx.stockBatch.update).toHaveBeenCalledTimes(2);
      expect(tx.inventoryItem.update).toHaveBeenCalledWith({
        where: { id: itemId },
        data: { currentStock: { decrement: 4000 } },
      });
      expect(result).toMatchObject({ balanceAfter: 3000 });
    });

    it('writes one IN row against a new batch for a surplus, priced from the newest batch', async () => {
      const { service, tx } = setup();
      const itemId = randomUUID();
      tx.inventoryItem.findFirst.mockResolvedValue(
        itemRow({ id: itemId, currentStock: 5000 }),
      );
      tx.$queryRaw.mockResolvedValue([{ currentStock: 5000 }]);
      tx.stockBatch.findFirst.mockResolvedValue(batchRow({ unitCost: 0.5 }));
      const batch = batchRow({ itemId, initialQty: 1000, remainingQty: 1000 });
      tx.stockBatch.create.mockResolvedValue(batch);
      tx.inventoryTransaction.create.mockResolvedValue({ id: randomUUID() });

      const result = await service.applyCountAdjustment(tx as never, {
        ownerId: userId,
        itemId,
        deltaBase: 1000,
        countId: randomUUID(),
        groupId: 'count-group-2',
        createdBy: userId,
      });

      expect(tx.stockBatch.create).toHaveBeenCalledTimes(1);
      expect(tx.inventoryTransaction.create).toHaveBeenCalledTimes(1);
      const row = (
        tx.inventoryTransaction.create.mock.calls[0] as unknown as unknown[]
      )[0] as { data: Record<string, unknown> };
      expect(row.data).toMatchObject({
        type: 'ADJUSTMENT',
        direction: 'IN',
        qtyBase: 1000,
        unitCost: 0.5,
        totalCost: 500,
        balanceAfter: 6000,
        batchId: batch.id,
      });
      expect(tx.inventoryItem.update).toHaveBeenCalledWith({
        where: { id: itemId },
        data: { currentStock: { increment: 1000 } },
      });
      expect(result).toMatchObject({ balanceAfter: 6000 });
    });

    it('stores an employee actor in the employee FK of the adjustment row', async () => {
      const { service, tx } = setup();
      const employeeId = randomUUID();
      const itemId = randomUUID();
      tx.inventoryItem.findFirst.mockResolvedValue(
        itemRow({ id: itemId, currentStock: 5000 }),
      );
      tx.$queryRaw.mockResolvedValue([{ currentStock: 5000 }]);
      tx.stockBatch.findFirst.mockResolvedValue(batchRow({ unitCost: 0.5 }));
      tx.stockBatch.create.mockResolvedValue(
        batchRow({ itemId, initialQty: 1000, remainingQty: 1000 }),
      );
      tx.inventoryTransaction.create.mockResolvedValue({ id: randomUUID() });

      await service.applyCountAdjustment(tx as never, {
        ownerId: userId,
        itemId,
        deltaBase: 1000,
        countId: randomUUID(),
        groupId: 'count-group-9',
        createdBy: employeeId,
      });

      const row = (
        tx.inventoryTransaction.create.mock.calls[0] as unknown as unknown[]
      )[0] as { data: Record<string, unknown> };
      // An employee id must never reach the users FK.
      expect(row.data.createdBy).toBeNull();
      expect(row.data.createdByEmployeeId).toBe(employeeId);
    });

    it('refuses a shortage the batches cannot cover unless the item allows negative stock', async () => {
      const { service, tx } = setup();
      const itemId = randomUUID();
      tx.inventoryItem.findFirst.mockResolvedValue(
        itemRow({ id: itemId, currentStock: 5000 }),
      );
      tx.$queryRaw.mockResolvedValue([{ currentStock: 5000 }]);
      tx.stockBatch.findMany.mockResolvedValue([
        batchRow({ itemId, remainingQty: 5000 }),
      ]);

      const err = await service
        .applyCountAdjustment(tx as never, {
          ownerId: userId,
          itemId,
          deltaBase: -6000,
          countId: randomUUID(),
          groupId: 'count-group-3',
          createdBy: userId,
        })
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(BadRequestException);
      expect((err as Error).message).toBe('inventory.insufficient_stock');
      // Nothing was written for the rejected line.
      expect(tx.inventoryTransaction.create).not.toHaveBeenCalled();
      expect(tx.stockBatch.update).not.toHaveBeenCalled();
      expect(tx.inventoryItem.update).not.toHaveBeenCalled();
    });

    it('records an oversell deficit as one row without inventing a batch', async () => {
      const { service, tx } = setup();
      const itemId = randomUUID();
      tx.inventoryItem.findFirst.mockResolvedValue(
        itemRow({ id: itemId, currentStock: 5000, allowNegative: true }),
      );
      tx.$queryRaw.mockResolvedValue([{ currentStock: 5000 }]);
      tx.stockBatch.findMany.mockResolvedValue([
        batchRow({ itemId, remainingQty: 5000, unitCost: 0.2 }),
      ]);
      tx.inventoryTransaction.create.mockResolvedValue({ id: randomUUID() });

      await service.applyCountAdjustment(tx as never, {
        ownerId: userId,
        itemId,
        deltaBase: -6000,
        countId: randomUUID(),
        groupId: 'count-group-4',
        createdBy: userId,
      });

      expect(tx.inventoryTransaction.create).toHaveBeenCalledTimes(1);
      const row = (
        tx.inventoryTransaction.create.mock.calls[0] as unknown as unknown[]
      )[0] as { data: Record<string, unknown> };
      expect(row.data).toMatchObject({ qtyBase: 6000, batchId: null });
      expect(tx.inventoryItem.update).toHaveBeenCalledWith({
        where: { id: itemId },
        data: { currentStock: { decrement: 6000 } },
      });
    });

    it('reports a foreign or unknown item as absent and writes nothing', async () => {
      const { service, tx } = setup();
      tx.inventoryItem.findFirst.mockResolvedValue(null);

      await expect(
        service.applyCountAdjustment(tx as never, {
          ownerId: userId,
          itemId: randomUUID(),
          deltaBase: -2,
          countId: randomUUID(),
          groupId: 'count-group-5',
          createdBy: userId,
        }),
      ).rejects.toThrow('inventory.item_not_found');

      expect(tx.inventoryTransaction.create).not.toHaveBeenCalled();
    });

    it('rejects a non-finite delta instead of silently skipping it', async () => {
      const { service, tx } = setup();

      await expect(
        service.applyCountAdjustment(tx as never, {
          ownerId: userId,
          itemId: randomUUID(),
          deltaBase: Infinity,
          countId: randomUUID(),
          groupId: 'count-group-7',
          createdBy: userId,
        }),
      ).rejects.toThrow('inventory.invalid_quantity');

      expect(tx.inventoryItem.findFirst).not.toHaveBeenCalled();
      expect(tx.inventoryTransaction.create).not.toHaveBeenCalled();
    });

    it('holds a count-shortage crossing until the approval transaction flushes it', async () => {
      const { service, tx, messageService } = setup();
      const itemId = randomUUID();
      // minStock 4000: 5000 → 3000 crosses it, like a consume would.
      tx.inventoryItem.findFirst.mockResolvedValue(
        itemRow({
          id: itemId,
          currentStock: 5000,
          minStock: 4000,
        }),
      );
      tx.$queryRaw.mockResolvedValue([{ currentStock: 5000 }]);
      tx.stockBatch.findMany.mockResolvedValue([
        batchRow({ itemId, remainingQty: 5000 }),
      ]);
      tx.inventoryTransaction.create.mockResolvedValue({ id: randomUUID() });

      await service.applyCountAdjustment(tx as never, {
        ownerId: userId,
        itemId,
        deltaBase: -2000,
        countId: randomUUID(),
        groupId: 'count-group-8',
        createdBy: userId,
      });

      // Nothing is announced from inside the transaction: a rollback must
      // stay silent. The approval owner flushes after the commit.
      expect(messageService.createMessage).not.toHaveBeenCalled();
      service.flushLowStockInbox(tx as never);
      expect(messageService.createMessage).toHaveBeenCalledTimes(1);
    });

    it('is a no-op for a zero variance', async () => {
      const { service, tx } = setup();

      await expect(
        service.applyCountAdjustment(tx as never, {
          ownerId: userId,
          itemId: randomUUID(),
          deltaBase: 0,
          countId: randomUUID(),
          groupId: 'count-group-6',
          createdBy: userId,
        }),
      ).resolves.toBeNull();

      expect(tx.inventoryItem.findFirst).not.toHaveBeenCalled();
      expect(tx.inventoryTransaction.create).not.toHaveBeenCalled();
    });
  });

  describe('updateItem', () => {
    it('rejects a threshold unit from another family without updating', async () => {
      const { service, prisma } = setup();
      prisma.inventoryItem.findFirst.mockResolvedValue(
        itemRow({ baseUnit: 'g' }),
      );

      const err = await service
        .updateItem(userId, {
          itemId: randomUUID(),
          minStock: 5,
          minStockUnit: 'liter',
        } as never)
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(BadRequestException);
      expect((err as Error).message).toBe('inventory.unit_mismatch');
      expect(prisma.inventoryItem.update).not.toHaveBeenCalled();
    });

    it('rejects an unsupported threshold unit without updating', async () => {
      const { service, prisma } = setup();
      prisma.inventoryItem.findFirst.mockResolvedValue(itemRow());

      const err = await service
        .updateItem(userId, {
          itemId: randomUUID(),
          minStock: 5,
          minStockUnit: 'box',
        } as never)
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(BadRequestException);
      expect((err as Error).message).toBe('inventory.invalid_unit');
      expect(prisma.inventoryItem.update).not.toHaveBeenCalled();
    });
  });

  describe('deleteItem (soft delete)', () => {
    it('flags the item instead of removing it', async () => {
      const { service, prisma } = setup();
      const item = itemRow();
      prisma.inventoryItem.findFirst.mockResolvedValue(item);
      prisma.inventoryItem.update.mockResolvedValue(item);

      await service.deleteItem(userId, item.id);

      expect(prisma.inventoryItem.update).toHaveBeenCalledTimes(1);
      expect(prisma.inventoryItem.update).toHaveBeenCalledWith({
        where: { id: item.id },
        data: { isDeleted: true, isActive: false },
      });
      const usedFilter = (
        prisma.inventoryItem.findFirst.mock.calls[0] as unknown as unknown[]
      )[0] as {
        where: Record<string, unknown>;
      };
      expect(usedFilter.where.isDeleted).toBe(false);
    });
  });

  describe('reads', () => {
    it('filters low stock in SQL and still paginates the scoped page', async () => {
      const ctx = setup();
      const item = itemRow({ currentStock: 1, minStock: 10 });
      ctx.prisma.$queryRaw.mockResolvedValue([{ id: item.id }]);
      ctx.prisma.inventoryItem.findMany.mockResolvedValue([item]);
      ctx.prisma.inventoryItem.count.mockResolvedValue(1);

      const out = await ctx.service.listItems(userId, {
        search: '  flour ',
        lowStock: true,
        pageNumber: 2,
        pageSize: 5,
      });

      expect(ctx.prisma.$queryRaw).toHaveBeenCalledTimes(1);
      const query = (
        ctx.prisma.inventoryItem.findMany.mock.calls[0] as unknown as unknown[]
      )[0] as {
        where: {
          userId: string;
          isDeleted: boolean;
          isActive: boolean;
          name: { contains: string; mode: string };
          id: { in: string[] };
        };
        skip: number;
        take: number;
      };
      expect(query.where).toMatchObject({
        userId,
        isDeleted: false,
        isActive: true,
        name: { contains: 'flour', mode: 'insensitive' },
        id: { in: [item.id] },
      });
      expect(query.skip).toBe(5);
      expect(query.take).toBe(5);
      expect(out).toMatchObject({ total: 1, page: 2, limit: 5 });
      expect(out.items[0]._id).toBe(item.id);
    });

    it('normalizes Arabic keyboard variants in the item search before filtering', async () => {
      const ctx = setup();
      ctx.prisma.inventoryItem.findMany.mockResolvedValue([]);
      ctx.prisma.inventoryItem.count.mockResolvedValue(0);

      // يوسف كريمـ — Arabic ي (U+064A) / ك (U+0643) plus a trailing tatweel
      // (U+0640). Stored names use the Persian forms, so the term reaches
      // Prisma as یوسف کریم, never with the Arabic glyphs or the tatweel.
      // Escapes pin the exact codepoints the literals would blur.
      await ctx.service.listItems(userId, {
        search: '\u064A\u0648\u0633\u0641 \u0643\u0631\u064A\u0645\u0640',
      });

      const first = (
        ctx.prisma.inventoryItem.findMany.mock.calls[0] as unknown as unknown[]
      )[0] as { where: { name: { contains: string; mode: string } } };
      expect(first.where.name).toEqual({
        contains: '\u06CC\u0648\u0633\u0641 \u06A9\u0631\u06CC\u0645',
        mode: 'insensitive',
      });
      expect(first.where.name.contains).not.toContain('\u0640');

      // Leading/trailing padding and internal whitespace runs collapse too.
      await ctx.service.listItems(userId, {
        search: '  \u064A\u0648\u0633\u0641   \u0643\u0631\u064A\u0645\u0640  ',
      });
      const second = (
        ctx.prisma.inventoryItem.findMany.mock.calls[1] as unknown as unknown[]
      )[0] as { where: { name: { contains: string; mode: string } } };
      expect(second.where.name.contains).toBe(
        '\u06CC\u0648\u0633\u0641 \u06A9\u0631\u06CC\u0645',
      );
    });

    it('applies no name filter when the search normalizes to empty', async () => {
      const ctx = setup();
      ctx.prisma.inventoryItem.findMany.mockResolvedValue([]);
      ctx.prisma.inventoryItem.count.mockResolvedValue(0);

      // Padding plus a tatweel normalizes away to nothing: the empty-search
      // behaviour (no name filter at all) must survive normalization.
      await ctx.service.listItems(userId, { search: '  \u0640  ' });

      const query = (
        ctx.prisma.inventoryItem.findMany.mock.calls[0] as unknown as unknown[]
      )[0] as { where: Record<string, unknown> };
      expect(query.where.name).toBeUndefined();
      expect('name' in query.where).toBe(false);
    });

    it('values only the remaining batches and flags the low lines', async () => {
      const ctx = setup();
      const flour = itemRow({ name: 'Flour', minStock: 0, currentStock: 500 });
      const sugar = itemRow({ name: 'Sugar', minStock: 100, currentStock: 40 });
      ctx.prisma.inventoryItem.findMany.mockResolvedValue([flour, sugar]);
      ctx.prisma.stockBatch.findMany.mockResolvedValue([
        { itemId: flour.id, remainingQty: 100, unitCost: 0.333 },
        { itemId: sugar.id, remainingQty: 50, unitCost: 2 },
      ]);

      const out = await ctx.service.getValuation(userId);

      expect(out.lines).toEqual([
        {
          itemId: flour.id,
          name: 'Flour',
          baseUnit: 'g',
          qty: 100,
          value: 33.3,
          lowStock: false,
        },
        {
          itemId: sugar.id,
          name: 'Sugar',
          baseUnit: 'g',
          qty: 50,
          value: 100,
          lowStock: true,
        },
      ]);
      expect(out.totalValue).toBe(133.3);
    });

    it('flags an oversold item low from its stock column even with no batch left', async () => {
      const ctx = setup();
      // allowNegative oversell: the batches are clamped at zero, so the only
      // place the shortfall exists is the item's authoritative `currentStock`.
      const item = itemRow({
        name: 'Flour',
        minStock: 1000,
        currentStock: -500,
        allowNegative: true,
      });
      ctx.prisma.inventoryItem.findMany.mockResolvedValue([item]);
      ctx.prisma.stockBatch.findMany.mockResolvedValue([]);

      const out = await ctx.service.getValuation(userId);

      expect(out.lines).toEqual([
        {
          itemId: item.id,
          name: 'Flour',
          baseUnit: 'g',
          qty: 0,
          value: 0,
          lowStock: true,
        },
      ]);
      expect(out.totalValue).toBe(0);
      const query = (
        ctx.prisma.inventoryItem.findMany.mock.calls[0] as unknown as unknown[]
      )[0] as {
        select: Record<string, boolean>;
      };
      // The flag must come from the item column, not the remaining batches.
      expect(query.select.currentStock).toBe(true);
    });

    it('prices a FIFO estimate without mutating and reports a shortfall as infeasible', async () => {
      const ctx = setup();
      const item = itemRow();
      ctx.prisma.inventoryItem.findFirst.mockResolvedValue(item);
      ctx.prisma.stockBatch.findMany.mockResolvedValue([
        batchRow({ itemId: item.id, remainingQty: 10000, unitCost: 0.1 }),
        batchRow({ itemId: item.id, remainingQty: 20000, unitCost: 0.12 }),
      ]);

      await expect(
        ctx.service.estimateCost(userId, item.id, 15000),
      ).resolves.toEqual({
        totalCost: 1600,
        feasible: true,
        availableQty: 30000,
      });
      await expect(
        ctx.service.estimateCost(userId, item.id, 40000),
      ).resolves.toEqual({
        totalCost: 0,
        feasible: false,
        availableQty: 30000,
      });
      expect(ctx.tx.inventoryItem.update).not.toHaveBeenCalled();
      expect(ctx.tx.stockBatch.update).not.toHaveBeenCalled();
    });

    it('returns the low-stock rows behind the parameterized id selection', async () => {
      const ctx = setup();
      const item = itemRow({ currentStock: 0, minStock: 1 });
      ctx.prisma.$queryRaw.mockResolvedValue([{ id: item.id }]);
      ctx.prisma.inventoryItem.findMany.mockResolvedValue([item]);

      const items = await ctx.service.getLowStock(userId);

      expect(items[0]._id).toBe(item.id);
      const query = (
        ctx.prisma.inventoryItem.findMany.mock.calls[0] as unknown as unknown[]
      )[0] as {
        where: { id: { in: string[] } };
      };
      expect(query.where.id).toEqual({ in: [item.id] });
    });

    it('skips the follow-up read when no item is low on stock', async () => {
      const ctx = setup();
      ctx.prisma.$queryRaw.mockResolvedValue([]);

      await expect(ctx.service.getLowStock(userId)).resolves.toEqual([]);
      expect(ctx.prisma.inventoryItem.findMany).not.toHaveBeenCalled();
    });

    it('applies the item and type filters only when the item id is a UUID', async () => {
      const ctx = setup();
      ctx.prisma.inventoryTransaction.findMany.mockResolvedValue([]);
      ctx.prisma.inventoryTransaction.count.mockResolvedValue(0);

      await ctx.service.getTransactions(userId, {
        itemId: 'not-an-id',
        type: 'STOCK_OUT',
      });
      const malformed = ctx.prisma.inventoryTransaction.findMany.mock
        .calls[0][0] as { where: Record<string, unknown> };
      expect(malformed.where).toEqual({ userId, type: 'STOCK_OUT' });

      const itemId = randomUUID();
      await ctx.service.getTransactions(userId, { itemId });
      const calls = ctx.prisma.inventoryTransaction.findMany.mock.calls;
      const scoped = calls[1][0] as { where: Record<string, unknown> };
      expect(scoped.where).toEqual({ userId, itemId });
    });

    it('keeps one actor id on the wire and hides the employee-only column', async () => {
      const ctx = setup();
      const employeeId = randomUUID();
      const ownerRowId = randomUUID();
      ctx.prisma.inventoryTransaction.findMany.mockResolvedValue([
        { id: ownerRowId, createdBy: userId, createdByEmployeeId: null },
        { id: randomUUID(), createdBy: null, createdByEmployeeId: employeeId },
      ]);
      ctx.prisma.inventoryTransaction.count.mockResolvedValue(2);

      const out = await ctx.service.getTransactions(userId, {});

      expect(out.transactions[0].createdBy).toBe(userId);
      expect(out.transactions[1].createdBy).toBe(employeeId);
      expect(out.transactions[0]._id).toBe(ownerRowId);
      // The split is storage detail: the wire shape is unchanged.
      expect('createdByEmployeeId' in out.transactions[1]).toBe(false);
    });

    it('bounds expiring batches by real stock and the day horizon', async () => {
      const ctx = setup();
      ctx.prisma.stockBatch.findMany.mockResolvedValue([]);

      await ctx.service.getExpiring(userId, 7);

      const query = (
        ctx.prisma.stockBatch.findMany.mock.calls[0] as unknown as unknown[]
      )[0] as {
        where: {
          userId: string;
          remainingQty: { gt: number };
          expiryDate: { not: null; lte: Date };
          item: { isDeleted: boolean };
        };
        orderBy: Record<string, string>;
      };
      expect(query.where.userId).toBe(userId);
      expect(query.where.remainingQty).toEqual({ gt: 0 });
      expect(query.where.expiryDate.not).toBeNull();
      expect(query.where.expiryDate.lte).toBeInstanceOf(Date);
      // A soft-deleted item's batches must not surface in expiry alerts.
      expect(query.where.item).toEqual({ isDeleted: false });
      expect(query.orderBy).toEqual({ expiryDate: 'asc' });
    });

    it('flattens the owning item name onto each expiring batch without a nested item', async () => {
      const ctx = setup();
      const named = batchRow({ item: { name: 'Flour', baseUnit: 'g' } });
      const orphan = batchRow({ item: null });
      ctx.prisma.stockBatch.findMany.mockResolvedValue([named, orphan]);

      const out = (await ctx.service.getExpiring(
        userId,
        7,
      )) as unknown as Record<string, unknown>[];

      expect(out[0].itemName).toBe('Flour');
      expect(out[0].itemBaseUnit).toBe('g');
      expect(out[0]._id).toBe(named.id);
      // The join is flattened to `itemName`/`itemBaseUnit` only: the nested
      // item object must never leak onto the wire.
      expect('item' in out[0]).toBe(false);
      // A batch whose item is somehow absent still surfaces, with nulls.
      expect(out[1].itemName).toBeNull();
      expect(out[1].itemBaseUnit).toBeNull();
      expect('item' in out[1]).toBe(false);

      const query = (
        ctx.prisma.stockBatch.findMany.mock.calls[0] as unknown as unknown[]
      )[0] as { include: unknown };
      expect(query.include).toEqual({
        item: { select: { name: true, baseUnit: true } },
      });
    });

    it('returns the item detail with wire ids and the remaining-stock valuation', async () => {
      const ctx = setup();
      const item = itemRow({ currentStock: 150 });
      ctx.prisma.inventoryItem.findFirst.mockResolvedValue(item);
      ctx.prisma.stockBatch.findMany.mockResolvedValue([
        batchRow({ itemId: item.id, remainingQty: 100, unitCost: 0.5 }),
      ]);
      ctx.prisma.inventoryTransaction.findMany.mockResolvedValue([
        { id: randomUUID() },
      ]);

      const out = await ctx.service.getItemDetail(userId, item.id);

      expect(out.item._id).toBe(item.id);
      expect(out.batches[0]._id).toBeTruthy();
      expect(out.transactions[0]._id).toBeTruthy();
      expect(out.valuation).toEqual({ totalQty: 100, totalValue: 50 });
    });
  });

  describe('plan entitlement', () => {
    function planRefuses(ctx: ReturnType<typeof setup>) {
      ctx.planLimits.assertFeatureAllowed.mockRejectedValue(
        new ForbiddenException('subscription.feature_not_available'),
      );
    }

    /** Every call the gate saw, as a comparable list of tuples. */
    function asked(ctx: ReturnType<typeof setup>): [string, string][] {
      return ctx.planLimits.assertFeatureAllowed.mock.calls as [
        string,
        string,
      ][];
    }

    it('asks for the receipts flag on a stock-in, which is the goods receipt', async () => {
      const ctx = setup();
      const item = itemRow();
      ctx.prisma.inventoryItem.findFirst.mockResolvedValue(item);
      ctx.tx.$queryRaw.mockResolvedValue([{ currentStock: 0 }]);
      ctx.tx.stockBatch.create.mockResolvedValue(batchRow({ itemId: item.id }));
      ctx.tx.inventoryTransaction.create.mockResolvedValue({
        id: randomUUID(),
      });

      await ctx.service.stockIn(userId, {
        itemId: item.id,
        qty: 1,
        unit: 'kg',
        unitPrice: 100,
      } as never);

      // «رسپی ورود کالا» is the stock-in, so it asks for `receipts` and never
      // for the general `inventory` flag.
      expect(ctx.planLimits.assertFeatureAllowed).toHaveBeenCalledWith(
        userId,
        'receipts',
      );
      expect(ctx.planLimits.assertFeatureAllowed).not.toHaveBeenCalledWith(
        userId,
        'inventory',
      );
    });

    it('asks for the inventory flag on every warehouse write', async () => {
      const ctx = setup();
      const item = itemRow();
      ctx.prisma.inventoryItem.create.mockResolvedValue(item);
      ctx.prisma.inventoryItem.findFirst.mockResolvedValue(item);
      ctx.prisma.inventoryItem.update.mockResolvedValue(item);
      ctx.tx.$queryRaw.mockResolvedValue([{ currentStock: 0 }]);
      ctx.tx.stockBatch.create.mockResolvedValue(batchRow({ itemId: item.id }));
      ctx.tx.inventoryTransaction.create.mockResolvedValue({
        id: randomUUID(),
      });

      await ctx.service.createItem(userId, {
        name: 'Flour',
        unit: 'kg',
      } as never);
      await ctx.service.updateItem(userId, {
        itemId: item.id,
        name: 'Flour 2',
      } as never);
      await ctx.service.deleteItem(userId, item.id);
      await ctx.service.adjust(userId, {
        itemId: item.id,
        delta: 5,
        unit: 'kg',
      } as never);

      expect(asked(ctx).length).toBeGreaterThanOrEqual(4);
      for (const call of asked(ctx)) {
        expect(call).toEqual([userId, 'inventory']);
      }
    });

    it('asks for the inventory flag on every warehouse read', async () => {
      const ctx = setup();
      const item = itemRow();
      ctx.prisma.inventoryItem.findFirst.mockResolvedValue(item);
      ctx.prisma.inventoryItem.findMany.mockResolvedValue([]);
      ctx.prisma.inventoryItem.count.mockResolvedValue(0);
      ctx.prisma.$queryRaw.mockResolvedValue([]);
      ctx.prisma.stockBatch.findMany.mockResolvedValue([]);
      ctx.prisma.inventoryTransaction.findMany.mockResolvedValue([]);
      ctx.prisma.inventoryTransaction.count.mockResolvedValue(0);

      await ctx.service.listItems(userId);
      await ctx.service.getItemDetail(userId, item.id);
      await ctx.service.estimateCost(userId, item.id, 100);
      await ctx.service.getValuation(userId);
      await ctx.service.getLowStock(userId);
      await ctx.service.getExpiring(userId);
      await ctx.service.getTransactions(userId);

      expect(asked(ctx).length).toBeGreaterThanOrEqual(7);
      for (const call of asked(ctx)) {
        expect(call).toEqual([userId, 'inventory']);
      }
    });

    it('refuses a receipt when the plan has none, writing no batch', async () => {
      const ctx = setup();
      const item = itemRow();
      planRefuses(ctx);

      await expect(
        ctx.service.stockIn(userId, {
          itemId: item.id,
          qty: 1,
          unit: 'kg',
          unitPrice: 100,
        } as never),
      ).rejects.toThrow('subscription.feature_not_available');

      // Nothing was even read to price the receipt, and nothing was written.
      expect(ctx.prisma.inventoryItem.findFirst).not.toHaveBeenCalled();
      expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
      expect(ctx.tx.stockBatch.create).not.toHaveBeenCalled();
      expect(ctx.tx.inventoryTransaction.create).not.toHaveBeenCalled();
      expect(ctx.tx.inventoryItem.update).not.toHaveBeenCalled();
    });

    it('refuses warehouse management with no inventory plan, writing nothing', async () => {
      const ctx = setup();
      planRefuses(ctx);

      await expect(
        ctx.service.createItem(userId, { name: 'Flour', unit: 'kg' } as never),
      ).rejects.toThrow('subscription.feature_not_available');
      await expect(ctx.service.listItems(userId)).rejects.toThrow(
        'subscription.feature_not_available',
      );

      expect(ctx.prisma.inventoryItem.create).not.toHaveBeenCalled();
      expect(ctx.prisma.inventoryItem.findMany).not.toHaveBeenCalled();
      expect(ctx.prisma.inventoryItem.count).not.toHaveBeenCalled();
    });

    it('leaves the order-flow deduction ungated, since orders already gated', async () => {
      const ctx = setup();
      const item = itemRow({ currentStock: 30000 });
      ctx.prisma.inventoryItem.findFirst.mockResolvedValue(item);
      ctx.tx.$queryRaw.mockResolvedValue([{ currentStock: 30000 }]);
      ctx.tx.stockBatch.findMany.mockResolvedValue([
        batchRow({ remainingQty: 30000, itemId: item.id }),
      ]);
      ctx.tx.inventoryTransaction.createMany.mockResolvedValue({ count: 1 });
      // A plan that refuses everything: a second gate here would make the
      // order path depend on a warehouse flag the tenant may legitimately not
      // have paid for.
      planRefuses(ctx);

      const result = await ctx.service.consume(userId, {
        itemId: item.id,
        qty: 15,
        unit: 'kg',
        type: 'STOCK_OUT',
      } as never);

      expect(result.totalQtyBase).toBe(15000);
      expect(ctx.tx.inventoryTransaction.createMany).toHaveBeenCalledTimes(1);
      expect(ctx.planLimits.assertFeatureAllowed).not.toHaveBeenCalled();
    });

    it('leaves the cancellation credit ungated, so stock is never stranded', async () => {
      const ctx = setup();
      const item = itemRow({ currentStock: 15000 });
      const batch = batchRow({ remainingQty: 0, itemId: item.id });
      ctx.prisma.inventoryItem.findFirst.mockResolvedValue(item);
      ctx.prisma.stockBatch.findMany.mockResolvedValue([{ id: batch.id }]);
      ctx.tx.stockBatch.findMany.mockResolvedValue([
        { id: batch.id, remainingQty: batch.remainingQty },
      ]);
      ctx.tx.$queryRaw.mockResolvedValue([{ currentStock: 15000 }]);
      ctx.tx.inventoryTransaction.createMany.mockResolvedValue({ count: 1 });
      planRefuses(ctx);

      const result = await ctx.service.returnAllocations(userId, {
        itemId: item.id,
        allocations: [{ batchId: batch.id, qtyBase: 10000, unitCost: 0.1 }],
        createdBy: userId,
      } as never);

      expect(result.totalQtyBase).toBe(10000);
      expect(ctx.tx.inventoryTransaction.createMany).toHaveBeenCalledTimes(1);
      expect(ctx.planLimits.assertFeatureAllowed).not.toHaveBeenCalled();
    });
  });

  describe('importMany (bulk import)', () => {
    function importRow(overrides: Record<string, unknown> = {}) {
      return { name: 'Flour', unit: 'kg', ...overrides };
    }

    it('creates every row when no itemId is given, preserving input order', async () => {
      const { service, prisma } = setup();
      const first = itemRow({ name: 'Flour' });
      const second = itemRow({ name: 'Sugar' });
      prisma.inventoryItem.create
        .mockResolvedValueOnce(first)
        .mockResolvedValueOnce(second);

      const result = await service.importMany(userId, {
        items: [
          importRow({ name: 'Flour', unit: 'kg' }),
          importRow({ name: 'Sugar', unit: 'g' }),
        ],
      } as never);

      expect(result.summary).toEqual({
        total: 2,
        created: 2,
        updated: 0,
        failed: 0,
      });
      expect(result.results).toEqual([
        {
          index: 0,
          status: 'created',
          itemId: first.id,
          name: 'Flour',
        },
        {
          index: 1,
          status: 'created',
          itemId: second.id,
          name: 'Sugar',
        },
      ]);
      expect(prisma.inventoryItem.create).toHaveBeenCalledTimes(2);
      expect(prisma.inventoryItem.update).not.toHaveBeenCalled();
    });

    it('routes rows carrying itemId through the update path', async () => {
      const { service, prisma } = setup();
      const item = itemRow({ name: 'Flour', baseUnit: 'g' });
      prisma.inventoryItem.findFirst.mockResolvedValue(item);
      prisma.inventoryItem.update.mockResolvedValue(item);

      const result = await service.importMany(userId, {
        items: [
          importRow({
            itemId: item.id,
            name: 'Flour fine',
            unit: 'kg',
            minStock: 5,
          }),
        ],
      } as never);

      expect(result.summary).toEqual({
        total: 1,
        created: 0,
        updated: 1,
        failed: 0,
      });
      expect(result.results).toEqual([
        {
          index: 0,
          status: 'updated',
          itemId: item.id,
          name: 'Flour fine',
        },
      ]);
      expect(prisma.inventoryItem.create).not.toHaveBeenCalled();
      // minStock rides in the row unit (kg) and lands in base (g).
      expect(prisma.inventoryItem.update).toHaveBeenCalledTimes(1);
      expect(prisma.inventoryItem.update).toHaveBeenCalledWith({
        where: { id: item.id },
        data: objectContaining({ name: 'Flour fine', minStock: 5000 }),
      });
    });

    it('isolates failures per row: one create, one update, one foreign id', async () => {
      const { service, prisma } = setup();
      const created = itemRow({ name: 'Flour' });
      const owned = itemRow({ name: 'Sugar', baseUnit: 'g' });
      prisma.inventoryItem.create.mockResolvedValue(created);
      // Reads in order: the owned row's ownership check, then the foreign
      // row's ownership check which misses. `updateItem` re-reads only once.
      prisma.inventoryItem.findFirst
        .mockResolvedValueOnce(owned)
        .mockResolvedValue(null);
      prisma.inventoryItem.update.mockResolvedValue(owned);

      const result = await service.importMany(userId, {
        items: [
          importRow({ name: 'Flour', unit: 'kg' }),
          importRow({
            itemId: owned.id,
            name: 'Sugar fine',
            unit: 'g',
          }),
          importRow({ itemId: randomUUID(), name: 'Ghost', unit: 'kg' }),
        ],
      } as never);

      expect(result.summary).toEqual({
        total: 3,
        created: 1,
        updated: 1,
        failed: 1,
      });
      expect(result.results).toEqual([
        { index: 0, status: 'created', itemId: created.id, name: 'Flour' },
        { index: 1, status: 'updated', itemId: owned.id, name: 'Sugar fine' },
        {
          index: 2,
          status: 'failed',
          name: 'Ghost',
          reason: 'inventory.item_not_found',
        },
      ]);
      expect(prisma.inventoryItem.create).toHaveBeenCalledTimes(1);
      expect(prisma.inventoryItem.update).toHaveBeenCalledTimes(1);
    });

    it('marks every row failed when every id belongs to another tenant, writing nothing', async () => {
      const { service, prisma } = setup();
      prisma.inventoryItem.findFirst.mockResolvedValue(null);

      const result = await service.importMany(userId, {
        items: [
          importRow({ itemId: randomUUID(), name: 'A', unit: 'kg' }),
          importRow({ itemId: randomUUID(), name: 'B', unit: 'g' }),
        ],
      } as never);

      expect(result.summary).toEqual({
        total: 2,
        created: 0,
        updated: 0,
        failed: 2,
      });
      for (const row of result.results) {
        expect(row.status).toBe('failed');
        expect(row.reason).toBe('inventory.item_not_found');
        expect(row).not.toHaveProperty('itemId');
      }
      expect(prisma.inventoryItem.create).not.toHaveBeenCalled();
      expect(prisma.inventoryItem.update).not.toHaveBeenCalled();
    });

    it('reports a malformed itemId as a failed row, never as forbidden', async () => {
      const { service, prisma } = setup();

      const result = await service.importMany(userId, {
        items: [importRow({ itemId: 'not-an-id', name: 'X', unit: 'kg' })],
      } as never);

      expect(result.summary).toEqual({
        total: 1,
        created: 0,
        updated: 0,
        failed: 1,
      });
      expect(result.results).toEqual([
        {
          index: 0,
          status: 'failed',
          name: 'X',
          reason: 'inventory.item_not_found',
        },
      ]);
      expect(prisma.inventoryItem.findFirst).not.toHaveBeenCalled();
      expect(prisma.inventoryItem.update).not.toHaveBeenCalled();
    });

    it('fails a row with an unsupported unit under a bare i18n key while the rest still land', async () => {
      const { service, prisma } = setup();
      const created = itemRow({ name: 'Flour' });
      prisma.inventoryItem.create.mockResolvedValue(created);

      const result = await service.importMany(userId, {
        items: [
          importRow({ name: 'Flour', unit: 'kg' }),
          importRow({ name: 'Mystery', unit: 'box' }),
        ],
      } as never);

      expect(result.summary).toEqual({
        total: 2,
        created: 1,
        updated: 0,
        failed: 1,
      });
      expect(result.results[0]).toMatchObject({
        index: 0,
        status: 'created',
      });
      expect(result.results[1].status).toBe('failed');
      expect(result.results[1].reason).toBe('inventory.invalid_unit');
      // Per-row isolation: the good row was still persisted.
      expect(prisma.inventoryItem.create).toHaveBeenCalledTimes(1);
    });

    it('fails an update row whose unit type cannot convert to the item base unit', async () => {
      const { service, prisma } = setup();
      const item = itemRow({ name: 'Flour', baseUnit: 'g' });
      prisma.inventoryItem.findFirst.mockResolvedValue(item);

      const result = await service.importMany(userId, {
        items: [
          importRow({
            itemId: item.id,
            name: 'Flour',
            unit: 'ml',
            minStock: 1,
          }),
        ],
      } as never);

      expect(result.results).toEqual([
        {
          index: 0,
          status: 'failed',
          name: 'Flour',
          reason: 'inventory.unit_mismatch',
        },
      ]);
      expect(prisma.inventoryItem.update).not.toHaveBeenCalled();
    });

    it('treats the row unit as display-only on updates without minStock', async () => {
      const { service, prisma } = setup();
      const item = itemRow({ name: 'Flour', baseUnit: 'g' });
      prisma.inventoryItem.findFirst.mockResolvedValue(item);
      prisma.inventoryItem.update.mockResolvedValue(item);

      const result = await service.importMany(userId, {
        items: [
          importRow({
            itemId: item.id,
            name: 'Flour fine',
            unit: 'ml',
          }),
        ],
      } as never);

      expect(result.summary).toEqual({
        total: 1,
        created: 0,
        updated: 1,
        failed: 0,
      });
      expect(prisma.inventoryItem.update).toHaveBeenCalledWith({
        where: { id: item.id },
        data: objectContaining({ name: 'Flour fine' }),
      });
    });

    it('refuses the whole batch when the plan has no inventory, writing nothing', async () => {
      const { service, prisma, planLimits } = setup();
      planLimits.assertFeatureAllowed.mockRejectedValue(
        new ForbiddenException('subscription.feature_not_available'),
      );

      await expect(
        service.importMany(userId, {
          items: [importRow({ name: 'Flour', unit: 'kg' })],
        } as never),
      ).rejects.toThrow('subscription.feature_not_available');

      expect(prisma.inventoryItem.findFirst).not.toHaveBeenCalled();
      expect(prisma.inventoryItem.create).not.toHaveBeenCalled();
      expect(prisma.inventoryItem.update).not.toHaveBeenCalled();
    });
  });

  describe('exportCsv (#113)', () => {
    async function streamText(stream: {
      [Symbol.asyncIterator](): AsyncIterator<unknown>;
    }): Promise<string> {
      const chunks: string[] = [];
      for await (const chunk of stream) {
        chunks.push(String(chunk));
      }
      return chunks.join('');
    }

    it('streams the header plus one CSV line per item', async () => {
      const ctx = setup();
      const first = itemRow({ name: 'Flour' });
      const second = itemRow({ name: 'Sugar', currentStock: 200 });
      ctx.prisma.inventoryItem.findMany.mockResolvedValue([first, second]);

      const { stream, filename } = await ctx.service.exportCsv(userId);

      expect(filename).toBe('inventory-export.csv');
      const text = await streamText(stream);
      const lines = text.split('\n');
      // BOM-prefixed header, two rows, trailing newline.
      expect(lines[0]).toBe(
        '\uFEFFid,name,baseUnit,currentStock,minStock,lowStock',
      );
      expect(lines[1]).toBe(`${first.id},Flour,g,0,0,true`);
      expect(lines[2]).toBe(`${second.id},Sugar,g,200,0,false`);
      expect(ctx.prisma.inventoryItem.findMany).toHaveBeenCalledTimes(1);
      const query = (
        ctx.prisma.inventoryItem.findMany.mock.calls[0] as unknown as unknown[]
      )[0] as {
        where: { userId: string; isDeleted: boolean };
        take: number;
      };
      expect(query.where).toMatchObject({ userId, isDeleted: false });
      expect(query.take).toBeGreaterThan(0);
    });

    it('escapes commas and quotes instead of breaking the columns', async () => {
      const ctx = setup();
      const tricky = itemRow({ name: 'آرد, "سفید"' });
      ctx.prisma.inventoryItem.findMany.mockResolvedValue([tricky]);

      const { stream } = await ctx.service.exportCsv(userId);
      const text = await streamText(stream);

      expect(text).toContain('"آرد, ""سفید"""');
    });

    it('exports only the header when the warehouse is empty', async () => {
      const ctx = setup();
      ctx.prisma.inventoryItem.findMany.mockResolvedValue([]);

      const { stream } = await ctx.service.exportCsv(userId);
      const text = await streamText(stream);

      expect(text).toBe(
        '\uFEFFid,name,baseUnit,currentStock,minStock,lowStock\n',
      );
    });

    it('refuses the export when the plan has no inventory, reading nothing', async () => {
      const ctx = setup();
      ctx.planLimits.assertFeatureAllowed.mockRejectedValue(
        new ForbiddenException('subscription.feature_not_available'),
      );

      await expect(ctx.service.exportCsv(userId)).rejects.toThrow(
        'subscription.feature_not_available',
      );
      expect(ctx.prisma.inventoryItem.findMany).not.toHaveBeenCalled();
    });
  });
});
