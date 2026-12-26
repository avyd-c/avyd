import { randomUUID } from 'crypto';
import { ItemRepository } from './item.repository';

const ownerId = randomUUID();
const menuId = randomUUID();
const categoryId = randomUUID();
const itemId = randomUUID();
const currentImage = './uploads/menus/categories/items/koobideh.jpg';
const replacementImage = './uploads/menus/categories/items/koobideh-2.jpg';

/** A stored item as a plain Prisma read hands it back. */
function itemRow(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: itemId,
    categoryId,
    name: 'کوبیده',
    description: 'دو سیخ',
    price: 250000,
    available: true,
    image: currentImage,
    translations: [],
    optionGroups: [],
    ...overrides,
  };
}

/** The owned-item read: the item plus its category and menu chain. */
function ownedRow(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    ...itemRow(),
    category: {
      id: categoryId,
      menuId,
      name: 'کباب‌ها',
      image: currentImage,
      menu: {
        id: menuId,
        userId: ownerId,
        languages: ['fa', 'en'],
        defaultLanguage: 'fa',
      },
    },
    ...overrides,
  };
}

interface SetupOptions {
  /** What `findOwnedItemById` resolves; `null` is foreign or missing. */
  owned?: Record<string, unknown> | null;
  /** What the by-id read resolves. */
  item?: Record<string, unknown> | null;
  /** What the write returns; defaults to the stored row. */
  updated?: Record<string, unknown>;
  /** Rejection for the `item.update` call (e.g. a P2025). */
  updateError?: Error;
  /** How many rows `deleteMany` reports removing. */
  deletedCount?: number;
}

function setup(options: SetupOptions = {}) {
  const prisma = {
    item: {
      create: jest.fn(() =>
        Promise.resolve(options.item === undefined ? itemRow() : options.item),
      ),
      findUnique: jest.fn(() =>
        Promise.resolve(options.item === undefined ? itemRow() : options.item),
      ),
      findFirst: jest.fn(() =>
        Promise.resolve(
          options.owned === undefined ? ownedRow() : options.owned,
        ),
      ),
      update: jest.fn(() => {
        if (options.updateError) return Promise.reject(options.updateError);
        return Promise.resolve(options.updated ?? itemRow());
      }),
      deleteMany: jest.fn(() =>
        Promise.resolve({ count: options.deletedCount ?? 1 }),
      ),
    },
  };
  const fileService = { deleteFile: jest.fn<void, [string]>() };
  const repository = new ItemRepository(prisma as never, fileService as never);
  return { repository, prisma, fileService };
}

/** The `data` object handed to `item.create()` by the first (only) call. */
function persisted(prisma: {
  item: { create: jest.Mock };
}): Record<string, unknown> {
  const args = (
    prisma.item.create.mock.calls[0] as unknown as unknown[]
  )[0] as {
    data: Record<string, unknown>;
  };
  return args.data;
}

/** The `data` object handed to `item.update()` by the first (only) call. */
function persistedUpdate(prisma: {
  item: { update: jest.Mock };
}): Record<string, unknown> {
  const args = (
    prisma.item.update.mock.calls[0] as unknown as unknown[]
  )[0] as {
    data: Record<string, unknown>;
  };
  return args.data;
}

/**
 * A valid create payload with `description` deliberately absent — the shape a
 * `POST /item/create` body has when the client omits the optional field.
 */
function itemDto(overrides: Record<string, unknown> = {}) {
  return {
    categoryId,
    name: 'برگر',
    price: 150000,
    available: true,
    image: currentImage,
    ...overrides,
  } as never;
}

