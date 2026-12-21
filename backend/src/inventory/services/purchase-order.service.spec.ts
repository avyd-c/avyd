import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { PurchaseOrderService } from './purchase-order.service';

const ownerId = randomUUID();

function setup() {
  const purchaseOrderRepository = {
    create: jest.fn(),
    findOwnedById: jest.fn(),
    list: jest.fn(),
    updateDraftHeader: jest.fn(),
    claimStatus: jest.fn(),
    deleteDraft: jest.fn(),
    findInventoryItem: jest.fn(),
    lockPurchaseOrder: jest.fn(),
    findReceipt: jest.fn(),
    createReceipt: jest.fn(),
    finishReceipt: jest.fn(),
    incrementReceived: jest.fn(),
    listItems: jest.fn(),
    updateStatus: jest.fn(),
  };
  const supplierRepository = { findOwnedById: jest.fn() };
  const inventoryService = { stockIn: jest.fn() };
  const tx = { marker: 'tx' };
  const prisma = {
    $transaction: jest.fn((work: (client: unknown) => unknown) => work(tx)),
  };
  const service = new PurchaseOrderService(
    purchaseOrderRepository as never,
    supplierRepository as never,
    inventoryService as never,
    prisma as never,
  );
  return {
    service,
    purchaseOrderRepository,
    supplierRepository,
    inventoryService,
    prisma,
    tx,
  };
}

/** One stored purchase-order line. */
function poItemRow(overrides: Record<string, unknown> = {}) {
  return {
    id: randomUUID(),
    purchaseOrderId: randomUUID(),
    itemId: randomUUID(),
    itemNameSnapshot: 'Flour',
    unit: 'kg',
    orderedQty: 10,
    receivedQty: 0,
    unitPrice: 100,
    sortOrder: 0,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  };
}

/** One stored purchase order with its lines. */
function poRow(overrides: Record<string, unknown> = {}) {
  return {
    id: randomUUID(),
    ownerId,
    supplierId: randomUUID(),
    supplierNameSnapshot: 'Ali Flour',
    status: 'approved',
    notes: '',
    expectedAt: null,
    approvedAt: new Date('2026-01-01T00:00:00.000Z'),
    receivedAt: null,
    cancelledAt: null,
    cancelReason: '',
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    items: [],
    ...overrides,
  };
}

/** One stored receipt (the frozen result of a delivery). */
function receiptRow(overrides: Record<string, unknown> = {}) {
  return {
    id: randomUUID(),
    purchaseOrderId: randomUUID(),
    idempotencyKey: 'delivery-1',
    lines: [],
    receivedAt: new Date('2026-01-02T00:00:00.000Z'),
    ...overrides,
  };
}

