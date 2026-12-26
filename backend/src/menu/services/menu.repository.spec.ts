import { randomUUID } from 'crypto';
import { MenuRepository } from './menu.repository';

const ownerId = randomUUID();
const menuId = randomUUID();
const categoryId = randomUUID();
const itemId = randomUUID();
const mediaId = randomUUID();
const storedImage = './uploads/menus/kebab.jpg';
const replacementImage = './uploads/menus/kebab-2.jpg';

/** A menu tree as the Prisma read hands it to the mapper. */
function treeRow(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: menuId,
    name: 'منوی اصلی',
    image: storedImage,
    slug: 'kebab-house',
    theme: 'classic',
    accent: null,
    cardStyle: null,
    description: 'بهترین کباب شهر',
    userId: ownerId,
    languages: ['fa'],
    defaultLanguage: 'fa',
    translations: [],
    categories: [
      {
        id: categoryId,
        name: 'کباب‌ها',
        image: storedImage,
        translations: [],
        items: [
          {
            id: itemId,
            name: 'کوبیده',
            description: 'دو سیخ',
            price: 250000,
            available: true,
            image: storedImage,
            translations: [],
            optionGroups: [],
          },
        ],
      },
    ],
    ...overrides,
  };
}

/** The owner-scoped row the update existence-read hands back. */
function existingMenu(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: menuId,
    userId: ownerId,
    image: storedImage,
    languages: ['fa'],
    defaultLanguage: 'fa',
    ...overrides,
  };
}

interface SetupOptions {
  /**
   * Queued answers for successive `menu.findFirst` calls: the ownership read
   * first, later entries feed the slug-uniqueness probes. Entries run out to
   * `null` (free).
   */
  findFirstResults?: (Record<string, unknown> | null)[];
  /** What the tree read (`findUnique`) resolves to; `null` is a gone row. */
  tree?: Record<string, unknown> | null;
  /** Aggregate-shaped rows for `findMenusByUserId`. */
  listRows?: unknown[];
  total?: number;
  /** Queued `menu.create` answers; an `Error` rejects the call. */
  createResults?: ({ id: string } | Error)[];
  /** Rejection for the `menu.update` call (e.g. a P2025). */
  updateError?: Error;
  /** Stored Media rows the batched path lookup resolves. */
  mediaRows?: { id: string; path: string }[];
  /** Error injected into `tx.category.deleteMany` mid-delete. */
  categoryDeleteError?: Error;
  /** Error injected into `tx.menu.deleteMany` mid-delete. */
  menuDeleteError?: Error;
}

function setup(options: SetupOptions = {}) {
  const findFirstResults = [...(options.findFirstResults ?? [])];
  const staged: string[] = [];
  const committed: string[] = [];
  const tx = {
    item: {
      deleteMany: jest
        .fn<Promise<{ count: number }>, [unknown]>()
        .mockImplementation(() => {
          staged.push('item.deleteMany');
          return Promise.resolve({ count: 1 });
        }),
    },
    category: {
      deleteMany: jest
        .fn<Promise<{ count: number }>, [unknown]>()
        .mockImplementation(() => {
          staged.push('category.deleteMany');
          return options.categoryDeleteError
            ? Promise.reject(options.categoryDeleteError)
            : Promise.resolve({ count: 1 });
        }),
    },
    menu: {
      deleteMany: jest
        .fn<Promise<{ count: number }>, [unknown]>()
        .mockImplementation(() => {
          staged.push('menu.deleteMany');
          return options.menuDeleteError
            ? Promise.reject(options.menuDeleteError)
            : Promise.resolve({ count: 1 });
        }),
    },
  };
  const prisma = {
    menu: {
      create: jest.fn(() => {
        const next = options.createResults?.shift() ?? { id: menuId };
        return next instanceof Error
          ? Promise.reject(next)
          : Promise.resolve(next);
      }),
      findUnique: jest.fn(() => {
        const tree = options.tree === undefined ? treeRow() : options.tree;
        return Promise.resolve(tree);
      }),
      findFirst: jest.fn(() =>
        Promise.resolve(findFirstResults.shift() ?? null),
      ),
      findMany: jest.fn(() => Promise.resolve(options.listRows ?? [])),
      count: jest.fn(() => Promise.resolve(options.total ?? 0)),
      update: jest.fn(() =>
        options.updateError
          ? Promise.reject(options.updateError)
          : Promise.resolve(treeRow()),
      ),
      deleteMany: jest.fn(() => Promise.resolve({ count: 1 })),
    },
    media: {
      findMany: jest.fn(() => Promise.resolve(options.mediaRows ?? [])),
    },
    // A fake interactive transaction: staged writes are published only when
    // the callback resolves. A mid-step rejection simulates a DB rollback, so
    // `committed` proves whether any row could have survived.
    $transaction: jest.fn(async (fn: (client: unknown) => unknown) => {
      try {
        const result = await fn(tx);
        committed.push(...staged);
        staged.length = 0;
        return result;
      } catch (err) {
        staged.length = 0;
        throw err;
      }
    }),
  };
  const categoryRepo = {
    deleteCategories: jest.fn((mid: string, db?: typeof tx) =>
      db
        ? db.item
            .deleteMany({ where: { category: { menuId: mid } } })
            .then(() => db.category.deleteMany({ where: { menuId: mid } }))
            .then(() => undefined)
        : Promise.resolve(undefined),
    ),
  };
  const fileService = { deleteFile: jest.fn<void, [string]>() };
  const repository = new MenuRepository(
    prisma as never,
    categoryRepo as never,
    fileService as never,
  );
  return { repository, prisma, categoryRepo, fileService, tx, committed };
}