describe('ItemRepository', () => {
  describe('createItem', () => {
    it('stores an empty description when the request omits it', async () => {
      const ctx = setup();

      await ctx.repository.createItem(itemDto());

      // `description` is optional on the wire, so the stored value is never
      // left undefined — the column has a default, but the write is explicit.
      expect(persisted(ctx.prisma).description).toBe('');
      expect(ctx.prisma.item.create).toHaveBeenCalledTimes(1);
    });

    it('stores the submitted description exactly as given', async () => {
      const ctx = setup();
      const dto = itemDto({ description: 'گوشت گوسفندی و پنیر' });

      await ctx.repository.createItem(dto);

      expect(persisted(ctx.prisma).description).toBe('گوشت گوسفندی و پنیر');
    });

    it('stores the one image path the interceptor wrote', async () => {
      const ctx = setup();

      await ctx.repository.createItem(itemDto());

      expect(persisted(ctx.prisma).image).toBe(currentImage);
    });

    it('drops translation rows that have neither a name nor a description', async () => {
      const ctx = setup();
      const dto = itemDto({
        translations: [
          { lang: 'EN', name: '', description: '' },
          { lang: 'TR', name: 'Burger', description: '' },
        ],
      });

      await ctx.repository.createItem(dto);

      // The blank row is unusable, and the surviving row's lang is normalised.
      expect(persisted(ctx.prisma).translations).toEqual({
        create: [{ lang: 'tr', name: 'Burger', description: '' }],
      });
    });

    it('stores an empty translation set when none were submitted', async () => {
      const ctx = setup();

      await ctx.repository.createItem(itemDto());

      expect(persisted(ctx.prisma).translations).toEqual({ create: [] });
    });

    it('stores an empty option group set when none were submitted', async () => {
      const ctx = setup();

      await ctx.repository.createItem(itemDto());

      expect(persisted(ctx.prisma).optionGroups).toEqual({ create: [] });
    });

    it('stores explicit null optionGroups as an empty set, never null', async () => {
      const ctx = setup();

      await ctx.repository.createItem(itemDto({ optionGroups: null }));

      expect(persisted(ctx.prisma).optionGroups).toEqual({ create: [] });
    });

    it('stores submitted option groups and options with their order', async () => {
      const ctx = setup();

      await ctx.repository.createItem(
        itemDto({
          optionGroups: [
            {
              name: 'Size',
              required: true,
              options: [
                { name: 'Small', priceDelta: 0 },
                { name: 'Large', priceDelta: 20000 },
              ],
            },
          ],
        }),
      );

      expect(persisted(ctx.prisma).optionGroups).toEqual({
        create: [
          {
            name: 'Size',
            required: true,
            sortOrder: 0,
            options: {
              create: [
                { name: 'Small', priceDelta: 0, sortOrder: 0 },
                { name: 'Large', priceDelta: 20000, sortOrder: 1 },
              ],
            },
          },
        ],
      });
    });

    it('uses the category id as handed in', async () => {
      const ctx = setup();

      await ctx.repository.createItem(itemDto());

      expect(persisted(ctx.prisma).categoryId).toBe(categoryId);
    });

    it('returns the created row with the legacy _id key', async () => {
      const ctx = setup();

      const result = await ctx.repository.createItem(itemDto());

      expect(result).toMatchObject({ _id: itemId, name: 'کوبیده' });
    });

    it('never touches the image store while creating an item', async () => {
      const ctx = setup();

      await ctx.repository.createItem(itemDto());

      // Image cleanup belongs to update/delete, not to a fresh insert.
      expect(ctx.fileService.deleteFile).not.toHaveBeenCalled();
    });
  });

  describe('updateItem', () => {
    it('stores the new image and keeps the replaced file (#137)', async () => {
      const ctx = setup();

      await ctx.repository.updateItem(ownerId, {
        itemId,
        image: replacementImage,
      } as never);

      expect(persistedUpdate(ctx.prisma).image).toBe(replacementImage);
      // #137: Media owns the file now — no delete, no refcount.
      expect(ctx.fileService.deleteFile).not.toHaveBeenCalled();
    });

    it('never refcounts on update: one write, no counting query (#137)', async () => {
      const ctx = setup();

      await ctx.repository.updateItem(ownerId, {
        itemId,
        image: replacementImage,
      } as never);

      expect(ctx.prisma.item.update).toHaveBeenCalledTimes(1);
      expect(ctx.fileService.deleteFile).not.toHaveBeenCalled();
    });

    it('keeps the file when the very same path is sent back', async () => {
      const ctx = setup();

      await ctx.repository.updateItem(ownerId, {
        itemId,
        image: currentImage,
      } as never);

      expect(persistedUpdate(ctx.prisma).image).toBe(currentImage);
      // Deleting here would destroy the file that was just kept.
      expect(ctx.fileService.deleteFile).not.toHaveBeenCalled();
    });

    it('leaves the stored image untouched when the request omits it', async () => {
      const ctx = setup();

      await ctx.repository.updateItem(ownerId, {
        itemId,
        name: 'کوبیده ویژه',
      } as never);

      expect(persistedUpdate(ctx.prisma)).not.toHaveProperty('image');
      expect(ctx.fileService.deleteFile).not.toHaveBeenCalled();
    });

    it('treats an empty image as no image supplied', async () => {
      const ctx = setup();

      await ctx.repository.updateItem(ownerId, { itemId, image: '' } as never);

      // There is no remove-image action, so `''` must never be persisted.
      expect(persistedUpdate(ctx.prisma)).not.toHaveProperty('image');
      expect(ctx.fileService.deleteFile).not.toHaveBeenCalled();
    });

    it('fills in an item the migration could not, without deleting anything', async () => {
      const ctx = setup({ owned: ownedRow({ image: '' }) });

      await ctx.repository.updateItem(ownerId, {
        itemId,
        image: replacementImage,
      } as never);

      expect(persistedUpdate(ctx.prisma).image).toBe(replacementImage);
      expect(ctx.fileService.deleteFile).not.toHaveBeenCalled();
    });

    it('writes the other submitted fields alongside the image', async () => {
      const ctx = setup();

      await ctx.repository.updateItem(ownerId, {
        itemId,
        name: 'کوبیده ویژه',
        description: 'دو سیخ',
        price: 250000,
        available: false,
        image: replacementImage,
      } as never);

      expect(persistedUpdate(ctx.prisma)).toMatchObject({
        name: 'کوبیده ویژه',
        description: 'دو سیخ',
        price: 250000,
        available: false,
        image: replacementImage,
      });
    });

    it('returns the row as it stands after the write', async () => {
      const ctx = setup({
        updated: itemRow({ image: replacementImage }),
      });

      const result = await ctx.repository.updateItem(ownerId, {
        itemId,
        image: replacementImage,
      } as never);

      expect(result?.image).toBe(replacementImage);
    });

    it('writes nothing for an item that is not there', async () => {
      const ctx = setup({ owned: null });

      const result = await ctx.repository.updateItem(ownerId, {
        itemId,
        image: replacementImage,
      } as never);

      expect(result).toBeNull();
      // No second read: the ownership guard returns before touching anything.
      expect(ctx.prisma.item.update).not.toHaveBeenCalled();
      expect(ctx.fileService.deleteFile).not.toHaveBeenCalled();
    });

    it('returns null for a foreign item without reading or writing anything', async () => {
      const ctx = setup({ owned: null });

      const result = await ctx.repository.updateItem(ownerId, {
        itemId,
        image: replacementImage,
      } as never);

      // A foreign id reports as absent, never as forbidden.
      expect(result).toBeNull();
      expect(ctx.prisma.item.findFirst).toHaveBeenCalledTimes(1);
      expect(ctx.prisma.item.update).not.toHaveBeenCalled();
      expect(ctx.fileService.deleteFile).not.toHaveBeenCalled();
    });

    it('replaces optionGroups when present and omits them when absent', async () => {
      const ctx = setup();
      const groups = [
        {
          name: 'Size',
          required: false,
          options: [{ name: 'Large', priceDelta: 10000 }],
        },
      ];

      await ctx.repository.updateItem(ownerId, {
        itemId,
        optionGroups: groups,
      } as never);
      expect(persistedUpdate(ctx.prisma).optionGroups).toEqual({
        deleteMany: {},
        create: [
          {
            name: 'Size',
            required: false,
            sortOrder: 0,
            options: {
              create: [{ name: 'Large', priceDelta: 10000, sortOrder: 0 }],
            },
          },
        ],
      });

      const second = setup();
      await second.repository.updateItem(ownerId, { itemId } as never);
      expect(persistedUpdate(second.prisma)).not.toHaveProperty('optionGroups');
    });

    it('normalizes explicit null optionGroups to an empty replacement', async () => {
      const ctx = setup();

      await ctx.repository.updateItem(ownerId, {
        itemId,
        optionGroups: null,
      } as never);

      expect(persistedUpdate(ctx.prisma).optionGroups).toEqual({
        deleteMany: {},
        create: [],
      });
    });

    it('returns null when the row vanishes before the write', async () => {
      const ctx = setup({
        updateError: Object.assign(new Error('gone'), { code: 'P2025' }),
      });

      const result = await ctx.repository.updateItem(ownerId, {
        itemId,
        name: 'کوبیده ویژه',
      } as never);

      expect(result).toBeNull();
    });
  });

  describe('findItemById', () => {
    it('returns the row with the legacy _id key', async () => {
      const ctx = setup();

      const result = await ctx.repository.findItemById(itemId);

      expect(ctx.prisma.item.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: itemId } }),
      );
      expect(result).toMatchObject({ _id: itemId, name: 'کوبیده' });
    });

    it('returns null without querying for an invalid id', async () => {
      const ctx = setup();

      const result = await ctx.repository.findItemById('nope');

      expect(result).toBeNull();
      expect(ctx.prisma.item.findUnique).not.toHaveBeenCalled();
    });
  });

  describe('findOwnedItemById', () => {
    it('reads the item through its owner and keeps the nested _id keys', async () => {
      const ctx = setup();

      const result = await ctx.repository.findOwnedItemById(ownerId, itemId);

      expect(ctx.prisma.item.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: itemId, category: { menu: { userId: ownerId } } },
        }),
      );
      expect(result).toMatchObject({
        _id: itemId,
        category: { _id: categoryId, menuId },
        menu: { _id: menuId, languages: ['fa', 'en'] },
      });
    });

    it('returns null for a foreign item', async () => {
      const ctx = setup({ owned: null });

      const result = await ctx.repository.findOwnedItemById(ownerId, itemId);

      expect(result).toBeNull();
    });

    it('returns null without querying for an invalid id', async () => {
      const ctx = setup();

      expect(
        await ctx.repository.findOwnedItemById(ownerId, 'nope'),
      ).toBeNull();
      expect(await ctx.repository.findOwnedItemById('nope', itemId)).toBeNull();
      expect(ctx.prisma.item.findFirst).not.toHaveBeenCalled();
    });
  });

  describe('deleteItem', () => {
    it('deletes the row but keeps the image file (#137)', async () => {
      const ctx = setup();

      const result = await ctx.repository.deleteItem(ownerId, itemId);

      expect(result).toMatchObject({ _id: itemId });
      expect(ctx.prisma.item.deleteMany).toHaveBeenCalledWith({
        where: { id: itemId, category: { menu: { userId: ownerId } } },
      });
      // #137: the Media row (and its file) survives; owner deletes via media.
      expect(ctx.fileService.deleteFile).not.toHaveBeenCalled();
    });

    it('deletes nothing for a missing item', async () => {
      const ctx = setup({ owned: null });

      const result = await ctx.repository.deleteItem(ownerId, itemId);

      expect(result).toBeNull();
      expect(ctx.prisma.item.deleteMany).not.toHaveBeenCalled();
      expect(ctx.fileService.deleteFile).not.toHaveBeenCalled();
    });

    it('returns null for a foreign item without deleting anything', async () => {
      const ctx = setup({ owned: null });

      const result = await ctx.repository.deleteItem(ownerId, itemId);

      // A foreign id reports as absent, never as forbidden.
      expect(result).toBeNull();
      expect(ctx.prisma.item.deleteMany).not.toHaveBeenCalled();
      expect(ctx.fileService.deleteFile).not.toHaveBeenCalled();
    });

    it('reports a row that vanished between the read and the delete', async () => {
      const ctx = setup({ deletedCount: 0 });

      const result = await ctx.repository.deleteItem(ownerId, itemId);

      expect(result).toBeNull();
    });
  });

  describe('deleteItemsCategories', () => {
    it('deletes every item of the categories in one statement', async () => {
      const secondId = randomUUID();
      const ctx = setup();

      await ctx.repository.deleteItemsCategories([categoryId, secondId]);

      expect(ctx.prisma.item.deleteMany).toHaveBeenCalledWith({
        where: { categoryId: { in: [categoryId, secondId] } },
      });
      // #137: files survive batch deletes; Media owns them now.
      expect(ctx.fileService.deleteFile).not.toHaveBeenCalled();
    });

    it('writes through a supplied transaction client instead of the root one', async () => {
      const ctx = setup();
      const tx = {
        item: {
          deleteMany: jest.fn<Promise<{ count: number }>, [unknown]>(() =>
            Promise.resolve({ count: 1 }),
          ),
        },
      };

      await ctx.repository.deleteItemsCategories([categoryId], tx as never);

      expect(tx.item.deleteMany).toHaveBeenCalledWith({
        where: { categoryId: { in: [categoryId] } },
      });
      expect(ctx.prisma.item.deleteMany).not.toHaveBeenCalled();
      expect(ctx.fileService.deleteFile).not.toHaveBeenCalled();
    });

    it('drops malformed ids instead of sending them to the driver', async () => {
      const ctx = setup();

      await ctx.repository.deleteItemsCategories(['nope', categoryId]);

      expect(ctx.prisma.item.deleteMany).toHaveBeenCalledWith({
        where: { categoryId: { in: [categoryId] } },
      });
    });

    it('does nothing when no category id is usable', async () => {
      const ctx = setup();

      await ctx.repository.deleteItemsCategories([]);
      await ctx.repository.deleteItemsCategories(['nope']);

      expect(ctx.prisma.item.deleteMany).not.toHaveBeenCalled();
      expect(ctx.fileService.deleteFile).not.toHaveBeenCalled();
    });
  });

  describe('setTranslations', () => {
    it('upserts each deduped row on its [item, lang] key instead of replacing the set', async () => {
      const ctx = setup();

      await ctx.repository.setTranslations(itemId, [
        { lang: 'EN', name: ' Burger ', description: ' Beef ' },
        { lang: 'en', name: 'Duplicate', description: '' },
      ]);

      const args = (
        ctx.prisma.item.update.mock.calls[0] as unknown as unknown[]
      )[0] as {
        where: { id: string };
        data: Record<string, unknown>;
      };
      expect(args.where).toEqual({ id: itemId });
      expect(args.data.translations).toEqual({
        upsert: [
          {
            where: { itemId_lang: { itemId, lang: 'en' } },
            create: { lang: 'en', name: 'Burger', description: 'Beef' },
            update: { name: 'Burger', description: 'Beef' },
          },
        ],
      });
    });

    it('never deletes rows and never resets a field the row leaves empty', async () => {
      const ctx = setup();

      await ctx.repository.setTranslations(itemId, [
        { lang: 'ar', name: 'برغر', description: '' },
      ]);

      const args = (
        ctx.prisma.item.update.mock.calls[0] as unknown as unknown[]
      )[0] as {
        data: {
          translations: {
            upsert: { where: unknown; update: Record<string, unknown> }[];
          };
        };
      };
      // No whole-set replacement: another language's row must survive.
      expect(args.data.translations).not.toHaveProperty('deleteMany');
      expect(args.data.translations.upsert[0].where).toEqual({
        itemId_lang: { itemId, lang: 'ar' },
      });
      expect(args.data.translations.upsert[0].update).toEqual({ name: 'برغر' });
    });

    it('writes nothing when no row survives the sanitiser', async () => {
      const ctx = setup();

      await ctx.repository.setTranslations(itemId, [
        { lang: '', name: 'No language', description: '' },
      ]);

      // An empty set must not clear the rows another writer stored.
      expect(ctx.prisma.item.update).not.toHaveBeenCalled();
    });

    it('does nothing for a malformed id', async () => {
      const ctx = setup();

      await ctx.repository.setTranslations('nope', []);

      expect(ctx.prisma.item.update).not.toHaveBeenCalled();
    });

    it('keeps a vanished row a no-op instead of a crash', async () => {
      const ctx = setup({
        updateError: Object.assign(new Error('gone'), { code: 'P2025' }),
      });

      await expect(
        ctx.repository.setTranslations(itemId, [
          { lang: 'en', name: 'Burger', description: '' },
        ]),
      ).resolves.toBeUndefined();
    });
  });
});