describe('PurchaseOrderService', () => {
  describe('create', () => {
    it('snapshots the item name and unit and stores the order under the tenant', async () => {
      const { service, purchaseOrderRepository, supplierRepository } = setup();
      const supplierId = randomUUID();
      const itemId = randomUUID();
      supplierRepository.findOwnedById.mockResolvedValue({
        id: supplierId,
        name: 'Ali Flour',
      });
      purchaseOrderRepository.findInventoryItem.mockResolvedValue({
        id: itemId,
        name: 'Flour',
        baseUnit: 'g',
      });
      purchaseOrderRepository.create.mockResolvedValue(
        poRow({ status: 'draft', items: [poItemRow({ itemId })] }),
      );

      await service.create(ownerId, {
        supplierId,
        items: [{ itemId, qty: 10, unit: 'kg', unitPrice: 100 }],
      } as never);

      expect(purchaseOrderRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({
          ownerId,
          supplierId,
          supplierNameSnapshot: 'Ali Flour',
          items: [
            expect.objectContaining({
              itemId,
              itemNameSnapshot: 'Flour',
              unit: 'kg',
              orderedQty: 10,
              unitPrice: 100,
              sortOrder: 0,
            }),
          ],
        }),
      );
    });

    it("refuses another tenant's supplier before writing", async () => {
      const { service, purchaseOrderRepository, supplierRepository } = setup();
      supplierRepository.findOwnedById.mockResolvedValue(null);

      const err = await service
        .create(ownerId, {
          supplierId: randomUUID(),
          items: [
            {
              itemId: randomUUID(),
              qty: 1,
              unit: 'kg',
              unitPrice: 1,
            },
          ],
        } as never)
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(NotFoundException);
      expect((err as Error).message).toBe('inventory.supplier_not_found');
      expect(purchaseOrderRepository.create).not.toHaveBeenCalled();
    });

    it('rejects a line whose unit cannot convert to the item base unit', async () => {
      const { service, purchaseOrderRepository, supplierRepository } = setup();
      supplierRepository.findOwnedById.mockResolvedValue({
        id: randomUUID(),
        name: 'Ali Flour',
      });
      purchaseOrderRepository.findInventoryItem.mockResolvedValue({
        id: randomUUID(),
        name: 'Flour',
        baseUnit: 'g',
      });

      const err = await service
        .create(ownerId, {
          supplierId: randomUUID(),
          items: [
            { itemId: randomUUID(), qty: 1, unit: 'liter', unitPrice: 1 },
          ],
        } as never)
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(BadRequestException);
      expect((err as Error).message).toBe('inventory.unit_mismatch');
      expect(purchaseOrderRepository.create).not.toHaveBeenCalled();
    });

    it('maps a supplier deleted mid-write to the 404 key instead of a 500', async () => {
      const { service, purchaseOrderRepository, supplierRepository } = setup();
      supplierRepository.findOwnedById.mockResolvedValue({
        id: randomUUID(),
        name: 'Ali Flour',
      });
      purchaseOrderRepository.findInventoryItem.mockResolvedValue({
        id: randomUUID(),
        name: 'Flour',
        baseUnit: 'g',
      });
      // The FK rejects the insert: the supplier row vanished after the check.
      purchaseOrderRepository.create.mockRejectedValue({ code: 'P2003' });

      const err = await service
        .create(ownerId, {
          supplierId: randomUUID(),
          items: [{ itemId: randomUUID(), qty: 1, unit: 'kg', unitPrice: 1 }],
        } as never)
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(NotFoundException);
      expect((err as Error).message).toBe('inventory.supplier_not_found');
    });
  });

  describe('approve', () => {
    it('claims the draft atomically and returns the approved order', async () => {
      const { service, purchaseOrderRepository } = setup();
      const order = poRow({ status: 'draft' });
      purchaseOrderRepository.findOwnedById
        .mockResolvedValueOnce(order)
        .mockResolvedValue({ ...order, status: 'approved' });
      purchaseOrderRepository.claimStatus.mockResolvedValue(1);

      const result = await service.approve(ownerId, {
        purchaseOrderId: order.id,
      } as never);

      expect(purchaseOrderRepository.claimStatus).toHaveBeenCalledWith(
        ownerId,
        order.id,
        ['draft'],
        expect.objectContaining({ status: 'approved' }),
      );
      expect(result.status).toBe('approved');
    });

    it('refuses to approve an order that is no longer a draft', async () => {
      const { service, purchaseOrderRepository } = setup();
      purchaseOrderRepository.findOwnedById.mockResolvedValue(
        poRow({ status: 'approved' }),
      );

      await expect(
        service.approve(ownerId, { purchaseOrderId: randomUUID() } as never),
      ).rejects.toThrow('inventory.purchase_order_not_approvable');
      expect(purchaseOrderRepository.claimStatus).not.toHaveBeenCalled();
    });
  });

  describe('receive', () => {
    /**
     * The acceptance scenario: a PO of 10 units, a delivery of 6. One stock-in
     * of 6, the line accumulates 6, and the order stays open (4 remaining).
     */
    it('receives 6 of 10: stock rises by 6 and the order stays open for 4', async () => {
      const { service, purchaseOrderRepository, inventoryService, prisma, tx } =
        setup();
      const line = poItemRow({ orderedQty: 10, receivedQty: 0 });
      const order = poRow({ status: 'approved', items: [line] });
      const updated = poRow({
        id: order.id,
        status: 'partially_received',
        items: [{ ...line, receivedQty: 6 }],
      });
      const receipt = receiptRow({ purchaseOrderId: order.id });
      const batchId = randomUUID();
      const transactionId = randomUUID();

      purchaseOrderRepository.findOwnedById
        .mockResolvedValueOnce(order)
        .mockResolvedValueOnce(order)
        .mockResolvedValue(updated);
      purchaseOrderRepository.findReceipt
        .mockResolvedValueOnce(null) // before the transaction
        .mockResolvedValueOnce(null) // under the row lock: no concurrent receipt
        .mockResolvedValue({
          ...receipt,
          lines: [
            {
              purchaseOrderItemId: line.id,
              itemId: line.itemId,
              qty: 6,
              batchId,
              transactionId,
            },
          ],
        });
      purchaseOrderRepository.createReceipt.mockResolvedValue(receipt);
      inventoryService.stockIn.mockResolvedValue({
        batch: { id: batchId, _id: batchId },
        transaction: { id: transactionId, _id: transactionId },
        balanceAfter: 6000,
      });
      purchaseOrderRepository.incrementReceived.mockResolvedValue(1);
      purchaseOrderRepository.listItems.mockResolvedValue([
        { ...line, receivedQty: 6 },
      ]);
      purchaseOrderRepository.updateStatus.mockResolvedValue(1);
      purchaseOrderRepository.finishReceipt.mockResolvedValue(receipt);

      const result = await service.receive(
        ownerId,
        {
          purchaseOrderId: order.id,
          idempotencyKey: 'delivery-1',
          items: [{ purchaseOrderItemId: line.id, qty: 6 }],
        } as never,
        ownerId,
      );

      expect(inventoryService.stockIn).toHaveBeenCalledTimes(1);
      expect(inventoryService.stockIn).toHaveBeenCalledWith(
        ownerId,
        expect.objectContaining({
          itemId: line.itemId,
          qty: 6,
          unit: 'kg',
          unitPrice: 100,
        }),
        ownerId,
        tx,
        expect.objectContaining({
          purchaseOrderItemId: line.id,
          referenceType: 'PURCHASE_ORDER',
          referenceId: order.id,
        }),
      );
      // The line accumulates 6 and the order stays open: 4 remaining.
      expect(purchaseOrderRepository.incrementReceived).toHaveBeenCalledWith(
        line.id,
        6,
        tx,
      );
      expect(purchaseOrderRepository.updateStatus).toHaveBeenCalledWith(
        order.id,
        'partially_received',
        {},
        tx,
      );
      expect(result.replayed).toBe(false);
      expect(result.purchaseOrder.status).toBe('partially_received');
      expect(result.purchaseOrder.items[0].remainingQty).toBe(4);
      expect(result.receipt.lines).toHaveLength(1);
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    });

    it('forwards an employee actor to the stock-in that writes the ledger row', async () => {
      const { service, purchaseOrderRepository, inventoryService } = setup();
      const employeeId = randomUUID();
      const line = poItemRow({ orderedQty: 10, receivedQty: 0 });
      const order = poRow({ status: 'approved', items: [line] });
      const receipt = receiptRow({ purchaseOrderId: order.id });
      const batchId = randomUUID();
      const transactionId = randomUUID();

      purchaseOrderRepository.findOwnedById.mockResolvedValue(order);
      purchaseOrderRepository.findReceipt
        .mockResolvedValueOnce(null) // before the transaction
        .mockResolvedValueOnce(null) // under the row lock: no concurrent receipt
        .mockResolvedValue({
          ...receipt,
          lines: [
            {
              purchaseOrderItemId: line.id,
              itemId: line.itemId,
              qty: 6,
              batchId,
              transactionId,
            },
          ],
        });
      purchaseOrderRepository.createReceipt.mockResolvedValue(receipt);
      inventoryService.stockIn.mockResolvedValue({
        batch: { id: batchId, _id: batchId },
        transaction: { id: transactionId, _id: transactionId },
        balanceAfter: 6000,
      });
      purchaseOrderRepository.incrementReceived.mockResolvedValue(1);
      purchaseOrderRepository.listItems.mockResolvedValue([
        { ...line, receivedQty: 6 },
      ]);
      purchaseOrderRepository.updateStatus.mockResolvedValue(1);
      purchaseOrderRepository.finishReceipt.mockResolvedValue(receipt);

      await service.receive(
        ownerId,
        {
          purchaseOrderId: order.id,
          idempotencyKey: 'delivery-1',
          items: [{ purchaseOrderItemId: line.id, qty: 6 }],
        } as never,
        employeeId,
      );

      // The actor id is forwarded unchanged; stockIn owns the users/employee
      // FK split, so receive never writes an employee id into a users FK.
      expect(inventoryService.stockIn).toHaveBeenCalledTimes(1);
      expect(inventoryService.stockIn).toHaveBeenCalledWith(
        ownerId,
        expect.objectContaining({ itemId: line.itemId, qty: 6 }),
        employeeId,
        expect.anything(),
        expect.objectContaining({ purchaseOrderItemId: line.id }),
      );
    });

    it('marks the order received once the last unit arrives', async () => {
      const { service, purchaseOrderRepository, inventoryService } = setup();
      const line = poItemRow({ orderedQty: 10, receivedQty: 6 });
      const order = poRow({ status: 'partially_received', items: [line] });
      const updated = poRow({
        id: order.id,
        status: 'received',
        items: [{ ...line, receivedQty: 10 }],
      });
      const receipt = receiptRow({ purchaseOrderId: order.id });

      purchaseOrderRepository.findOwnedById
        .mockResolvedValueOnce(order)
        .mockResolvedValueOnce(order)
        .mockResolvedValue(updated);
      purchaseOrderRepository.findReceipt
        .mockResolvedValueOnce(null) // before the transaction
        .mockResolvedValueOnce(null) // under the row lock: no concurrent receipt
        .mockResolvedValue(receipt);
      purchaseOrderRepository.createReceipt.mockResolvedValue(receipt);
      inventoryService.stockIn.mockResolvedValue({
        batch: { id: randomUUID() },
        transaction: { id: randomUUID() },
      });
      purchaseOrderRepository.incrementReceived.mockResolvedValue(1);
      purchaseOrderRepository.listItems.mockResolvedValue([
        { ...line, receivedQty: 10 },
      ]);
      purchaseOrderRepository.updateStatus.mockResolvedValue(1);
      purchaseOrderRepository.finishReceipt.mockResolvedValue(receipt);

      const result = await service.receive(
        ownerId,
        {
          purchaseOrderId: order.id,
          idempotencyKey: 'delivery-2',
          items: [{ purchaseOrderItemId: line.id, qty: 4 }],
        } as never,
        ownerId,
      );

      expect(purchaseOrderRepository.updateStatus).toHaveBeenCalledWith(
        order.id,
        'received',
        expect.objectContaining({ receivedAt: expect.any(Date) as Date }),
        expect.anything(),
      );
      expect(result.purchaseOrder.status).toBe('received');
    });

    it('replays the same delivery key without a second stock write', async () => {
      const { service, purchaseOrderRepository, inventoryService, prisma } =
        setup();
      const line = poItemRow();
      const order = poRow({ items: [line] });
      const frozen = [
        {
          purchaseOrderItemId: line.id,
          itemId: line.itemId,
          qty: 6,
          batchId: randomUUID(),
          transactionId: randomUUID(),
        },
      ];
      purchaseOrderRepository.findOwnedById.mockResolvedValue(order);
      purchaseOrderRepository.findReceipt.mockResolvedValue(
        receiptRow({ purchaseOrderId: order.id, lines: frozen }),
      );

      const result = await service.receive(
        ownerId,
        {
          purchaseOrderId: order.id,
          idempotencyKey: 'delivery-1',
          items: [{ purchaseOrderItemId: line.id, qty: 6 }],
        } as never,
        ownerId,
      );

      expect(result.replayed).toBe(true);
      expect(result.receipt.lines).toEqual(frozen);
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(inventoryService.stockIn).not.toHaveBeenCalled();
      expect(purchaseOrderRepository.createReceipt).not.toHaveBeenCalled();
      expect(purchaseOrderRepository.incrementReceived).not.toHaveBeenCalled();
    });

    it('treats a lost idempotency race as a replay, not an error', async () => {
      const { service, purchaseOrderRepository, inventoryService } = setup();
      const line = poItemRow();
      const order = poRow({ items: [line] });
      const receipt = receiptRow({ purchaseOrderId: order.id });

      purchaseOrderRepository.findOwnedById.mockResolvedValue(order);
      purchaseOrderRepository.findReceipt
        .mockResolvedValueOnce(null) // before the transaction
        .mockResolvedValueOnce(null) // under the row lock: the winner is not committed yet
        .mockResolvedValue(receipt);
      // The concurrent request committed the same key first.
      purchaseOrderRepository.createReceipt.mockRejectedValue(
        Object.assign(new Error('unique'), { code: 'P2002' }),
      );

      const result = await service.receive(
        ownerId,
        {
          purchaseOrderId: order.id,
          idempotencyKey: 'delivery-1',
          items: [{ purchaseOrderItemId: line.id, qty: 6 }],
        } as never,
        ownerId,
      );

      expect(result.replayed).toBe(true);
      expect(inventoryService.stockIn).not.toHaveBeenCalled();
      expect(purchaseOrderRepository.incrementReceived).not.toHaveBeenCalled();
      expect(purchaseOrderRepository.updateStatus).not.toHaveBeenCalled();
    });

    it("reports another tenant's purchase order as absent and writes nothing", async () => {
      const { service, purchaseOrderRepository, inventoryService, prisma } =
        setup();
      purchaseOrderRepository.findOwnedById.mockResolvedValue(null);

      const err = await service
        .receive(
          ownerId,
          {
            purchaseOrderId: randomUUID(),
            idempotencyKey: 'delivery-1',
            items: [{ purchaseOrderItemId: randomUUID(), qty: 1 }],
          } as never,
          ownerId,
        )
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(NotFoundException);
      expect((err as Error).message).toBe('inventory.purchase_order_not_found');
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(inventoryService.stockIn).not.toHaveBeenCalled();
    });

    it('refuses a delivery larger than what is still open, before any transaction', async () => {
      const { service, purchaseOrderRepository, inventoryService, prisma } =
        setup();
      const line = poItemRow({ orderedQty: 10, receivedQty: 4 });
      purchaseOrderRepository.findOwnedById.mockResolvedValue(
        poRow({ items: [line] }),
      );
      purchaseOrderRepository.findReceipt.mockResolvedValue(null);

      const err = await service
        .receive(
          ownerId,
          {
            purchaseOrderId: randomUUID(),
            idempotencyKey: 'delivery-1',
            items: [{ purchaseOrderItemId: line.id, qty: 7 }],
          } as never,
          ownerId,
        )
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(BadRequestException);
      expect((err as Error).message).toBe(
        'inventory.purchase_order_over_receive',
      );
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(inventoryService.stockIn).not.toHaveBeenCalled();
    });

    it('refuses a line that belongs to another purchase order', async () => {
      const { service, purchaseOrderRepository, inventoryService } = setup();
      purchaseOrderRepository.findOwnedById.mockResolvedValue(
        poRow({ items: [poItemRow()] }),
      );
      purchaseOrderRepository.findReceipt.mockResolvedValue(null);

      const err = await service
        .receive(
          ownerId,
          {
            purchaseOrderId: randomUUID(),
            idempotencyKey: 'delivery-1',
            items: [{ purchaseOrderItemId: randomUUID(), qty: 1 }],
          } as never,
          ownerId,
        )
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(NotFoundException);
      expect((err as Error).message).toBe(
        'inventory.purchase_order_item_not_found',
      );
      expect(inventoryService.stockIn).not.toHaveBeenCalled();
    });

    it('refuses a delivery against a draft order', async () => {
      const { service, purchaseOrderRepository } = setup();
      const line = poItemRow();
      purchaseOrderRepository.findOwnedById.mockResolvedValue(
        poRow({ status: 'draft', items: [line] }),
      );
      purchaseOrderRepository.findReceipt.mockResolvedValue(null);

      const err = await service
        .receive(
          ownerId,
          {
            purchaseOrderId: randomUUID(),
            idempotencyKey: 'delivery-1',
            items: [{ purchaseOrderItemId: line.id, qty: 1 }],
          } as never,
          ownerId,
        )
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(ConflictException);
      expect((err as Error).message).toBe(
        'inventory.purchase_order_not_receivable',
      );
    });

    it('answers a same-key retry that committed while it waited for the lock as a replay', async () => {
      const { service, purchaseOrderRepository, inventoryService } = setup();
      const line = poItemRow();
      // The first read is the stale pre-lock snapshot; by the time the lock is
      // ours the other request has committed and the order is `received`.
      // A naive status check would answer 409, an over-receive check 400.
      const stale = poRow({ status: 'approved', items: [line] });
      const received = poRow({
        id: stale.id,
        status: 'received',
        items: [{ ...line, receivedQty: 10 }],
      });
      const receipt = receiptRow({
        purchaseOrderId: stale.id,
        lines: [
          {
            purchaseOrderItemId: line.id,
            itemId: line.itemId,
            qty: 10,
            batchId: randomUUID(),
            transactionId: randomUUID(),
          },
        ],
      });
      purchaseOrderRepository.findOwnedById
        .mockResolvedValueOnce(stale)
        .mockResolvedValue(received);
      purchaseOrderRepository.findReceipt
        .mockResolvedValueOnce(null) // the first read, before the lock
        .mockResolvedValue(receipt); // under the lock, and after the rollback

      const result = await service.receive(
        ownerId,
        {
          purchaseOrderId: stale.id,
          idempotencyKey: 'delivery-1',
          items: [{ purchaseOrderItemId: line.id, qty: 10 }],
        } as never,
        ownerId,
      );

      expect(result.replayed).toBe(true);
      expect(purchaseOrderRepository.findReceipt).toHaveBeenCalledWith(
        stale.id,
        'delivery-1',
        expect.anything(),
      );
      expect(purchaseOrderRepository.createReceipt).not.toHaveBeenCalled();
      expect(inventoryService.stockIn).not.toHaveBeenCalled();
      expect(purchaseOrderRepository.incrementReceived).not.toHaveBeenCalled();
    });

    it('rolls the whole delivery back when the guarded increment refuses a line', async () => {
      const { service, purchaseOrderRepository, inventoryService } = setup();
      const line = poItemRow({ orderedQty: 10, receivedQty: 0 });
      const order = poRow({ status: 'approved', items: [line] });
      const receipt = receiptRow({ purchaseOrderId: order.id });

      purchaseOrderRepository.findOwnedById.mockResolvedValue(order);
      purchaseOrderRepository.findReceipt.mockResolvedValue(null);
      purchaseOrderRepository.createReceipt.mockResolvedValue(receipt);
      inventoryService.stockIn.mockResolvedValue({
        batch: { id: randomUUID() },
        transaction: { id: randomUUID() },
      });
      // A concurrent receipt took the open quantity between our read and the
      // guarded UPDATE: zero rows updated.
      purchaseOrderRepository.incrementReceived.mockResolvedValue(0);

      const err = await service
        .receive(
          ownerId,
          {
            purchaseOrderId: order.id,
            idempotencyKey: 'delivery-1',
            items: [{ purchaseOrderItemId: line.id, qty: 6 }],
          } as never,
          ownerId,
        )
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(BadRequestException);
      expect((err as Error).message).toBe(
        'inventory.purchase_order_over_receive',
      );
      // The status update and the receipt freeze run after the guard, so
      // neither may happen when it refuses.
      expect(purchaseOrderRepository.updateStatus).not.toHaveBeenCalled();
      expect(purchaseOrderRepository.finishReceipt).not.toHaveBeenCalled();
    });
  });

  describe('getById', () => {
    it("reports another tenant's order as absent, never as forbidden", async () => {
      const { service, purchaseOrderRepository } = setup();
      purchaseOrderRepository.findOwnedById.mockResolvedValue(null);

      const err = await service
        .getById(ownerId, randomUUID())
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(NotFoundException);
      expect((err as Error).message).toBe('inventory.purchase_order_not_found');
    });
  });

  describe('update', () => {
    it('edits the header of an owned draft', async () => {
      const { service, purchaseOrderRepository } = setup();
      const order = poRow({ status: 'draft' });
      purchaseOrderRepository.findOwnedById.mockResolvedValue(order);
      purchaseOrderRepository.updateDraftHeader.mockResolvedValue({
        ...order,
        notes: 'urgent',
      });

      const result = await service.update(ownerId, {
        purchaseOrderId: order.id,
        notes: 'urgent',
      } as never);

      expect(purchaseOrderRepository.updateDraftHeader).toHaveBeenCalledWith(
        ownerId,
        order.id,
        { notes: 'urgent' },
      );
      expect(result.notes).toBe('urgent');
    });

    it("reports another tenant's order as absent and never writes", async () => {
      const { service, purchaseOrderRepository } = setup();
      purchaseOrderRepository.findOwnedById.mockResolvedValue(null);

      const err = await service
        .update(ownerId, {
          purchaseOrderId: randomUUID(),
          notes: 'x',
        } as never)
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(NotFoundException);
      expect((err as Error).message).toBe('inventory.purchase_order_not_found');
      expect(purchaseOrderRepository.updateDraftHeader).not.toHaveBeenCalled();
    });

    it('refuses to edit an approved order', async () => {
      const { service, purchaseOrderRepository } = setup();
      purchaseOrderRepository.findOwnedById.mockResolvedValue(
        poRow({ status: 'approved' }),
      );

      await expect(
        service.update(ownerId, {
          purchaseOrderId: randomUUID(),
          notes: 'x',
        } as never),
      ).rejects.toThrow('inventory.purchase_order_not_editable');
      expect(purchaseOrderRepository.updateDraftHeader).not.toHaveBeenCalled();
    });

    it('reports a lost claim as a conflict after re-reading the order', async () => {
      const { service, purchaseOrderRepository } = setup();
      const order = poRow({ status: 'draft' });
      purchaseOrderRepository.findOwnedById
        .mockResolvedValueOnce(order)
        .mockResolvedValue({ ...order, status: 'approved' });
      purchaseOrderRepository.updateDraftHeader.mockResolvedValue(null);

      const err = await service
        .update(ownerId, { purchaseOrderId: order.id, notes: 'x' } as never)
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(ConflictException);
      expect((err as Error).message).toBe(
        'inventory.purchase_order_not_editable',
      );
    });

    it('maps a supplier deleted mid-write to the 404 key instead of a 500', async () => {
      const { service, purchaseOrderRepository, supplierRepository } = setup();
      const order = poRow({ status: 'draft' });
      purchaseOrderRepository.findOwnedById.mockResolvedValue(order);
      // The supplier still exists at the ownership read...
      supplierRepository.findOwnedById.mockResolvedValue({
        id: randomUUID(),
        name: 'Ali Flour',
      });
      // ...but the FK rejects the header write: it vanished in between.
      purchaseOrderRepository.updateDraftHeader.mockRejectedValue({
        code: 'P2003',
      });

      const err = await service
        .update(ownerId, {
          purchaseOrderId: order.id,
          supplierId: randomUUID(),
        } as never)
        .catch((e: unknown) => e);

      expect(purchaseOrderRepository.updateDraftHeader).toHaveBeenCalled();
      expect(err).toBeInstanceOf(NotFoundException);
      expect((err as Error).message).toBe('inventory.supplier_not_found');
    });
  });

  describe('cancel', () => {
    it('claims an approved order and records the reason', async () => {
      const { service, purchaseOrderRepository } = setup();
      const order = poRow({ status: 'approved' });
      purchaseOrderRepository.findOwnedById
        .mockResolvedValueOnce(order)
        .mockResolvedValue({ ...order, status: 'cancelled' });
      purchaseOrderRepository.claimStatus.mockResolvedValue(1);

      const result = await service.cancel(ownerId, {
        purchaseOrderId: order.id,
        reason: 'wrong supplier',
      } as never);

      expect(purchaseOrderRepository.claimStatus).toHaveBeenCalledWith(
        ownerId,
        order.id,
        ['draft', 'approved'],
        expect.objectContaining({
          status: 'cancelled',
          cancelReason: 'wrong supplier',
        }),
      );
      expect(result.status).toBe('cancelled');
    });

    it('refuses to cancel once a receipt has moved stock in', async () => {
      const { service, purchaseOrderRepository } = setup();
      purchaseOrderRepository.findOwnedById.mockResolvedValue(
        poRow({ status: 'partially_received' }),
      );

      await expect(
        service.cancel(ownerId, { purchaseOrderId: randomUUID() } as never),
      ).rejects.toThrow('inventory.purchase_order_not_cancellable');
      expect(purchaseOrderRepository.claimStatus).not.toHaveBeenCalled();
    });

    it('reports a lost claim as a conflict', async () => {
      const { service, purchaseOrderRepository } = setup();
      const order = poRow({ status: 'approved' });
      purchaseOrderRepository.findOwnedById.mockResolvedValue(order);
      purchaseOrderRepository.claimStatus.mockResolvedValue(0);

      const err = await service
        .cancel(ownerId, { purchaseOrderId: order.id } as never)
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(ConflictException);
      expect((err as Error).message).toBe(
        'inventory.purchase_order_not_cancellable',
      );
    });

    it("reports another tenant's order as absent", async () => {
      const { service, purchaseOrderRepository } = setup();
      purchaseOrderRepository.findOwnedById.mockResolvedValue(null);

      await expect(
        service.cancel(ownerId, { purchaseOrderId: randomUUID() } as never),
      ).rejects.toThrow('inventory.purchase_order_not_found');
      expect(purchaseOrderRepository.claimStatus).not.toHaveBeenCalled();
    });
  });

  describe('remove', () => {
    it('deletes an owned draft', async () => {
      const { service, purchaseOrderRepository } = setup();
      const order = poRow({ status: 'draft' });
      purchaseOrderRepository.findOwnedById.mockResolvedValue(order);
      purchaseOrderRepository.deleteDraft.mockResolvedValue(true);

      await service.remove(ownerId, order.id);

      expect(purchaseOrderRepository.deleteDraft).toHaveBeenCalledWith(
        ownerId,
        order.id,
      );
    });

    it('refuses to delete an order that is no longer a draft', async () => {
      const { service, purchaseOrderRepository } = setup();
      purchaseOrderRepository.findOwnedById.mockResolvedValue(
        poRow({ status: 'approved' }),
      );

      await expect(service.remove(ownerId, randomUUID())).rejects.toThrow(
        'inventory.purchase_order_not_deletable',
      );
      expect(purchaseOrderRepository.deleteDraft).not.toHaveBeenCalled();
    });

    it('reports a lost delete as a conflict after re-reading', async () => {
      const { service, purchaseOrderRepository } = setup();
      const order = poRow({ status: 'draft' });
      purchaseOrderRepository.findOwnedById.mockResolvedValue(order);
      purchaseOrderRepository.deleteDraft.mockResolvedValue(false);

      const err = await service
        .remove(ownerId, order.id)
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(ConflictException);
      expect((err as Error).message).toBe(
        'inventory.purchase_order_not_deletable',
      );
    });

    it("reports another tenant's order as absent", async () => {
      const { service, purchaseOrderRepository } = setup();
      purchaseOrderRepository.findOwnedById.mockResolvedValue(null);

      await expect(service.remove(ownerId, randomUUID())).rejects.toThrow(
        'inventory.purchase_order_not_found',
      );
      expect(purchaseOrderRepository.deleteDraft).not.toHaveBeenCalled();
    });
  });

  describe('list', () => {
    it('scopes the page to the tenant and maps the rows', async () => {
      const { service, purchaseOrderRepository } = setup();
      const row = poRow({ items: [poItemRow()] });
      purchaseOrderRepository.list.mockResolvedValue({
        items: [row],
        total: 1,
      });

      const result = await service.list(ownerId, {
        pageNumber: 2,
        pageSize: 5,
        status: 'draft',
      } as never);

      expect(purchaseOrderRepository.list).toHaveBeenCalledWith(ownerId, {
        status: 'draft',
        supplierId: undefined,
        search: undefined,
        skip: 5,
        limit: 5,
      });
      expect(result.total).toBe(1);
      expect(result.items[0].itemCount).toBe(1);
    });
  });
});
