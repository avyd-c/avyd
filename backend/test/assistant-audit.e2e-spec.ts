/**
 * W0-04 against a real PostgreSQL 16 database.
 *
 * Run by the lead against a throwaway database with `DATABASE_URL` set and the
 * migration `20261210000000_audit_assistant` applied. It deliberately opens
 * only a Prisma client — no Redis, HTTP server or AI vendor is involved, so a
 * missing cache cannot mask a write invariant.
 */
import { NotFoundException } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { randomUUID } from 'crypto';
import { AssistantConversationService } from '../src/assistant/services/assistant-conversation.service';
import {
  canonicalArgsHash,
  canonicalRecipeHash,
} from '../src/assistant/services/assistant-tools';
import { AssistantService } from '../src/assistant/services/assistant.service';
import { AuditRepository } from '../src/audit/services/audit.repository';
import { AuditService } from '../src/audit/services/audit.service';
import { PrismaClient } from '../src/generated/prisma/client';
import { RecipeService } from '../src/inventory/services/recipe.service';
import { CategoryRepository } from '../src/menu/services/category.repository';
import { ItemRepository } from '../src/menu/services/item.repository';
import { MenuRepository } from '../src/menu/services/menu.repository';
import { MenuService } from '../src/menu/services/menu.service';

describe('assistant audit writes (e2e)', () => {
  let prisma: PrismaClient;
  let menu: MenuService;
  let audits: AuditRepository;
  let ownerId: string;
  let foreignId: string;
  let itemA: string;
  let itemB: string;
  let foreignItem: string;

  async function makeOwner(phone: string): Promise<string> {
    const user = await prisma.user.create({
      data: { phonenumber: phone, role: 'user' },
      select: { id: true },
    });
    return user.id;
  }

  async function makeItem(owner: string, price: number): Promise<string> {
    const menuRow = await prisma.menu.create({
      data: {
        userId: owner,
        name: 'منو',
        slug: randomUUID(),
        categories: {
          create: {
            name: 'دسته',
            items: { create: { name: 'آیتم', price, available: true } },
          },
        },
      },
      select: {
        categories: { select: { items: { select: { id: true } } } },
      },
    });
    const id = menuRow.categories[0]?.items[0]?.id;
    if (!id) throw new Error('fixture item was not created');
    return id;
  }

  beforeAll(async () => {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error('DATABASE_URL is required for this e2e spec');
    prisma = new PrismaClient({
      adapter: new PrismaPg({ connectionString: url }),
    });
    // Only the collaborators that `repriceItems` touches are real; the rest
    // are never called by this method.
    menu = new MenuService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      prisma as never,
    );
    audits = new AuditRepository(prisma as never);

    const phone = () =>
      `09${String(Math.floor(Math.random() * 1_000_000_000)).padStart(9, '0')}`;
    ownerId = await makeOwner(phone());
    foreignId = await makeOwner(phone());
    itemA = await makeItem(ownerId, 100000);
    itemB = await makeItem(ownerId, 50000);
    foreignItem = await makeItem(foreignId, 70000);
  });

  afterAll(async () => {
    if (!prisma) return;
    const ids = [ownerId, foreignId].filter((id): id is string => !!id);
    if (ids.length) {
      await prisma.auditLog.deleteMany({ where: { actorId: { in: ids } } });
      await prisma.user.deleteMany({ where: { id: { in: ids } } });
    }
    await prisma.$disconnect();
  });

  async function priceOf(id: string): Promise<number> {
    const row = await prisma.item.findUnique({
      where: { id },
      select: { price: true },
    });
    if (!row) throw new Error('fixture item disappeared');
    return row.price;
  }

  it('leaves every price untouched when a foreign id sits in the middle', async () => {
    await expect(
      menu.repriceItems(ownerId, [
        { itemId: itemA, price: 110000 },
        { itemId: foreignItem, price: 70000 },
        { itemId: itemB, price: 55000 },
      ]),
    ).rejects.toThrow('menu.item_not_found');

    expect(await priceOf(itemA)).toBe(100000);
    expect(await priceOf(itemB)).toBe(50000);
    expect(await priceOf(foreignItem)).toBe(70000);
  });

  it('writes one assistant audit row per repriced item', async () => {
    const requestId = randomUUID();
    const conversation = await prisma.assistantConversation.create({
      data: { userId: ownerId, title: 'تغییر قیمت' },
      select: { id: true },
    });

    const repriced = await menu.repriceItems(ownerId, [
      { itemId: itemA, price: 110000 },
      { itemId: itemB, price: 55000 },
    ]);
    expect(repriced).toHaveLength(2);

    for (const row of repriced) {
      await audits.create({
        actorId: ownerId,
        action: 'assistant.price_update',
        targetType: 'item',
        targetId: row.itemId,
        source: 'assistant',
        requestId,
        conversationId: conversation.id,
        details: { before: { price: row.before }, after: { price: row.after } },
      });
    }

    const rows = await prisma.auditLog.findMany({
      where: { actorId: ownerId, requestId },
      orderBy: { targetId: 'asc' },
    });
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.targetId).sort()).toEqual(
      [itemA, itemB].sort(),
    );
    expect(rows.every((row) => row.source === 'assistant')).toBe(true);
    expect(rows.every((row) => row.conversationId === conversation.id)).toBe(
      true,
    );

    // Deleting the thread must not rewrite history: the audit columns are
    // plain values, with no foreign key to the conversation.
    await prisma.assistantConversation.delete({
      where: { id: conversation.id },
    });
    const surviving = await prisma.auditLog.count({ where: { requestId } });
    expect(surviving).toBe(2);
  });

  it('keeps the created item, one audit row and the claim when the recipe step fails', async () => {
    const itemRow = await prisma.item.findUnique({
      where: { id: itemA },
      select: { categoryId: true },
    });
    if (!itemRow) throw new Error('fixture item disappeared');

    // Real repositories/services, with only the two collaborators the recipe
    // step cannot reach in this fixture stubbed: the plan gate and the pantry.
    const items = new ItemRepository(prisma as never, {} as never);
    const categories = new CategoryRepository(
      prisma as never,
      items as never,
      {} as never,
    );
    const menus = new MenuRepository(
      prisma as never,
      categories as never,
      {} as never,
    );
    const planLimits = {
      assertCanCreate: jest.fn(),
      consumeAiQuota: jest.fn(),
      resolvePlan: jest.fn(),
    };
    const pantry = {
      getItemDetail: jest
        .fn()
        .mockRejectedValue(new NotFoundException('inventory.item_not_found')),
    };
    const recipe = new RecipeService(
      prisma as never,
      items as never,
      pantry as never,
    );
    const menuService = new MenuService(
      menus as never,
      categories as never,
      items as never,
      { translate: jest.fn() } as never,
      planLimits as never,
      { create: jest.fn() } as never,
      prisma as never,
      undefined as never,
      recipe as never,
    );
    const conversations = new AssistantConversationService(prisma as never);
    const auditService = new AuditService(new AuditRepository(prisma as never));
    const assistant = new AssistantService(
      { get: jest.fn() } as never,
      { t: (key: string) => key } as never,
      {} as never,
      pantry as never,
      items as never,
      menus as never,
      planLimits as never,
      conversations as never,
      menuService as never,
      recipe as never,
      undefined as never,
      auditService as never,
    );

    const conversation = await conversations.create(ownerId);
    const actionId = randomUUID();
    const proposes = {
      categoryId: itemRow.categoryId,
      name: 'شیرکاکائو',
      price: 120000,
      recipe: {
        suggested: true,
        ingredients: [{ name: 'شیر', qty: 200, unit: 'ml' }],
      },
    };
    const expiresAt = new Date(Date.now() + 300000);
    await conversations.appendTurn(ownerId, conversation.id, {
      role: 'user',
      text: 'آیتم جدید',
    });
    await conversations.appendTurn(ownerId, conversation.id, {
      role: 'assistant',
      text: 'پیشنهاد',
      action: {
        tool: 'menu_item',
        actionId,
        args: proposes,
        risk: 2,
        expiresAt: expiresAt.toISOString(),
      },
      argsHash: canonicalArgsHash(proposes),
      recipeHash: canonicalRecipeHash(proposes.recipe.ingredients),
      riskLevel: 2,
      expiresAt,
    });

    const result = await assistant.execute(ownerId, {
      tool: 'menu_item',
      args: {
        ...proposes,
        recipe: {
          create: true,
          ingredients: [
            {
              name: 'شیر',
              qty: 200,
              unit: 'ml',
              inventoryItemId: randomUUID(),
            },
          ],
        },
      },
      confirmation: true,
      conversationId: conversation.id,
      actionId,
    } as never);

    expect(result.ok).toBe(false);
    expect(result.partial).toEqual({
      step: 'recipe',
      itemId: result.partial?.itemId,
    });
    expect(result.partial?.itemId).toBeTruthy();
    const created = await prisma.item.findUnique({
      where: { id: result.partial?.itemId ?? '' },
    });
    expect(created?.name).toBe('شیرکاکائو');

    const rows = await prisma.auditLog.findMany({
      where: { requestId: result.requestId },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.action).toBe('assistant.menu_item');
    expect(rows[0]?.source).toBe('assistant');

    // The proposal turn was claimed before the write and is still applied.
    const turns = await prisma.assistantConversationTurn.findMany({
      where: { conversationId: conversation.id, sortOrder: 1 },
    });
    expect(turns[0]?.actionStatus).toBe('applied');
  });
});
