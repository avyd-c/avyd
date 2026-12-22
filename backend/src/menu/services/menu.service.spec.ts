import { randomUUID } from 'crypto';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { MenuService } from './menu.service';
import { ListMenusQueryDto } from '../dto/list-menu.dto';

function setup(cache?: unknown) {
  const menuRepo = {
    create: jest.fn(),
    findMenuById: jest.fn(),
    findMenuBySlug: jest.fn(),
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
  // Permissive by default: a plan ceiling is its own test's subject, and every
  // other test here is about ownership, translation or paging.
  const planLimits = {
    assertCanCreate: jest.fn(),
    resolvePlan: jest.fn().mockResolvedValue({ limits: { orders: true } }),
  };
  const mediaService = { create: jest.fn() };
  const recipeService = { upsertRecipe: jest.fn() };
  const prisma = {
    media: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      deleteMany: jest.fn(),
    },
    item: {
      findMany: jest.fn(),
      update: jest.fn(),
    },
    // #205: the public menu reads the owner's business settings. Null is the
    // unconfigured owner, which every read treats as permissive.
    user: { findUnique: jest.fn().mockResolvedValue(null) },
    // The interactive transaction hands the callback the same delegates, so a
    // unit test can assert one transaction and still see each update call.
    $transaction: jest.fn(),
  };
  prisma.$transaction.mockImplementation((fn: (tx: unknown) => unknown) =>
    fn(prisma),
  );
  const service = new MenuService(
    menuRepo as never,
    categoryRepo as never,
    itemRepo as never,
    translator as never,
    planLimits as never,
    mediaService as never,
    prisma as never,
    cache as never,
    recipeService as never,
  );
  return {
    service,
    menuRepo,
    categoryRepo,
    itemRepo,
    translator,
    planLimits,
    mediaService,
    recipeService,
    prisma,
  };
}

/** The refusal `PlanLimitsService` throws once the owner's plan is spent. */
function overCeiling(planLimits: { assertCanCreate: jest.Mock }) {
  planLimits.assertCanCreate.mockRejectedValue(
    new ForbiddenException('subscription.limit_reached'),
  );
}

const userId = randomUUID();
const menuId = randomUUID();
const categoryId = randomUUID();
const itemId = randomUUID();

const menuImage = './uploads/menus/a.jpg';
const newMenuImage = './uploads/menus/b.jpg';
const categoryImage = './uploads/menus/categories/a.jpg';
const newCategoryImage = './uploads/menus/categories/b.jpg';
const itemImage = './uploads/menus/categories/items/a.jpg';
const newItemImage = './uploads/menus/categories/items/b.jpg';
const otherUserId = randomUUID();

/** A Media row as the batched owner/path reads hand it back. */
function mediaRow(owner: string, path: string) {
  return {
    id: randomUUID(),
    ownerId: owner,
    path,
  };
}

/** The owner filter of a `media.findFirst` call. */
function findOneOwner(prisma: { media: { findFirst: jest.Mock } }): string {
  const args = (
    prisma.media.findFirst.mock.calls[0] as unknown as unknown[]
  )[0] as {
    where: { ownerId: string };
  };
  return args.where.ownerId;
}

/** The `path.in` variants of a `media.findFirst` call. */
function findOnePaths(prisma: { media: { findFirst: jest.Mock } }): string[] {
  const args = (
    prisma.media.findFirst.mock.calls[0] as unknown as unknown[]
  )[0] as {
    where: { path: { in: string[] } };
  };
  return args.where.path.in;
}

function menuDoc(overrides = {}) {
  return {
    id: menuId,
    userId,
    name: 'منوی ناهار',
    languages: ['fa'],
    defaultLanguage: 'fa',
    ...overrides,
  };
}

/** The rejection reason of a failed service call, asserting the raw i18n key. */
async function rawKey(promise: Promise<unknown>): Promise<unknown> {
  const err = await promise.then(
    () => {
      throw new Error('expected the call to reject');
    },
    (e: { getResponse: () => unknown }) => e,
  );
  // Nest 11 wraps a string response as { message, statusCode, error }.
  const response = err.getResponse() as { message?: unknown } | string;
  return typeof response === 'string' ? response : response.message;
}

/** An in-memory stand-in for the Redis cache: the same get/set/del surface. */
function memoryCache() {
  const store = new Map<string, unknown>();
  return {
    get: jest.fn((key: string) => Promise.resolve(store.get(key))),
    set: jest.fn((key: string, value: unknown) => {
      store.set(key, value);
      return Promise.resolve();
    }),
    del: jest.fn((key: string) => {
      store.delete(key);
      return Promise.resolve();
    }),
    _store: store,
  };
}

