import { randomUUID } from 'crypto';
import { CategoryRepository } from './category.repository';

/**
 * Typed matcher helpers. `expect.any`/`expect.objectContaining` are typed
 * `any`, and assigning that into an expected object trips the strict
 * `no-unsafe-assignment` rule. The matcher itself is unchanged; only the
 * static type is `unknown`, which is what the comparison actually accepts.
 */
const objectContaining = (expected: object): unknown =>
  expect.objectContaining(expected);

const ownerId = randomUUID();
const menuId = randomUUID();
const categoryId = randomUUID();
const storedImage = './uploads/menus/categories/kebab.jpg';
const replacementImage = './uploads/menus/categories/kebab-2.jpg';

/** A stored category row as the Prisma read hands it back. */
function categoryRow(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: categoryId,
    menuId,
    name: 'پیش‌غذا',
    image: storedImage,
    translations: [],
    ...overrides,
  };
}

interface SetupOptions {
  /** What the ownership read (`findFirst`) resolves; `null` is foreign/gone. */
  owned?: Record<string, unknown> | null;
  /** What the by-id read (`findUnique`) resolves. */
  category?: Record<string, unknown> | null;
  /** Rows `findMany` hands back for `findCategoriesByMenuId`. */
  categories?: Record<string, unknown>[];
  /** Rejection for the `category.update` call (e.g. a P2025). */
  updateError?: Error;
  /** How many rows the `deleteMany` call reports removing. */
  deletedCount?: number;
}

function setup(options: SetupOptions = {}) {
  const prisma = {
    category: {
      create: jest.fn(() =>
        Promise.resolve(
          options.category === undefined ? categoryRow() : options.category,
        ),
      ),
      findUnique: jest.fn(() =>
        Promise.resolve(
          options.category === undefined ? categoryRow() : options.category,
        ),
      ),
      findFirst: jest.fn(() =>
        Promise.resolve(
          options.owned === undefined ? categoryRow() : options.owned,
        ),
      ),
      findMany: jest.fn(() => Promise.resolve(options.categories ?? [])),
      update: jest.fn(() =>
        options.updateError
          ? Promise.reject(options.updateError)
          : Promise.resolve(categoryRow()),
      ),
      deleteMany: jest.fn(() =>
        Promise.resolve({ count: options.deletedCount ?? 1 }),
      ),
    },
  };
  const itemRepo = {
    deleteItemsCategories: jest.fn(() => Promise.resolve(undefined)),
  };
  const fileService = { deleteFile: jest.fn<void, [string]>() };
  const repository = new CategoryRepository(
    prisma as never,
    itemRepo as never,
    fileService as never,
  );
  return { repository, prisma, itemRepo, fileService };
}

/** The `data` object handed to `category.create()` by the first (only) call. */
function persistedCreate(prisma: {
  category: { create: jest.Mock };
}): Record<string, unknown> {
  const args = (
    prisma.category.create.mock.calls[0] as unknown as unknown[]
  )[0] as {
    data: Record<string, unknown>;
  };
  return args.data;
}

/** The `data` object handed to `category.update()` by the first (only) call. */
function persistedUpdate(prisma: {
  category: { update: jest.Mock };
}): Record<string, unknown> {
  const args = (
    prisma.category.update.mock.calls[0] as unknown as unknown[]
  )[0] as {
    data: Record<string, unknown>;
  };
  return args.data;
}

/** The rejection reason of a failed repository call, asserting the i18n key. */
async function rawKey(promise: Promise<unknown>): Promise<unknown> {
  const err = await promise.then(
    () => {
      throw new Error('expected the call to reject');
    },
    (e: { getResponse: () => unknown }) => e,
  );
  const response = err.getResponse() as { message?: unknown } | string;
  return typeof response === 'string' ? response : response.message;
}

