import { ForbiddenException, Logger, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { AssistantService } from './assistant.service';
import {
  ASSISTANT_CONTEXT_TTL_MS,
  AssistantContextService,
  assistantContextKey,
} from './assistant-context.service';
import { MenuService } from 'src/menu/services/menu.service';
import { OrderService } from 'src/order/services/order.service';

const ownerId = randomUUID();
const otherOwnerId = randomUUID();
const menuId = randomUUID();
const categoryId = randomUUID();
const itemId = randomUUID();
const itemId2 = randomUUID();

const ctxKey = (userId: string): string => `assistant:ctx:${userId}`;

/** A tiny in-memory stand-in for the Redis cache. */
function memoryCache() {
  const store = new Map<string, unknown>();
  const cache = {
    get: jest.fn((key: string) => Promise.resolve(store.get(key))),
    set: jest.fn((key: string, value: unknown) => {
      store.set(key, value);
      return Promise.resolve(undefined);
    }),
    del: jest.fn((key: string) => {
      store.delete(key);
      return Promise.resolve(undefined);
    }),
  };
  return { store, cache };
}

function menuTree(treeOwnerId: string) {
  return {
    id: menuId,
    userId: treeOwnerId,
    name: 'منوی کافه',
    categories: [
      {
        id: categoryId,
        name: 'نوشیدنی‌ها',
        items: [
          { id: itemId, name: 'برگر', price: 120000 },
          { id: itemId2, name: 'لاته', price: 60000 },
        ],
      },
    ],
  };
}

function setupContext() {
  const { cache } = memoryCache();
  const menuRepository = {
    findMenusByUserId: jest.fn(),
    findMenuById: jest.fn(),
  };
  menuRepository.findMenusByUserId.mockResolvedValue({
    items: [{ id: menuId, name: 'منوی کافه' }],
    total: 1,
  });
  menuRepository.findMenuById.mockResolvedValue(menuTree(ownerId));

  const service = new AssistantContextService(
    cache as never,
    menuRepository as never,
  );
  return { service, cache, menuRepository };
}

function setupMenuInvalidation() {
  const menuRepo = {
    create: jest.fn(),
    findMenuById: jest.fn(),
    findMenusByUserId: jest.fn(),
    update: jest.fn(),
    setTranslations: jest.fn(),
    deleteMenuWithRelations: jest.fn(),
  };
  const categoryRepo = {
    cerateCategory: jest.fn(),
    findCategoryById: jest.fn(),
    updateCategory: jest.fn(),
    setTranslations: jest.fn(),
    deleteCategory: jest.fn(),
  };
  const itemRepo = {
    createItem: jest.fn(),
    findOwnedItemById: jest.fn(),
    updateItem: jest.fn(),
    setTranslations: jest.fn(),
    deleteItem: jest.fn(),
  };
  const translator = { translate: jest.fn() };
  const planLimits = {
    assertCanCreate: jest.fn(),
    resolvePlan: jest.fn().mockResolvedValue({ limits: { orders: true } }),
  };
  const mediaService = { create: jest.fn() };
  const mediaModel = {
    findById: jest.fn(),
    findOne: jest.fn(),
    findByIdAndDelete: jest.fn(),
  };
  const { cache } = memoryCache();
  const service = new MenuService(
    menuRepo as never,
    categoryRepo as never,
    itemRepo as never,
    translator as never,
    planLimits as never,
    mediaService as never,
    mediaModel as never,
    cache as never,
  );
  return {
    service,
    menuRepo,
    categoryRepo,
    itemRepo,
    translator,
    planLimits,
    cache,
  };
}

function setupOrderInvalidation() {
  const orderRepository = {
    create: jest.fn(),
    findById: jest.fn(),
    // #198: cancelPublicOrder takes the order row lock before its re-read.
    lockOrder: jest.fn(),
    findOwnedById: jest.fn(),
    applyStatusChange: jest.fn(),
    findDebtByOrderId: jest.fn().mockResolvedValue(null),
    createDebt: jest.fn(),
    nextOrderNumber: jest.fn().mockResolvedValue('A-1001'),
  };
  const menuRepository = {
    findMenuBySlug: jest.fn(),
    findMenuById: jest.fn(),
  };
  const itemRepository = { findOwnedItemById: jest.fn() };
  const recipeService = {
    getRecipeCost: jest.fn().mockResolvedValue({ lines: [] }),
    consumeSale: jest.fn(),
  };
  const inventoryService = {
    returnAllocations: jest.fn(),
    flushLowStockInbox: jest.fn(),
  };
  const userService = { findById: jest.fn() };
  const messaging = { send: jest.fn() };
  const pushService = {
    notifyOrderCreated: jest.fn().mockResolvedValue(undefined),
    notifyOrderStatusChanged: jest.fn().mockResolvedValue(undefined),
  };
  const planLimits = { assertFeatureAllowed: jest.fn() };
  const shiftService = { getOpenShift: jest.fn() };
  const { cache } = memoryCache();
  const prisma = {
    $transaction: jest.fn((fn: (tx: unknown) => unknown) => fn({})),
    cashRegister: { findFirst: jest.fn().mockResolvedValue(null) },
    shift: { findFirst: jest.fn().mockResolvedValue(null) },
    employeeCashRegister: {
      findMany: jest.fn().mockResolvedValue([]),
    },
  };
  const customerService = {
    requireOwned: jest.fn(),
    resolveOrCreateByPhone: jest.fn().mockResolvedValue(randomUUID()),
    linkDebtsByPhone: jest.fn().mockResolvedValue(0),
  };
  const service = new OrderService(
    orderRepository as never,
    menuRepository as never,
    itemRepository as never,
    recipeService as never,
    inventoryService as never,
    userService as never,
    messaging as never,
    pushService as never,
    planLimits as never,
    shiftService as never,
    prisma as never,
    customerService as never,
    { record: jest.fn() } as never,
    // #277: table validation is another module's contract; pass the value
    // through so these order-write tests see the submitted table unchanged.
    {
      resolveOrderTable: jest.fn((...args: [string, string?]) => {
        const raw = args[1];
        return Promise.resolve(typeof raw === 'string' ? raw.trim() : '');
      }),
    } as never,
    // #311: these tests never start or verify an online payment.
    { get: jest.fn() } as never,
    {
      startPayUrl: '',
      requestPayment: jest.fn(),
      verifyPayment: jest.fn(),
    } as never,
    // #322: these tests never complete an order through the loyalty path.
    { earnForCompletedOrder: jest.fn() } as never,
    cache as never,
  );
  return {
    service,
    orderRepository,
    menuRepository,
    itemRepository,
    recipeService,
    planLimits,
    cache,
  };
}

function ownerMenu() {
  return {
    id: menuId,
    userId: ownerId,
    languages: ['fa'],
    defaultLanguage: 'fa',
    categories: [
      {
        id: categoryId,
        name: 'غذاها',
        items: [{ id: itemId, name: 'برگر', price: 150000, available: true }],
      },
    ],
  };
}

function storedOrderDoc(overrides: Record<string, unknown> = {}) {
  return {
    id: randomUUID(),
    userId: ownerId,
    menuId,
    orderNumber: 'A-1001',
    type: 'dine_in',
    items: [],
    subtotal: 0,
    discount: 0,
    total: 0,
    status: 'pending',
    statusHistory: [],
    cancelToken: 'secret',
    stockDebit: [],
    ...overrides,
  };
}

describe('AssistantContextService', () => {
  describe('key and TTL', () => {
    it('scopes the cache key to the owner id, never a shared or wildcard key', () => {
      expect(assistantContextKey(ownerId)).toBe(`assistant:ctx:${ownerId}`);
      expect(assistantContextKey(ownerId)).not.toBe(
        assistantContextKey(otherOwnerId),
      );
    });

    it('keeps the snapshot for ten minutes, in the milliseconds cache-manager takes', () => {
      // otp.service stores a 3-minute code as 180000 and token.service a
      // 7-day fingerprint as 6.048e8: the unit is milliseconds.
      expect(ASSISTANT_CONTEXT_TTL_MS).toBe(600_000);
    });
  });

  describe('getSnapshot', () => {
    it('builds names and shelves from the owner trees on a miss, then caches for the TTL', async () => {
      const t = setupContext();

      const snapshot = await t.service.getSnapshot(ownerId);

      expect(t.cache.get).toHaveBeenCalledWith(ctxKey(ownerId));
      expect(snapshot.items).toEqual([
        {
          itemId,
          name: 'برگر',
          categoryId,
          categoryName: 'نوشیدنی‌ها',
        },
        {
          itemId: itemId2,
          name: 'لاته',
          categoryId,
          categoryName: 'نوشیدنی‌ها',
        },
      ]);
      // W0-14: no cached price can become the `from` of a confirmation card.
      expect(snapshot.items[0]).not.toHaveProperty('price');
      expect(snapshot).not.toHaveProperty('sales');
      expect(new Date(snapshot.builtAt).getTime()).not.toBeNaN();
      expect(t.cache.set).toHaveBeenCalledWith(
        ctxKey(ownerId),
        snapshot,
        600_000,
      );
    });

    it('serves a hit without touching any repository or writing again', async () => {
      const t = setupContext();
      const cached = {
        items: [],
        builtAt: new Date().toISOString(),
      };
      t.cache.get.mockResolvedValue(cached);

      const snapshot = await t.service.getSnapshot(ownerId);

      expect(snapshot).toBe(cached);
      expect(t.menuRepository.findMenusByUserId).not.toHaveBeenCalled();
      expect(t.menuRepository.findMenuById).not.toHaveBeenCalled();
      expect(t.cache.set).not.toHaveBeenCalled();
    });

    it('rebuilds after the TTL expired instead of serving the stale row', async () => {
      const t = setupContext();
      // Expired keys read back as absent: the next read rebuilds and re-arms
      // the TTL rather than returning yesterday's rows.
      t.cache.get.mockResolvedValue(undefined);

      await t.service.getSnapshot(ownerId);

      expect(t.menuRepository.findMenusByUserId).toHaveBeenCalledWith(
        ownerId,
        expect.objectContaining({
          limit: expect.any(Number) as unknown as number,
        }),
      );
      expect(t.cache.set).toHaveBeenCalledWith(
        ctxKey(ownerId),
        expect.objectContaining({
          items: expect.any(Array) as unknown,
        }) as unknown as Record<string, unknown>,
        600_000,
      );
    });

    it('still builds the snapshot when the cache cannot be read (fail-open)', async () => {
      const t = setupContext();
      t.cache.get.mockRejectedValue(new Error('redis down'));

      const snapshot = await t.service.getSnapshot(ownerId);

      expect(snapshot.items).toHaveLength(2);
      expect(t.cache.set).toHaveBeenCalled();
    });

    it('still returns the snapshot when the cache cannot be written (fail-open)', async () => {
      const t = setupContext();
      t.cache.get.mockResolvedValue(undefined);
      t.cache.set.mockRejectedValue(new Error('redis down'));

      const snapshot = await t.service.getSnapshot(ownerId);

      expect(snapshot.items).toHaveLength(2);
    });

    it('leaves trees that belong to another owner out of the snapshot', async () => {
      const t = setupContext();
      t.menuRepository.findMenuById.mockResolvedValue(menuTree(otherOwnerId));

      const snapshot = await t.service.getSnapshot(ownerId);

      // A foreign tree must never leak its items into this owner's snapshot.
      expect(snapshot.items).toEqual([]);
    });
  });

  describe('invalidate', () => {
    it('deletes exactly the owner key, never another owner key', async () => {
      const t = setupContext();

      await t.service.invalidate(ownerId);

      expect(t.cache.del).toHaveBeenCalledTimes(1);
      expect(t.cache.del).toHaveBeenCalledWith(ctxKey(ownerId));
      expect(t.cache.del).not.toHaveBeenCalledWith(ctxKey(otherOwnerId));
    });

    it('resolves when the cache is down instead of failing the caller', async () => {
      const t = setupContext();
      t.cache.del.mockRejectedValue(new Error('redis down'));

      await expect(t.service.invalidate(ownerId)).resolves.toBeUndefined();
    });
  });
});

describe('menu write invalidation', () => {
  it('clears the owner snapshot when a menu is created', async () => {
    const t = setupMenuInvalidation();
    t.menuRepo.create.mockResolvedValue({ id: menuId, userId: ownerId });

    await t.service.createMenu(ownerId, { name: 'منوی ناهار' } as never);

    expect(t.cache.del).toHaveBeenCalledTimes(1);
    expect(t.cache.del).toHaveBeenCalledWith(ctxKey(ownerId));
  });

  it('keeps a refused menu create cached (nothing changed)', async () => {
    const t = setupMenuInvalidation();
    t.planLimits.assertCanCreate.mockRejectedValue(
      new ForbiddenException('subscription.limit_reached'),
    );

    await expect(
      t.service.createMenu(ownerId, { name: 'منوی ناهار' } as never),
    ).rejects.toThrow(ForbiddenException);
    expect(t.menuRepo.create).not.toHaveBeenCalled();
    expect(t.cache.del).not.toHaveBeenCalled();
  });

  it('clears the owner snapshot when a menu is updated', async () => {
    const t = setupMenuInvalidation();
    t.menuRepo.findMenuById.mockResolvedValue({ id: menuId, userId: ownerId });
    t.menuRepo.update.mockResolvedValue({ id: menuId });

    await t.service.updateMenu(ownerId, { id: menuId, name: 'new' } as never);

    expect(t.cache.del).toHaveBeenCalledWith(ctxKey(ownerId));
  });

  it('keeps a foreign menu update cached (nothing was written)', async () => {
    const t = setupMenuInvalidation();
    t.menuRepo.findMenuById.mockResolvedValue({
      id: menuId,
      userId: otherOwnerId,
    });

    await expect(
      t.service.updateMenu(ownerId, { id: menuId, name: 'new' } as never),
    ).rejects.toThrow(NotFoundException);
    expect(t.menuRepo.update).not.toHaveBeenCalled();
    expect(t.cache.del).not.toHaveBeenCalled();
  });

  it('clears the owner snapshot when a menu is deleted with its relations', async () => {
    const t = setupMenuInvalidation();
    t.menuRepo.deleteMenuWithRelations.mockResolvedValue(undefined);

    await t.service.deleteMenuWithRelations(menuId, ownerId);

    expect(t.cache.del).toHaveBeenCalledWith(ctxKey(ownerId));
  });

  it('clears the owner snapshot when a category is created', async () => {
    const t = setupMenuInvalidation();
    t.menuRepo.findMenuById.mockResolvedValue({
      id: menuId,
      userId: ownerId,
      languages: ['fa'],
    });
    t.categoryRepo.cerateCategory.mockResolvedValue(undefined);

    await t.service.createCategory(ownerId, { menuId, name: 'دسرها' } as never);

    expect(t.cache.del).toHaveBeenCalledWith(ctxKey(ownerId));
  });

  it('keeps a category create on an absent menu cached', async () => {
    const t = setupMenuInvalidation();
    t.menuRepo.findMenuById.mockResolvedValue(null);

    await expect(
      t.service.createCategory(ownerId, { menuId, name: 'دسرها' } as never),
    ).rejects.toThrow(NotFoundException);
    expect(t.categoryRepo.cerateCategory).not.toHaveBeenCalled();
    expect(t.cache.del).not.toHaveBeenCalled();
  });

  it('clears the owner snapshot when a category is updated', async () => {
    const t = setupMenuInvalidation();
    t.categoryRepo.findCategoryById.mockResolvedValue({ menuId });
    t.menuRepo.findMenuById.mockResolvedValue({
      id: menuId,
      userId: ownerId,
      languages: ['fa'],
    });
    t.categoryRepo.updateCategory.mockResolvedValue(undefined);

    await t.service.updateCategory(ownerId, {
      categoryId,
      name: 'دسرها',
    } as never);

    expect(t.cache.del).toHaveBeenCalledWith(ctxKey(ownerId));
  });

  it('keeps an absent category update cached', async () => {
    const t = setupMenuInvalidation();
    t.categoryRepo.findCategoryById.mockResolvedValue(null);

    await expect(
      t.service.updateCategory(ownerId, { categoryId, name: 'x' } as never),
    ).rejects.toThrow(NotFoundException);
    expect(t.cache.del).not.toHaveBeenCalled();
  });

  it('clears the owner snapshot when a category is deleted', async () => {
    const t = setupMenuInvalidation();
    t.categoryRepo.findCategoryById.mockResolvedValue({ menuId });
    t.menuRepo.findMenuById.mockResolvedValue({ id: menuId, userId: ownerId });
    t.categoryRepo.deleteCategory.mockResolvedValue(undefined);

    await t.service.deleteCategory(categoryId, ownerId);

    expect(t.cache.del).toHaveBeenCalledWith(ctxKey(ownerId));
  });

  it('clears the owner snapshot when an item is created', async () => {
    const t = setupMenuInvalidation();
    t.categoryRepo.findCategoryById.mockResolvedValue({ menuId });
    t.menuRepo.findMenuById.mockResolvedValue({
      id: menuId,
      userId: ownerId,
      languages: ['fa'],
    });
    t.itemRepo.createItem.mockResolvedValue(undefined);

    await t.service.createItem(ownerId, {
      categoryId,
      name: 'برگر',
      price: 100000,
    } as never);

    expect(t.cache.del).toHaveBeenCalledWith(ctxKey(ownerId));
  });

  it('keeps an item create on an absent category cached', async () => {
    const t = setupMenuInvalidation();
    t.categoryRepo.findCategoryById.mockResolvedValue(null);

    await expect(
      t.service.createItem(ownerId, {
        categoryId,
        name: 'برگر',
        price: 100000,
      } as never),
    ).rejects.toThrow(NotFoundException);
    expect(t.itemRepo.createItem).not.toHaveBeenCalled();
    expect(t.cache.del).not.toHaveBeenCalled();
  });

  it('clears the owner snapshot when an item is updated', async () => {
    const t = setupMenuInvalidation();
    t.itemRepo.findOwnedItemById.mockResolvedValue({
      _id: itemId,
      menu: { _id: menuId, languages: ['fa'] },
    });
    t.itemRepo.updateItem.mockResolvedValue({ _id: itemId });
    t.menuRepo.findMenuById.mockResolvedValue({ id: menuId });

    await t.service.updateItem(ownerId, { itemId, price: 130000 } as never);

    expect(t.cache.del).toHaveBeenCalledWith(ctxKey(ownerId));
  });

  it('keeps a foreign item update cached', async () => {
    const t = setupMenuInvalidation();
    t.itemRepo.findOwnedItemById.mockResolvedValue(null);

    await expect(
      t.service.updateItem(ownerId, { itemId, price: 1 } as never),
    ).rejects.toThrow(NotFoundException);
    expect(t.itemRepo.updateItem).not.toHaveBeenCalled();
    expect(t.cache.del).not.toHaveBeenCalled();
  });

  it('clears the owner snapshot when an item is deleted', async () => {
    const t = setupMenuInvalidation();
    t.itemRepo.findOwnedItemById.mockResolvedValue({
      _id: itemId,
      menu: { _id: menuId },
    });
    t.itemRepo.deleteItem.mockResolvedValue(undefined);
    t.menuRepo.findMenuById.mockResolvedValue({ id: menuId });

    await t.service.deleteItem(itemId, ownerId);

    expect(t.cache.del).toHaveBeenCalledWith(ctxKey(ownerId));
  });

  it('clears the owner snapshot when a menu is translated', async () => {
    const t = setupMenuInvalidation();
    const tree = {
      id: menuId,
      userId: ownerId,
      name: 'منو',
      description: 'توضیح',
      translations: [],
      languages: ['fa', 'en'],
      defaultLanguage: 'fa',
      categories: [
        {
          id: categoryId,
          name: 'دسرها',
          translations: [],
          items: [
            {
              id: itemId,
              name: 'کیک',
              description: 'خوشمزه',
              translations: [],
            },
          ],
        },
      ],
    };
    t.menuRepo.findMenuById.mockResolvedValue(tree);
    t.translator.translate.mockResolvedValue('X');
    t.menuRepo.setTranslations.mockResolvedValue(undefined);
    t.categoryRepo.setTranslations.mockResolvedValue(undefined);
    t.itemRepo.setTranslations.mockResolvedValue(undefined);

    await t.service.translateMenu(ownerId, { id: menuId, to: 'en' } as never);

    expect(t.cache.del).toHaveBeenCalledWith(ctxKey(ownerId));
  });

  it('keeps a failed menu delete cached (the write never happened)', async () => {
    const t = setupMenuInvalidation();
    t.menuRepo.deleteMenuWithRelations.mockRejectedValue(new Error('db down'));

    await expect(
      t.service.deleteMenuWithRelations(menuId, ownerId),
    ).rejects.toThrow('db down');
    expect(t.cache.del).not.toHaveBeenCalled();
  });
});

describe('order write invalidation', () => {
  it('clears the owner snapshot when a manual order is created', async () => {
    const t = setupOrderInvalidation();
    t.menuRepository.findMenuById.mockResolvedValue(ownerMenu());
    t.orderRepository.create.mockImplementation((doc: unknown) => doc);

    await t.service.createManualOrder(ownerId, {
      menuId,
      type: 'dine_in',
      table: 'T-4',
      customerName: 'Test',
      customerPhone: '09120000000',
      items: [{ menuItemId: itemId, qty: 1 }],
    } as never);

    expect(t.orderRepository.create).toHaveBeenCalled();
    expect(t.cache.del).toHaveBeenCalledWith(ctxKey(ownerId));
    expect(t.cache.del).toHaveBeenCalledWith(`order:summary:${ownerId}`);
    expect(t.cache.del).not.toHaveBeenCalledWith(ctxKey(otherOwnerId));
  });

  it('keeps a rejected order create cached (no order was persisted)', async () => {
    const t = setupOrderInvalidation();
    t.menuRepository.findMenuById.mockResolvedValue(null);

    await expect(
      t.service.createManualOrder(ownerId, {
        menuId,
        type: 'dine_in',
        table: 'T-4',
        customerName: 'Test',
        customerPhone: '09120000000',
        items: [{ menuItemId: itemId, qty: 1 }],
      } as never),
    ).rejects.toThrow(NotFoundException);
    expect(t.orderRepository.create).not.toHaveBeenCalled();
    expect(t.cache.del).not.toHaveBeenCalled();
  });

  it('clears the owner snapshot when an order status changes', async () => {
    const t = setupOrderInvalidation();
    const doc = storedOrderDoc({ items: [{ menuItemId: itemId, qty: 1 }] });
    t.orderRepository.findOwnedById.mockResolvedValue(doc);
    t.orderRepository.applyStatusChange.mockResolvedValue({
      ...doc,
      status: 'confirmed',
    });
    // Lines without a recipe are not inventory-controlled: confirmation still
    // persists, exactly like the existing changeStatus coverage states.
    const recipeMissing = new NotFoundException('inventory.recipe_not_found');
    t.recipeService.getRecipeCost.mockRejectedValue(recipeMissing);
    t.recipeService.consumeSale.mockRejectedValue(recipeMissing);
    t.itemRepository.findOwnedItemById.mockResolvedValue({ _id: itemId });

    await t.service.changeStatus(ownerId, doc.id as string, 'confirmed');

    expect(t.orderRepository.applyStatusChange).toHaveBeenCalledTimes(1);
    expect(t.cache.del).toHaveBeenCalledWith(ctxKey(ownerId));
    expect(t.cache.del).toHaveBeenCalledWith(`order:summary:${ownerId}`);
  });

  it('keeps a foreign status change cached (nothing was written)', async () => {
    const t = setupOrderInvalidation();
    t.orderRepository.findOwnedById.mockResolvedValue(null);

    await expect(
      t.service.changeStatus(ownerId, randomUUID(), 'confirmed'),
    ).rejects.toThrow(NotFoundException);
    expect(t.orderRepository.applyStatusChange).not.toHaveBeenCalled();
    expect(t.cache.del).not.toHaveBeenCalled();
  });

  it('clears the snapshot of the order owner when a customer cancels', async () => {
    const t = setupOrderInvalidation();
    const doc = storedOrderDoc({ status: 'pending', cancelToken: 'secret' });
    t.orderRepository.findById.mockResolvedValue(doc);
    t.orderRepository.applyStatusChange.mockResolvedValue({
      ...doc,
      status: 'cancelled',
    });

    await t.service.cancelPublicOrder(doc.id as string, 'secret');

    expect(t.orderRepository.applyStatusChange).toHaveBeenCalledTimes(1);
    // The public route carries no owner id: the key comes from the order row.
    expect(t.cache.del).toHaveBeenCalledWith(ctxKey(ownerId));
    expect(t.cache.del).toHaveBeenCalledWith(`order:summary:${ownerId}`);
  });

  it('keeps a wrong-token cancellation cached (the order stands)', async () => {
    const t = setupOrderInvalidation();
    const doc = storedOrderDoc({ status: 'pending', cancelToken: 'secret' });
    t.orderRepository.findById.mockResolvedValue(doc);

    await expect(
      t.service.cancelPublicOrder(doc.id as string, 'wrong'),
    ).rejects.toThrow(NotFoundException);
    expect(t.orderRepository.applyStatusChange).not.toHaveBeenCalled();
    expect(t.cache.del).not.toHaveBeenCalled();
  });
});

describe('assistant message read-through', () => {
  const ENV: Record<string, string> = {
    AI_BASE_URL: 'https://api.example.test/v1',
    AI_API_KEY: 'sk-test',
    AI_MODEL: 'gapgpt-agent',
    AI_TIMEOUT_MS: '30000',
  };

  function proseReply(text: string) {
    return {
      model: 'gapgpt-agent',
      choices: [{ message: { role: 'assistant', content: text } }],
      usage: { prompt_tokens: 9, completion_tokens: 3, total_tokens: 12 },
    };
  }

  function setupMessage() {
    const { cache } = memoryCache();
    const menuRepository = {
      findMenusByUserId: jest.fn().mockResolvedValue({
        items: [{ id: menuId, name: 'منوی کافه' }],
        total: 1,
      }),
      findMenuById: jest.fn().mockResolvedValue(menuTree(ownerId)),
    };
    const context = new AssistantContextService(
      cache as never,
      menuRepository as never,
    );

    const config = { get: jest.fn((key: string) => ENV[key]) };
    const i18n = { t: jest.fn((key: string) => key) };
    const planLimits = {
      consumeAiQuota: jest.fn().mockResolvedValue(undefined),
    };
    const conversationService = {
      ensure: jest.fn().mockImplementation((_userId: string, id?: string) => ({
        id: id ?? randomUUID(),
        title: '',
        messageCount: 0,
        messages: [],
        createdAt: '',
        updatedAt: '',
      })),
      appendTurn: jest
        .fn()
        .mockImplementation((_userId: string, id: string, turn: unknown) => ({
          id,
          title: '',
          messageCount: 1,
          messages: [turn],
          createdAt: '',
          updatedAt: '',
        })),
      markAction: jest.fn(),
      // #265: no memory in this fixture; the message path reads and updates it.
      readMemory: jest.fn().mockResolvedValue({
        turns: 0,
        entities: [],
        numbers: [],
        truncated: false,
      }),
      recordMemory: jest.fn().mockResolvedValue(undefined),
    };
    const service = new AssistantService(
      config as never,
      i18n as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      planLimits as never,
      conversationService as never,
      {} as never,
      {} as never,
      context as never,
    );

    const fetchMock = jest.fn();
    const previousFetch = globalThis.fetch;
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    const timeout = jest
      .spyOn(AbortSignal, 'timeout')
      .mockReturnValue(new AbortController().signal);
    const warn = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);

    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: jest.fn().mockResolvedValue(proseReply('فروش این هفته خوب بود.')),
    });

    return {
      service,
      cache,
      menuRepository,
      planLimits,
      fetch: fetchMock,
      restore: () => {
        globalThis.fetch = previousFetch;
        timeout.mockRestore();
        warn.mockRestore();
      },
    };
  }

  let restoreAll: () => void = () => undefined;
  afterEach(() => restoreAll());

  it('warms the snapshot on demand, not on every question', async () => {
    const t = setupMessage();
    restoreAll = t.restore;

    await t.service.message(ownerId, { prompt: 'سلام' } as never);

    // W0-14: prose needs no snapshot, so a plain question never touches it.
    expect(t.cache.get).not.toHaveBeenCalled();
    expect(t.menuRepository.findMenusByUserId).not.toHaveBeenCalled();
  });

  it('never touches the cache when the monthly quota is already spent', async () => {
    const t = setupMessage();
    restoreAll = t.restore;
    t.planLimits.consumeAiQuota.mockRejectedValue(
      new ForbiddenException('subscription.ai_quota_exhausted'),
    );

    await expect(
      t.service.message(ownerId, { prompt: 'سلام' } as never),
    ).rejects.toThrow(ForbiddenException);
    expect(t.cache.get).not.toHaveBeenCalled();
    expect(t.menuRepository.findMenusByUserId).not.toHaveBeenCalled();
  });

  it('still answers the question when the cache is down (fail-open)', async () => {
    const t = setupMessage();
    restoreAll = t.restore;
    t.cache.get.mockRejectedValue(new Error('redis down'));
    t.cache.set.mockRejectedValue(new Error('redis down'));

    const result = await t.service.message(ownerId, {
      prompt: 'سلام',
    } as never);

    expect(result.text).toBe('فروش این هفته خوب بود.');
    expect(t.menuRepository.findMenusByUserId).not.toHaveBeenCalled();
  });
});