describe('MenuService', () => {
  describe('createMenu', () => {
    const request = { name: 'منوی ناهار', slug: 'lunch' } as never;

    it('refuses a create that would exceed the plan ceiling', async () => {
      const { service, planLimits, menuRepo } = setup();
      overCeiling(planLimits);

      await expect(service.createMenu(userId, request)).rejects.toThrow(
        'subscription.limit_reached',
      );
      expect(planLimits.assertCanCreate).toHaveBeenCalledWith(userId, 'menus');
      // One menu past the ceiling is still one menu too many: nothing at all is
      // persisted, not even a row the next request would have to clean up.
      expect(menuRepo.create).not.toHaveBeenCalled();
    });

    it('checks the plan before it touches the database', async () => {
      const { service, planLimits, menuRepo } = setup();
      menuRepo.create.mockResolvedValue({ _id: randomUUID() });

      await service.createMenu(userId, request);

      expect(planLimits.assertCanCreate).toHaveBeenCalledWith(userId, 'menus');
      // An owner inside the ceiling is charged one check, then the write goes
      // through — the gate gates, it does not become the create.
      expect(menuRepo.create).toHaveBeenCalledWith(userId, request);
      expect(planLimits.assertCanCreate).toHaveBeenCalledTimes(1);
      expect(
        planLimits.assertCanCreate.mock.invocationCallOrder[0],
      ).toBeLessThan(menuRepo.create.mock.invocationCallOrder[0]);
    });

    it('stores a fresh upload as a Media id, creating the row before the menu', async () => {
      const { service, menuRepo, mediaService, prisma } = setup();
      const freshId = randomUUID();
      prisma.media.findFirst.mockResolvedValue(null);
      mediaService.create.mockResolvedValue({ id: freshId });
      menuRepo.create.mockResolvedValue(menuDoc({ image: freshId }));

      await service.createMenu(userId, {
        name: 'منوی ناهار',
        image: newMenuImage,
      } as never);

      // The path lookup is owner-scoped and tries both recorded forms.
      expect(findOneOwner(prisma)).toBe(userId);
      expect(findOnePaths(prisma)).toEqual(
        expect.arrayContaining([newMenuImage, 'uploads/menus/b.jpg']),
      );
      expect(mediaService.create).toHaveBeenCalledWith(userId, {
        file: newMenuImage,
      });
      // Create-first: the row exists before the menu write that stores its id.
      expect(mediaService.create.mock.invocationCallOrder[0]).toBeLessThan(
        menuRepo.create.mock.invocationCallOrder[0],
      );
      expect(menuRepo.create).toHaveBeenCalledWith(
        userId,
        expect.objectContaining({ image: freshId }),
      );
      expect(prisma.media.deleteMany).not.toHaveBeenCalled();
    });

    it('reuses the recorded Media row when the path is already known', async () => {
      const { service, menuRepo, mediaService, prisma } = setup();
      const storedId = randomUUID();
      prisma.media.findFirst.mockResolvedValue({ id: storedId });
      menuRepo.create.mockResolvedValue(menuDoc({ image: storedId }));

      await service.createMenu(userId, {
        name: 'منوی ناهار',
        image: newMenuImage,
      } as never);

      // A re-attach reuses the row, never duplicates it.
      expect(mediaService.create).not.toHaveBeenCalled();
      expect(menuRepo.create).toHaveBeenCalledWith(
        userId,
        expect.objectContaining({ image: storedId }),
      );
      expect(prisma.media.deleteMany).not.toHaveBeenCalled();
    });

    it('attaches an owned Media id without recording anything', async () => {
      const { service, menuRepo, mediaService, prisma } = setup();
      const attached = randomUUID();
      prisma.media.findUnique.mockResolvedValue(
        mediaRow(userId, './uploads/media/x.jpg'),
      );
      menuRepo.create.mockResolvedValue(menuDoc({ image: attached }));

      await service.createMenu(userId, {
        name: 'منوی ناهار',
        image: attached,
      } as never);

      expect(prisma.media.findUnique).toHaveBeenCalledWith({
        where: { id: attached },
        select: { id: true, ownerId: true },
      });
      // An id is never a path lookup and never a new row.
      expect(prisma.media.findFirst).not.toHaveBeenCalled();
      expect(mediaService.create).not.toHaveBeenCalled();
      expect(menuRepo.create).toHaveBeenCalledWith(
        userId,
        expect.objectContaining({ image: attached }),
      );
    });

    it('answers media_not_found for an unknown Media id and writes nothing', async () => {
      const { service, menuRepo, mediaService, prisma } = setup();
      prisma.media.findUnique.mockResolvedValue(null);

      await expect(
        service.createMenu(userId, {
          name: 'منوی ناهار',
          image: randomUUID(),
        } as never),
      ).rejects.toThrow('media.media_not_found');

      expect(menuRepo.create).not.toHaveBeenCalled();
      expect(mediaService.create).not.toHaveBeenCalled();
      expect(prisma.media.deleteMany).not.toHaveBeenCalled();
    });

    it('answers media_not_found for a foreign Media id and writes nothing', async () => {
      const { service, menuRepo, mediaService, prisma } = setup();
      prisma.media.findUnique.mockResolvedValue(
        mediaRow(otherUserId, './uploads/media/x.jpg'),
      );

      // A foreign id reports as absent, never as forbidden.
      await expect(
        service.createMenu(userId, {
          name: 'منوی ناهار',
          image: randomUUID(),
        } as never),
      ).rejects.toThrow('media.media_not_found');

      expect(menuRepo.create).not.toHaveBeenCalled();
      expect(mediaService.create).not.toHaveBeenCalled();
    });

    it('answers media.file_required when the Media create fails and writes nothing', async () => {
      const { service, menuRepo, mediaService, prisma } = setup();
      prisma.media.findFirst.mockResolvedValue(null);
      mediaService.create.mockRejectedValue(
        new BadRequestException('media.file_required'),
      );

      expect(
        await rawKey(
          service.createMenu(userId, {
            name: 'منوی ناهار',
            image: newMenuImage,
          } as never),
        ),
      ).toBe('media.file_required');
      // The row id is required to complete the write, so a failed create
      // cannot fall back to storing the path.
      expect(menuRepo.create).not.toHaveBeenCalled();
      expect(prisma.media.deleteMany).not.toHaveBeenCalled();
    });

    it('deletes the just-created Media row when the menu write fails', async () => {
      const { service, menuRepo, mediaService, prisma } = setup();
      const freshId = randomUUID();
      prisma.media.findFirst.mockResolvedValue(null);
      mediaService.create.mockResolvedValue({ id: freshId });
      menuRepo.create.mockRejectedValue(new Error('db down'));

      await expect(
        service.createMenu(userId, {
          name: 'منوی ناهار',
          image: newMenuImage,
        } as never),
      ).rejects.toThrow('db down');

      // A rejected write must leave no orphan row behind.
      expect(prisma.media.deleteMany).toHaveBeenCalledWith({
        where: { id: freshId },
      });
    });

    it('deletes the just-created row when the created menu cannot be re-read', async () => {
      const { service, menuRepo, mediaService, prisma } = setup();
      const freshId = randomUUID();
      prisma.media.findFirst.mockResolvedValue(null);
      mediaService.create.mockResolvedValue({ id: freshId });
      menuRepo.create.mockResolvedValue(null);

      const result = await service.createMenu(userId, {
        name: 'منوی ناهار',
        image: newMenuImage,
      } as never);

      // No persisted menu to attach the row to, so the row goes too.
      expect(result).toBeNull();
      expect(prisma.media.deleteMany).toHaveBeenCalledWith({
        where: { id: freshId },
      });
    });

    it('stores an empty image without touching Media at all', async () => {
      const { service, menuRepo, mediaService, prisma } = setup();
      menuRepo.create.mockResolvedValue(menuDoc({ image: '' }));

      await service.createMenu(userId, request);

      // No image to resolve: the dto travels untouched and the repository
      // stores its `''` default.
      expect(menuRepo.create).toHaveBeenCalledWith(userId, request);
      expect(prisma.media.findUnique).not.toHaveBeenCalled();
      expect(prisma.media.findFirst).not.toHaveBeenCalled();
      expect(mediaService.create).not.toHaveBeenCalled();
    });

    it('touches no Media row when the plan ceiling refuses the create', async () => {
      const { service, planLimits, menuRepo, mediaService, prisma } = setup();
      overCeiling(planLimits);

      await expect(
        service.createMenu(userId, {
          name: 'منوی ناهار',
          slug: 'lunch',
          image: menuImage,
        } as never),
      ).rejects.toThrow('subscription.limit_reached');

      expect(menuRepo.create).not.toHaveBeenCalled();
      expect(mediaService.create).not.toHaveBeenCalled();
      expect(prisma.media.findUnique).not.toHaveBeenCalled();
      expect(prisma.media.findFirst).not.toHaveBeenCalled();
    });
  });

  describe('updateMenu image resolution', () => {
    const updateRequest = (overrides = {}) =>
      ({ id: menuId, image: newMenuImage, ...overrides }) as never;

    it('keeps the stored Media id when the resolved path is sent back', async () => {
      // Verbatim resend is the documented keep-pattern, not a new upload: the
      // stored id is recovered through its row, and no row is minted.
      const { service, menuRepo, mediaService, prisma } = setup();
      const storedId = randomUUID();
      menuRepo.findMenuById.mockResolvedValue(
        menuDoc({ image: menuImage, userId }),
      );
      prisma.media.findFirst.mockResolvedValue({ id: storedId });
      menuRepo.update.mockResolvedValue(menuDoc({ image: storedId }));

      await service.updateMenu(userId, updateRequest({ image: menuImage }));

      expect(findOneOwner(prisma)).toBe(userId);
      expect(findOnePaths(prisma)).toEqual(
        expect.arrayContaining([menuImage, 'uploads/menus/a.jpg']),
      );
      expect(mediaService.create).not.toHaveBeenCalled();
      expect(menuRepo.update).toHaveBeenCalledWith(
        userId,
        expect.objectContaining({ image: storedId }),
      );
      expect(prisma.media.deleteMany).not.toHaveBeenCalled();
    });

    it('keeps a row-less legacy path verbatim without minting a row', async () => {
      const { service, menuRepo, mediaService, prisma } = setup();
      menuRepo.findMenuById.mockResolvedValue(
        menuDoc({ image: menuImage, userId }),
      );
      prisma.media.findFirst.mockResolvedValue(null);
      menuRepo.update.mockResolvedValue(menuDoc({ image: menuImage }));

      await service.updateMenu(userId, updateRequest({ image: menuImage }));

      // No row behind the resent path: the value stands as stored.
      expect(mediaService.create).not.toHaveBeenCalled();
      expect(prisma.media.findUnique).not.toHaveBeenCalled();
      expect(menuRepo.update).toHaveBeenCalledWith(
        userId,
        expect.objectContaining({ image: menuImage }),
      );
    });

    it('attaches an owned Media id sent in place of the path', async () => {
      const { service, menuRepo, mediaService, prisma } = setup();
      const attached = randomUUID();
      menuRepo.findMenuById.mockResolvedValue(
        menuDoc({ image: menuImage, userId }),
      );
      prisma.media.findUnique.mockResolvedValue(
        mediaRow(userId, './uploads/media/x.jpg'),
      );
      menuRepo.update.mockResolvedValue(menuDoc({ image: attached }));

      await service.updateMenu(userId, updateRequest({ image: attached }));

      expect(prisma.media.findUnique).toHaveBeenCalledWith({
        where: { id: attached },
        select: { id: true, ownerId: true },
      });
      expect(prisma.media.findFirst).not.toHaveBeenCalled();
      expect(mediaService.create).not.toHaveBeenCalled();
      expect(menuRepo.update).toHaveBeenCalledWith(
        userId,
        expect.objectContaining({ image: attached }),
      );
    });

    it('answers media_not_found for a foreign Media id before writing', async () => {
      const { service, menuRepo, mediaService, prisma } = setup();
      menuRepo.findMenuById.mockResolvedValue(
        menuDoc({ image: menuImage, userId }),
      );
      prisma.media.findUnique.mockResolvedValue(
        mediaRow(otherUserId, './uploads/media/x.jpg'),
      );

      await expect(
        service.updateMenu(userId, updateRequest({ image: randomUUID() })),
      ).rejects.toThrow('media.media_not_found');

      expect(menuRepo.update).not.toHaveBeenCalled();
      expect(mediaService.create).not.toHaveBeenCalled();
      expect(prisma.media.deleteMany).not.toHaveBeenCalled();
    });

    it('creates the Media row first for a new path and compensates on failure', async () => {
      const { service, menuRepo, mediaService, prisma } = setup();
      const freshId = randomUUID();
      menuRepo.findMenuById.mockResolvedValue(
        menuDoc({ image: menuImage, userId }),
      );
      prisma.media.findFirst.mockResolvedValue(null);
      mediaService.create.mockResolvedValue({ id: freshId });
      menuRepo.update.mockRejectedValue(new Error('db down'));

      await expect(service.updateMenu(userId, updateRequest())).rejects.toThrow(
        'db down',
      );

      expect(menuRepo.update).toHaveBeenCalledWith(
        userId,
        expect.objectContaining({ image: freshId }),
      );
      expect(prisma.media.deleteMany).toHaveBeenCalledWith({
        where: { id: freshId },
      });
    });

    it('leaves the stored image alone when the update omits it', async () => {
      const { service, menuRepo, mediaService, prisma } = setup();
      menuRepo.findMenuById.mockResolvedValue(
        menuDoc({ image: menuImage, userId }),
      );
      menuRepo.update.mockResolvedValue(menuDoc({ image: menuImage }));

      await service.updateMenu(userId, { id: menuId, name: 'new' } as never);

      // There is no clear operation: the write carries no image at all.
      const write = (
        menuRepo.update.mock.calls[0] as unknown as unknown[]
      )[1] as Record<string, unknown>;
      expect(write).not.toHaveProperty('image');
      expect(prisma.media.findUnique).not.toHaveBeenCalled();
      expect(prisma.media.findFirst).not.toHaveBeenCalled();
      expect(mediaService.create).not.toHaveBeenCalled();
    });

    it('answers 404 for a foreign menu before touching Media', async () => {
      const { service, menuRepo, mediaService, prisma } = setup();
      menuRepo.findMenuById.mockResolvedValue(
        menuDoc({
          image: menuImage,
          userId: randomUUID(),
        }),
      );

      await expect(service.updateMenu(userId, updateRequest())).rejects.toThrow(
        'menu.menu_not_found',
      );

      expect(menuRepo.update).not.toHaveBeenCalled();
      expect(mediaService.create).not.toHaveBeenCalled();
      expect(prisma.media.findUnique).not.toHaveBeenCalled();
      expect(prisma.media.findFirst).not.toHaveBeenCalled();
    });
  });

  describe('createCategory image resolution', () => {
    it('stores a fresh upload as a Media id after the ownership check', async () => {
      const { service, menuRepo, categoryRepo, mediaService, prisma } = setup();
      const freshId = randomUUID();
      menuRepo.findMenuById.mockResolvedValue(menuDoc({ userId }));
      prisma.media.findFirst.mockResolvedValue(null);
      mediaService.create.mockResolvedValue({ id: freshId });
      categoryRepo.cerateCategory.mockResolvedValue({ _id: randomUUID() });

      await service.createCategory(userId, {
        menuId,
        name: 'پیش‌غذا',
        image: categoryImage,
      } as never);

      // Ownership first: a foreign menu 404s before any Media write.
      expect(menuRepo.findMenuById.mock.invocationCallOrder[0]).toBeLessThan(
        mediaService.create.mock.invocationCallOrder[0],
      );
      expect(mediaService.create).toHaveBeenCalledWith(userId, {
        file: categoryImage,
      });
      expect(categoryRepo.cerateCategory).toHaveBeenCalledWith(
        expect.objectContaining({ image: freshId }),
      );
      expect(prisma.media.deleteMany).not.toHaveBeenCalled();
    });

    it('reuses the recorded Media row when the path is already known', async () => {
      const { service, menuRepo, categoryRepo, mediaService, prisma } = setup();
      const storedId = randomUUID();
      menuRepo.findMenuById.mockResolvedValue(menuDoc({ userId }));
      prisma.media.findFirst.mockResolvedValue({ id: storedId });
      categoryRepo.cerateCategory.mockResolvedValue({ _id: randomUUID() });

      await service.createCategory(userId, {
        menuId,
        name: 'پیش‌غذا',
        image: categoryImage,
      } as never);

      expect(mediaService.create).not.toHaveBeenCalled();
      expect(categoryRepo.cerateCategory).toHaveBeenCalledWith(
        expect.objectContaining({ image: storedId }),
      );
    });

    it('answers media_not_found for a foreign Media id and writes nothing', async () => {
      const { service, menuRepo, categoryRepo, mediaService, prisma } = setup();
      menuRepo.findMenuById.mockResolvedValue(menuDoc({ userId }));
      prisma.media.findUnique.mockResolvedValue(
        mediaRow(otherUserId, './uploads/media/x.jpg'),
      );

      await expect(
        service.createCategory(userId, {
          menuId,
          name: 'پیش‌غذا',
          image: randomUUID(),
        } as never),
      ).rejects.toThrow('media.media_not_found');

      expect(categoryRepo.cerateCategory).not.toHaveBeenCalled();
      expect(mediaService.create).not.toHaveBeenCalled();
    });

    it('deletes the just-created row when the category write fails', async () => {
      const { service, menuRepo, categoryRepo, mediaService, prisma } = setup();
      const freshId = randomUUID();
      menuRepo.findMenuById.mockResolvedValue(menuDoc({ userId }));
      prisma.media.findFirst.mockResolvedValue(null);
      mediaService.create.mockResolvedValue({ id: freshId });
      categoryRepo.cerateCategory.mockRejectedValue(new Error('db down'));

      await expect(
        service.createCategory(userId, {
          menuId,
          name: 'پیش‌غذا',
          image: categoryImage,
        } as never),
      ).rejects.toThrow('db down');

      expect(prisma.media.deleteMany).toHaveBeenCalledWith({
        where: { id: freshId },
      });
    });

    it('writes no Media row when a category is created without an image', async () => {
      const { service, menuRepo, categoryRepo, mediaService, prisma } = setup();
      menuRepo.findMenuById.mockResolvedValue(menuDoc({ userId }));
      categoryRepo.cerateCategory.mockResolvedValue({ _id: randomUUID() });

      await service.createCategory(userId, {
        menuId,
        name: 'پیش‌غذا',
      } as never);

      expect(categoryRepo.cerateCategory).toHaveBeenCalled();
      expect(prisma.media.findUnique).not.toHaveBeenCalled();
      expect(prisma.media.findFirst).not.toHaveBeenCalled();
      expect(mediaService.create).not.toHaveBeenCalled();
    });
  });

  describe('updateCategory image resolution', () => {
    it('keeps the stored value when it is sent back verbatim', async () => {
      // The category read is the raw row, so the stored value is compared
      // directly: no lookup and no row either way.
      const { service, menuRepo, categoryRepo, mediaService, prisma } = setup();
      categoryRepo.findCategoryById.mockResolvedValue({
        _id: categoryId,
        menuId,
        image: categoryImage,
      });
      menuRepo.findMenuById.mockResolvedValue(menuDoc({ userId }));
      categoryRepo.updateCategory.mockResolvedValue(undefined);

      await service.updateCategory(userId, {
        categoryId,
        image: categoryImage,
      } as never);

      expect(categoryRepo.updateCategory).toHaveBeenCalled();
      expect(prisma.media.findUnique).not.toHaveBeenCalled();
      expect(prisma.media.findFirst).not.toHaveBeenCalled();
      expect(mediaService.create).not.toHaveBeenCalled();
    });

    it('keeps a stored Media id sent back verbatim without any lookup', async () => {
      const { service, menuRepo, categoryRepo, mediaService, prisma } = setup();
      const storedId = randomUUID();
      categoryRepo.findCategoryById.mockResolvedValue({
        _id: categoryId,
        menuId,
        image: storedId,
      });
      menuRepo.findMenuById.mockResolvedValue(menuDoc({ userId }));
      categoryRepo.updateCategory.mockResolvedValue(undefined);

      await service.updateCategory(userId, {
        categoryId,
        image: storedId,
      } as never);

      expect(categoryRepo.updateCategory).toHaveBeenCalledWith(
        userId,
        expect.objectContaining({ image: storedId }),
      );
      expect(prisma.media.findUnique).not.toHaveBeenCalled();
      expect(prisma.media.findFirst).not.toHaveBeenCalled();
      expect(mediaService.create).not.toHaveBeenCalled();
    });

    it('resolves a resent path to its Media row without minting', async () => {
      const { service, menuRepo, categoryRepo, mediaService, prisma } = setup();
      const storedId = randomUUID();
      categoryRepo.findCategoryById.mockResolvedValue({
        _id: categoryId,
        menuId,
        image: storedId,
      });
      menuRepo.findMenuById.mockResolvedValue(menuDoc({ userId }));
      prisma.media.findFirst.mockResolvedValue({ id: storedId });
      categoryRepo.updateCategory.mockResolvedValue(undefined);

      await service.updateCategory(userId, {
        categoryId,
        image: categoryImage,
      } as never);

      expect(mediaService.create).not.toHaveBeenCalled();
      expect(categoryRepo.updateCategory).toHaveBeenCalledWith(
        userId,
        expect.objectContaining({ image: storedId }),
      );
    });

    it('answers media_not_found for a foreign Media id and writes nothing', async () => {
      const { service, menuRepo, categoryRepo, mediaService, prisma } = setup();
      categoryRepo.findCategoryById.mockResolvedValue({
        _id: categoryId,
        menuId,
        image: categoryImage,
      });
      menuRepo.findMenuById.mockResolvedValue(menuDoc({ userId }));
      prisma.media.findUnique.mockResolvedValue(
        mediaRow(otherUserId, './uploads/media/x.jpg'),
      );

      await expect(
        service.updateCategory(userId, {
          categoryId,
          image: randomUUID(),
        } as never),
      ).rejects.toThrow('media.media_not_found');

      expect(categoryRepo.updateCategory).not.toHaveBeenCalled();
      expect(mediaService.create).not.toHaveBeenCalled();
    });

    it('creates the row first for a new path and compensates on failure', async () => {
      const { service, menuRepo, categoryRepo, mediaService, prisma } = setup();
      const freshId = randomUUID();
      categoryRepo.findCategoryById.mockResolvedValue({
        _id: categoryId,
        menuId,
        image: categoryImage,
      });
      menuRepo.findMenuById.mockResolvedValue(menuDoc({ userId }));
      prisma.media.findFirst.mockResolvedValue(null);
      mediaService.create.mockResolvedValue({ id: freshId });
      categoryRepo.updateCategory.mockRejectedValue(new Error('db down'));

      await expect(
        service.updateCategory(userId, {
          categoryId,
          image: newCategoryImage,
        } as never),
      ).rejects.toThrow('db down');

      expect(prisma.media.deleteMany).toHaveBeenCalledWith({
        where: { id: freshId },
      });
    });
  });

  describe('createItem image resolution', () => {
    it('stores a fresh upload as a Media id after the ownership reads', async () => {
      const {
        service,
        menuRepo,
        categoryRepo,
        itemRepo,
        mediaService,
        prisma,
      } = setup();
      const freshId = randomUUID();
      categoryRepo.findCategoryById.mockResolvedValue({
        _id: categoryId,
        menuId,
      });
      menuRepo.findMenuById.mockResolvedValue(menuDoc({ userId }));
      prisma.media.findFirst.mockResolvedValue(null);
      mediaService.create.mockResolvedValue({ id: freshId });
      itemRepo.createItem.mockResolvedValue({ _id: randomUUID() });

      await service.createItem(userId, {
        categoryId,
        image: itemImage,
      } as never);

      // Ownership reads first: a foreign category 404s before any Media write.
      expect(
        categoryRepo.findCategoryById.mock.invocationCallOrder[0],
      ).toBeLessThan(mediaService.create.mock.invocationCallOrder[0]);
      expect(mediaService.create).toHaveBeenCalledWith(userId, {
        file: itemImage,
      });
      expect(itemRepo.createItem).toHaveBeenCalledWith(
        expect.objectContaining({ image: freshId }),
      );
      expect(prisma.media.deleteMany).not.toHaveBeenCalled();
    });

    it('reuses the recorded Media row when the path is already known', async () => {
      const {
        service,
        menuRepo,
        categoryRepo,
        itemRepo,
        mediaService,
        prisma,
      } = setup();
      const storedId = randomUUID();
      categoryRepo.findCategoryById.mockResolvedValue({
        _id: categoryId,
        menuId,
      });
      menuRepo.findMenuById.mockResolvedValue(menuDoc({ userId }));
      prisma.media.findFirst.mockResolvedValue({ id: storedId });
      itemRepo.createItem.mockResolvedValue({ _id: randomUUID() });

      await service.createItem(userId, {
        categoryId,
        image: itemImage,
      } as never);

      expect(mediaService.create).not.toHaveBeenCalled();
      expect(itemRepo.createItem).toHaveBeenCalledWith(
        expect.objectContaining({ image: storedId }),
      );
    });

    it('answers media_not_found for a foreign Media id and writes nothing', async () => {
      const {
        service,
        menuRepo,
        categoryRepo,
        itemRepo,
        mediaService,
        prisma,
      } = setup();
      categoryRepo.findCategoryById.mockResolvedValue({
        _id: categoryId,
        menuId,
      });
      menuRepo.findMenuById.mockResolvedValue(menuDoc({ userId }));
      prisma.media.findUnique.mockResolvedValue(
        mediaRow(otherUserId, './uploads/media/x.jpg'),
      );

      await expect(
        service.createItem(userId, {
          categoryId,
          image: randomUUID(),
        } as never),
      ).rejects.toThrow('media.media_not_found');

      expect(itemRepo.createItem).not.toHaveBeenCalled();
      expect(mediaService.create).not.toHaveBeenCalled();
    });

    it('deletes the just-created row when the item write fails', async () => {
      const {
        service,
        menuRepo,
        categoryRepo,
        itemRepo,
        mediaService,
        prisma,
      } = setup();
      const freshId = randomUUID();
      categoryRepo.findCategoryById.mockResolvedValue({
        _id: categoryId,
        menuId,
      });
      menuRepo.findMenuById.mockResolvedValue(menuDoc({ userId }));
      prisma.media.findFirst.mockResolvedValue(null);
      mediaService.create.mockResolvedValue({ id: freshId });
      itemRepo.createItem.mockRejectedValue(new Error('db down'));

      await expect(
        service.createItem(userId, {
          categoryId,
          image: itemImage,
        } as never),
      ).rejects.toThrow('db down');

      expect(prisma.media.deleteMany).toHaveBeenCalledWith({
        where: { id: freshId },
      });
    });

    it('writes no Media row when an item is created without an image', async () => {
      const {
        service,
        menuRepo,
        categoryRepo,
        itemRepo,
        mediaService,
        prisma,
      } = setup();
      categoryRepo.findCategoryById.mockResolvedValue({
        _id: categoryId,
        menuId,
      });
      menuRepo.findMenuById.mockResolvedValue(menuDoc({ userId }));
      itemRepo.createItem.mockResolvedValue({ _id: randomUUID() });

      await service.createItem(userId, { categoryId } as never);

      expect(itemRepo.createItem).toHaveBeenCalled();
      expect(prisma.media.findUnique).not.toHaveBeenCalled();
      expect(prisma.media.findFirst).not.toHaveBeenCalled();
      expect(mediaService.create).not.toHaveBeenCalled();
    });
  });

  describe('updateItem image resolution', () => {
    const ownedItem = (image: string | undefined) => ({
      _id: itemId,
      image,
      menu: { _id: menuId, languages: ['fa'] },
    });

    it('keeps the stored value when it is sent back verbatim', async () => {
      const { service, itemRepo, mediaService, prisma } = setup();
      itemRepo.findOwnedItemById.mockResolvedValue(ownedItem(itemImage));
      itemRepo.updateItem.mockResolvedValue({ _id: itemId });

      await service.updateItem(userId, { itemId, image: itemImage } as never);

      expect(itemRepo.updateItem).toHaveBeenCalled();
      expect(prisma.media.findUnique).not.toHaveBeenCalled();
      expect(prisma.media.findFirst).not.toHaveBeenCalled();
      expect(mediaService.create).not.toHaveBeenCalled();
    });

    it('resolves a resent path to its Media row without minting', async () => {
      const { service, itemRepo, mediaService, prisma } = setup();
      const storedId = randomUUID();
      itemRepo.findOwnedItemById.mockResolvedValue(ownedItem(storedId));
      prisma.media.findFirst.mockResolvedValue({ id: storedId });
      itemRepo.updateItem.mockResolvedValue({ _id: itemId });

      await service.updateItem(userId, { itemId, image: itemImage } as never);

      expect(mediaService.create).not.toHaveBeenCalled();
      expect(itemRepo.updateItem).toHaveBeenCalledWith(
        userId,
        expect.objectContaining({ image: storedId }),
      );
    });

    it('answers media_not_found for a foreign Media id and writes nothing', async () => {
      const { service, itemRepo, mediaService, prisma } = setup();
      itemRepo.findOwnedItemById.mockResolvedValue(ownedItem(itemImage));
      prisma.media.findUnique.mockResolvedValue(
        mediaRow(otherUserId, './uploads/media/x.jpg'),
      );

      await expect(
        service.updateItem(userId, {
          itemId,
          image: randomUUID(),
        } as never),
      ).rejects.toThrow('media.media_not_found');

      expect(itemRepo.updateItem).not.toHaveBeenCalled();
      expect(mediaService.create).not.toHaveBeenCalled();
    });

    it('creates the row first for a new path and compensates on failure', async () => {
      const { service, itemRepo, mediaService, prisma } = setup();
      const freshId = randomUUID();
      itemRepo.findOwnedItemById.mockResolvedValue(ownedItem(itemImage));
      prisma.media.findFirst.mockResolvedValue(null);
      mediaService.create.mockResolvedValue({ id: freshId });
      itemRepo.updateItem.mockRejectedValue(new Error('db down'));

      await expect(
        service.updateItem(userId, { itemId, image: newItemImage } as never),
      ).rejects.toThrow('db down');

      expect(prisma.media.deleteMany).toHaveBeenCalledWith({
        where: { id: freshId },
      });
    });

    it('fails with media.file_required when the Media create fails and writes nothing', async () => {
      // The row id is required to complete the write: unlike the old
      // best-effort recording, a failed create cannot leave the path stored.
      const { service, itemRepo, mediaService, prisma } = setup();
      itemRepo.findOwnedItemById.mockResolvedValue(ownedItem(itemImage));
      prisma.media.findFirst.mockResolvedValue(null);
      mediaService.create.mockRejectedValue(
        new BadRequestException('media.file_required'),
      );

      expect(
        await rawKey(
          service.updateItem(userId, { itemId, image: newItemImage } as never),
        ),
      ).toBe('media.file_required');
      expect(itemRepo.updateItem).not.toHaveBeenCalled();
      expect(prisma.media.deleteMany).not.toHaveBeenCalled();
    });

    it('touches no Media row when the item update carries an empty image', async () => {
      // `image: ''` is what a multipart form without a file part sends.
      const { service, itemRepo, mediaService, prisma } = setup();
      itemRepo.findOwnedItemById.mockResolvedValue(ownedItem(itemImage));
      itemRepo.updateItem.mockResolvedValue({ _id: itemId });

      await service.updateItem(userId, { itemId, image: '' } as never);

      expect(itemRepo.updateItem).toHaveBeenCalled();
      expect(prisma.media.findUnique).not.toHaveBeenCalled();
      expect(prisma.media.findFirst).not.toHaveBeenCalled();
      expect(mediaService.create).not.toHaveBeenCalled();
    });

    it('answers media_not_found for a foreign item before touching Media', async () => {
      const { service, itemRepo, mediaService, prisma } = setup();
      itemRepo.findOwnedItemById.mockResolvedValue(null);

      expect(
        await rawKey(
          service.updateItem(userId, { itemId, image: newItemImage } as never),
        ),
      ).toBe('menu.item_not_found');
      expect(itemRepo.updateItem).not.toHaveBeenCalled();
      expect(prisma.media.findUnique).not.toHaveBeenCalled();
      expect(prisma.media.findFirst).not.toHaveBeenCalled();
      expect(mediaService.create).not.toHaveBeenCalled();
    });
  });

  describe('getMenuById', () => {
    it('throws the bare menu_not_found key when the menu is missing', async () => {
      const { service, menuRepo } = setup();
      menuRepo.findMenuById.mockResolvedValue(null);

      expect(await rawKey(service.getMenuById(userId, menuId))).toBe(
        'menu.menu_not_found',
      );
      expect(menuRepo.findMenuById).toHaveBeenCalledWith(menuId);
    });

    it('throws the same key when the menu belongs to another user', async () => {
      const { service, menuRepo } = setup();
      menuRepo.findMenuById.mockResolvedValue(
        menuDoc({ userId: randomUUID() }),
      );

      // Ownership is reported as absence so a foreign id is not disclosed.
      expect(await rawKey(service.getMenuById(userId, menuId))).toBe(
        'menu.menu_not_found',
      );
    });
  });

  describe('getPublicMenuBySlug', () => {
    it('throws the bare menu_not_found key for an unknown slug', async () => {
      const { service, menuRepo } = setup();
      menuRepo.findMenuBySlug.mockResolvedValue(null);

      expect(await rawKey(service.getPublicMenuBySlug('nope'))).toBe(
        'menu.menu_not_found',
      );
      expect(menuRepo.findMenuBySlug).toHaveBeenCalledWith('nope', undefined);
    });
  });

  describe('getMenusByUserId', () => {
    it('forwards paging arithmetic to the repository', async () => {
      const { service, menuRepo } = setup();
      menuRepo.findMenusByUserId.mockResolvedValue({ items: [], total: 0 });
      const query = plainToInstance(ListMenusQueryDto, {
        page: '2',
        limit: '10',
        search: 'برگر',
      });

      await service.getMenusByUserId(userId, query);

      expect(menuRepo.findMenusByUserId).toHaveBeenCalledWith(userId, {
        search: 'برگر',
        skip: 10,
        limit: 10,
      });
    });
  });

  describe('createCategory', () => {
    it('throws the bare menu_not_found key and never writes when the menu is foreign', async () => {
      const { service, menuRepo, categoryRepo } = setup();
      menuRepo.findMenuById.mockResolvedValue(
        menuDoc({ userId: randomUUID() }),
      );

      expect(
        await rawKey(
          service.createCategory(userId, {
            menuId,
            name: 'پیش‌غذا',
            image: 'x.jpg',
          } as never),
        ),
      ).toBe('menu.menu_not_found');
      expect(categoryRepo.cerateCategory).not.toHaveBeenCalled();
    });

    it('refuses a create that would exceed the plan ceiling', async () => {
      const { service, planLimits, menuRepo, categoryRepo } = setup();
      overCeiling(planLimits);

      await expect(
        service.createCategory(userId, {
          menuId,
          name: 'پیش‌غذا',
          image: 'x.jpg',
        } as never),
      ).rejects.toThrow('subscription.limit_reached');
      expect(planLimits.assertCanCreate).toHaveBeenCalledWith(
        userId,
        'categories',
      );
      // The gate is the first statement, so a refused category costs the tenant
      // no row and no write attempt.
      expect(categoryRepo.cerateCategory).not.toHaveBeenCalled();
      expect(menuRepo.findMenuById).not.toHaveBeenCalled();
    });

    it('checks the plan before it touches the database', async () => {
      const { service, planLimits, menuRepo, categoryRepo } = setup();
      menuRepo.findMenuById.mockResolvedValue(menuDoc());
      categoryRepo.cerateCategory.mockResolvedValue(undefined);

      await service.createCategory(userId, {
        menuId,
        name: 'پیش‌غذا',
      } as never);

      expect(planLimits.assertCanCreate).toHaveBeenCalledWith(
        userId,
        'categories',
      );
      // Every category in the tenant counts against one ceiling, so the gate
      // answers for the owner — not per menu.
      expect(planLimits.assertCanCreate).toHaveBeenCalledTimes(1);
      const gateOrder = planLimits.assertCanCreate.mock.invocationCallOrder[0];
      expect(gateOrder).toBeLessThan(
        menuRepo.findMenuById.mock.invocationCallOrder[0],
      );
      expect(gateOrder).toBeLessThan(
        categoryRepo.cerateCategory.mock.invocationCallOrder[0],
      );
    });
  });

  describe('createItem', () => {
    const categoryId = randomUUID();
    const request = { categoryId, name: 'کوبیده', price: 250000 } as never;

    /** The aggregate shape `findCategoryById` returns. */
    function categoryDoc(overrides: Record<string, unknown> = {}) {
      return {
        _id: categoryId,
        menuId,
        name: 'کباب‌ها',
        ...overrides,
      };
    }

    it('refuses a create that would exceed the plan ceiling', async () => {
      const { service, planLimits, menuRepo, categoryRepo, itemRepo } = setup();
      overCeiling(planLimits);

      await expect(service.createItem(userId, request)).rejects.toThrow(
        'subscription.limit_reached',
      );
      expect(planLimits.assertCanCreate).toHaveBeenCalledWith(userId, 'items');
      expect(itemRepo.createItem).not.toHaveBeenCalled();
      // The ownership read comes after the gate: a spent plan learns nothing
      // about which category the caller meant.
      expect(categoryRepo.findCategoryById).not.toHaveBeenCalled();
      expect(menuRepo.findMenuById).not.toHaveBeenCalled();
    });

    it('checks the plan before it touches the database', async () => {
      const { service, planLimits, menuRepo, categoryRepo, itemRepo } = setup();
      categoryRepo.findCategoryById.mockResolvedValue(categoryDoc());
      menuRepo.findMenuById.mockResolvedValue(menuDoc());
      itemRepo.createItem.mockResolvedValue(undefined);

      await service.createItem(userId, request);

      expect(planLimits.assertCanCreate).toHaveBeenCalledWith(userId, 'items');
      expect(planLimits.assertCanCreate).toHaveBeenCalledTimes(1);
      const gateOrder = planLimits.assertCanCreate.mock.invocationCallOrder[0];
      expect(gateOrder).toBeLessThan(
        categoryRepo.findCategoryById.mock.invocationCallOrder[0],
      );
      expect(gateOrder).toBeLessThan(
        itemRepo.createItem.mock.invocationCallOrder[0],
      );
    });

    it('writes an inline recipe against the item it just created', async () => {
      const { service, menuRepo, categoryRepo, itemRepo, recipeService } =
        setup();
      const createdId = randomUUID();
      categoryRepo.findCategoryById.mockResolvedValue(categoryDoc());
      menuRepo.findMenuById.mockResolvedValue(menuDoc());
      itemRepo.createItem.mockResolvedValue({ _id: createdId });
      const recipe = {
        ingredients: [{ inventoryItemId: randomUUID(), qty: 150, unit: 'g' }],
        notes: 'رنده‌شده',
      };

      await service.createItem(userId, {
        categoryId,
        name: 'کوبیده',
        price: 250000,
        recipe,
      } as never);

      expect(recipeService.upsertRecipe).toHaveBeenCalledWith(userId, {
        menuItemId: createdId,
        ...recipe,
      });
    });

    it('does not touch the recipe when the item has none', async () => {
      const { service, menuRepo, categoryRepo, itemRepo, recipeService } =
        setup();
      categoryRepo.findCategoryById.mockResolvedValue(categoryDoc());
      menuRepo.findMenuById.mockResolvedValue(menuDoc());
      itemRepo.createItem.mockResolvedValue({ _id: randomUUID() });

      await service.createItem(userId, request);

      expect(recipeService.upsertRecipe).not.toHaveBeenCalled();
    });

    it('keeps the created item and its upload when the recipe write fails', async () => {
      // The item and its Media row are committed before the recipe is
      // attempted, so the compensating delete must never run for this failure.
      const {
        service,
        menuRepo,
        categoryRepo,
        itemRepo,
        mediaService,
        prisma,
        recipeService,
      } = setup();
      categoryRepo.findCategoryById.mockResolvedValue(categoryDoc());
      menuRepo.findMenuById.mockResolvedValue(menuDoc());
      prisma.media.findFirst.mockResolvedValue(null);
      mediaService.create.mockResolvedValue({ id: randomUUID() });
      itemRepo.createItem.mockResolvedValue({ _id: randomUUID() });
      recipeService.upsertRecipe.mockRejectedValue(
        new BadRequestException('inventory.recipe_empty_ingredients'),
      );

      await expect(
        service.createItem(userId, {
          categoryId,
          name: 'کوبیده',
          price: 250000,
          image: './uploads/menus/categories/items/x.jpg',
          recipe: {
            ingredients: [{ inventoryItemId: randomUUID(), qty: 1, unit: 'g' }],
          },
        } as never),
      ).rejects.toThrow('inventory.recipe_empty_ingredients');

      expect(itemRepo.createItem).toHaveBeenCalled();
      expect(prisma.media.deleteMany).not.toHaveBeenCalled();
    });

    it('returns the created id and slug from the core without applying a recipe', async () => {
      const { service, menuRepo, categoryRepo, itemRepo, recipeService } =
        setup();
      const createdId = randomUUID();
      categoryRepo.findCategoryById.mockResolvedValue({
        _id: categoryId,
        menuId,
        name: 'کباب‌ها',
      });
      menuRepo.findMenuById.mockResolvedValue(menuDoc({ slug: 'lunch' }));
      itemRepo.createItem.mockResolvedValue({ _id: createdId });

      const result = await service.createItemCore(userId, {
        categoryId,
        name: 'کوبیده',
        price: 250000,
        recipe: {
          ingredients: [{ inventoryItemId: randomUUID(), qty: 1, unit: 'g' }],
        },
      } as never);

      expect(result).toMatchObject({ id: createdId, slug: 'lunch' });
      expect(recipeService.upsertRecipe).not.toHaveBeenCalled();
      expect(itemRepo.createItem).toHaveBeenCalledTimes(1);
    });

    it('still applies an inline recipe and returns the tree from createItem', async () => {
      const { service, menuRepo, categoryRepo, itemRepo, recipeService } =
        setup();
      const createdId = randomUUID();
      const tree = menuDoc({ slug: 'lunch' });
      categoryRepo.findCategoryById.mockResolvedValue({
        _id: categoryId,
        menuId,
        name: 'کباب‌ها',
      });
      menuRepo.findMenuById.mockResolvedValue(tree);
      itemRepo.createItem.mockResolvedValue({ _id: createdId });

      const result = await service.createItem(userId, {
        categoryId,
        name: 'کوبیده',
        price: 250000,
        recipe: {
          ingredients: [{ inventoryItemId: randomUUID(), qty: 1, unit: 'g' }],
        },
      } as never);

      expect(recipeService.upsertRecipe).toHaveBeenCalledTimes(1);
      expect(result).toBe(tree);
    });
  });

  describe('repriceItems', () => {
    const slug = 'lunch';
    const secondId = randomUUID();

    function ownedRow(id: string, price: number) {
      return { id, price, category: { menu: { slug } } };
    }

    const rows = [
      { itemId, price: 110000 },
      { itemId: secondId, price: 55000 },
    ];

    it('proves every id in one owner-scoped read before touching any price', async () => {
      const { service, prisma } = setup();
      prisma.item.findMany
        .mockResolvedValueOnce([
          ownedRow(itemId, 100000),
          ownedRow(secondId, 50000),
        ])
        .mockResolvedValueOnce([
          ownedRow(itemId, 110000),
          ownedRow(secondId, 55000),
        ]);
      prisma.item.update.mockResolvedValue({});

      const result = await service.repriceItems(userId, rows);

      expect(prisma.item.findMany).toHaveBeenCalledTimes(2);
      expect(prisma.item.findMany).toHaveBeenCalledWith({
        where: {
          id: { in: [itemId, secondId] },
          category: { menu: { userId } },
        },
        select: {
          id: true,
          price: true,
          category: { select: { menu: { select: { slug: true } } } },
        },
      });
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(prisma.item.update).toHaveBeenNthCalledWith(1, {
        where: { id: itemId },
        data: { price: 110000 },
      });
      expect(prisma.item.update).toHaveBeenNthCalledWith(2, {
        where: { id: secondId },
        data: { price: 55000 },
      });
      expect(prisma.item.findMany.mock.invocationCallOrder[0]).toBeLessThan(
        prisma.item.update.mock.invocationCallOrder[0],
      );
      expect(result).toEqual([
        { itemId, before: 100000, after: 110000, slug, verified: true },
        { itemId: secondId, before: 50000, after: 55000, slug, verified: true },
      ]);
    });

    it('writes nothing at all when one id is missing or belongs to another owner', async () => {
      const cache = memoryCache();
      const { service, prisma } = setup(cache);
      prisma.item.findMany.mockResolvedValueOnce([ownedRow(itemId, 100000)]);

      await expect(service.repriceItems(userId, rows)).rejects.toThrow(
        'menu.item_not_found',
      );

      expect(prisma.item.update).not.toHaveBeenCalled();
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(prisma.item.findMany).toHaveBeenCalledTimes(1);
      expect(cache.set).not.toHaveBeenCalled();
    });

    it('reports no success and invalidates nothing when a transaction update rejects', async () => {
      const cache = memoryCache();
      const { service, prisma } = setup(cache);
      prisma.item.findMany.mockResolvedValueOnce([
        ownedRow(itemId, 100000),
        ownedRow(secondId, 50000),
      ]);
      prisma.item.update.mockRejectedValueOnce(new Error('driver failure'));

      await expect(service.repriceItems(userId, rows)).rejects.toThrow(
        'driver failure',
      );

      expect(prisma.item.update).toHaveBeenCalledTimes(1);
      expect(cache.set).not.toHaveBeenCalled();
      expect(cache.del).not.toHaveBeenCalled();
    });

    it('reports a failed post-read proof instead of claiming the write succeeded', async () => {
      const cache = memoryCache();
      const { service, prisma } = setup(cache);
      prisma.item.findMany
        .mockResolvedValueOnce([ownedRow(itemId, 100000)])
        .mockResolvedValueOnce([ownedRow(itemId, 99999)]);
      prisma.item.update.mockResolvedValue({});

      const rows = await service.repriceItems(userId, [
        { itemId, price: 110000 },
      ]);

      // The transaction committed, so the caller keeps the claim, records the
      // audit row and surfaces the 500 — not this repository method.
      expect(rows).toEqual([
        {
          itemId,
          before: 100000,
          after: 110000,
          slug,
          verified: false,
        },
      ]);
      expect(prisma.item.findMany).toHaveBeenCalledTimes(2);
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(cache.set).not.toHaveBeenCalled();
    });

    it('invalidates each distinct slug once and clears assistant:ctx only after a verified batch', async () => {
      const cache = memoryCache();
      const { service, prisma } = setup(cache);
      const thirdId = randomUUID();
      const allRows = [
        { itemId, price: 110000 },
        { itemId: secondId, price: 55000 },
        { itemId: thirdId, price: 33000 },
      ];
      prisma.item.findMany
        .mockResolvedValueOnce([
          ownedRow(itemId, 100000),
          ownedRow(secondId, 50000),
          ownedRow(thirdId, 30000),
        ])
        .mockResolvedValueOnce([
          ownedRow(itemId, 110000),
          ownedRow(secondId, 55000),
          ownedRow(thirdId, 33000),
        ]);
      prisma.item.update.mockResolvedValue({});

      await service.repriceItems(userId, allRows);

      expect(cache.set).toHaveBeenCalledTimes(1);
      expect(cache.set).toHaveBeenCalledWith(
        `menu:public:ver:${slug}`,
        expect.any(String),
        7 * 24 * 60 * 60 * 1000,
      );
      expect(cache.del).toHaveBeenCalledTimes(1);
      expect(cache.del).toHaveBeenCalledWith(`assistant:ctx:${userId}`);
      expect(prisma.item.update.mock.invocationCallOrder[1]).toBeLessThan(
        cache.set.mock.invocationCallOrder[0],
      );
    });

    it('touches neither the database nor the cache when there are no rows', async () => {
      const cache = memoryCache();
      const { service, prisma } = setup(cache);

      await expect(service.repriceItems(userId, [])).resolves.toEqual([]);

      expect(prisma.item.findMany).not.toHaveBeenCalled();
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(cache.set).not.toHaveBeenCalled();
      expect(cache.del).not.toHaveBeenCalled();
    });
  });

  describe('updateItem', () => {
    const itemId = randomUUID();
    const storedImage = './uploads/menus/categories/items/koobideh.jpg';

    /** The aggregate shape `findOwnedItemById` returns. */
    function ownedItem(overrides: Record<string, unknown> = {}) {
      return {
        _id: itemId,
        name: 'کوبیده',
        image: storedImage,
        menu: {
          _id: menuId,
          languages: ['fa', 'en'],
          defaultLanguage: 'fa',
        },
        ...overrides,
      };
    }

    /** An update body that changes nothing but the fields it names. */
    const noFields = () => ({ itemId }) as never;
    /** `image: ''` — what a multipart form without a file part sends. */
    const emptyImage = () => ({ itemId, image: '' }) as never;

    it('accepts an update to an imageless item instead of blocking the edit', async () => {
      // A menu, category or item may now be created without a photo (the AI
      // assistant cannot upload one), so an empty stored image is a legitimate
      // state and the owner must be able to edit it and add the photo later.
      const { service, itemRepo, menuRepo } = setup();
      itemRepo.findOwnedItemById.mockResolvedValue(ownedItem({ image: '' }));
      itemRepo.updateItem.mockResolvedValue({ _id: randomUUID() });
      menuRepo.findMenuById.mockResolvedValue(menuDoc());

      await service.updateItem(userId, noFields());

      expect(itemRepo.updateItem).toHaveBeenCalled();
    });

    it('does not clear the stored image when an empty one is supplied', async () => {
      const { service, itemRepo, menuRepo } = setup();
      const item = ownedItem();
      itemRepo.findOwnedItemById.mockResolvedValue(item);
      itemRepo.updateItem.mockResolvedValue({ _id: randomUUID() });
      menuRepo.findMenuById.mockResolvedValue(menuDoc());

      await service.updateItem(userId, emptyImage());

      // The repository treats `image: ''` as "no image supplied" and leaves the
      // stored path alone — the same rule as before this guard was removed.
      expect(itemRepo.updateItem).toHaveBeenCalled();
    });

    it('keeps the stored image when the request omits the field', async () => {
      const { service, itemRepo, menuRepo } = setup();
      const item = ownedItem();
      itemRepo.findOwnedItemById.mockResolvedValue(item);
      itemRepo.updateItem.mockResolvedValue({ _id: randomUUID() });
      menuRepo.findMenuById.mockResolvedValue(menuDoc());
      const dto = { itemId, name: 'کوبیده ویژه' };

      await service.updateItem(userId, dto as never);

      expect(itemRepo.updateItem).toHaveBeenCalledWith(userId, dto);
      // The refreshed tree is returned, not the touched row.
      expect(menuRepo.findMenuById).toHaveBeenCalledWith(item.menu._id);
    });

    it('accepts a replacement image for an item the migration could not fill', async () => {
      // The stored value is missing, so the fresh path mints its row first
      // and the write stores the row id, not the path.
      const { service, itemRepo, mediaService, prisma } = setup();
      const freshId = randomUUID();
      itemRepo.findOwnedItemById.mockResolvedValue(
        ownedItem({ image: undefined }),
      );
      prisma.media.findFirst.mockResolvedValue(null);
      mediaService.create.mockResolvedValue({ id: freshId });
      itemRepo.updateItem.mockResolvedValue({ _id: randomUUID() });
      const dto = { itemId, image: './uploads/menus/categories/items/n.jpg' };

      await service.updateItem(userId, dto as never);

      expect(itemRepo.updateItem).toHaveBeenCalledWith(
        userId,
        expect.objectContaining({ image: freshId }),
      );
      expect(prisma.media.deleteMany).not.toHaveBeenCalled();
    });

    it('forwards the owner as the first argument of the item write', async () => {
      const { service, itemRepo, menuRepo } = setup();
      itemRepo.findOwnedItemById.mockResolvedValue(ownedItem());
      itemRepo.updateItem.mockResolvedValue({ _id: randomUUID() });
      menuRepo.findMenuById.mockResolvedValue(menuDoc());
      const dto = { itemId, name: 'کوبیده ویژه' };

      await service.updateItem(userId, dto as never);

      // The repository owns the write, so the owner travels as the first
      // argument — a call shaped otherwise is a write to a foreign row.
      expect(itemRepo.updateItem).toHaveBeenCalledTimes(1);
      expect((itemRepo.updateItem.mock.calls[0] as unknown[])[0]).toBe(userId);
    });

    it('writes an inline recipe against the item it just updated', async () => {
      const { service, itemRepo, menuRepo, recipeService } = setup();
      itemRepo.findOwnedItemById.mockResolvedValue(ownedItem());
      itemRepo.updateItem.mockResolvedValue({ _id: itemId });
      menuRepo.findMenuById.mockResolvedValue(menuDoc());
      const recipe = {
        ingredients: [{ inventoryItemId: randomUUID(), qty: 2, unit: 'عدد' }],
      };

      await service.updateItem(userId, { itemId, recipe } as never);

      expect(recipeService.upsertRecipe).toHaveBeenCalledWith(userId, {
        menuItemId: itemId,
        ...recipe,
      });
    });

    it('leaves the stored recipe alone when the edit omits it', async () => {
      const { service, itemRepo, menuRepo, recipeService } = setup();
      itemRepo.findOwnedItemById.mockResolvedValue(ownedItem());
      itemRepo.updateItem.mockResolvedValue({ _id: itemId });
      menuRepo.findMenuById.mockResolvedValue(menuDoc());

      await service.updateItem(userId, { itemId, name: 'کوبیده' } as never);

      expect(recipeService.upsertRecipe).not.toHaveBeenCalled();
    });

    it('reports a foreign item as absent before it complains about the image', async () => {
      const { service, itemRepo } = setup();
      itemRepo.findOwnedItemById.mockResolvedValue(null);

      expect(await rawKey(service.updateItem(userId, noFields()))).toBe(
        'menu.item_not_found',
      );
      // Ownership first: a foreign id must not be distinguishable from a
      // foreign item that happens to be missing its image.
      expect(itemRepo.updateItem).not.toHaveBeenCalled();
    });

    it('throws the bare item_not_found key when the write reports it is gone', async () => {
      const { service, itemRepo } = setup();
      itemRepo.findOwnedItemById.mockResolvedValue(ownedItem());
      itemRepo.updateItem.mockResolvedValue(null);

      expect(await rawKey(service.updateItem(userId, noFields()))).toBe(
        'menu.item_not_found',
      );
    });
  });

  describe('deleteItem', () => {
    it('throws the bare item_not_found key and never deletes', async () => {
      const { service, itemRepo } = setup();
      itemRepo.findOwnedItemById.mockResolvedValue(null);
      const itemId = randomUUID();

      expect(await rawKey(service.deleteItem(itemId, userId))).toBe(
        'menu.item_not_found',
      );
      expect(itemRepo.deleteItem).not.toHaveBeenCalled();
    });

    it('forwards the owner as the first argument of the item delete', async () => {
      const { service, itemRepo, menuRepo } = setup();
      itemRepo.findOwnedItemById.mockResolvedValue({
        _id: itemId,
        menu: { _id: menuId },
      });
      itemRepo.deleteItem.mockResolvedValue({ _id: randomUUID() });
      menuRepo.findMenuById.mockResolvedValue(menuDoc());

      await service.deleteItem(itemId, userId);

      expect(itemRepo.deleteItem).toHaveBeenCalledWith(userId, itemId);
      expect(menuRepo.findMenuById).toHaveBeenCalledWith(menuId);
    });
  });

  describe('updateCategory ownership', () => {
    const dto = { categoryId, name: 'پیش‌غذا' } as never;

    it('throws category_not_found when the category is missing and never touches the menu', async () => {
      const { service, categoryRepo, menuRepo } = setup();
      categoryRepo.findCategoryById.mockResolvedValue(null);

      expect(await rawKey(service.updateCategory(userId, dto))).toBe(
        'menu.category_not_found',
      );
      // Ownership first: without a category there is no menu to load.
      expect(menuRepo.findMenuById).not.toHaveBeenCalled();
      expect(categoryRepo.updateCategory).not.toHaveBeenCalled();
    });

    it('throws category_not_found when the owning menu is missing', async () => {
      const { service, categoryRepo, menuRepo } = setup();
      categoryRepo.findCategoryById.mockResolvedValue({
        _id: categoryId,
        menuId,
        image: categoryImage,
      });
      menuRepo.findMenuById.mockResolvedValue(null);

      expect(await rawKey(service.updateCategory(userId, dto))).toBe(
        'menu.category_not_found',
      );
      expect(categoryRepo.updateCategory).not.toHaveBeenCalled();
    });

    it('throws category_not_found for a foreign menu and never updates', async () => {
      const { service, categoryRepo, menuRepo } = setup();
      categoryRepo.findCategoryById.mockResolvedValue({
        _id: categoryId,
        menuId,
        image: categoryImage,
      });
      menuRepo.findMenuById.mockResolvedValue(
        menuDoc({ userId: randomUUID() }),
      );

      // A foreign id reports as absent so it is not distinguishable.
      expect(await rawKey(service.updateCategory(userId, dto))).toBe(
        'menu.category_not_found',
      );
      expect(categoryRepo.updateCategory).not.toHaveBeenCalled();
    });

    it('forwards the owner as the first argument of the category write', async () => {
      const { service, categoryRepo, menuRepo } = setup();
      categoryRepo.findCategoryById.mockResolvedValue({
        _id: categoryId,
        menuId,
        image: categoryImage,
      });
      menuRepo.findMenuById.mockResolvedValue(menuDoc({ userId }));
      categoryRepo.updateCategory.mockResolvedValue(undefined);

      await service.updateCategory(userId, dto);

      expect(categoryRepo.updateCategory).toHaveBeenCalledWith(userId, dto);
    });
  });

  describe('deleteCategory ownership', () => {
    it('throws category_not_found when the category is missing and never touches the menu', async () => {
      const { service, categoryRepo, menuRepo } = setup();
      categoryRepo.findCategoryById.mockResolvedValue(null);

      expect(await rawKey(service.deleteCategory(categoryId, userId))).toBe(
        'menu.category_not_found',
      );
      expect(menuRepo.findMenuById).not.toHaveBeenCalled();
      expect(categoryRepo.deleteCategory).not.toHaveBeenCalled();
    });

    it('throws category_not_found when the owning menu is missing', async () => {
      const { service, categoryRepo, menuRepo } = setup();
      categoryRepo.findCategoryById.mockResolvedValue({
        _id: categoryId,
        menuId,
      });
      menuRepo.findMenuById.mockResolvedValue(null);

      expect(await rawKey(service.deleteCategory(categoryId, userId))).toBe(
        'menu.category_not_found',
      );
      expect(categoryRepo.deleteCategory).not.toHaveBeenCalled();
    });

    it('throws category_not_found for a foreign menu and never deletes', async () => {
      const { service, categoryRepo, menuRepo } = setup();
      categoryRepo.findCategoryById.mockResolvedValue({
        _id: categoryId,
        menuId,
      });
      menuRepo.findMenuById.mockResolvedValue(
        menuDoc({ userId: randomUUID() }),
      );

      expect(await rawKey(service.deleteCategory(categoryId, userId))).toBe(
        'menu.category_not_found',
      );
      expect(categoryRepo.deleteCategory).not.toHaveBeenCalled();
    });

    it('forwards the owner as the first argument of the category delete', async () => {
      const { service, categoryRepo, menuRepo } = setup();
      categoryRepo.findCategoryById.mockResolvedValue({
        _id: categoryId,
        menuId,
      });
      menuRepo.findMenuById.mockResolvedValue(menuDoc({ userId }));
      categoryRepo.deleteCategory.mockResolvedValue(undefined);

      await service.deleteCategory(categoryId, userId);

      expect(categoryRepo.deleteCategory).toHaveBeenCalledWith(
        userId,
        categoryId,
      );
    });
  });

  describe('createItem ownership', () => {
    const request = { categoryId, name: 'کوبیده', price: 250000 } as never;

    it('throws category_not_found when the category is missing and never touches the menu', async () => {
      const { service, categoryRepo, menuRepo, itemRepo } = setup();
      categoryRepo.findCategoryById.mockResolvedValue(null);

      expect(await rawKey(service.createItem(userId, request))).toBe(
        'menu.category_not_found',
      );
      expect(menuRepo.findMenuById).not.toHaveBeenCalled();
      expect(itemRepo.createItem).not.toHaveBeenCalled();
    });

    it('throws category_not_found when the owning menu is missing', async () => {
      const { service, categoryRepo, menuRepo, itemRepo } = setup();
      categoryRepo.findCategoryById.mockResolvedValue({
        _id: categoryId,
        menuId,
      });
      menuRepo.findMenuById.mockResolvedValue(null);

      expect(await rawKey(service.createItem(userId, request))).toBe(
        'menu.category_not_found',
      );
      expect(itemRepo.createItem).not.toHaveBeenCalled();
    });

    it('throws category_not_found for a foreign menu and never writes', async () => {
      const { service, categoryRepo, menuRepo, itemRepo } = setup();
      categoryRepo.findCategoryById.mockResolvedValue({
        _id: categoryId,
        menuId,
      });
      menuRepo.findMenuById.mockResolvedValue(
        menuDoc({ userId: randomUUID() }),
      );

      expect(await rawKey(service.createItem(userId, request))).toBe(
        'menu.category_not_found',
      );
      expect(itemRepo.createItem).not.toHaveBeenCalled();
    });
  });

  describe('deleteMenuWithRelations', () => {
    it('forwards the owner and the menu to the repository', async () => {
      const { service, menuRepo } = setup();
      menuRepo.deleteMenuWithRelations.mockResolvedValue(undefined);

      await service.deleteMenuWithRelations(menuId, userId);

      expect(menuRepo.deleteMenuWithRelations).toHaveBeenCalledWith(
        menuId,
        userId,
      );
    });

    it('propagates the bare menu_not_found key for a foreign menu', async () => {
      const { service, menuRepo } = setup();
      menuRepo.deleteMenuWithRelations.mockRejectedValue(
        new NotFoundException('menu.menu_not_found'),
      );

      // The service adds no mapping: the repository owns the 404.
      expect(
        await rawKey(service.deleteMenuWithRelations(menuId, userId)),
      ).toBe('menu.menu_not_found');
    });
  });

  describe('translateMenuText', () => {
    const request = { text: 'برگر چیزبرگر', from: 'fa', to: 'en' };
    const sameLanguage = { text: 'برگر چیزبرگر', from: 'fa', to: 'fa' };

    it('refuses a pair whose source and target are the same language', async () => {
      const { service, translator } = setup();

      const refusal = service.translateMenuText(sameLanguage as never);

      expect(await rawKey(refusal)).toBe('menu.translate_same_language');
      // Refused before the vendor is called: the answer would be the input.
      expect(translator.translate).not.toHaveBeenCalled();
    });

    it('returns the translation together with the pair it was made for', async () => {
      const { service, translator } = setup();
      translator.translate.mockResolvedValue('Cheeseburger');

      const result = await service.translateMenuText(request as never);

      expect(translator.translate).toHaveBeenCalledWith(
        request.text,
        request.from,
        request.to,
      );
      expect(result).toEqual({ text: 'Cheeseburger', from: 'fa', to: 'en' });
    });

    it('reads and writes nothing: a translation is not tenant data', async () => {
      const { service, translator, menuRepo, categoryRepo, itemRepo } = setup();
      translator.translate.mockResolvedValue('Cheeseburger');

      await service.translateMenuText(request as never);

      expect(menuRepo.findMenuById).not.toHaveBeenCalled();
      expect(menuRepo.update).not.toHaveBeenCalled();
      expect(categoryRepo.findCategoryById).not.toHaveBeenCalled();
      expect(itemRepo.findOwnedItemById).not.toHaveBeenCalled();
      expect(itemRepo.updateItem).not.toHaveBeenCalled();
    });

    it('lets a provider failure reach the caller instead of reporting a translation', async () => {
      const { service, translator } = setup();
      translator.translate.mockRejectedValue(
        new ServiceUnavailableException('menu.translate_rate_limited'),
      );

      const failure = service.translateMenuText(request as never);

      await expect(failure).rejects.toThrow('menu.translate_rate_limited');
    });
  });

  describe('translateMenu', () => {
    const categoryId = randomUUID();
    const itemId = randomUUID();

    /** A mapper-shaped tree, as `findMenuById` returns it. */
    function menuTree(overrides = {}) {
      return {
        id: menuId,
        userId,
        name: 'منوی ناهار',
        image: 'menu.jpg',
        slug: 'lunch',
        theme: 'classic',
        description: 'غذای گرم و سرد',
        languages: ['fa', 'en'],
        defaultLanguage: 'fa',
        translations: [],
        categories: [
          {
            id: categoryId,
            name: 'کباب‌ها',
            image: 'kebab.jpg',
            translations: [],
            items: [
              {
                id: itemId,
                name: 'کوبیده',
                description: 'دو سیخ کباب',
                price: 250000,
                available: true,
                image: 'a.jpg',
                translations: [],
              },
            ],
          },
        ],
        ...overrides,
      };
    }

    const request = { id: menuId, to: 'en' } as never;

    it('throws the bare menu_not_found key and spends nothing on a foreign menu', async () => {
      const { service, menuRepo, translator } = setup();
      menuRepo.findMenuById.mockResolvedValue(
        menuTree({ userId: randomUUID() }),
      );

      expect(await rawKey(service.translateMenu(userId, request))).toBe(
        'menu.menu_not_found',
      );
      expect(translator.translate).not.toHaveBeenCalled();
      expect(menuRepo.setTranslations).not.toHaveBeenCalled();
    });

    it('refuses a language the menu has not enabled', async () => {
      const { service, menuRepo, translator } = setup();
      menuRepo.findMenuById.mockResolvedValue(menuTree());

      expect(
        await rawKey(
          service.translateMenu(userId, { id: menuId, to: 'tr' } as never),
        ),
      ).toBe('menu.invalid_language');
      expect(translator.translate).not.toHaveBeenCalled();
    });

    it("refuses the menu's own default language", async () => {
      const { service, menuRepo, translator } = setup();
      menuRepo.findMenuById.mockResolvedValue(menuTree());

      expect(
        await rawKey(
          service.translateMenu(userId, { id: menuId, to: 'fa' } as never),
        ),
      ).toBe('menu.translate_same_language');
      expect(translator.translate).not.toHaveBeenCalled();
    });

    it('translates every empty field once and persists one write per entity', async () => {
      const { service, menuRepo, categoryRepo, itemRepo, translator } = setup();
      const tree = menuTree();
      menuRepo.findMenuById.mockResolvedValue(tree);
      translator.translate.mockImplementation((text: string) =>
        Promise.resolve(`EN:${text}`),
      );

      const result = await service.translateMenu(userId, request);

      // menu name + description, category name, item name + description.
      expect(translator.translate).toHaveBeenCalledTimes(5);
      expect(result).toMatchObject({
        translated: 5,
        failed: 0,
        remaining: 0,
        target: 'en',
      });

      // Both menu fields merge into a single row for `en`.
      expect(menuRepo.setTranslations).toHaveBeenCalledTimes(1);
      expect(menuRepo.setTranslations).toHaveBeenCalledWith(menuId, [
        { lang: 'en', name: 'EN:منوی ناهار', description: 'EN:غذای گرم و سرد' },
      ]);
      // A category carries no description — the row must not invent one.
      expect(categoryRepo.setTranslations).toHaveBeenCalledTimes(1);
      expect(categoryRepo.setTranslations).toHaveBeenCalledWith(categoryId, [
        { lang: 'en', name: 'EN:کباب‌ها' },
      ]);
      expect(itemRepo.setTranslations).toHaveBeenCalledTimes(1);
      expect(itemRepo.setTranslations).toHaveBeenCalledWith(itemId, [
        {
          lang: 'en',
          name: 'EN:کوبیده',
          description: 'EN:دو سیخ کباب',
        },
      ]);
    });

    it('writes only the target language, so a pass never rewrites another language’s rows', async () => {
      const { service, menuRepo, categoryRepo, itemRepo, translator } = setup();
      const base = menuTree();
      menuRepo.findMenuById.mockResolvedValue(
        menuTree({
          translations: [
            { lang: 'fa', name: 'منوی ناهار', description: 'غذای گرم' },
            { lang: 'ar', name: 'قائمة الغداء', description: 'طعام ساخن' },
          ],
          categories: [
            {
              ...base.categories[0],
              translations: [{ lang: 'fa', name: 'کباب‌ها' }],
              items: [
                {
                  ...base.categories[0].items[0],
                  translations: [
                    { lang: 'fa', name: 'کوبیده', description: 'دو سیخ' },
                  ],
                },
              ],
            },
          ],
        }),
      );
      translator.translate.mockResolvedValue('EN');

      await service.translateMenu(userId, request);

      // The bucket starts from the whole snapshot; only the rows this pass
      // filled may reach the write, or a concurrent pass loses its language.
      expect(menuRepo.setTranslations).toHaveBeenCalledWith(menuId, [
        { lang: 'en', name: 'EN', description: 'EN' },
      ]);
      expect(categoryRepo.setTranslations).toHaveBeenCalledWith(categoryId, [
        { lang: 'en', name: 'EN' },
      ]);
      expect(itemRepo.setTranslations).toHaveBeenCalledWith(itemId, [
        { lang: 'en', name: 'EN', description: 'EN' },
      ]);
    });

    it('does not write a snapshot field the pass did not translate', async () => {
      const { service, menuRepo, translator } = setup();
      menuRepo.findMenuById.mockResolvedValue(
        menuTree({
          // The English name is already there; only the description is work.
          translations: [{ lang: 'en', name: 'Koobideh', description: '' }],
        }),
      );
      translator.translate.mockResolvedValue('EN:desc');

      await service.translateMenu(userId, request);

      // The owner may rename `en` while the vendor runs: the upsert must
      // carry only the field this pass filled, never the stale snapshot name.
      expect(menuRepo.setTranslations).toHaveBeenCalledWith(menuId, [
        { lang: 'en', description: 'EN:desc' },
      ]);
    });

    it('two interleaved passes for different languages both survive', async () => {
      const { service, menuRepo, translator } = setup();
      const base = menuTree();
      menuRepo.findMenuById.mockResolvedValue(
        menuTree({
          languages: ['fa', 'en', 'ar'],
          translations: [
            { lang: 'fa', name: 'منوی ناهار', description: 'غذای گرم' },
          ],
          categories: [
            {
              ...base.categories[0],
              translations: [{ lang: 'fa', name: 'کباب‌ها' }],
              items: [
                {
                  ...base.categories[0].items[0],
                  translations: [
                    { lang: 'fa', name: 'کوبیده', description: 'دو سیخ' },
                  ],
                },
              ],
            },
          ],
        }),
      );

      // The repository's new contract: upsert per [entity, lang]. A store
      // keyed that way shows what a real database keeps.
      const stored = new Map<string, string>();
      const upsert = (
        id: string,
        rows: { lang: string; name?: string; description?: string }[],
      ) => {
        for (const row of rows) {
          stored.set(`${id}:${row.lang}`, row.name ?? '');
        }
      };
      menuRepo.setTranslations.mockImplementation(upsert);

      // The first English call parks on the vendor; the Arabic pass runs to
      // completion while English is still waiting.
      let releaseEnglish: (text: string) => void = () => {};
      let parkedEnglish: () => void = () => {};
      const englishParked = new Promise<void>((resolve) => {
        parkedEnglish = () => resolve();
      });
      let englishCalls = 0;
      const translate = (text: string, _from: string, to: string) => {
        if (to === 'en' && englishCalls++ === 0) {
          return new Promise<string>((resolve) => {
            releaseEnglish = (translated: string) => resolve(translated);
            parkedEnglish();
          });
        }
        return Promise.resolve(`${to.toUpperCase()}:${text}`);
      };
      translator.translate.mockImplementation(translate);

      const english = service.translateMenu(userId, {
        id: menuId,
        to: 'en',
      } as never);
      const arabic = service.translateMenu(userId, {
        id: menuId,
        to: 'ar',
      } as never);
      await englishParked;
      await arabic;
      releaseEnglish('EN:first');
      await english;

      // Every write carried exactly one language: neither pass rewrote the
      // other's snapshot rows.
      const written = (
        menuRepo.setTranslations.mock.calls as unknown as [
          string,
          { lang: string }[],
        ][]
      ).map((call) => call[1].map((row) => row.lang));
      expect(written.every((langs) => new Set(langs).size === 1)).toBe(true);
      expect(new Set(written.flat())).toEqual(new Set(['ar', 'en']));

      // Both languages are still stored after the interleaving.
      expect([...stored.keys()]).toEqual(
        expect.arrayContaining([`${menuId}:en`, `${menuId}:ar`]),
      );
    });

    it('skips fields that already have a translation and empty descriptions', async () => {
      const { service, menuRepo, translator } = setup();
      menuRepo.findMenuById.mockResolvedValue(
        menuTree({
          description: '',
          translations: [{ lang: 'en', name: 'Lunch Menu', description: '' }],
          categories: [
            {
              id: categoryId,
              name: 'کباب‌ها',
              image: 'kebab.jpg',
              translations: [{ lang: 'en', name: 'Kebabs' }],
              items: [
                {
                  id: itemId,
                  name: 'کوبیده',
                  description: '',
                  price: 1,
                  available: true,
                  image: 'a.jpg',
                  // Name translated by hand, description still empty but
                  // with no source to translate from.
                  translations: [{ lang: 'en', name: 'Koobideh' }],
                },
              ],
            },
          ],
        }),
      );

      const result = await service.translateMenu(userId, request);

      // Every field is either filled or has no source: nothing to do.
      expect(result).toMatchObject({ translated: 0, remaining: 0 });
      expect(translator.translate).not.toHaveBeenCalled();
      expect(menuRepo.setTranslations).not.toHaveBeenCalled();
    });

    it('keeps the pass going when the vendor refuses one field', async () => {
      const { service, menuRepo, itemRepo, translator } = setup();
      menuRepo.findMenuById.mockResolvedValue(menuTree());
      translator.translate.mockImplementation((text: string) =>
        text === 'کوبیده'
          ? Promise.reject(
              new ServiceUnavailableException('menu.translate_unavailable'),
            )
          : Promise.resolve(`EN:${text}`),
      );

      const result = await service.translateMenu(userId, request);

      expect(result).toMatchObject({ translated: 4, failed: 1, remaining: 1 });
      // The item's failed name did not stop its description from landing, and
      // the failed field is not written at all (never as '').
      expect(itemRepo.setTranslations).toHaveBeenCalledWith(itemId, [
        { lang: 'en', description: 'EN:دو سیخ کباب' },
      ]);
      expect(menuRepo.setTranslations).toHaveBeenCalledTimes(1);
    });

    it('stops at the pass cap and counts the rest as remaining', async () => {
      const { service, menuRepo, itemRepo, translator } = setup();
      // One category, 29 items with a name and a description each:
      // 2 (menu) + 1 (category) + 58 (items) = 61 fields.
      const items = Array.from({ length: 29 }, (_, i) => ({
        id: randomUUID(),
        name: `آیتم ${i}`,
        description: `توضیح ${i}`,
        price: 1,
        available: true,
        image: 'a.jpg',
        translations: [],
      }));
      menuRepo.findMenuById.mockResolvedValue(
        menuTree({
          categories: [{ ...menuTree().categories[0], items }],
        }),
      );
      translator.translate.mockResolvedValue('EN');

      const result = await service.translateMenu(userId, request);

      expect(translator.translate).toHaveBeenCalledTimes(60);
      expect(result).toMatchObject({ translated: 60, remaining: 1 });
      // 28 full items + the 29th name make the pass — 29 item writes.
      expect(itemRepo.setTranslations).toHaveBeenCalledTimes(29);
    });

    it('translates from the stored default language, not always Persian', async () => {
      const { service, menuRepo, translator } = setup();
      menuRepo.findMenuById.mockResolvedValue(
        menuTree({
          name: 'Lunch Menu',
          description: 'Hot food',
          languages: ['fa', 'en'],
          defaultLanguage: 'en',
        }),
      );
      translator.translate.mockResolvedValue('منوی ناهار');

      const result = await service.translateMenu(userId, {
        id: menuId,
        to: 'fa',
      } as never);

      expect(translator.translate).toHaveBeenCalledWith(
        'Lunch Menu',
        'en',
        'fa',
      );
      expect(result.target).toBe('fa');
    });
  });

  describe('public menu cache (#252)', () => {
    const publicMenu = {
      id: menuId,
      userId,
      slug: 'cafe',
      name: 'کافه',
      languages: ['fa', 'en'],
      defaultLanguage: 'fa',
      categories: [],
    };

    it('serves the second read from cache and keys by language', async () => {
      const cache = memoryCache();
      const { service, menuRepo, planLimits } = setup(cache);
      menuRepo.findMenuBySlug.mockResolvedValue(publicMenu);

      await service.getPublicMenuBySlug('cafe', 'fa');
      await service.getPublicMenuBySlug('cafe', 'fa');

      expect(menuRepo.findMenuBySlug).toHaveBeenCalledTimes(1);
      expect(planLimits.resolvePlan).toHaveBeenCalledTimes(1);

      await service.getPublicMenuBySlug('cafe', 'en');
      expect(menuRepo.findMenuBySlug).toHaveBeenCalledTimes(2);
    });

    it('treats a non-string lang as no language', async () => {
      const cache = memoryCache();
      const { service, menuRepo } = setup(cache);
      menuRepo.findMenuBySlug.mockResolvedValue(publicMenu);

      await service.getPublicMenuBySlug('cafe', {} as never);

      expect(menuRepo.findMenuBySlug).toHaveBeenCalledWith('cafe', undefined);
      expect(cache._store.has('menu:public:cafe:default:v0')).toBe(true);
    });

    it('retires every cached version on a menu write', async () => {
      const cache = memoryCache();
      const { service, menuRepo } = setup(cache);
      menuRepo.findMenuBySlug.mockResolvedValue(publicMenu);
      menuRepo.findMenuById.mockResolvedValue(publicMenu);
      menuRepo.update.mockResolvedValue(publicMenu);

      await service.getPublicMenuBySlug('cafe', 'fa');
      await service.updateMenu(userId, {
        id: menuId,
        name: 'کافهٔ جدید',
      } as never);

      expect(cache.set).toHaveBeenCalledWith(
        'menu:public:ver:cafe',
        expect.any(String),
        expect.any(Number),
      );

      await service.getPublicMenuBySlug('cafe', 'fa');
      expect(menuRepo.findMenuBySlug).toHaveBeenCalledTimes(2);
    });

    it('falls back to a live read when Redis fails', async () => {
      const cache = {
        get: jest.fn().mockRejectedValue(new Error('redis down')),
        set: jest.fn().mockResolvedValue(undefined),
        del: jest.fn().mockResolvedValue(undefined),
      };
      const { service, menuRepo } = setup(cache);
      menuRepo.findMenuBySlug.mockResolvedValue(publicMenu);

      await expect(service.getPublicMenuBySlug('cafe')).resolves.toMatchObject({
        slug: 'cafe',
        orderingEnabled: true,
      });
      expect(menuRepo.findMenuBySlug).toHaveBeenCalledTimes(1);
    });
  });

  describe('public menu business settings (#205)', () => {
    const publicMenu = {
      id: menuId,
      userId,
      slug: 'cafe',
      name: 'کافه',
      languages: ['fa'],
      defaultLanguage: 'fa',
      categories: [],
    };

    it('carries the owner settings as effective values', async () => {
      const { service, menuRepo, prisma } = setup();
      menuRepo.findMenuBySlug.mockResolvedValue(publicMenu);
      prisma.user.findUnique.mockResolvedValue({
        workingHours: {
          fri: '12:00-23:00',
          xyz: '09:00-10:00',
          sat: '09:00-18:00',
          mon: '',
        },
        workingDays: ['mon', 'sat'],
        ordering_methods: ['takeaway'],
        payment_methods: ['card'],
      });

      const result = await service.getPublicMenuBySlug('cafe');

      expect(prisma.user.findUnique).toHaveBeenCalledWith({
        where: { id: userId },
        select: {
          workingHours: true,
          workingDays: true,
          ordering_methods: true,
          payment_methods: true,
        },
      });
      expect(result.business).toEqual({
        // Unknown keys and blanks are dropped, hours follow the week order.
        workingHours: { sat: '09:00-18:00', fri: '12:00-23:00' },
        workingDays: ['mon', 'sat'],
        orderingMethods: ['takeaway'],
        orderTypes: ['takeaway'],
        paymentMethods: ['card'],
      });
    });

    it('is permissive and omits empty working hours', async () => {
      const { service, menuRepo } = setup();
      menuRepo.findMenuBySlug.mockResolvedValue(publicMenu);

      const result = await service.getPublicMenuBySlug('cafe');

      expect(result.business).toEqual({
        workingDays: [],
        orderingMethods: ['qr', 'online', 'dine_in', 'takeaway', 'delivery'],
        orderTypes: ['dine_in', 'takeaway', 'delivery'],
        paymentMethods: ['cash', 'card', 'online', 'wallet'],
      });
      expect(result.business).not.toHaveProperty('workingHours');
    });

    it('keeps the plan flag independent of the methods', async () => {
      const { service, menuRepo, planLimits, prisma } = setup();
      menuRepo.findMenuBySlug.mockResolvedValue(publicMenu);
      planLimits.resolvePlan.mockResolvedValue({ limits: { orders: false } });
      prisma.user.findUnique.mockResolvedValue({
        ordering_methods: ['dine_in'],
        payment_methods: [],
      });

      const result = await service.getPublicMenuBySlug('cafe');

      expect(result.orderingEnabled).toBe(false);
      expect(result.business.orderTypes).toEqual(['dine_in']);
    });

    it('stays permissive when the owner row is unreadable', async () => {
      const { service, menuRepo, prisma } = setup();
      menuRepo.findMenuBySlug.mockResolvedValue(publicMenu);
      prisma.user.findUnique.mockRejectedValue(new Error('db down'));

      await expect(service.getPublicMenuBySlug('cafe')).resolves.toMatchObject({
        slug: 'cafe',
        business: {
          orderTypes: ['dine_in', 'takeaway', 'delivery'],
          paymentMethods: ['cash', 'card', 'online', 'wallet'],
        },
      });
    });
  });
});
