import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { isUniqueViolation } from '../../common/prisma/prisma-errors';
import { toUuidOrNull } from '../../common/utils/uuid';
import { withWireId } from '../../common/utils/wire';
import { ItemRepository } from '../../menu/services/item.repository';
import { InventoryService } from './inventory.service';
import {
  assertSameUnitType,
  toBaseQuantity,
  withUnitErrors,
} from './unit-conversion.service';
import { ConsumeSaleDto, UpsertRecipeDto } from '../dto/recipe.dto';

/**
 * How many times a lost recipe-save race is retried. One retry covers a
 * two-writer race on either unique constraint; a second collision is surfaced
 * instead of looping.
 */
const RECIPE_UPSERT_RACE_RETRIES = 1;

export interface RecipeCostLine {
  inventoryItemId: string;
  name: string;
  qtyBase: number;
  totalCost: number;
  feasible: boolean;
  availableQty: number;
}

@Injectable()
export class RecipeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly itemRepository: ItemRepository,
    private readonly inventoryService: InventoryService,
  ) {}

  private async requireOwnedMenuItem(
    userId: string,
    menuItemId: string,
  ): Promise<string> {
    const id = toUuidOrNull(menuItemId);
    if (!id) {
      throw new NotFoundException('menu.item_not_found');
    }
    const menuItem = await this.itemRepository.findOwnedItemById(userId, id);
    if (!menuItem) {
      throw new NotFoundException('menu.item_not_found');
    }
    return id;
  }

  private async resolveIngredients(
    userId: string,
    ingredients: UpsertRecipeDto['ingredients'],
  ) {
    if (!ingredients || ingredients.length === 0) {
      throw new BadRequestException('inventory.recipe_empty_ingredients');
    }
    const resolved: {
      inventoryItemId: string;
      qty: number;
      unit: string;
      qtyBase: number;
      notes: string;
      name: string;
    }[] = [];
    for (const ing of ingredients) {
      const itemId = toUuidOrNull(ing.inventoryItemId);
      if (!itemId) {
        throw new NotFoundException('inventory.item_not_found');
      }
      const item = await this.prisma.inventoryItem.findFirst({
        where: { id: itemId, userId, isDeleted: false },
      });
      if (!item) {
        throw new NotFoundException('inventory.item_not_found');
      }
      if (ing.qty === undefined || ing.qty === null || Number(ing.qty) <= 0) {
        throw new BadRequestException('inventory.invalid_quantity');
      }
      const { qtyBase } = withUnitErrors(() => {
        assertSameUnitType(ing.unit, item.baseUnit);
        return toBaseQuantity(Number(ing.qty), ing.unit);
      });
      resolved.push({
        inventoryItemId: item.id,
        qty: Number(ing.qty),
        unit: ing.unit,
        qtyBase,
        notes: ing.notes ?? '',
        name: item.name,
      });
    }
    return resolved;
  }

  /** FIFO cost of one line; falls back to pricing the available portion. */
  private async priceLine(
    userId: string,
    itemId: string,
    qtyBase: number,
  ): Promise<{ totalCost: number; feasible: boolean; availableQty: number }> {
    const est = await this.inventoryService.estimateCost(
      userId,
      itemId,
      qtyBase,
    );
    if (est.feasible) return est;
    if (est.availableQty > 0) {
      const partial = await this.inventoryService.estimateCost(
        userId,
        itemId,
        est.availableQty,
      );
      return {
        totalCost: partial.totalCost,
        feasible: false,
        availableQty: est.availableQty,
      };
    }
    return est;
  }

  /** The ingredient rows of one recipe write, in the caller's order. */
  private ingredientRows(
    resolved: {
      inventoryItemId: string;
      qty: number;
      unit: string;
      qtyBase: number;
      notes: string;
    }[],
  ) {
    return resolved.map((ingredient, sortOrder) => ({
      inventoryItemId: ingredient.inventoryItemId,
      qty: ingredient.qty,
      unit: ingredient.unit,
      qtyBase: ingredient.qtyBase,
      notes: ingredient.notes,
      sortOrder,
    }));
  }

  // --------------------------------------------------------------- mutations

  async upsertRecipe(userId: string, dto: UpsertRecipeDto) {
    const menuItemId = await this.requireOwnedMenuItem(userId, dto.menuItemId);
    const resolved = await this.resolveIngredients(userId, dto.ingredients);

    let totalCostAtSave = 0;
    for (const ing of resolved) {
      const priced = await this.priceLine(
        userId,
        ing.inventoryItemId,
        ing.qtyBase,
      );
      totalCostAtSave += priced.totalCost;
    }
    totalCostAtSave = Math.round(totalCostAtSave * 100) / 100;

    const ingredients = this.ingredientRows(resolved);
    const itemNamesSnapshot = resolved.map((ingredient) => ingredient.name);
    const notes = dto.notes ?? '';

    // The read-then-write below can lose two races: a concurrent first save
    // inserts the same menuItemId, or a concurrent save writes the same
    // (recipeId, version) snapshot. The unique indexes make one writer lose
    // with P2002, and PostgreSQL aborts that whole transaction, so the retry
    // re-reads and runs a fresh transaction rather than continuing inside the
    // aborted one. One retry resolves a two-writer race; anything else
    // propagates unchanged.
    for (let attempt = 0; ; attempt++) {
      const existing = await this.prisma.recipe.findFirst({
        where: { userId, menuItemId },
      });

      try {
        if (existing) {
          return await this.prisma.$transaction(async (tx) => {
            const version = existing.currentVersion + 1;
            // Old versions are superseded, never rewritten.
            await tx.recipeVersion.updateMany({
              where: { recipeId: existing.id },
              data: { superseded: true },
            });
            await tx.recipe.update({
              where: { id: existing.id },
              data: {
                currentVersion: version,
                isActive: true,
                notes,
                ingredients: {
                  deleteMany: {},
                  create: ingredients,
                },
              },
            });
            const snapshot = await tx.recipeVersion.create({
              data: {
                recipeId: existing.id,
                userId,
                menuItemId,
                version,
                itemNamesSnapshot,
                totalCostAtSave,
                superseded: false,
                createdBy: userId,
                ingredients: { create: ingredients },
              },
              include: { ingredients: { orderBy: { sortOrder: 'asc' } } },
            });
            return {
              recipeId: existing.id,
              version,
              snapshot: withWireId(snapshot),
            };
          });
        }

        return await this.prisma.$transaction(async (tx) => {
          const recipe = await tx.recipe.create({
            data: {
              userId,
              menuItemId,
              currentVersion: 1,
              isActive: true,
              notes,
              ingredients: { create: ingredients },
            },
          });
          const snapshot = await tx.recipeVersion.create({
            data: {
              recipeId: recipe.id,
              userId,
              menuItemId,
              version: 1,
              itemNamesSnapshot,
              totalCostAtSave,
              superseded: false,
              createdBy: userId,
              ingredients: { create: ingredients },
            },
            include: { ingredients: { orderBy: { sortOrder: 'asc' } } },
          });
          return {
            recipeId: recipe.id,
            version: 1,
            snapshot: withWireId(snapshot),
          };
        });
      } catch (err) {
        // A unique violation means the other writer committed, so the next
        // pass re-reads its row (create race) or its bumped version (version
        // race). Any other failure, or a second collision, still propagates.
        if (!isUniqueViolation(err) || attempt >= RECIPE_UPSERT_RACE_RETRIES) {
          throw err;
        }
      }
    }
  }

  async deleteRecipe(userId: string, menuItemId: string) {
    const id = await this.requireOwnedMenuItem(userId, menuItemId);
    const recipe = await this.prisma.recipe.findFirst({
      where: { userId, menuItemId: id },
    });
    if (!recipe) {
      throw new NotFoundException('inventory.recipe_not_found');
    }
    await this.prisma.recipe.update({
      where: { id: recipe.id },
      data: { isActive: false },
    });
    return { id: recipe.id };
  }

  // ------------------------------------------------------------------- reads

  async getRecipeByMenuItem(userId: string, menuItemId: string) {
    const id = await this.requireOwnedMenuItem(userId, menuItemId);
    const recipe = await this.prisma.recipe.findFirst({
      where: { userId, menuItemId: id },
      include: {
        ingredients: {
          orderBy: { sortOrder: 'asc' },
          include: { inventoryItem: { select: { name: true } } },
        },
      },
    });
    if (!recipe) return null;
    const ingredientRows = recipe.ingredients.map((ingredient) => ({
      id: ingredient.id,
      recipeId: ingredient.recipeId,
      inventoryItemId: ingredient.inventoryItemId,
      qty: ingredient.qty,
      unit: ingredient.unit,
      qtyBase: ingredient.qtyBase,
      notes: ingredient.notes,
      sortOrder: ingredient.sortOrder,
    }));
    const ingredients: RecipeCostLine[] = recipe.ingredients.map(
      (ingredient) => ({
        inventoryItemId: ingredient.inventoryItemId,
        name: ingredient.inventoryItem.name,
        qtyBase: ingredient.qtyBase,
        totalCost: 0,
        feasible: true,
        availableQty: 0,
      }),
    );
    return {
      recipe: withWireId({ ...recipe, ingredients: ingredientRows }),
      ingredients,
    };
  }

  /**
   * Live FIFO cost for `quantity` units of the menu item. Never mutates.
   */
  async getRecipeCost(userId: string, menuItemId: string, quantity = 1) {
    const qty = Number(quantity) || 1;
    if (qty <= 0) {
      throw new BadRequestException('inventory.invalid_quantity');
    }
    const id = await this.requireOwnedMenuItem(userId, menuItemId);
    const recipe = await this.prisma.recipe.findFirst({
      where: { userId, menuItemId: id },
      include: {
        ingredients: {
          orderBy: { sortOrder: 'asc' },
          include: { inventoryItem: { select: { name: true } } },
        },
      },
    });
    if (!recipe || recipe.isActive === false) {
      throw new NotFoundException('inventory.recipe_not_found');
    }
    const lines: RecipeCostLine[] = [];
    let totalCost = 0;
    for (const ingredient of recipe.ingredients) {
      const priced = await this.priceLine(
        userId,
        ingredient.inventoryItemId,
        ingredient.qtyBase * qty,
      );
      totalCost += priced.totalCost;
      lines.push({
        inventoryItemId: ingredient.inventoryItemId,
        name: ingredient.inventoryItem.name,
        qtyBase: ingredient.qtyBase * qty,
        totalCost: priced.totalCost,
        feasible: priced.feasible,
        availableQty: priced.availableQty,
      });
    }
    return {
      menuItemId: id,
      version: recipe.currentVersion,
      quantity: qty,
      lines,
      totalCost: Math.round(totalCost * 100) / 100,
    };
  }

  async getVersions(userId: string, menuItemId: string) {
    const id = await this.requireOwnedMenuItem(userId, menuItemId);
    const recipe = await this.prisma.recipe.findFirst({
      where: { userId, menuItemId: id },
      select: { id: true },
    });
    if (!recipe) return [];
    const versions = await this.prisma.recipeVersion.findMany({
      where: { recipeId: recipe.id },
      orderBy: { version: 'desc' },
      include: { ingredients: { orderBy: { sortOrder: 'asc' } } },
    });
    return versions.map((version) => withWireId(version));
  }

  // ------------------------------------------------------------------- sales

  /**
   * Consumes the active recipe `quantity` times via FIFO. Every ingredient
   * line is booked as SALE_CONSUMPTION; all lines share one sale reference
   * that also pins the recipe version used.
   */
  private async consumeSaleTx(
    userId: string,
    dto: ConsumeSaleDto,
    tx: Prisma.TransactionClient,
  ) {
    const quantity = dto.quantity === undefined ? 1 : Number(dto.quantity);
    if (!Number.isFinite(quantity) || quantity <= 0) {
      throw new BadRequestException('inventory.invalid_quantity');
    }
    const menuItemId = await this.requireOwnedMenuItem(userId, dto.menuItemId);
    const recipe = await this.prisma.recipe.findFirst({
      where: { userId, menuItemId },
      include: {
        ingredients: {
          orderBy: { sortOrder: 'asc' },
        },
      },
    });
    if (
      !recipe ||
      recipe.isActive === false ||
      recipe.ingredients.length === 0
    ) {
      throw new NotFoundException('inventory.recipe_not_found');
    }

    const saleGroupId = randomUUID();
    const referenceId = `${recipe.id}:v${recipe.currentVersion}:${saleGroupId}`;
    const lines: {
      inventoryItemId: string;
      qtyBase: number;
      totalCost: number;
      allocations: {
        batchId: string | null;
        qtyBase: number;
        unitCost: number;
      }[];
    }[] = [];
    let totalCost = 0;
    for (const ingredient of recipe.ingredients) {
      const res = await this.inventoryService.consumeBase(
        userId,
        {
          itemId: ingredient.inventoryItemId,
          qtyBase: ingredient.qtyBase * quantity,
          originalQty: ingredient.qty * quantity,
          originalUnit: ingredient.unit,
          type: 'SALE_CONSUMPTION',
          referenceType: 'SALE',
          referenceId,
          notes: '',
          createdBy: userId,
        },
        tx,
      );
      totalCost += res.totalCost;
      lines.push({
        inventoryItemId: ingredient.inventoryItemId,
        qtyBase: ingredient.qtyBase * quantity,
        totalCost: res.totalCost,
        allocations: res.allocations.map((allocation) => ({
          batchId: allocation.batchId,
          qtyBase: allocation.qtyBase,
          unitCost: allocation.unitCost,
        })),
      });
    }
    return {
      saleGroupId,
      referenceId,
      recipeVersion: recipe.currentVersion,
      quantity,
      lines,
      totalCost: Math.round(totalCost * 100) / 100,
    };
  }

  async consumeSale(
    userId: string,
    dto: ConsumeSaleDto,
    outerTx?: Prisma.TransactionClient,
  ) {
    const quantity = dto.quantity === undefined ? 1 : Number(dto.quantity);
    if (!Number.isFinite(quantity) || quantity <= 0) {
      throw new BadRequestException('inventory.invalid_quantity');
    }
    await this.requireOwnedMenuItem(userId, dto.menuItemId);

    if (outerTx) {
      return this.consumeSaleTx(userId, dto, outerTx);
    }
    return this.prisma.$transaction((tx) =>
      this.consumeSaleTx(userId, dto, tx),
    );
  }
}
