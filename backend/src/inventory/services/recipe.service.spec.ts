import { BadRequestException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { RecipeService } from './recipe.service';

function delegate() {
  return {
    findFirst: jest.fn(),
    findMany: jest.fn(),
    findUnique: jest.fn(),
    create: jest.fn(),
    createMany: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
    deleteMany: jest.fn(),
    count: jest.fn(),
  };
}

function setup() {
  const tx = {
    recipe: delegate(),
    recipeVersion: delegate(),
    inventoryItem: delegate(),
  };
  const prisma = {
    $transaction: jest.fn(
      (arg: unknown): Promise<unknown> =>
        typeof arg === 'function'
          ? (arg as (client: unknown) => Promise<unknown>)(tx)
          : Promise.resolve(arg),
    ),
    recipe: delegate(),
    recipeVersion: delegate(),
    inventoryItem: delegate(),
  };
  const itemRepository = {
    findOwnedItemById: jest.fn<Promise<unknown>, unknown[]>(),
  };
  const inventoryService = {
    estimateCost: jest.fn<Promise<unknown>, unknown[]>(),
    consumeBase: jest.fn<Promise<unknown>, unknown[]>(),
  };
  const service = new RecipeService(
    prisma as never,
    itemRepository as never,
    inventoryService as never,
  );
  return { service, prisma, tx, itemRepository, inventoryService };
}

const userId = randomUUID();
const menuItemId = randomUUID();
const invItemA = randomUUID();
const invItemB = randomUUID();
const now = new Date('2026-01-01T00:00:00.000Z');

function ownedMenuItem() {
  return { id: menuItemId, name: 'Burger' };
}

function inventoryItemRow(id: string, baseUnit = 'g', name = 'Beef') {
  return {
    id,
    userId,
    name,
    unitType: baseUnit === 'g' ? 'MASS' : 'COUNT',
    baseUnit,
    currentStock: 10000,
    minStock: 0,
    isActive: true,
    isDeleted: false,
    description: '',
    allowNegative: false,
    createdAt: now,
    updatedAt: now,
  };
}

function ingredientRow(overrides: Record<string, unknown> = {}) {
  return {
    id: randomUUID(),
    recipeId: randomUUID(),
    inventoryItemId: invItemA,
    qty: 150,
    unit: 'g',
    qtyBase: 150,
    notes: '',
    sortOrder: 0,
    inventoryItem: { name: 'Beef' },
    ...overrides,
  };
}

function recipeRow(overrides: Record<string, unknown> = {}) {
  return {
    id: randomUUID(),
    userId,
    menuItemId,
    currentVersion: 1,
    isActive: true,
    notes: '',
    createdAt: now,
    updatedAt: now,
    ingredients: [ingredientRow()],
    ...overrides,
  };
}

function versionRow(overrides: Record<string, unknown> = {}) {
  const emptyIngredients: { id: string }[] = [];
  return {
    id: randomUUID(),
    recipeId: randomUUID(),
    userId,
    menuItemId,
    version: 1,
    itemNamesSnapshot: ['Beef'],
    totalCostAtSave: 0,
    superseded: false,
    createdBy: userId,
    createdAt: now,
    updatedAt: now,
    ingredients: emptyIngredients,
    ...overrides,
  };
}

function firstArg(mockFn: jest.Mock): unknown {
  return (mockFn.mock.calls[0] as unknown[])[0];
}

describe('RecipeService', () => {
  describe('upsertRecipe', () => {
    function pricedSetup() {
      const ctx = setup();
      ctx.itemRepository.findOwnedItemById.mockResolvedValue(ownedMenuItem());
      ctx.prisma.inventoryItem.findFirst.mockResolvedValue(
        inventoryItemRow(invItemA),
      );
      ctx.inventoryService.estimateCost.mockResolvedValue({
        totalCost: 4500,
        feasible: true,
        availableQty: 5000,
      });
      return ctx;
    }

    const dto = {
      menuItemId,
      ingredients: [{ inventoryItemId: invItemA, qty: 150, unit: 'g' }],
    };

    it('creates version 1 with base-converted quantities and FIFO cost snapshot', async () => {
      const ctx = setup();
      ctx.itemRepository.findOwnedItemById.mockResolvedValue(ownedMenuItem());
      ctx.prisma.inventoryItem.findFirst
        .mockResolvedValueOnce(inventoryItemRow(invItemA, 'g', 'Beef'))
        .mockResolvedValueOnce(inventoryItemRow(invItemB, 'pcs', 'Bun'));
      // 150g beef @ FIFO cost 4500 ; 1 bun @ 2000
      ctx.inventoryService.estimateCost
        .mockResolvedValueOnce({
          totalCost: 4500,
          feasible: true,
          availableQty: 5000,
        })
        .mockResolvedValueOnce({
          totalCost: 2000,
          feasible: true,
          availableQty: 10,
        });
      ctx.prisma.recipe.findFirst.mockResolvedValue(null);
      const recipeId = randomUUID();
      ctx.tx.recipe.create.mockResolvedValue({
        id: recipeId,
        currentVersion: 1,
      });
      ctx.tx.recipeVersion.create.mockResolvedValue(
        versionRow({ totalCostAtSave: 6500 }),
      );

      const result = await ctx.service.upsertRecipe(userId, {
        menuItemId,
        ingredients: [
          { inventoryItemId: invItemA, qty: 150, unit: 'g' },
          { inventoryItemId: invItemB, qty: 1, unit: 'عدد' },
        ],
      } as never);

      expect(result.version).toBe(1);
      expect(result.recipeId).toBe(recipeId);
      // qtyBase persisted for FIFO consumption (150g; 1 pcs).
      const recipeArg = firstArg(ctx.tx.recipe.create) as {
        data: {
          ingredients: {
            create: { qtyBase: number; sortOrder: number }[];
          };
        };
      };
      const created = recipeArg.data.ingredients.create;
      expect(created[0].qtyBase).toBe(150);
      expect(created[1].qtyBase).toBe(1);
      expect(created[0].sortOrder).toBe(0);
      expect(created[1].sortOrder).toBe(1);
      const versionArg = firstArg(ctx.tx.recipeVersion.create) as {
        data: { totalCostAtSave: number; superseded: boolean };
      };
      expect(versionArg.data.totalCostAtSave).toBe(6500);
      expect(versionArg.data.superseded).toBe(false);
      // The snapshot keeps the embedded `_id`s the clients read.
      expect(result.snapshot._id).toBeTruthy();
    });

    it('bumps to version 2 and keeps version 1 immutable', async () => {
      const ctx = setup();
      ctx.itemRepository.findOwnedItemById.mockResolvedValue(ownedMenuItem());
      ctx.prisma.inventoryItem.findFirst.mockResolvedValue(
        inventoryItemRow(invItemA),
      );
      ctx.inventoryService.estimateCost.mockResolvedValue({
        totalCost: 4500,
        feasible: true,
        availableQty: 5000,
      });
      const existing = { id: randomUUID(), currentVersion: 1 };
      ctx.prisma.recipe.findFirst.mockResolvedValue(existing);
      ctx.tx.recipeVersion.updateMany.mockResolvedValue({ count: 1 });
      ctx.tx.recipe.update.mockResolvedValue(existing);
      ctx.tx.recipeVersion.create.mockResolvedValue(versionRow({ version: 2 }));

      const result = await ctx.service.upsertRecipe(userId, {
        menuItemId,
        ingredients: [{ inventoryItemId: invItemA, qty: 200, unit: 'g' }],
      } as never);

      expect(result.version).toBe(2);
      // Old versions are marked superseded, never rewritten.
      expect(ctx.tx.recipeVersion.updateMany).toHaveBeenCalledWith({
        where: { recipeId: existing.id },
        data: { superseded: true },
      });
      const recipeUpdate = firstArg(ctx.tx.recipe.update) as {
        data: {
          currentVersion: number;
          ingredients: {
            deleteMany: Record<string, never>;
            create: { qtyBase: number }[];
          };
        };
      };
      expect(recipeUpdate.data.currentVersion).toBe(2);
      // The current ingredient set is replaced, not appended to.
      expect(recipeUpdate.data.ingredients.deleteMany).toEqual({});
      expect(recipeUpdate.data.ingredients.create[0].qtyBase).toBe(200);
    });

    it('rejects recipes for foreign menu items', async () => {
      const ctx = setup();
      ctx.itemRepository.findOwnedItemById.mockResolvedValue(null);

      await expect(
        ctx.service.upsertRecipe(userId, {
          menuItemId,
          ingredients: [{ inventoryItemId: invItemA, qty: 1, unit: 'g' }],
        } as never),
      ).rejects.toThrow('menu.item_not_found');
      expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
      expect(ctx.prisma.recipe.findFirst).not.toHaveBeenCalled();
      expect(ctx.tx.recipe.create).not.toHaveBeenCalled();
    });

    it('rejects unit-type mismatch (ml of beef into a gram item)', async () => {
      const ctx = setup();
      ctx.itemRepository.findOwnedItemById.mockResolvedValue(ownedMenuItem());
      ctx.prisma.inventoryItem.findFirst.mockResolvedValue(
        inventoryItemRow(invItemA, 'g', 'Beef'),
      );

      const err = await ctx.service
        .upsertRecipe(userId, {
          menuItemId,
          ingredients: [{ inventoryItemId: invItemA, qty: 1, unit: 'ml' }],
        } as never)
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(BadRequestException);
      expect((err as Error).message).toBe('inventory.unit_mismatch');
      expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
      expect(ctx.tx.recipe.create).not.toHaveBeenCalled();
    });

    it('rejects an unsupported ingredient unit as a 400 key, not a 500', async () => {
      const ctx = setup();
      ctx.itemRepository.findOwnedItemById.mockResolvedValue(ownedMenuItem());
      ctx.prisma.inventoryItem.findFirst.mockResolvedValue(
        inventoryItemRow(invItemA, 'g', 'Beef'),
      );

      const err = await ctx.service
        .upsertRecipe(userId, {
          menuItemId,
          ingredients: [{ inventoryItemId: invItemA, qty: 1, unit: 'box' }],
        } as never)
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(BadRequestException);
      expect((err as Error).message).toBe('inventory.invalid_unit');
      expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
      expect(ctx.tx.recipe.create).not.toHaveBeenCalled();
    });

    it('converts cook units to stock base (150g recipe vs kg-stocked item)', async () => {
      const ctx = setup();
      ctx.itemRepository.findOwnedItemById.mockResolvedValue(ownedMenuItem());
      ctx.prisma.inventoryItem.findFirst.mockResolvedValue(
        inventoryItemRow(invItemA, 'g', 'Beef'),
      );
      ctx.inventoryService.estimateCost.mockResolvedValue({
        totalCost: 4500,
        feasible: true,
        availableQty: 5000,
      });
      ctx.prisma.recipe.findFirst.mockResolvedValue(null);
      ctx.tx.recipe.create.mockResolvedValue({
        id: randomUUID(),
        currentVersion: 1,
      });
      ctx.tx.recipeVersion.create.mockResolvedValue(versionRow());

      await ctx.service.upsertRecipe(userId, {
        menuItemId,
        ingredients: [{ inventoryItemId: invItemA, qty: 0.15, unit: 'kg' }],
      } as never);

      const recipeArg = firstArg(ctx.tx.recipe.create) as {
        data: { ingredients: { create: { qtyBase: number }[] } };
      };
      expect(recipeArg.data.ingredients.create[0].qtyBase).toBeCloseTo(150, 8);
    });

    it('re-reads and updates when a concurrent first save wins the recipe insert', async () => {
      const ctx = pricedSetup();
      const winner = { id: randomUUID(), currentVersion: 1 };
      // First read: no recipe yet. The loser's insert then hits the winner's
      // committed row, so the retry's read must see it.
      ctx.prisma.recipe.findFirst
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(winner);
      ctx.tx.recipe.create.mockRejectedValueOnce({ code: 'P2002' });
      ctx.tx.recipeVersion.updateMany.mockResolvedValue({ count: 1 });
      ctx.tx.recipe.update.mockResolvedValue(winner);
      ctx.tx.recipeVersion.create.mockResolvedValue(versionRow({ version: 2 }));

      const result = await ctx.service.upsertRecipe(userId, dto as never);

      // The loser converges on the winner's row instead of surfacing P2002.
      expect(result.recipeId).toBe(winner.id);
      expect(result.version).toBe(2);
      expect(ctx.prisma.recipe.findFirst).toHaveBeenCalledTimes(2);
      expect(ctx.prisma.$transaction).toHaveBeenCalledTimes(2);
      expect(ctx.tx.recipe.create).toHaveBeenCalledTimes(1);
      const recipeUpdate = firstArg(ctx.tx.recipe.update) as {
        data: { currentVersion: number };
      };
      expect(recipeUpdate.data.currentVersion).toBe(2);
    });

    it('retries once with the fresh currentVersion when a concurrent save wrote our version', async () => {
      const ctx = pricedSetup();
      const existing = { id: randomUUID(), currentVersion: 1 };
      // The winner bumped the recipe to v2 before our snapshot insert failed.
      ctx.prisma.recipe.findFirst
        .mockResolvedValueOnce(existing)
        .mockResolvedValueOnce({ ...existing, currentVersion: 2 });
      ctx.tx.recipeVersion.updateMany.mockResolvedValue({ count: 1 });
      ctx.tx.recipe.update.mockResolvedValue(existing);
      ctx.tx.recipeVersion.create
        .mockRejectedValueOnce({ code: 'P2002' })
        .mockResolvedValueOnce(versionRow({ version: 3 }));

      const result = await ctx.service.upsertRecipe(userId, dto as never);

      expect(result.version).toBe(3);
      expect(ctx.prisma.recipe.findFirst).toHaveBeenCalledTimes(2);
      expect(ctx.prisma.$transaction).toHaveBeenCalledTimes(2);
      const retryCall = ctx.tx.recipeVersion.create.mock.calls[1] as unknown[];
      const retryArg = retryCall[0] as { data: { version: number } };
      // The first attempt collided on v2; the retry allocates v3.
      expect(retryArg.data.version).toBe(3);
    });

    it('propagates a non-unique failure without retrying', async () => {
      const ctx = pricedSetup();
      ctx.prisma.recipe.findFirst.mockResolvedValue(null);
      const failure = new Error('connection reset');
      ctx.tx.recipe.create.mockRejectedValueOnce(failure);

      await expect(ctx.service.upsertRecipe(userId, dto as never)).rejects.toBe(
        failure,
      );
      expect(ctx.prisma.recipe.findFirst).toHaveBeenCalledTimes(1);
      expect(ctx.prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(ctx.tx.recipe.create).toHaveBeenCalledTimes(1);
    });

    it('surfaces a second collision instead of retrying forever', async () => {
      const ctx = pricedSetup();
      const existing = { id: randomUUID(), currentVersion: 1 };
      // The re-read stays stale (a third writer keeps winning): the retry
      // must be bounded and the error must not be swallowed.
      ctx.prisma.recipe.findFirst.mockResolvedValue(existing);
      ctx.tx.recipeVersion.updateMany.mockResolvedValue({ count: 1 });
      ctx.tx.recipe.update.mockResolvedValue(existing);
      const collision = Object.assign(new Error('unique'), { code: 'P2002' });
      ctx.tx.recipeVersion.create.mockRejectedValue(collision);

      await expect(ctx.service.upsertRecipe(userId, dto as never)).rejects.toBe(
        collision,
      );
      expect(ctx.tx.recipeVersion.create).toHaveBeenCalledTimes(2);
      expect(ctx.prisma.$transaction).toHaveBeenCalledTimes(2);
      expect(ctx.prisma.recipe.findFirst).toHaveBeenCalledTimes(2);
    });
  });

  describe('getRecipeCost', () => {
    it('prices every ingredient with live FIFO cost (never average)', async () => {
      const ctx = setup();
      ctx.itemRepository.findOwnedItemById.mockResolvedValue(ownedMenuItem());
      ctx.prisma.recipe.findFirst.mockResolvedValue(
        recipeRow({
          currentVersion: 3,
          ingredients: [ingredientRow({ inventoryItemId: invItemA })],
        }),
      );
      // Fallback prices the available portion with FIFO as well.
      ctx.inventoryService.estimateCost
        .mockResolvedValueOnce({
          totalCost: 1600,
          feasible: false,
          availableQty: 15000,
        })
        .mockResolvedValueOnce({
          totalCost: 1600,
          feasible: true,
          availableQty: 15000,
        });

      const cost = await ctx.service.getRecipeCost(userId, menuItemId, 1);

      expect(cost.totalCost).toBe(1600);
      expect(cost.lines).toHaveLength(1);
      expect(cost.lines[0]).toMatchObject({
        feasible: false,
        name: 'Beef',
      });
    });

    it('refuses a recipe that is inactive or missing', async () => {
      const ctx = setup();
      ctx.itemRepository.findOwnedItemById.mockResolvedValue(ownedMenuItem());
      ctx.prisma.recipe.findFirst.mockResolvedValue(
        recipeRow({ isActive: false }),
      );

      await expect(
        ctx.service.getRecipeCost(userId, menuItemId, 1),
      ).rejects.toThrow('inventory.recipe_not_found');
      expect(ctx.inventoryService.estimateCost).not.toHaveBeenCalled();
    });
  });

  describe('consumeSale', () => {
    function saleSetup() {
      const ctx = setup();
      ctx.itemRepository.findOwnedItemById.mockResolvedValue(ownedMenuItem());
      ctx.prisma.recipe.findFirst.mockResolvedValue(
        recipeRow({
          currentVersion: 2,
          ingredients: [
            ingredientRow({
              inventoryItemId: invItemA,
              qty: 150,
              unit: 'g',
              qtyBase: 150,
              sortOrder: 0,
            }),
            ingredientRow({
              inventoryItemId: invItemB,
              qty: 1,
              unit: 'pcs',
              qtyBase: 1,
              sortOrder: 1,
              inventoryItem: { name: 'Bun' },
            }),
          ],
        }),
      );
      const batchA = randomUUID();
      const batchB = randomUUID();
      ctx.inventoryService.consumeBase
        .mockResolvedValueOnce({
          totalCost: 4500,
          totalQtyBase: 300,
          groupId: 'g1',
          allocations: [
            { batchId: batchA, qtyBase: 300, unitCost: 15, totalCost: 4500 },
          ],
        })
        .mockResolvedValueOnce({
          totalCost: 2000,
          totalQtyBase: 2,
          groupId: 'g2',
          allocations: [
            { batchId: batchB, qtyBase: 2, unitCost: 1000, totalCost: 2000 },
          ],
        });
      return { ...ctx, batchA, batchB };
    }

    it('consumes qty x ingredients via FIFO as SALE_CONSUMPTION with one sale group', async () => {
      const { service, inventoryService } = saleSetup();

      const result = await service.consumeSale(userId, {
        menuItemId,
        quantity: 2,
      } as never);

      expect(inventoryService.consumeBase).toHaveBeenCalledTimes(2);
      const first = (
        inventoryService.consumeBase.mock.calls[0] as unknown as unknown[]
      )[1] as {
        qtyBase: number;
        type: string;
        referenceId: string;
        referenceType: string;
      };
      const second = (
        inventoryService.consumeBase.mock.calls[1] as unknown as unknown[]
      )[1] as {
        qtyBase: number;
        type: string;
        referenceId: string;
      };
      // 150g x 2 burgers = 300g base, SALE_CONSUMPTION type.
      expect(first.qtyBase).toBe(300);
      expect(first.type).toBe('SALE_CONSUMPTION');
      expect(second.qtyBase).toBe(2);
      expect(second.type).toBe('SALE_CONSUMPTION');
      // Both lines share one sale reference.
      expect(first.referenceId).toBe(second.referenceId);
      expect(first.referenceType).toBe('SALE');
      expect(result.totalCost).toBe(6500);
      expect(result.quantity).toBe(2);
    });

    it('throws when no active recipe exists (no silent no-op)', async () => {
      const ctx = setup();
      ctx.itemRepository.findOwnedItemById.mockResolvedValue(ownedMenuItem());
      ctx.prisma.recipe.findFirst.mockResolvedValue(null);

      await expect(
        ctx.service.consumeSale(userId, { menuItemId, quantity: 1 } as never),
      ).rejects.toThrow(/recipe/i);
      expect(ctx.inventoryService.consumeBase).not.toHaveBeenCalled();
    });

    it('propagates FIFO shortage instead of partial-selling', async () => {
      const { service, inventoryService } = saleSetup();
      inventoryService.consumeBase.mockReset();
      inventoryService.consumeBase.mockRejectedValueOnce(
        new Error('Insufficient stock: requested 300, available 100'),
      );

      await expect(
        service.consumeSale(userId, { menuItemId, quantity: 2 } as never),
      ).rejects.toThrow(/insufficient stock/i);
    });

    it('reports the exact batches and prices it deducted, so a return can name them', async () => {
      const ctx = saleSetup();
      const batchA1 = randomUUID();
      const batchA2 = randomUUID();
      const batchB1 = randomUUID();
      // One ingredient drawn from two batches (FIFO split), one from a single
      // batch — the shape a reversal has to reproduce exactly.
      ctx.inventoryService.consumeBase
        .mockReset()
        .mockResolvedValueOnce({
          totalCost: 3000,
          totalQtyBase: 300,
          groupId: 'g1',
          allocations: [
            { batchId: batchA1, qtyBase: 200, unitCost: 10, totalCost: 2000 },
            { batchId: batchA2, qtyBase: 100, unitCost: 10, totalCost: 1000 },
          ],
        })
        .mockResolvedValueOnce({
          totalCost: 2000,
          totalQtyBase: 2,
          groupId: 'g2',
          allocations: [
            { batchId: batchB1, qtyBase: 2, unitCost: 1000, totalCost: 2000 },
          ],
        });

      const sale = await ctx.service.consumeSale(userId, {
        menuItemId,
        quantity: 2,
      } as never);

      expect(sale.lines[0].allocations).toEqual([
        { batchId: batchA1, qtyBase: 200, unitCost: 10 },
        { batchId: batchA2, qtyBase: 100, unitCost: 10 },
      ]);
      expect(sale.lines[1].allocations).toEqual([
        { batchId: batchB1, qtyBase: 2, unitCost: 1000 },
      ]);
      // The sale reference the RETURN rows will point back at.
      expect(sale.referenceId).toContain(':v2:');
    });

    it('reports an oversell allocation faithfully so the caller can skip it', async () => {
      const ctx = saleSetup();
      ctx.inventoryService.consumeBase
        .mockReset()
        .mockResolvedValueOnce({
          totalCost: 3000,
          totalQtyBase: 300,
          groupId: 'g1',
          // null batchId = deficit booked against a synthetic batch. There is
          // no real batch to credit, so it stays visible here and the caller
          // filters it rather than this layer hiding it.
          allocations: [
            { batchId: null, qtyBase: 50, unitCost: 10, totalCost: 500 },
          ],
        })
        .mockResolvedValueOnce({
          totalCost: 2000,
          totalQtyBase: 2,
          groupId: 'g2',
          allocations: [
            {
              batchId: randomUUID(),
              qtyBase: 2,
              unitCost: 1000,
              totalCost: 2000,
            },
          ],
        });

      const sale = await ctx.service.consumeSale(userId, {
        menuItemId,
        quantity: 2,
      } as never);

      expect(sale.lines[0].allocations).toEqual([
        { batchId: null, qtyBase: 50, unitCost: 10 },
      ]);
      expect(sale.lines[1].allocations[0].batchId).not.toBeNull();
    });
  });

  describe('reads and deletion', () => {
    it('returns the recipe with its root `_id` and ingredient names', async () => {
      const ctx = setup();
      ctx.itemRepository.findOwnedItemById.mockResolvedValue(ownedMenuItem());
      const recipe = recipeRow();
      ctx.prisma.recipe.findFirst.mockResolvedValue(recipe);

      const stored = await ctx.service.getRecipeByMenuItem(userId, menuItemId);

      expect(stored?.recipe._id).toBe(recipe.id);
      // Ingredient rows were `_id`-less subdocuments; they keep their own
      // child id and their order, never a synthesised `_id`.
      expect(stored?.recipe.ingredients[0].id).toBe(recipe.ingredients[0].id);
      expect(stored?.ingredients[0]).toMatchObject({
        inventoryItemId: invItemA,
        name: 'Beef',
        qtyBase: 150,
      });
    });

    it('returns null when the owner has no recipe for the item', async () => {
      const ctx = setup();
      ctx.itemRepository.findOwnedItemById.mockResolvedValue(ownedMenuItem());
      ctx.prisma.recipe.findFirst.mockResolvedValue(null);

      await expect(
        ctx.service.getRecipeByMenuItem(userId, menuItemId),
      ).resolves.toBeNull();
    });

    it('lists versions newest first with their ordered ingredient snapshots', async () => {
      const ctx = setup();
      ctx.itemRepository.findOwnedItemById.mockResolvedValue(ownedMenuItem());
      const recipe = { id: randomUUID() };
      ctx.prisma.recipe.findFirst.mockResolvedValue(recipe);
      const snapshot = versionRow({
        version: 2,
        ingredients: [
          ingredientRow({
            inventoryItemId: null,
            inventoryItem: null,
            sortOrder: 0,
          }),
        ],
      });
      ctx.prisma.recipeVersion.findMany.mockResolvedValue([snapshot]);

      const versions = await ctx.service.getVersions(userId, menuItemId);

      expect(ctx.prisma.recipeVersion.findMany).toHaveBeenCalledWith({
        where: { recipeId: recipe.id },
        orderBy: { version: 'desc' },
        include: { ingredients: { orderBy: { sortOrder: 'asc' } } },
      });
      expect(versions[0]._id).toBe(snapshot.id);
      // A deleted inventory item leaves the snapshot row with a null id.
      expect(versions[0].ingredients[0].inventoryItemId).toBeNull();
      expect(versions[0].ingredients[0].id).toBe(snapshot.ingredients[0].id);
    });

    it('soft-deletes a recipe instead of removing its version history', async () => {
      const ctx = setup();
      ctx.itemRepository.findOwnedItemById.mockResolvedValue(ownedMenuItem());
      const recipe = recipeRow();
      ctx.prisma.recipe.findFirst.mockResolvedValue(recipe);
      ctx.prisma.recipe.update.mockResolvedValue({
        ...recipe,
        isActive: false,
      });

      const out = await ctx.service.deleteRecipe(userId, menuItemId);

      expect(out).toEqual({ id: recipe.id });
      expect(ctx.prisma.recipe.update).toHaveBeenCalledWith({
        where: { id: recipe.id },
        data: { isActive: false },
      });
      expect(ctx.prisma.recipeVersion.updateMany).not.toHaveBeenCalled();
      expect(ctx.prisma.recipeVersion.update).not.toHaveBeenCalled();
    });

    it('reports a missing recipe on delete without updating anything', async () => {
      const ctx = setup();
      ctx.itemRepository.findOwnedItemById.mockResolvedValue(ownedMenuItem());
      ctx.prisma.recipe.findFirst.mockResolvedValue(null);

      await expect(
        ctx.service.deleteRecipe(userId, menuItemId),
      ).rejects.toThrow('inventory.recipe_not_found');
      expect(ctx.prisma.recipe.update).not.toHaveBeenCalled();
    });
  });
});
