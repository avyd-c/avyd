import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { InventoryService } from './inventory.service';

/**
 * Typed matcher helpers. `expect.any`/`expect.objectContaining` are typed
 * `any`, and assigning that into an expected object trips the strict
 * `no-unsafe-assignment` rule. The matcher itself is unchanged; only the
 * static type is `unknown`, which is what the comparison actually accepts.
 */
const anyValue = (type: unknown): unknown => expect.any(type);

function delegate() {
  return {
    findFirst: jest.fn(),
    findMany: jest.fn(),
    create: jest.fn(),
    createMany: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
    deleteMany: jest.fn(),
    count: jest.fn(),
  };
}

function setup() {
  // Approve uses the transaction client for the claim and final flip; sharing
  // this delegate makes `prisma.stockProposal.update` the same mock the
  // service reads back from `tx`.
  const stockProposal = delegate();
  const tx = {
    $queryRaw: jest.fn(),
    inventoryItem: delegate(),
    stockBatch: delegate(),
    inventoryTransaction: delegate(),
    stockProposal,
  };
  const prisma = {
    $queryRaw: jest.fn(),
    $transaction: jest.fn(
      (arg: unknown): Promise<unknown> =>
        typeof arg === 'function'
          ? (arg as (client: unknown) => Promise<unknown>)(tx)
          : Promise.resolve(arg),
    ),
    inventoryItem: delegate(),
    stockBatch: delegate(),
    inventoryTransaction: delegate(),
    stockProposal,
  };
  const planLimits = { assertFeatureAllowed: jest.fn() };
  const auditService = { record: jest.fn() };
  const messageService = { createMessage: jest.fn().mockResolvedValue({}) };
  const service = new InventoryService(
    prisma as never,
    planLimits as never,
    auditService as never,
    messageService as never,
  );
  prisma.stockProposal.updateMany.mockResolvedValue({ count: 1 });
  tx.stockProposal.updateMany.mockResolvedValue({ count: 1 });
  return { service, prisma, tx };
}

const ownerId = randomUUID();
const proposerId = randomUUID();
const deciderId = randomUUID();

