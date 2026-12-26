import { randomUUID } from 'crypto';
import { ForbiddenException } from '@nestjs/common';
import { InventoryCountService } from './inventory-count.service';

const ownerId = randomUUID();
const actorId = randomUUID();

function lineRow(overrides: Record<string, unknown> = {}) {
  return {
    id: randomUUID(),
    countId: randomUUID(),
    itemId: randomUUID(),
    itemNameSnapshot: 'Flour',
    baseUnit: 'g',
    systemQty: 100,
    countedQty: null,
    variance: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  };
}

function countRow(overrides: Record<string, unknown> = {}) {
  return {
    id: randomUUID(),
    ownerId,
    status: 'draft',
    notes: '',
    countedBy: null,
    approvedBy: null,
    countedAt: null,
    approvedAt: null,
    cancelledAt: null,
    resultingGroupId: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    lines: [],
    ...overrides,
  };
}

function setup() {
  const repo = {
    create: jest.fn(),
    findOwnedById: jest.fn(),
    list: jest.fn(),
    claimStatus: jest.fn(),
    updateDraftHeader: jest.fn(),
    updateDraftLine: jest.fn(),
    deleteDraft: jest.fn(),
    findOwnedItem: jest.fn(),
  };
  const inventoryService = {
    applyCountAdjustment: jest.fn(),
    flushLowStockInbox: jest.fn(),
  };
  const planLimits = { assertFeatureAllowed: jest.fn() };
  const tx = { inventoryItem: { findFirst: jest.fn() } };
  const prisma = {
    $transaction: jest.fn(async (arg: unknown): Promise<unknown> => {
      if (typeof arg === 'function') {
        return (arg as (client: unknown) => Promise<unknown>)(tx);
      }
      return arg;
    }),
  };
  const service = new InventoryCountService(
    repo as never,
    inventoryService as never,
    prisma as never,
    planLimits as never,
  );
  return { service, repo, inventoryService, planLimits, prisma, tx };
}