describe('CategoryRepository', () => {
  describe('cerateCategory', () => {
    it('stores the category under its menu with normalised translations', async () => {
      const ctx = setup();

      const result = await ctx.repository.cerateCategory({
        menuId,
        name: 'پیش‌غذا',
        image: storedImage,
        translations: [
          { lang: 'EN', name: ' Starter ' },
          { lang: 'fa', name: '' },
        ],
      } as never);

      const data = persistedCreate(ctx.prisma);
      expect(data).toMatchObject({
        menuId,
        name: 'پیش‌غذا',
        image: storedImage,
      });
      // A category translation with no name is dropped, like before.
      expect(data.translations).toEqual({
        create: [{ lang: 'en', name: 'Starter' }],
      });
      expect(result._id).toBe(categoryId);
    });

    it('stores an empty image when the request omits it', async () => {
      const ctx = setup();

      await ctx.repository.cerateCategory({
        menuId,
        name: 'پیش‌غذا',
      } as never);

      expect(persistedCreate(ctx.prisma).image).toBe('');
    });
  });

  describe('findCategoryById', () => {
    it('returns the row with the legacy _id key', async () => {
      const ctx = setup();

      const result = await ctx.repository.findCategoryById(categoryId);

      expect(ctx.prisma.category.findUnique).toHaveBeenCalledWith(
        objectContaining({ where: { id: categoryId } }),
      );
      expect(result).toMatchObject({ _id: categoryId, image: storedImage });
    });

    it('returns null without querying for an invalid id', async () => {
      const ctx = setup();

      const result = await ctx.repository.findCategoryById('nope');

      expect(result).toBeNull();
      expect(ctx.prisma.category.findUnique).not.toHaveBeenCalled();
    });
  });

  describe('findOwnedCategoryById', () => {
    it('returns the row when the owner holds the category', async () => {
      const ctx = setup();

      const result = await ctx.repository.findOwnedCategoryById(
        ownerId,
        categoryId,
      );

      // Ownership is part of the read, not a second check.
      expect(ctx.prisma.category.findFirst).toHaveBeenCalledWith(
        objectContaining({
          where: { id: categoryId, menu: { userId: ownerId } },
        }),
      );
      expect(result).toMatchObject({ _id: categoryId, image: storedImage });
    });

    it('returns null without querying for an invalid category id', async () => {
      const ctx = setup();

      const result = await ctx.repository.findOwnedCategoryById(
        ownerId,
        'nope',
      );

      expect(result).toBeNull();
      expect(ctx.prisma.category.findFirst).not.toHaveBeenCalled();
    });

    it('returns null without querying for an invalid owner id', async () => {
      const ctx = setup();

      const result = await ctx.repository.findOwnedCategoryById(
        'nope',
        categoryId,
      );

      expect(result).toBeNull();
      expect(ctx.prisma.category.findFirst).not.toHaveBeenCalled();
    });

    it('returns null when another owner holds the category', async () => {
      const ctx = setup({ owned: null });

      const result = await ctx.repository.findOwnedCategoryById(
        ownerId,
        categoryId,
      );

      // A foreign id reports as absent, never as forbidden.
      expect(result).toBeNull();
      expect(ctx.prisma.category.findFirst).toHaveBeenCalledTimes(1);
    });
  });

  describe('findCategoriesByMenuId', () => {
    it('returns the menu categories in insertion order with their wire ids', async () => {
      const secondId = randomUUID();
      const ctx = setup({
        categories: [categoryRow(), categoryRow({ id: secondId })],
      });

      const result = await ctx.repository.findCategoriesByMenuId(menuId);

      expect(ctx.prisma.category.findMany).toHaveBeenCalledWith(
        objectContaining({
          where: { menuId },
          orderBy: { createdAt: 'asc' },
        }),
      );
      expect(result.map((category) => category._id)).toEqual([
        categoryId,
        secondId,
      ]);
    });

    it('returns nothing without querying for an invalid menu id', async () => {
      const ctx = setup();

      expect(await ctx.repository.findCategoriesByMenuId('nope')).toEqual([]);
      expect(ctx.prisma.category.findMany).not.toHaveBeenCalled();
    });
  });

  describe('updateCategory', () => {
    it('writes the submitted fields for an owned category', async () => {
      const ctx = setup();
      const dto = { categoryId, name: 'پیش‌غذا' } as never;

      await ctx.repository.updateCategory(ownerId, dto);

      expect(ctx.prisma.category.update).toHaveBeenCalledWith(
        objectContaining({
          where: { id: categoryId },
          data: objectContaining({ name: 'پیش‌غذا' }),
        }),
      );
      expect(ctx.fileService.deleteFile).not.toHaveBeenCalled();
    });

    it('keeps the replaced file: Media owns it now (#137)', async () => {
      const ctx = setup();
      const dto = { categoryId, image: replacementImage } as never;

      await ctx.repository.updateCategory(ownerId, dto);

      expect(persistedUpdate(ctx.prisma)).toEqual({ image: replacementImage });
      // #137: replaced images survive — DELETE /media/:id owns the file now.
      expect(ctx.fileService.deleteFile).not.toHaveBeenCalled();
    });

    it('replaces translation rows when they are submitted', async () => {
      const ctx = setup();
      const dto = {
        categoryId,
        translations: [
          { lang: 'EN', name: 'Starter' },
          { lang: 'en', name: 'Duplicate' },
        ],
      } as never;

      await ctx.repository.updateCategory(ownerId, dto);

      expect(persistedUpdate(ctx.prisma).translations).toEqual({
        deleteMany: {},
        create: [{ lang: 'en', name: 'Starter' }],
      });
    });

    it('refuses an update that submits no fields', async () => {
      const ctx = setup();

      await expect(
        ctx.repository.updateCategory(ownerId, { categoryId } as never),
      ).rejects.toThrow('menu.no_fields_submitted');
      // A refused update writes nothing.
      expect(ctx.prisma.category.update).not.toHaveBeenCalled();
      expect(ctx.fileService.deleteFile).not.toHaveBeenCalled();
    });

    it('throws category_not_found for a foreign category and writes nothing', async () => {
      const ctx = setup({ owned: null });

      expect(
        await rawKey(
          ctx.repository.updateCategory(ownerId, {
            categoryId,
            name: 'پیش‌غذا',
          } as never),
        ),
      ).toBe('menu.category_not_found');
      // A foreign id reports as absent: no write, no file cleanup.
      expect(ctx.prisma.category.update).not.toHaveBeenCalled();
      expect(ctx.fileService.deleteFile).not.toHaveBeenCalled();
    });

    it('throws category_not_found when the owned row vanishes before the write', async () => {
      const ctx = setup({
        updateError: Object.assign(new Error('gone'), { code: 'P2025' }),
      });

      expect(
        await rawKey(
          ctx.repository.updateCategory(ownerId, {
            categoryId,
            name: 'پیش‌غذا',
          } as never),
        ),
      ).toBe('menu.category_not_found');
      expect(ctx.fileService.deleteFile).not.toHaveBeenCalled();
    });
  });

  describe('setTranslations', () => {
    it('replaces the rows with the name-required set', async () => {
      const ctx = setup();

      await ctx.repository.setTranslations(categoryId, [
        { lang: 'EN', name: 'Starter' },
        { lang: 'fa', name: '  ' },
      ]);

      expect(ctx.prisma.category.update).toHaveBeenCalledWith(
        objectContaining({
          where: { id: categoryId },
          data: {
            translations: {
              deleteMany: {},
              create: [{ lang: 'en', name: 'Starter' }],
            },
          },
        }),
      );
    });

    it('throws category_not_found for an invalid id and writes nothing', async () => {
      const ctx = setup();

      expect(await rawKey(ctx.repository.setTranslations('nope', []))).toBe(
        'menu.category_not_found',
      );
      expect(ctx.prisma.category.update).not.toHaveBeenCalled();
    });
  });

  describe('deleteCategory', () => {
    it('deletes row and items but keeps the image file (#137)', async () => {
      const ctx = setup();

      await ctx.repository.deleteCategory(ownerId, categoryId);

      expect(ctx.itemRepo.deleteItemsCategories).toHaveBeenCalledWith([
        categoryId,
      ]);
      expect(ctx.prisma.category.deleteMany).toHaveBeenCalledWith({
        where: { id: categoryId },
      });
      // #137: the Media row (and its file) survives; owner deletes via media.
      expect(ctx.fileService.deleteFile).not.toHaveBeenCalled();
    });

    it('throws category_not_found for a foreign category and deletes nothing', async () => {
      const ctx = setup({ owned: null });

      expect(
        await rawKey(ctx.repository.deleteCategory(ownerId, categoryId)),
      ).toBe('menu.category_not_found');
      // A foreign id reports as absent: the row, its items and its file stand.
      expect(ctx.prisma.category.deleteMany).not.toHaveBeenCalled();
      expect(ctx.itemRepo.deleteItemsCategories).not.toHaveBeenCalled();
      expect(ctx.fileService.deleteFile).not.toHaveBeenCalled();
    });

    it('throws category_not_found for an invalid id without touching anything', async () => {
      const ctx = setup();

      expect(await rawKey(ctx.repository.deleteCategory(ownerId, 'nope'))).toBe(
        'menu.category_not_found',
      );
      expect(ctx.prisma.category.deleteMany).not.toHaveBeenCalled();
      expect(ctx.itemRepo.deleteItemsCategories).not.toHaveBeenCalled();
      expect(ctx.fileService.deleteFile).not.toHaveBeenCalled();
    });

    it('reports a row that vanished between the read and the delete', async () => {
      const ctx = setup({ deletedCount: 0 });

      expect(
        await rawKey(ctx.repository.deleteCategory(ownerId, categoryId)),
      ).toBe('menu.category_not_found');
    });
  });

  describe('deleteCategories', () => {
    it('deletes the items and then the category rows of one menu', async () => {
      const secondId = randomUUID();
      const ctx = setup({
        categories: [categoryRow(), categoryRow({ id: secondId })],
      });

      await ctx.repository.deleteCategories(menuId);

      expect(ctx.prisma.category.findMany).toHaveBeenCalledWith(
        objectContaining({ where: { menuId } }),
      );
      expect(ctx.itemRepo.deleteItemsCategories).toHaveBeenCalledWith([
        categoryId,
        secondId,
      ]);
      expect(ctx.prisma.category.deleteMany).toHaveBeenCalledWith({
        where: { menuId },
      });
      expect(ctx.fileService.deleteFile).not.toHaveBeenCalled();
    });

    it('deletes no item rows when the menu has no categories', async () => {
      const ctx = setup({ categories: [] });

      await ctx.repository.deleteCategories(menuId);

      expect(ctx.itemRepo.deleteItemsCategories).not.toHaveBeenCalled();
      expect(ctx.prisma.category.deleteMany).toHaveBeenCalledWith({
        where: { menuId },
      });
    });

    it('does nothing for a malformed menu id', async () => {
      const ctx = setup();

      await ctx.repository.deleteCategories('nope');

      expect(ctx.prisma.category.findMany).not.toHaveBeenCalled();
      expect(ctx.prisma.category.deleteMany).not.toHaveBeenCalled();
    });
  });
});