/** The `data` object handed to `menu.create()` by the first (only) call. */
function persistedCreate(prisma: {
  menu: { create: jest.Mock };
}): Record<string, unknown> {
  const args = (
    prisma.menu.create.mock.calls[0] as unknown as unknown[]
  )[0] as {
    data: Record<string, unknown>;
  };
  return args.data;
}

/** The `data` object handed to `menu.update()` by the first (only) call. */
function persistedUpdate(prisma: {
  menu: { update: jest.Mock };
}): Record<string, unknown> {
  const args = (
    prisma.menu.update.mock.calls[0] as unknown as unknown[]
  )[0] as {
    data: Record<string, unknown>;
  };
  return args.data;
}

/** The `where` of the first `menu.findFirst` call. */
function firstWhere(prisma: {
  menu: { findFirst: jest.Mock };
}): Record<string, unknown> {
  const args = (
    prisma.menu.findFirst.mock.calls[0] as unknown as unknown[]
  )[0] as {
    where: Record<string, unknown>;
  };
  return args.where;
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

describe('MenuRepository', () => {
  describe('create', () => {
    it('stores the requested slug when it is free', async () => {
      const ctx = setup();

      await ctx.repository.create(ownerId, {
        name: 'Kebab House',
        slug: 'kebab-house',
      } as never);

      // One uniqueness probe for the exact slug, then the insert.
      expect(ctx.prisma.menu.findFirst).toHaveBeenCalledTimes(1);
      expect(ctx.prisma.menu.findFirst).toHaveBeenCalledWith({
        where: { slug: 'kebab-house' },
        select: { id: true },
      });
      expect(persistedCreate(ctx.prisma)).toMatchObject({
        name: 'Kebab House',
        slug: 'kebab-house',
      });
    });

    it('scopes the new menu to the creating owner', async () => {
      const ctx = setup();

      await ctx.repository.create(ownerId, {
        name: 'Kebab House',
        slug: 'kebab-house',
      } as never);

      expect(persistedCreate(ctx.prisma).userId).toBe(ownerId);
    });

    it('generates the slug from the name when none is given', async () => {
      const ctx = setup();

      await ctx.repository.create(ownerId, { name: 'Kebab House' } as never);

      // The probe runs against the generated slug, and the insert keeps it.
      const stored = persistedCreate(ctx.prisma);
      expect(stored.slug).toMatch(/^kebab-house-[0-9a-f]{6}$/);
      expect(firstWhere(ctx.prisma)).toEqual({ slug: stored.slug });
    });

    it('retries with a suffixed slug when the requested one is taken', async () => {
      const ctx = setup({
        findFirstResults: [{ id: randomUUID() }, null],
      });

      await ctx.repository.create(ownerId, {
        name: 'Kebab House',
        slug: 'kebab-house',
      } as never);

      // First probe hits the taken slug, the retry probe finds a free suffix.
      expect(ctx.prisma.menu.findFirst).toHaveBeenCalledTimes(2);
      const stored = persistedCreate(ctx.prisma);
      expect(stored.slug).not.toBe('kebab-house');
      expect(stored.slug).toMatch(/^kebab-house-/);
      const retry = (
        ctx.prisma.menu.findFirst.mock.calls[1] as unknown as unknown[]
      )[0] as {
        where: Record<string, unknown>;
      };
      expect(retry.where).toEqual({ slug: stored.slug });
    });

    it('answers slug_taken instead of a 500 when the insert loses the race', async () => {
      const ctx = setup({
        createResults: [
          Object.assign(new Error('duplicate key'), { code: 'P2002' }),
        ],
      });

      expect(
        await rawKey(
          ctx.repository.create(ownerId, {
            name: 'Kebab House',
            slug: 'kebab-house',
          } as never),
        ),
      ).toBe('menu.slug_taken');
      // The rejected insert is the end of the request: no re-read.
      expect(ctx.prisma.menu.findUnique).not.toHaveBeenCalled();
    });

    it('stores an empty image when the request omits it', async () => {
      const ctx = setup();

      await ctx.repository.create(ownerId, { name: 'Kebab House' } as never);

      // The image is optional on the wire, so the stored value is never left
      // undefined.
      expect(persistedCreate(ctx.prisma).image).toBe('');
    });

    it('persists a supplied accent and card style', async () => {
      const ctx = setup();

      await ctx.repository.create(ownerId, {
        name: 'Kebab House',
        slug: 'kebab-house',
        accent: 'saffron',
        cardStyle: 'grid',
      } as never);

      expect(persistedCreate(ctx.prisma)).toMatchObject({
        accent: 'saffron',
        cardStyle: 'grid',
      });
    });

    it('stores NULL appearance when the request omits it', async () => {
      const ctx = setup();

      await ctx.repository.create(ownerId, { name: 'Kebab House' } as never);

      // Null is "the theme decides": a stored default would override it.
      expect(persistedCreate(ctx.prisma).accent).toBeNull();
      expect(persistedCreate(ctx.prisma).cardStyle).toBeNull();
    });

    it('writes translations as child rows, normalised and language-filtered', async () => {
      const ctx = setup();

      await ctx.repository.create(ownerId, {
        name: 'Kebab House',
        slug: 'kebab-house',
        languages: ['fa', 'en'],
        translations: [
          { lang: 'EN', name: 'Lunch', description: 'Hot' },
          { lang: 'tr', name: 'Öğle', description: '' },
        ],
      } as never);

      // `tr` is not enabled, so it is dropped exactly as the embedded array
      // was filtered before.
      expect(persistedCreate(ctx.prisma).translations).toEqual({
        create: [{ lang: 'en', name: 'Lunch', description: 'Hot' }],
      });
    });

    it('returns the created menu with its categories and counts', async () => {
      const ctx = setup();

      const result = await ctx.repository.create(ownerId, {
        name: 'Kebab House',
        slug: 'kebab-house',
      } as never);

      expect(result).toMatchObject({
        id: menuId,
        name: 'منوی اصلی',
        slug: 'kebab-house',
        userId: ownerId,
        categoriesCount: 1,
        itemsCount: 1,
      });
      expect(result?.categories).toHaveLength(1);
      expect(result?.categories[0].items).toMatchObject([
        { name: 'کوبیده', price: 250000 },
      ]);
    });

    it('returns null when the created menu cannot be re-read', async () => {
      const ctx = setup({ tree: null });

      const result = await ctx.repository.create(ownerId, {
        name: 'Kebab House',
        slug: 'kebab-house',
      } as never);

      // The write happened; only the re-read missed.
      expect(result).toBeNull();
      expect(ctx.prisma.menu.create).toHaveBeenCalledTimes(1);
    });
  });

  describe('findMenuById', () => {
    it('returns the mapped menu for a valid id', async () => {
      const ctx = setup();

      const result = await ctx.repository.findMenuById(menuId);

      const args = (
        ctx.prisma.menu.findUnique.mock.calls[0] as unknown as unknown[]
      )[0] as {
        where: { id: string };
      };
      expect(args.where).toEqual({ id: menuId });
      expect(result).toMatchObject({
        id: menuId,
        slug: 'kebab-house',
        theme: 'classic',
        categoriesCount: 1,
        itemsCount: 1,
      });
    });

    it('projects optionGroups in their stored order', async () => {
      const groups = [
        {
          name: 'Size',
          required: true,
          options: [
            { name: 'Small', priceDelta: 0 },
            { name: 'Large', priceDelta: 20000 },
          ],
        },
      ];
      const ctx = setup({
        tree: treeRow({
          categories: [
            {
              id: categoryId,
              name: 'کباب‌ها',
              image: storedImage,
              translations: [],
              items: [
                {
                  id: itemId,
                  name: 'کوبیده',
                  description: 'دو سیخ',
                  price: 250000,
                  available: true,
                  image: storedImage,
                  translations: [],
                  optionGroups: groups,
                },
              ],
            },
          ],
        }),
      });

      const result = await ctx.repository.findMenuById(menuId);

      expect(result?.categories[0].items[0].optionGroups).toEqual(groups);
    });

    it('reads optionGroups and options ordered by sortOrder', async () => {
      const ctx = setup();

      await ctx.repository.findMenuById(menuId);

      const args = (
        ctx.prisma.menu.findUnique.mock.calls[0] as unknown as unknown[]
      )[0] as {
        include: {
          categories: {
            include: {
              items: {
                include: {
                  optionGroups: {
                    orderBy: { sortOrder: string };
                    include: { options: { orderBy: { sortOrder: string } } };
                  };
                };
              };
            };
          };
        };
      };
      expect(
        args.include.categories.include.items.include.optionGroups.orderBy,
      ).toEqual({ sortOrder: 'asc' });
      expect(
        args.include.categories.include.items.include.optionGroups.include
          .options.orderBy,
      ).toEqual({ sortOrder: 'asc' });
    });

    it('maps an item without groups to an empty array, never null', async () => {
      const ctx = setup();

      const result = await ctx.repository.findMenuById(menuId);

      expect(result?.categories[0].items[0].optionGroups).toEqual([]);
    });

    it('returns null without querying for an invalid id', async () => {
      const ctx = setup();

      const result = await ctx.repository.findMenuById('nope');

      expect(result).toBeNull();
      // A raw string in a UUID column is a driver error (a 500), so it must
      // never reach Prisma.
      expect(ctx.prisma.menu.findUnique).not.toHaveBeenCalled();
    });

    it('returns null when the row is gone', async () => {
      const ctx = setup({ tree: null });

      const result = await ctx.repository.findMenuById(menuId);

      expect(result).toBeNull();
      expect(ctx.prisma.menu.findUnique).toHaveBeenCalledTimes(1);
    });

    it('falls back to the default theme for an unknown stored value', async () => {
      const ctx = setup({ tree: treeRow({ theme: 'nope' }) });

      const result = await ctx.repository.findMenuById(menuId);

      // A theme written before the allow-list existed still renders.
      expect(result?.theme).toBe('classic');
    });

    it('returns the stored accent and card style', async () => {
      const ctx = setup({
        tree: treeRow({ accent: 'saffron', cardStyle: 'grid' }),
      });

      const result = await ctx.repository.findMenuById(menuId);

      expect(result?.accent).toBe('saffron');
      expect(result?.cardStyle).toBe('grid');
    });

    it('reads a stored NULL appearance as null, never a default', async () => {
      const ctx = setup({ tree: treeRow({ accent: null, cardStyle: null }) });

      const result = await ctx.repository.findMenuById(menuId);

      // Null means "the theme decides": the backend must not invent one.
      expect(result?.accent).toBeNull();
      expect(result?.cardStyle).toBeNull();
    });

    it('reads an unknown stored appearance as null', async () => {
      const ctx = setup({
        tree: treeRow({ accent: 'neon', cardStyle: 'masonry' }),
      });

      const result = await ctx.repository.findMenuById(menuId);

      // A value outside the vocabulary is not echoed to the wire.
      expect(result?.accent).toBeNull();
      expect(result?.cardStyle).toBeNull();
    });

    it('resolves stored Media ids to paths with one batched read', async () => {
      const ctx = setup({
        tree: treeRow({ image: mediaId }),
        mediaRows: [{ id: mediaId, path: './uploads/media/kebab.jpg' }],
      });

      const result = await ctx.repository.findMenuById(menuId);

      expect(ctx.prisma.media.findMany).toHaveBeenCalledTimes(1);
      expect(ctx.prisma.media.findMany).toHaveBeenCalledWith({
        where: { id: { in: [mediaId] } },
        select: { id: true, path: true },
      });
      expect(result?.image).toBe('./uploads/media/kebab.jpg');
    });

    it('reads a deleted Media id as an empty string, never null', async () => {
      const ctx = setup({ tree: treeRow({ image: mediaId }), mediaRows: [] });

      const result = await ctx.repository.findMenuById(menuId);

      expect(result?.image).toBe('');
    });

    it('passes a legacy path through verbatim without a Media lookup', async () => {
      const ctx = setup();

      const result = await ctx.repository.findMenuById(menuId);

      expect(result?.image).toBe(storedImage);
      expect(ctx.prisma.media.findMany).not.toHaveBeenCalled();
    });
  });

  describe('findMenuBySlug', () => {
    it('normalises the slug and reads the tree by it', async () => {
      const ctx = setup();

      const result = await ctx.repository.findMenuBySlug('  Kebab House ');

      expect(ctx.prisma.menu.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({ where: { slug: 'kebab-house' } }),
      );
      expect(result?.slug).toBe('kebab-house');
    });

    it('returns null without querying for an empty slug', async () => {
      const ctx = setup();

      const result = await ctx.repository.findMenuBySlug('');

      expect(result).toBeNull();
      expect(ctx.prisma.menu.findUnique).not.toHaveBeenCalled();
    });

    it('localizes the tree for the requested enabled language', async () => {
      const ctx = setup({
        tree: treeRow({
          languages: ['fa', 'en'],
          translations: [{ lang: 'en', name: 'Main Menu', description: '' }],
        }),
      });

      const result = await ctx.repository.findMenuBySlug('kebab-house', 'en');

      expect(result).toMatchObject({ lang: 'en', name: 'Main Menu' });
    });
  });

  describe('findMenusByUserId', () => {
    it('returns nothing without querying for an invalid user id', async () => {
      const ctx = setup();

      const result = await ctx.repository.findMenusByUserId('nope');

      expect(result).toEqual({ items: [], total: 0 });
      expect(ctx.prisma.menu.count).not.toHaveBeenCalled();
      expect(ctx.prisma.menu.findMany).not.toHaveBeenCalled();
    });

    it('scopes the match to the owner and forwards the search', async () => {
      const ctx = setup({ total: 1, listRows: [] });

      await ctx.repository.findMenusByUserId(ownerId, {
        search: 'kebab',
        skip: 5,
        limit: 10,
      });

      const counted = (
        ctx.prisma.menu.count.mock.calls[0] as unknown as unknown[]
      )[0] as {
        where: Record<string, unknown>;
      };
      expect(counted.where).toEqual({
        userId: ownerId,
        name: { contains: 'kebab', mode: 'insensitive' },
      });
      const listed = (
        ctx.prisma.menu.findMany.mock.calls[0] as unknown as unknown[]
      )[0] as {
        where: Record<string, unknown>;
        skip: number;
        take: number;
        orderBy: Record<string, unknown>;
      };
      expect(listed.where).toEqual(counted.where);
      expect(listed.skip).toBe(5);
      expect(listed.take).toBe(10);
      // Newest first, like the old `createdAt: -1` sort.
      expect(listed.orderBy).toEqual({ createdAt: 'desc' });
    });

    it('pages from the start with twenty rows by default', async () => {
      const ctx = setup();

      await ctx.repository.findMenusByUserId(ownerId);

      const counted = (
        ctx.prisma.menu.count.mock.calls[0] as unknown as unknown[]
      )[0] as {
        where: Record<string, unknown>;
      };
      // No search means no name filter: the owner sees every menu.
      expect(counted.where).not.toHaveProperty('name');
      const listed = (
        ctx.prisma.menu.findMany.mock.calls[0] as unknown as unknown[]
      )[0] as {
        skip: number;
        take: number;
      };
      expect(listed.skip).toBe(0);
      expect(listed.take).toBe(20);
    });

    it('maps rows to list items with their counts', async () => {
      const ctx = setup({
        total: 1,
        listRows: [
          {
            id: menuId,
            name: 'منوی اصلی',
            image: storedImage,
            slug: 'kebab-house',
            theme: 'classic',
            description: '',
            languages: ['fa'],
            defaultLanguage: 'fa',
            _count: { categories: 2 },
            categories: [{ _count: { items: 4 } }, { _count: { items: 3 } }],
          },
        ],
      });

      const result = await ctx.repository.findMenusByUserId(ownerId);

      expect(result.total).toBe(1);
      expect(result.items).toEqual([
        {
          id: menuId,
          name: 'منوی اصلی',
          image: storedImage,
          slug: 'kebab-house',
          theme: 'classic',
          description: '',
          languages: ['fa'],
          defaultLanguage: 'fa',
          categoriesCount: 2,
          itemsCount: 7,
        },
      ]);
    });
  });

  describe('update', () => {
    it('writes only the declared fields for an owned menu', async () => {
      const ctx = setup({ findFirstResults: [existingMenu()] });

      await ctx.repository.update(ownerId, {
        id: menuId,
        name: 'منوی تازه',
      } as never);

      expect(firstWhere(ctx.prisma)).toEqual({ id: menuId, userId: ownerId });
      const args = (
        ctx.prisma.menu.update.mock.calls[0] as unknown as unknown[]
      )[0] as {
        where: { id: string };
      };
      expect(args.where).toEqual({ id: menuId, userId: ownerId });
      // Exactly the submitted field: nothing undeclared leaks into the write.
      expect(persistedUpdate(ctx.prisma)).toEqual({ name: 'منوی تازه' });
      expect(ctx.fileService.deleteFile).not.toHaveBeenCalled();
    });

    it('throws menu_not_found when the owned row is gone and writes nothing', async () => {
      const ctx = setup({ findFirstResults: [null] });

      expect(
        await rawKey(
          ctx.repository.update(ownerId, {
            id: menuId,
            name: 'منوی تازه',
          } as never),
        ),
      ).toBe('menu.menu_not_found');
      // A missing row reports as absent: no write, no file cleanup.
      expect(ctx.prisma.menu.update).not.toHaveBeenCalled();
      expect(ctx.fileService.deleteFile).not.toHaveBeenCalled();
    });

    it('throws menu_not_found for an invalid user id without querying', async () => {
      const ctx = setup();

      expect(
        await rawKey(
          ctx.repository.update('nope', { id: menuId, name: 'x' } as never),
        ),
      ).toBe('menu.menu_not_found');
      expect(ctx.prisma.menu.findFirst).not.toHaveBeenCalled();
      expect(ctx.prisma.menu.update).not.toHaveBeenCalled();
    });

    it('throws menu_not_found for an invalid menu id without querying', async () => {
      const ctx = setup();

      expect(
        await rawKey(
          ctx.repository.update(ownerId, { id: 'nope', name: 'x' } as never),
        ),
      ).toBe('menu.menu_not_found');
      expect(ctx.prisma.menu.findFirst).not.toHaveBeenCalled();
      expect(ctx.prisma.menu.update).not.toHaveBeenCalled();
    });

    it('refuses a taken slug with a conflict and writes nothing', async () => {
      const ctx = setup({
        findFirstResults: [existingMenu(), { id: randomUUID() }, null],
      });

      // The uniqueness probe hits another menu's slug, so the generated
      // candidate differs from the request and the update is refused.
      expect(
        await rawKey(
          ctx.repository.update(ownerId, {
            id: menuId,
            slug: 'taken',
          } as never),
        ),
      ).toBe('menu.slug_taken');
      expect(ctx.prisma.menu.update).not.toHaveBeenCalled();
      expect(ctx.fileService.deleteFile).not.toHaveBeenCalled();
    });

    it('keeps the replaced file: Media owns it now (#137)', async () => {
      const ctx = setup({ findFirstResults: [existingMenu()] });

      await ctx.repository.update(ownerId, {
        id: menuId,
        image: replacementImage,
      } as never);

      expect(persistedUpdate(ctx.prisma)).toEqual({ image: replacementImage });
      // #137: replaced images survive — DELETE /media/:id owns the file now.
      expect(ctx.fileService.deleteFile).not.toHaveBeenCalled();
    });

    it('keeps the file when the very same path is sent back', async () => {
      const ctx = setup({ findFirstResults: [existingMenu()] });

      await ctx.repository.update(ownerId, {
        id: menuId,
        image: storedImage,
      } as never);

      // Deleting here would destroy the file that was just kept.
      expect(ctx.fileService.deleteFile).not.toHaveBeenCalled();
    });

    it('replaces translation rows when translations are submitted', async () => {
      const ctx = setup({
        findFirstResults: [existingMenu({ languages: ['fa', 'en'] })],
      });

      await ctx.repository.update(ownerId, {
        id: menuId,
        translations: [{ lang: 'EN', name: 'Lunch', description: '' }],
      } as never);

      expect(persistedUpdate(ctx.prisma).translations).toEqual({
        deleteMany: {},
        create: [{ lang: 'en', name: 'Lunch', description: '' }],
      });
    });

    it('prunes the rows of a language that is being disabled', async () => {
      const ctx = setup({
        findFirstResults: [existingMenu({ languages: ['fa', 'en'] })],
      });

      await ctx.repository.update(ownerId, {
        id: menuId,
        languages: ['fa'],
      } as never);

      // The surviving rows are untouched; only the disabled language's rows go.
      expect(persistedUpdate(ctx.prisma).translations).toEqual({
        deleteMany: { lang: { notIn: ['fa'] } },
      });
    });

    it('persists a valid accent and card style', async () => {
      const ctx = setup({ findFirstResults: [existingMenu()] });

      await ctx.repository.update(ownerId, {
        id: menuId,
        accent: 'sage',
        cardStyle: 'compact',
      } as never);

      expect(persistedUpdate(ctx.prisma)).toEqual({
        accent: 'sage',
        cardStyle: 'compact',
      });
    });

    it('clears a stored override when the auto sentinel is submitted', async () => {
      const ctx = setup({ findFirstResults: [existingMenu()] });

      await ctx.repository.update(ownerId, {
        id: menuId,
        accent: 'auto',
        cardStyle: 'auto',
      } as never);

      // `auto` is stored as NULL: "the theme decides" is the only clear.
      expect(persistedUpdate(ctx.prisma)).toEqual({
        accent: null,
        cardStyle: null,
      });
    });

    it('refuses an unknown accent and writes nothing', async () => {
      const ctx = setup({ findFirstResults: [existingMenu()] });

      expect(
        await rawKey(
          ctx.repository.update(ownerId, {
            id: menuId,
            accent: 'neon',
          } as never),
        ),
      ).toBe('menu.invalid_accent');
      expect(ctx.prisma.menu.update).not.toHaveBeenCalled();
    });

    it('refuses an unknown card style and writes nothing', async () => {
      const ctx = setup({ findFirstResults: [existingMenu()] });

      expect(
        await rawKey(
          ctx.repository.update(ownerId, {
            id: menuId,
            cardStyle: 'masonry',
          } as never),
        ),
      ).toBe('menu.invalid_card_style');
      expect(ctx.prisma.menu.update).not.toHaveBeenCalled();
    });

    it('refuses an update that submits no fields', async () => {
      const ctx = setup({ findFirstResults: [existingMenu()] });

      expect(
        await rawKey(ctx.repository.update(ownerId, { id: menuId } as never)),
      ).toBe('menu.no_fields_submitted');
      expect(ctx.prisma.menu.update).not.toHaveBeenCalled();
    });

    it('throws menu_not_found when the row vanishes before the write', async () => {
      const ctx = setup({
        findFirstResults: [existingMenu()],
        updateError: Object.assign(new Error('gone'), { code: 'P2025' }),
      });

      expect(
        await rawKey(
          ctx.repository.update(ownerId, {
            id: menuId,
            name: 'منوی تازه',
          } as never),
        ),
      ).toBe('menu.menu_not_found');
    });
  });

  describe('setTranslations', () => {
    it('upserts each deduped row on its [menu, lang] key instead of replacing the set', async () => {
      const ctx = setup();

      await ctx.repository.setTranslations(menuId, [
        { lang: 'EN', name: ' Lunch ', description: ' Hot ' },
        { lang: 'en', name: 'Duplicate', description: '' },
        { lang: '', name: 'No language', description: '' },
      ]);

      const args = (
        ctx.prisma.menu.update.mock.calls[0] as unknown as unknown[]
      )[0] as {
        where: { id: string };
        data: Record<string, unknown>;
      };
      expect(args.where).toEqual({ id: menuId });
      expect(args.data.translations).toEqual({
        upsert: [
          {
            where: { menuId_lang: { menuId, lang: 'en' } },
            create: { lang: 'en', name: 'Lunch', description: 'Hot' },
            update: { name: 'Lunch', description: 'Hot' },
          },
        ],
      });
    });

    it('never deletes rows and never resets a field the row leaves empty', async () => {
      const ctx = setup();

      await ctx.repository.setTranslations(menuId, [
        { lang: 'ar', name: 'غداء', description: '' },
      ]);

      const args = (
        ctx.prisma.menu.update.mock.calls[0] as unknown as unknown[]
      )[0] as {
        data: {
          translations: {
            upsert: { where: unknown; update: Record<string, unknown> }[];
          };
        };
      };
      // No whole-set replacement: another language's row must survive.
      expect(args.data.translations).not.toHaveProperty('deleteMany');
      expect(args.data.translations.upsert).toHaveLength(1);
      expect(args.data.translations.upsert[0].where).toEqual({
        menuId_lang: { menuId, lang: 'ar' },
      });
      // The empty description is not this row's to write: a concurrent value
      // must not be erased with ''.
      expect(args.data.translations.upsert[0].update).toEqual({ name: 'غداء' });
    });

    it('leaves a field this pass did not translate out of the update', async () => {
      const ctx = setup();

      // The pass filled only the description; the name it read from the
      // snapshot is not part of the write.
      await ctx.repository.setTranslations(menuId, [
        { lang: 'en', description: 'EN:desc' },
      ]);

      const args = (
        ctx.prisma.menu.update.mock.calls[0] as unknown as unknown[]
      )[0] as {
        data: {
          translations: {
            upsert: {
              create: Record<string, unknown>;
              update: Record<string, unknown>;
            }[];
          };
        };
      };
      // The update never touches the name: an owner rename committed during
      // the pass survives.
      const update = args.data.translations.upsert[0].update;
      expect(update).toEqual({ description: 'EN:desc' });
      expect(update).not.toHaveProperty('name');
      // A row that does not exist yet is still created with column defaults.
      expect(args.data.translations.upsert[0].create).toEqual({
        lang: 'en',
        name: '',
        description: 'EN:desc',
      });
    });

    it('writes nothing when every row is dropped, so an empty set cannot clear the stored rows', async () => {
      const ctx = setup();

      await ctx.repository.setTranslations(menuId, [
        { lang: '', name: 'No language', description: '' },
      ]);

      expect(ctx.prisma.menu.update).not.toHaveBeenCalled();
    });

    it('throws menu_not_found for an invalid id and writes nothing', async () => {
      const ctx = setup();

      expect(await rawKey(ctx.repository.setTranslations('nope', []))).toBe(
        'menu.menu_not_found',
      );
      expect(ctx.prisma.menu.update).not.toHaveBeenCalled();
    });

    it('keeps a vanished row a no-op instead of a crash', async () => {
      const ctx = setup({
        updateError: Object.assign(new Error('gone'), { code: 'P2025' }),
      });

      await expect(
        ctx.repository.setTranslations(menuId, [
          { lang: 'en', name: 'Lunch', description: '' },
        ]),
      ).resolves.toBeUndefined();
    });
  });

  describe('deleteMenuWithRelations', () => {
    it('deletes items, categories and the menu in one transaction; keeps the image file (#137)', async () => {
      const ctx = setup({ findFirstResults: [{ id: menuId }] });

      await ctx.repository.deleteMenuWithRelations(menuId, ownerId);

      expect(firstWhere(ctx.prisma)).toEqual({ id: menuId, userId: ownerId });
      expect(ctx.prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(ctx.categoryRepo.deleteCategories).toHaveBeenCalledTimes(1);
      expect(ctx.categoryRepo.deleteCategories).toHaveBeenCalledWith(
        menuId,
        ctx.tx,
      );
      expect(ctx.tx.menu.deleteMany).toHaveBeenCalledWith({
        where: { id: menuId, userId: ownerId },
      });
      // Every write went through the transaction client, never the root one.
      expect(ctx.prisma.menu.deleteMany).not.toHaveBeenCalled();
      expect(ctx.committed).toEqual([
        'item.deleteMany',
        'category.deleteMany',
        'menu.deleteMany',
      ]);
      // #137: the Media row (and its file) survives; owner deletes via media.
      expect(ctx.fileService.deleteFile).not.toHaveBeenCalled();
    });

    it('rolls back items and categories when the menu delete fails mid-transaction', async () => {
      const ctx = setup({
        findFirstResults: [{ id: menuId }],
        menuDeleteError: new Error('connection lost'),
      });

      await expect(
        ctx.repository.deleteMenuWithRelations(menuId, ownerId),
      ).rejects.toThrow('connection lost');

      // Both earlier statements ran; the injected failure still leaves zero
      // committed rows — the whole tree stands or nothing is removed.
      expect(ctx.tx.item.deleteMany).toHaveBeenCalledTimes(1);
      expect(ctx.tx.category.deleteMany).toHaveBeenCalledTimes(1);
      expect(ctx.tx.menu.deleteMany).toHaveBeenCalledTimes(1);
      expect(ctx.committed).toEqual([]);
      expect(ctx.fileService.deleteFile).not.toHaveBeenCalled();
    });

    it('skips the menu delete when an earlier statement fails', async () => {
      const ctx = setup({
        findFirstResults: [{ id: menuId }],
        categoryDeleteError: new Error('db down'),
      });

      await expect(
        ctx.repository.deleteMenuWithRelations(menuId, ownerId),
      ).rejects.toThrow('db down');

      expect(ctx.tx.item.deleteMany).toHaveBeenCalledTimes(1);
      expect(ctx.tx.menu.deleteMany).not.toHaveBeenCalled();
      expect(ctx.committed).toEqual([]);
    });

    it('throws menu_not_found for a foreign menu and deletes nothing', async () => {
      const ctx = setup({ findFirstResults: [null] });

      expect(
        await rawKey(ctx.repository.deleteMenuWithRelations(menuId, ownerId)),
      ).toBe('menu.menu_not_found');
      // A foreign id reports as absent: the categories, the file and the row
      // all stand; no transaction is even opened.
      expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
      expect(ctx.categoryRepo.deleteCategories).not.toHaveBeenCalled();
      expect(ctx.fileService.deleteFile).not.toHaveBeenCalled();
      expect(ctx.prisma.menu.deleteMany).not.toHaveBeenCalled();
      expect(ctx.committed).toEqual([]);
    });

    it('throws menu_not_found for invalid ids without touching anything', async () => {
      const ctx = setup();

      expect(
        await rawKey(ctx.repository.deleteMenuWithRelations('nope', ownerId)),
      ).toBe('menu.menu_not_found');
      expect(ctx.prisma.menu.findFirst).not.toHaveBeenCalled();
      expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
      expect(ctx.categoryRepo.deleteCategories).not.toHaveBeenCalled();
      expect(ctx.fileService.deleteFile).not.toHaveBeenCalled();
      expect(ctx.prisma.menu.deleteMany).not.toHaveBeenCalled();
    });

    it('throws menu_not_found for an invalid owner id without touching anything', async () => {
      const ctx = setup();

      expect(
        await rawKey(ctx.repository.deleteMenuWithRelations(menuId, 'nope')),
      ).toBe('menu.menu_not_found');
      expect(ctx.prisma.menu.findFirst).not.toHaveBeenCalled();
      expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
      expect(ctx.categoryRepo.deleteCategories).not.toHaveBeenCalled();
      expect(ctx.fileService.deleteFile).not.toHaveBeenCalled();
      expect(ctx.prisma.menu.deleteMany).not.toHaveBeenCalled();
    });
  });
});