describe('InventoryCountService', () => {
  describe('create', () => {
    it('snapshots the system quantity and derives the variance from the counted quantity', async () => {
      const { service, repo } = setup();
      const itemId = randomUUID();
      repo.findOwnedItem.mockResolvedValue({
        id: itemId,
        name: 'Flour',
        baseUnit: 'g',
        currentStock: 100,
      });
      repo.create.mockResolvedValue(countRow({ lines: [] }));

      await service.create(ownerId, {
        lines: [{ itemId, countedQty: 2, unit: 'kg' }],
      } as never);

      expect(repo.create).toHaveBeenCalledWith({
        ownerId,
        notes: '',
        lines: [
          {
            itemId,
            itemNameSnapshot: 'Flour',
            baseUnit: 'g',
            systemQty: 100,
            // 2 kg = 2000 g, counted − system = +1900 g.
            countedQty: 2000,
            variance: 1900,
          },
        ],
      });
    });

    it('stores a zero count as zero instead of rejecting it', async () => {
      const { service, repo } = setup();
      const itemId = randomUUID();
      repo.findOwnedItem.mockResolvedValue({
        id: itemId,
        name: 'Flour',
        baseUnit: 'g',
        currentStock: 100,
      });
      repo.create.mockResolvedValue(countRow({ lines: [] }));

      await service.create(ownerId, {
        lines: [{ itemId, countedQty: 0 }],
      } as never);

      const input = (repo.create.mock.calls[0] as unknown as unknown[])[0] as {
        lines: Array<{ countedQty: number; variance: number }>;
      };
      // "I counted nothing" is a real count; only the variance is negative.
      expect(input.lines[0]).toMatchObject({ countedQty: 0, variance: -100 });
    });

    it('reports a foreign item as absent and creates nothing', async () => {
      const { service, repo } = setup();
      repo.findOwnedItem.mockResolvedValue(null);

      await expect(
        service.create(ownerId, {
          lines: [{ itemId: randomUUID() }],
        } as never),
      ).rejects.toThrow('inventory.item_not_found');

      expect(repo.create).not.toHaveBeenCalled();
    });

    it('rejects the same item twice before writing anything', async () => {
      const { service, repo } = setup();
      const itemId = randomUUID();

      await expect(
        service.create(ownerId, {
          lines: [{ itemId }, { itemId }],
        } as never),
      ).rejects.toThrow('inventory.count_duplicate_item');

      expect(repo.findOwnedItem).not.toHaveBeenCalled();
      expect(repo.create).not.toHaveBeenCalled();
    });

    it('rejects a counted quantity in another unit family', async () => {
      const { service, repo } = setup();
      const itemId = randomUUID();
      repo.findOwnedItem.mockResolvedValue({
        id: itemId,
        name: 'Flour',
        baseUnit: 'g',
        currentStock: 100,
      });

      await expect(
        service.create(ownerId, {
          lines: [{ itemId, countedQty: 1, unit: 'liter' }],
        } as never),
      ).rejects.toThrow('inventory.unit_mismatch');

      expect(repo.create).not.toHaveBeenCalled();
    });

    it('rejects a counted quantity that overflows the base unit', async () => {
      const { service, repo } = setup();
      const itemId = randomUUID();
      repo.findOwnedItem.mockResolvedValue({
        id: itemId,
        name: 'Flour',
        baseUnit: 'g',
        currentStock: 100,
      });

      // 1e308 kg is a finite input, but 1e308 × 1000 = Infinity in base units.
      await expect(
        service.create(ownerId, {
          lines: [{ itemId, countedQty: 1e308, unit: 'kg' }],
        } as never),
      ).rejects.toThrow('inventory.invalid_quantity');

      expect(repo.create).not.toHaveBeenCalled();
    });

    it('refuses creation when the plan has no inventory', async () => {
      const { service, repo, planLimits } = setup();
      planLimits.assertFeatureAllowed.mockRejectedValue(
        new ForbiddenException('subscription.feature_not_available'),
      );

      await expect(
        service.create(ownerId, {
          lines: [{ itemId: randomUUID() }],
        } as never),
      ).rejects.toThrow('subscription.feature_not_available');

      expect(planLimits.assertFeatureAllowed).toHaveBeenCalledWith(
        ownerId,
        'inventory',
      );
      expect(repo.findOwnedItem).not.toHaveBeenCalled();
      expect(repo.create).not.toHaveBeenCalled();
    });
  });

  describe('update', () => {
    it('refuses to edit a count that is no longer a draft', async () => {
      const { service, repo, prisma } = setup();
      const count = countRow({ status: 'counted' });
      repo.findOwnedById.mockResolvedValue(count);

      await expect(
        service.update(ownerId, { countId: count.id, notes: 'late' } as never),
      ).rejects.toThrow('inventory.count_not_editable');

      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(repo.updateDraftLine).not.toHaveBeenCalled();
    });

    it('rejects an unknown line without writing any line', async () => {
      const { service, repo } = setup();
      const count = countRow({ lines: [lineRow()] });
      repo.findOwnedById.mockResolvedValue(count);

      await expect(
        service.update(ownerId, {
          countId: count.id,
          lines: [{ lineId: randomUUID(), countedQty: 5 }],
        } as never),
      ).rejects.toThrow('inventory.count_line_not_found');

      expect(repo.updateDraftLine).not.toHaveBeenCalled();
    });

    it('stores the counted quantity in base units and the derived variance', async () => {
      const { service, repo, tx } = setup();
      const line = lineRow({ systemQty: 100 });
      const count = countRow({ lines: [line] });
      repo.findOwnedById.mockResolvedValue(count);
      repo.updateDraftHeader.mockResolvedValue(true);
      repo.updateDraftLine.mockResolvedValue(true);

      await service.update(ownerId, {
        countId: count.id,
        lines: [{ lineId: line.id, countedQty: 2, unit: 'kg' }],
      } as never);

      expect(repo.updateDraftLine).toHaveBeenCalledWith(
        ownerId,
        count.id,
        line.id,
        { countedQty: 2000, variance: 1900 },
        tx,
      );
      // A lines-only edit never rewrites the header (it could clobber a
      // concurrent notes edit with the stale pre-read value).
      expect(repo.updateDraftHeader).not.toHaveBeenCalled();
    });

    it('reports a count that left draft during the edit and writes no line', async () => {
      const { service, repo } = setup();
      const line = lineRow();
      const count = countRow({ lines: [line] });
      repo.findOwnedById.mockResolvedValue(count);
      repo.updateDraftHeader.mockResolvedValue(false);

      await expect(
        service.update(ownerId, {
          countId: count.id,
          notes: 'late',
          lines: [{ lineId: line.id, countedQty: 5 }],
        } as never),
      ).rejects.toThrow('inventory.count_not_editable');

      expect(repo.updateDraftLine).not.toHaveBeenCalled();
    });

    it('rolls the edit back when a line can no longer be written', async () => {
      const { service, repo } = setup();
      const first = lineRow();
      const second = lineRow();
      const count = countRow({ lines: [first, second] });
      repo.findOwnedById.mockResolvedValue(count);
      repo.updateDraftLine.mockResolvedValueOnce(false);

      await expect(
        service.update(ownerId, {
          countId: count.id,
          lines: [
            { lineId: first.id, countedQty: 5 },
            { lineId: second.id, countedQty: 6 },
          ],
        } as never),
      ).rejects.toThrow('inventory.count_not_editable');

      // The failure stops the loop: the second line is never written.
      expect(repo.updateDraftLine).toHaveBeenCalledTimes(1);
    });

    it('rejects an update with nothing to change', async () => {
      const { service, repo } = setup();
      const count = countRow({ lines: [lineRow()] });
      repo.findOwnedById.mockResolvedValue(count);

      await expect(
        service.update(ownerId, { countId: count.id } as never),
      ).rejects.toThrow('inventory.no_fields_submitted');

      expect(repo.updateDraftHeader).not.toHaveBeenCalled();
    });
  });

  describe('submit', () => {
    it('refuses to submit while a line has not been counted', async () => {
      const { service, repo } = setup();
      const count = countRow({
        lines: [lineRow({ countedQty: 5, variance: -95 }), lineRow()],
      });
      repo.findOwnedById.mockResolvedValue(count);

      await expect(
        service.submit(ownerId, actorId, { countId: count.id } as never),
      ).rejects.toThrow('inventory.count_incomplete');

      expect(repo.claimStatus).not.toHaveBeenCalled();
    });

    it('moves a fully counted draft to counted with the owner in the users FK', async () => {
      const { service, repo } = setup();
      const count = countRow({
        lines: [lineRow({ countedQty: 5, variance: -95 })],
      });
      repo.findOwnedById.mockResolvedValue(count);
      repo.claimStatus.mockResolvedValue(1);

      await service.submit(ownerId, ownerId, { countId: count.id } as never);

      expect(repo.claimStatus).toHaveBeenCalledWith(
        ownerId,
        count.id,
        ['draft'],
        expect.objectContaining({
          status: 'counted',
          countedBy: ownerId,
          countedByEmployeeId: null,
          countedAt: expect.any(Date) as unknown,
        }),
      );
    });

    it('stores an employee actor in the employee FK, never in the users FK', async () => {
      const { service, repo } = setup();
      const count = countRow({
        lines: [lineRow({ countedQty: 5, variance: -95 })],
      });
      repo.findOwnedById.mockResolvedValue(count);
      repo.claimStatus.mockResolvedValue(1);

      await service.submit(ownerId, actorId, { countId: count.id } as never);

      expect(repo.claimStatus).toHaveBeenCalledWith(
        ownerId,
        count.id,
        ['draft'],
        expect.objectContaining({
          countedBy: null,
          countedByEmployeeId: actorId,
        }),
      );
    });

    it('loses cleanly when a concurrent request already submitted', async () => {
      const { service, repo } = setup();
      const count = countRow({
        lines: [lineRow({ countedQty: 5, variance: -95 })],
      });
      repo.findOwnedById.mockResolvedValue(count);
      repo.claimStatus.mockResolvedValue(0);

      await expect(
        service.submit(ownerId, actorId, { countId: count.id } as never),
      ).rejects.toThrow('inventory.count_not_submittable');
    });
  });

  describe('approve', () => {
    it('posts exactly one adjustment per non-zero variance line, in one transaction', async () => {
      const { service, repo, inventoryService, prisma, tx } = setup();
      const shortage = lineRow({
        itemId: randomUUID(),
        systemQty: 100,
        countedQty: 98,
        variance: -2,
      });
      const exact = lineRow({
        itemId: randomUUID(),
        systemQty: 50,
        countedQty: 50,
        variance: 0,
      });
      const surplus = lineRow({
        itemId: randomUUID(),
        systemQty: 10,
        countedQty: 13,
        variance: 3,
      });
      const count = countRow({
        status: 'counted',
        lines: [shortage, exact, surplus],
      });
      repo.findOwnedById.mockResolvedValue(count);
      repo.claimStatus.mockResolvedValue(1);
      inventoryService.applyCountAdjustment.mockResolvedValue({
        transactionId: randomUUID(),
        balanceAfter: 0,
      });

      await service.approve(ownerId, ownerId, { countId: count.id } as never);

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      // The status claim is the idempotency gate: it carries the actor, the
      // target status and the ledger group of the rows about to be posted.
      expect(repo.claimStatus).toHaveBeenCalledWith(
        ownerId,
        count.id,
        ['counted'],
        expect.objectContaining({
          status: 'approved',
          approvedBy: ownerId,
          approvedByEmployeeId: null,
          resultingGroupId: expect.any(String) as unknown,
        }),
        tx,
      );
      // The exact-match line wrote nothing; the two variances wrote once each.
      expect(inventoryService.applyCountAdjustment).toHaveBeenCalledTimes(2);
      const first = (
        inventoryService.applyCountAdjustment.mock
          .calls[0] as unknown as unknown[]
      )[1] as Record<string, unknown>;
      const second = (
        inventoryService.applyCountAdjustment.mock
          .calls[1] as unknown as unknown[]
      )[1] as Record<string, unknown>;
      expect(first).toMatchObject({
        ownerId,
        itemId: shortage.itemId,
        deltaBase: -2,
        countId: count.id,
        createdBy: ownerId,
      });
      expect(second).toMatchObject({ itemId: surplus.itemId, deltaBase: 3 });
      // Both rows of one approval share one ledger group.
      expect(first.groupId).toBe(second.groupId);
      // The adjustment primitive runs on the approval transaction.
      expect(
        (
          inventoryService.applyCountAdjustment.mock
            .calls[0] as unknown as unknown[]
        )[0],
      ).toBe(tx);
      // Low-stock crossings are released only after the commit.
      expect(inventoryService.flushLowStockInbox).toHaveBeenCalledWith(tx);
    });

    it('stores an employee approver in the employee FK and forwards the actor id', async () => {
      const { service, repo, inventoryService, tx } = setup();
      const count = countRow({
        status: 'counted',
        lines: [lineRow({ variance: -2, countedQty: 98 })],
      });
      repo.findOwnedById.mockResolvedValue(count);
      repo.claimStatus.mockResolvedValue(1);
      inventoryService.applyCountAdjustment.mockResolvedValue({
        transactionId: randomUUID(),
        balanceAfter: 0,
      });

      await service.approve(ownerId, actorId, { countId: count.id } as never);

      expect(repo.claimStatus).toHaveBeenCalledWith(
        ownerId,
        count.id,
        ['counted'],
        expect.objectContaining({
          approvedBy: null,
          approvedByEmployeeId: actorId,
        }),
        tx,
      );
      const adjustment = (
        inventoryService.applyCountAdjustment.mock
          .calls[0] as unknown as unknown[]
      )[1] as Record<string, unknown>;
      // The actor id is forwarded unchanged; the ledger write splits it into
      // the users/employee FK pair.
      expect(adjustment.createdBy).toBe(actorId);
    });

    it('refuses approval when the plan has no inventory, writing nothing', async () => {
      const { service, repo, inventoryService, planLimits, prisma } = setup();
      planLimits.assertFeatureAllowed.mockRejectedValue(
        new ForbiddenException('subscription.feature_not_available'),
      );
      repo.findOwnedById.mockResolvedValue(
        countRow({
          status: 'counted',
          lines: [lineRow({ variance: -2, countedQty: 98 })],
        }),
      );

      await expect(
        service.approve(ownerId, actorId, { countId: randomUUID() } as never),
      ).rejects.toThrow('subscription.feature_not_available');

      expect(planLimits.assertFeatureAllowed).toHaveBeenCalledWith(
        ownerId,
        'inventory',
      );
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(inventoryService.applyCountAdjustment).not.toHaveBeenCalled();
    });

    it('rejects a non-finite variance instead of approving it unposted', async () => {
      const { service, repo, inventoryService } = setup();
      const count = countRow({
        status: 'counted',
        // A legacy/overflowed snapshot: Infinity is not a postable variance.
        lines: [lineRow({ variance: Infinity, countedQty: 98 })],
      });
      repo.findOwnedById.mockResolvedValue(count);
      repo.claimStatus.mockResolvedValue(1);

      await expect(
        service.approve(ownerId, actorId, { countId: count.id } as never),
      ).rejects.toThrow('inventory.invalid_quantity');

      expect(inventoryService.applyCountAdjustment).not.toHaveBeenCalled();
      expect(inventoryService.flushLowStockInbox).not.toHaveBeenCalled();
    });

    it('a second approval is rejected and posts nothing', async () => {
      const { service, repo, inventoryService, prisma } = setup();
      const count = countRow({
        status: 'approved',
        lines: [lineRow({ variance: -2, countedQty: 98 })],
      });
      repo.findOwnedById.mockResolvedValue(count);

      await expect(
        service.approve(ownerId, actorId, { countId: count.id } as never),
      ).rejects.toThrow('inventory.count_not_approvable');

      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(inventoryService.applyCountAdjustment).not.toHaveBeenCalled();
    });

    it('posts nothing when the status claim is lost to a concurrent approval', async () => {
      const { service, repo, inventoryService } = setup();
      const count = countRow({
        status: 'counted',
        lines: [lineRow({ variance: -2, countedQty: 98 })],
      });
      repo.findOwnedById.mockResolvedValue(count);
      repo.claimStatus.mockResolvedValue(0);

      await expect(
        service.approve(ownerId, actorId, { countId: count.id } as never),
      ).rejects.toThrow('inventory.count_not_approvable');

      expect(inventoryService.applyCountAdjustment).not.toHaveBeenCalled();
    });

    it('stops at the first failed adjustment so the transaction rolls back', async () => {
      const { service, repo, inventoryService } = setup();
      const first = lineRow({ variance: -2, countedQty: 98 });
      const second = lineRow({ variance: -1, countedQty: 99 });
      const count = countRow({ status: 'counted', lines: [first, second] });
      repo.findOwnedById.mockResolvedValue(count);
      repo.claimStatus.mockResolvedValue(1);
      inventoryService.applyCountAdjustment.mockRejectedValue(
        new Error('stock write failed'),
      );

      await expect(
        service.approve(ownerId, actorId, { countId: count.id } as never),
      ).rejects.toThrow('stock write failed');

      expect(inventoryService.applyCountAdjustment).toHaveBeenCalledTimes(1);
    });

    it('reports a foreign count id as absent before any write', async () => {
      const { service, repo, inventoryService } = setup();
      repo.findOwnedById.mockResolvedValue(null);

      await expect(
        service.approve(ownerId, actorId, { countId: randomUUID() } as never),
      ).rejects.toThrow('inventory.count_not_found');

      expect(repo.claimStatus).not.toHaveBeenCalled();
      expect(inventoryService.applyCountAdjustment).not.toHaveBeenCalled();
    });
  });

  describe('cancel and delete', () => {
    it('cancels a counted count without touching stock', async () => {
      const { service, repo, inventoryService } = setup();
      const count = countRow({ status: 'counted' });
      repo.findOwnedById.mockResolvedValue(count);
      repo.claimStatus.mockResolvedValue(1);

      await service.cancel(ownerId, { countId: count.id } as never);

      expect(repo.claimStatus).toHaveBeenCalledWith(
        ownerId,
        count.id,
        ['draft', 'counted'],
        expect.objectContaining({
          status: 'cancelled',
          cancelledAt: expect.any(Date) as unknown,
        }),
      );
      expect(inventoryService.applyCountAdjustment).not.toHaveBeenCalled();
    });

    it('refuses to cancel an approved count', async () => {
      const { service, repo } = setup();
      const count = countRow({ status: 'approved' });
      repo.findOwnedById.mockResolvedValue(count);

      await expect(
        service.cancel(ownerId, { countId: count.id } as never),
      ).rejects.toThrow('inventory.count_not_cancellable');

      expect(repo.claimStatus).not.toHaveBeenCalled();
    });

    it('deletes a draft only', async () => {
      const { service, repo } = setup();
      const count = countRow();
      repo.findOwnedById.mockResolvedValue(count);
      repo.deleteDraft.mockResolvedValue(true);

      await service.remove(ownerId, count.id);

      expect(repo.deleteDraft).toHaveBeenCalledWith(ownerId, count.id);
    });

    it('refuses to delete a counted count', async () => {
      const { service, repo } = setup();
      const count = countRow({ status: 'counted' });
      repo.findOwnedById.mockResolvedValue(count);

      await expect(service.remove(ownerId, count.id)).rejects.toThrow(
        'inventory.count_not_deletable',
      );

      expect(repo.deleteDraft).not.toHaveBeenCalled();
    });
  });

  describe('reads', () => {
    it('lists one tenant page and maps lines to the wire shape', async () => {
      const { service, repo } = setup();
      const line = lineRow({ countedQty: 98, variance: -2 });
      repo.list.mockResolvedValue({
        items: [countRow({ lines: [line] })],
        total: 1,
      });

      const out = await service.list(ownerId, {
        pageNumber: 2,
        pageSize: 10,
      } as never);

      expect(repo.list).toHaveBeenCalledWith(ownerId, {
        status: undefined,
        skip: 10,
        limit: 10,
      });
      expect(out.total).toBe(1);
      expect(out.items[0]).toMatchObject({
        lineCount: 1,
        varianceLineCount: 1,
        lines: [
          {
            id: line.id,
            itemId: line.itemId,
            itemName: 'Flour',
            baseUnit: 'g',
            systemQty: 100,
            countedQty: 98,
            variance: -2,
          },
        ],
      });
    });

    it('folds an employee actor back into the single wire id', async () => {
      const { service, repo } = setup();
      const employeeId = randomUUID();
      const count = countRow({
        countedBy: null,
        countedByEmployeeId: employeeId,
        approvedBy: null,
        approvedByEmployeeId: employeeId,
      });
      repo.findOwnedById.mockResolvedValue(count);

      const out = await service.getById(ownerId, count.id);

      // The wire keeps one id per actor, exactly as before the split.
      expect(out.countedBy).toBe(employeeId);
      expect(out.approvedBy).toBe(employeeId);
    });

    it('reads one owned count and reports a foreign id as absent', async () => {
      const { service, repo } = setup();
      const count = countRow();
      repo.findOwnedById
        .mockResolvedValueOnce(count)
        .mockResolvedValueOnce(null);

      await expect(service.getById(ownerId, count.id)).resolves.toMatchObject({
        id: count.id,
      });
      await expect(service.getById(ownerId, randomUUID())).rejects.toThrow(
        'inventory.count_not_found',
      );
    });
  });
});