function itemRow(overrides: Record<string, unknown> = {}) {
  return {
    id: randomUUID(),
    userId: ownerId,
    name: 'Flour',
    unitType: 'MASS',
    baseUnit: 'g',
    currentStock: 5000,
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

function proposalRow(overrides: Record<string, unknown> = {}) {
  return {
    id: randomUUID(),
    userId: ownerId,
    itemId: randomUUID(),
    itemNameSnapshot: 'Flour',
    kind: 'STOCK_IN',
    qty: 2,
    unit: 'kg',
    unitPrice: 10,
    adjustmentDirection: null,
    notes: '',
    status: 'pending',
    proposedByUserId: null,
    proposedByEmployeeId: proposerId,
    decidedBy: null,
    decidedAt: null,
    resultingGroupId: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  };
}

/** First positional arg of a mock's first call, at one typed choke point. */
function firstArg(mockFn: jest.Mock): unknown {
  return (mockFn.mock.calls[0] as unknown[])[0];
}

describe('InventoryService stock proposals', () => {
  describe('createProposal', () => {
    it('writes a pending proposal without touching the ledger or batches', async () => {
      const { service, prisma, tx } = setup();
      prisma.inventoryItem.findFirst.mockResolvedValue(itemRow());
      prisma.stockProposal.create.mockResolvedValue(proposalRow());
      const dto = {
        itemId: randomUUID(),
        kind: 'STOCK_IN',
        qty: 2,
        unit: 'kg',
        unitPrice: 10,
        notes: 'restock',
      };

      const out = (await service.createProposal(
        ownerId,
        proposerId,
        dto as never,
      )) as Record<string, unknown>;

      expect(prisma.inventoryItem.findFirst).toHaveBeenCalled();
      expect(prisma.stockProposal.create).toHaveBeenCalledTimes(1);
      const stored = firstArg(prisma.stockProposal.create) as {
        data: Record<string, unknown>;
      };
      expect(stored.data).toMatchObject({
        kind: 'STOCK_IN',
        qty: 2,
        unit: 'kg',
        unitPrice: 10,
        status: 'pending',
        proposedByUserId: null,
        proposedByEmployeeId: proposerId,
        decidedBy: null,
        decidedAt: null,
        resultingGroupId: null,
      });
      expect(out).toMatchObject({
        kind: 'STOCK_IN',
        status: 'pending',
        decidedBy: null,
        decidedAt: null,
        resultingGroupId: null,
      });
      // An unapproved proposal is paperwork only: zero ledger/batch writes.
      expect(tx.inventoryTransaction.create).not.toHaveBeenCalled();
      expect(tx.inventoryTransaction.createMany).not.toHaveBeenCalled();
      expect(tx.stockBatch.create).not.toHaveBeenCalled();
    });

    it('attributes an owner proposal to the user FK', async () => {
      const { service, prisma } = setup();
      prisma.inventoryItem.findFirst.mockResolvedValue(itemRow());
      prisma.stockProposal.create.mockResolvedValue(
        proposalRow({
          proposedByUserId: ownerId,
          proposedByEmployeeId: null,
        }),
      );

      const out = (await service.createProposal(ownerId, ownerId, {
        itemId: randomUUID(),
        kind: 'CONSUME',
        qty: 1,
        unit: 'kg',
      } as never)) as Record<string, unknown>;

      const stored = firstArg(prisma.stockProposal.create) as {
        data: Record<string, unknown>;
      };
      expect(stored.data).toMatchObject({
        proposedByUserId: ownerId,
        proposedByEmployeeId: null,
      });
      expect(out.proposedBy).toBe(ownerId);
    });

    it('rejects zero quantity without persisting anything', async () => {
      const { service, prisma } = setup();
      prisma.inventoryItem.findFirst.mockResolvedValue(itemRow());
      const dto = {
        itemId: randomUUID(),
        kind: 'CONSUME',
        qty: 0,
        unit: 'kg',
      };

      const err = await service
        .createProposal(ownerId, proposerId, dto as never)
        .catch((e: unknown) => e);
      expect(err).toBeInstanceOf(BadRequestException);
      expect((err as Error).message).toBe('inventory.invalid_quantity');
      expect(prisma.stockProposal.create).not.toHaveBeenCalled();
    });

    it('rejects a STOCK_IN proposal without a unit price', async () => {
      const { service, prisma } = setup();
      prisma.inventoryItem.findFirst.mockResolvedValue(itemRow());
      const dto = {
        itemId: randomUUID(),
        kind: 'STOCK_IN',
        qty: 2,
        unit: 'kg',
      };

      await expect(
        service.createProposal(ownerId, proposerId, dto as never),
      ).rejects.toThrow('inventory.invalid_price');
      expect(prisma.stockProposal.create).not.toHaveBeenCalled();
    });

    it('reports a foreign item as absent, never forbidden', async () => {
      const { service, prisma } = setup();
      prisma.inventoryItem.findFirst.mockResolvedValue(null);
      const dto = {
        itemId: randomUUID(),
        kind: 'CONSUME',
        qty: 1,
        unit: 'kg',
      };

      const err = await service
        .createProposal(ownerId, proposerId, dto as never)
        .catch((e: unknown) => e);
      expect(err).toBeInstanceOf(NotFoundException);
      expect((err as Error).message).toBe('inventory.item_not_found');
      expect(prisma.stockProposal.create).not.toHaveBeenCalled();
    });

    it('mirrors the underlying unit check and persists nothing', async () => {
      const { service, prisma } = setup();
      prisma.inventoryItem.findFirst.mockResolvedValue(
        itemRow({ baseUnit: 'g' }),
      );
      const dto = {
        itemId: randomUUID(),
        kind: 'CONSUME',
        qty: 1,
        unit: 'liter',
      };

      const err = await service
        .createProposal(ownerId, proposerId, dto as never)
        .catch((e: unknown) => e);
      expect(err).toBeInstanceOf(BadRequestException);
      expect((err as Error).message).toBe('inventory.unit_mismatch');
      expect(prisma.stockProposal.create).not.toHaveBeenCalled();
    });

    it('rejects an unsupported unit with a 400 key and persists nothing', async () => {
      const { service, prisma } = setup();
      prisma.inventoryItem.findFirst.mockResolvedValue(itemRow());
      const dto = {
        itemId: randomUUID(),
        kind: 'CONSUME',
        qty: 1,
        unit: 'box',
      };

      const err = await service
        .createProposal(ownerId, proposerId, dto as never)
        .catch((e: unknown) => e);
      expect(err).toBeInstanceOf(BadRequestException);
      expect((err as Error).message).toBe('inventory.invalid_unit');
      expect(prisma.stockProposal.create).not.toHaveBeenCalled();
    });
  });

  describe('approveProposal', () => {
    it('executes STOCK_IN through stockIn and flips the proposal to approved', async () => {
      const { service, prisma } = setup();
      const doc = proposalRow({ kind: 'STOCK_IN', unitPrice: 10 });
      prisma.stockProposal.findFirst.mockResolvedValue(doc);
      prisma.inventoryItem.findFirst.mockResolvedValue(itemRow());
      prisma.stockProposal.update.mockResolvedValue(
        proposalRow({
          id: doc.id,
          status: 'approved',
          decidedBy: deciderId,
          decidedAt: new Date('2026-01-02T00:00:00.000Z'),
          resultingGroupId: null,
        }),
      );
      const stockIn = jest
        .spyOn(service, 'stockIn')
        .mockResolvedValue({ balanceAfter: 7000 } as never);

      const out = (await service.approveProposal(ownerId, deciderId, {
        proposalId: doc.id,
      } as never)) as Record<string, unknown>;

      expect(stockIn).toHaveBeenCalledWith(
        ownerId,
        {
          itemId: doc.itemId,
          qty: 2,
          unit: 'kg',
          unitPrice: 10,
          notes: '',
        },
        deciderId,
        expect.anything(),
      );
      expect(prisma.stockProposal.updateMany).toHaveBeenCalledWith({
        where: { id: doc.id, userId: ownerId, status: 'pending' },
        data: {
          status: 'approved',
          decidedBy: deciderId,
          decidedAt: anyValue(Date),
        },
      });
      expect(prisma.stockProposal.update).toHaveBeenCalledWith({
        where: { id: doc.id },
        data: { resultingGroupId: null },
      });
      expect(out).toMatchObject({
        status: 'approved',
        decidedBy: deciderId,
        resultingGroupId: null,
      });
      expect(out.decidedAt).toBeInstanceOf(Date);
      // The approval itself writes nothing: stockIn owns every ledger row.
      expect(prisma.inventoryTransaction.create).not.toHaveBeenCalled();
    });

    it('executes CONSUME and records the resulting group id', async () => {
      const { service, prisma } = setup();
      const doc = proposalRow({
        kind: 'CONSUME',
        unitPrice: null,
        notes: 'shift use',
      });
      prisma.stockProposal.findFirst.mockResolvedValue(doc);
      prisma.inventoryItem.findFirst.mockResolvedValue(itemRow());
      prisma.stockProposal.update.mockResolvedValue(
        proposalRow({
          id: doc.id,
          kind: 'CONSUME',
          status: 'approved',
          decidedBy: deciderId,
          decidedAt: new Date('2026-01-02T00:00:00.000Z'),
          resultingGroupId: 'group-1',
        }),
      );
      const consume = jest.spyOn(service, 'consume').mockResolvedValue({
        groupId: 'group-1',
        totalQtyBase: 2000,
      } as never);

      const out = (await service.approveProposal(ownerId, deciderId, {
        proposalId: doc.id,
      } as never)) as Record<string, unknown>;

      expect(consume).toHaveBeenCalledWith(
        ownerId,
        {
          itemId: doc.itemId,
          qty: 2,
          unit: 'kg',
          type: 'STOCK_OUT',
          referenceType: '',
          referenceId: '',
          notes: 'shift use',
        },
        deciderId,
        expect.anything(),
      );
      expect(out).toMatchObject({
        status: 'approved',
        resultingGroupId: 'group-1',
      });
    });

    it('executes an ADJUSTMENT OUT as a negative delta', async () => {
      const { service, prisma } = setup();
      const doc = proposalRow({
        kind: 'ADJUSTMENT',
        adjustmentDirection: 'OUT',
        unitPrice: null,
      });
      prisma.stockProposal.findFirst.mockResolvedValue(doc);
      prisma.inventoryItem.findFirst.mockResolvedValue(itemRow());
      prisma.stockProposal.update.mockResolvedValue(
        proposalRow({
          id: doc.id,
          kind: 'ADJUSTMENT',
          status: 'approved',
          decidedBy: deciderId,
          decidedAt: new Date('2026-01-02T00:00:00.000Z'),
          resultingGroupId: 'group-2',
        }),
      );
      const adjust = jest
        .spyOn(service, 'adjust')
        .mockResolvedValue({ groupId: 'group-2' } as never);

      const out = (await service.approveProposal(ownerId, deciderId, {
        proposalId: doc.id,
      } as never)) as Record<string, unknown>;

      expect(adjust).toHaveBeenCalledWith(
        ownerId,
        {
          itemId: doc.itemId,
          delta: -2,
          unit: 'kg',
          unitCost: 0,
          notes: '',
        },
        deciderId,
        expect.anything(),
      );
      expect(out).toMatchObject({
        status: 'approved',
        resultingGroupId: 'group-2',
      });
    });

    it('returns 409 on a second decision with zero additional writes', async () => {
      const { service, prisma } = setup();
      prisma.stockProposal.findFirst.mockResolvedValue(
        proposalRow({ status: 'approved' }),
      );
      const stockIn = jest.spyOn(service, 'stockIn');

      const err = await service
        .approveProposal(ownerId, deciderId, {
          proposalId: randomUUID(),
        } as never)
        .catch((e: unknown) => e);
      expect(err).toBeInstanceOf(ConflictException);
      expect((err as Error).message).toBe('inventory.proposal_not_pending');
      expect(stockIn).not.toHaveBeenCalled();
      expect(prisma.stockProposal.update).not.toHaveBeenCalled();
      expect(prisma.inventoryTransaction.create).not.toHaveBeenCalled();
    });

    it('reports a foreign proposal as absent, never forbidden', async () => {
      const { service, prisma } = setup();
      prisma.stockProposal.findFirst.mockResolvedValue(null);
      const stockIn = jest.spyOn(service, 'stockIn');

      const err = await service
        .approveProposal(ownerId, deciderId, {
          proposalId: randomUUID(),
        } as never)
        .catch((e: unknown) => e);
      expect(err).toBeInstanceOf(NotFoundException);
      expect((err as Error).message).toBe('inventory.proposal_not_found');
      expect(stockIn).not.toHaveBeenCalled();
    });

    it('leaves the proposal pending when execution fails', async () => {
      const { service, prisma } = setup();
      const doc = proposalRow({ kind: 'CONSUME', unitPrice: null });
      prisma.stockProposal.findFirst.mockResolvedValue(doc);
      prisma.inventoryItem.findFirst.mockResolvedValue(itemRow());
      jest
        .spyOn(service, 'consume')
        .mockRejectedValue(
          new BadRequestException('inventory.insufficient_stock'),
        );

      await expect(
        service.approveProposal(ownerId, deciderId, {
          proposalId: doc.id,
        } as never),
      ).rejects.toThrow('inventory.insufficient_stock');
      expect(prisma.stockProposal.update).not.toHaveBeenCalled();
    });
  });

  describe('rejectProposal', () => {
    it('claims a pending proposal conditionally and reads it back without ledger writes', async () => {
      const { service, prisma, tx } = setup();
      const doc = proposalRow({ status: 'pending' });
      prisma.stockProposal.findFirst
        .mockResolvedValueOnce(doc)
        .mockResolvedValueOnce(
          proposalRow({
            id: doc.id,
            status: 'rejected',
            decidedBy: deciderId,
            decidedAt: new Date('2026-01-02T00:00:00.000Z'),
          }),
        );

      const out = (await service.rejectProposal(ownerId, deciderId, {
        proposalId: doc.id,
      } as never)) as Record<string, unknown>;

      expect(prisma.stockProposal.updateMany).toHaveBeenCalledWith({
        where: { id: doc.id, userId: ownerId, status: 'pending' },
        data: {
          status: 'rejected',
          decidedBy: deciderId,
          decidedAt: anyValue(Date),
        },
      });
      // A conditional claim replaces the unconditional status update: a loser
      // of the race must never flip status based on a stale read.
      expect(prisma.stockProposal.update).not.toHaveBeenCalled();
      expect(out).toMatchObject({ status: 'rejected', decidedBy: deciderId });
      expect(out.decidedAt).toBeInstanceOf(Date);
      expect(tx.inventoryTransaction.create).not.toHaveBeenCalled();
      expect(tx.stockBatch.create).not.toHaveBeenCalled();
    });

    it('returns 409 without claiming when rejecting an already-decided proposal', async () => {
      const { service, prisma } = setup();
      prisma.stockProposal.findFirst.mockResolvedValue(
        proposalRow({ status: 'rejected' }),
      );

      const err = await service
        .rejectProposal(ownerId, deciderId, {
          proposalId: randomUUID(),
        } as never)
        .catch((e: unknown) => e);
      expect(err).toBeInstanceOf(ConflictException);
      expect((err as Error).message).toBe('inventory.proposal_not_pending');
      expect(prisma.stockProposal.updateMany).not.toHaveBeenCalled();
      expect(prisma.stockProposal.update).not.toHaveBeenCalled();
    });

    it('returns 404 for a foreign proposal instead of claiming or forbidding', async () => {
      const { service, prisma } = setup();
      prisma.stockProposal.findFirst.mockResolvedValue(null);

      const err = await service
        .rejectProposal(ownerId, deciderId, {
          proposalId: randomUUID(),
        } as never)
        .catch((e: unknown) => e);
      expect(err).toBeInstanceOf(NotFoundException);
      expect((err as Error).message).toBe('inventory.proposal_not_found');
      expect(prisma.stockProposal.updateMany).not.toHaveBeenCalled();
      expect(prisma.stockProposal.update).not.toHaveBeenCalled();
    });

    it('loses a concurrent approval with 409 and no status flip or ledger write', async () => {
      const { service, prisma, tx } = setup();
      const pending = proposalRow({ status: 'pending' });
      const approved = proposalRow({
        id: pending.id,
        status: 'approved',
        decidedBy: deciderId,
        decidedAt: new Date('2026-01-02T00:00:00.000Z'),
      });

      // Both decisions read the same pending row before either commits.
      prisma.stockProposal.findFirst
        .mockResolvedValueOnce(pending)
        .mockResolvedValueOnce(pending);
      prisma.inventoryItem.findFirst.mockResolvedValue(itemRow());
      prisma.stockProposal.update.mockResolvedValue(approved);
      const stockIn = jest
        .spyOn(service, 'stockIn')
        .mockResolvedValue({ balanceAfter: 7000 } as never);
      // Serialized conditional claim: approve claims the pending row, then
      // reject's `status: 'pending'` claim matches zero rows.
      prisma.stockProposal.updateMany
        .mockResolvedValueOnce({ count: 1 })
        .mockResolvedValueOnce({ count: 0 });

      const approvedOut = (await service.approveProposal(ownerId, deciderId, {
        proposalId: pending.id,
      } as never)) as Record<string, unknown>;
      const err = await service
        .rejectProposal(ownerId, deciderId, {
          proposalId: pending.id,
        } as never)
        .catch((e: unknown) => e);

      expect(approvedOut).toMatchObject({ status: 'approved' });
      expect(stockIn).toHaveBeenCalledTimes(1);
      expect(err).toBeInstanceOf(ConflictException);
      expect((err as Error).message).toBe('inventory.proposal_not_pending');
      // Only approve's final `resultingGroupId` flip writes status/row; reject
      // never writes `rejected`, so status and ledger stay consistent.
      expect(prisma.stockProposal.update).toHaveBeenCalledTimes(1);
      expect(prisma.stockProposal.update).toHaveBeenCalledWith({
        where: { id: pending.id },
        data: { resultingGroupId: null },
      });
      expect(tx.inventoryTransaction.create).not.toHaveBeenCalled();
      expect(tx.stockBatch.create).not.toHaveBeenCalled();
    });
  });

  describe('listProposals', () => {
    it('scopes the list to the owner with an optional status filter', async () => {
      const { service, prisma } = setup();
      const docs = [proposalRow({}), proposalRow({ kind: 'CONSUME' })];
      prisma.stockProposal.findMany.mockResolvedValue(docs);
      prisma.stockProposal.count.mockResolvedValue(2);

      const out = (await service.listProposals(ownerId, {
        status: 'pending',
        pageNumber: 1,
        pageSize: 20,
      } as never)) as {
        proposals: Record<string, unknown>[];
        total: number;
        page: number;
        limit: number;
      };

      const query = firstArg(prisma.stockProposal.findMany) as {
        where: { userId: string; status?: string };
        orderBy: Record<string, string>;
        skip: number;
        take: number;
      };
      expect(query.where).toEqual({ userId: ownerId, status: 'pending' });
      expect(query.orderBy).toEqual({ createdAt: 'desc' });
      expect(query.skip).toBe(0);
      expect(query.take).toBe(20);
      expect(out.total).toBe(2);
      expect(out.page).toBe(1);
      expect(out.limit).toBe(20);
      expect(out.proposals).toHaveLength(2);
      expect(out.proposals[0]).toMatchObject({ status: 'pending' });
    });
  });

  describe('getProposal', () => {
    it('returns the owner proposal mapped to the response shape', async () => {
      const { service, prisma } = setup();
      const doc = proposalRow({ unitPrice: null, adjustmentDirection: null });
      prisma.stockProposal.findFirst.mockResolvedValue(doc);

      const out = (await service.getProposal(ownerId, doc.id)) as Record<
        string,
        unknown
      >;

      expect(prisma.stockProposal.findFirst).toHaveBeenCalled();
      expect(out).toMatchObject({
        id: doc.id,
        itemNameSnapshot: 'Flour',
        kind: 'STOCK_IN',
        qty: 2,
        unit: 'kg',
        unitPrice: null,
        adjustmentDirection: null,
        status: 'pending',
        proposedBy: proposerId,
        decidedBy: null,
        decidedAt: null,
        resultingGroupId: null,
      });
    });

    it('reports a foreign proposal as absent, never forbidden', async () => {
      const { service, prisma } = setup();
      prisma.stockProposal.findFirst.mockResolvedValue(null);

      const err = await service
        .getProposal(ownerId, randomUUID())
        .catch((e: unknown) => e);
      expect(err).toBeInstanceOf(NotFoundException);
      expect((err as Error).message).toBe('inventory.proposal_not_found');
    });
  });
});
