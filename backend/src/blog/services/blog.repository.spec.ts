import { randomUUID } from 'crypto';
import { BlogRepository } from './blog.repository';

function setup() {
  const blogPost = {
    findUnique: jest.fn(),
    findMany: jest.fn(),
    count: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
    groupBy: jest.fn(),
  };
  const blogCategory = {
    findUnique: jest.fn(),
    findMany: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  };
  const blogRevision = {
    findUnique: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    aggregate: jest.fn(),
  };
  const blogSlug = {
    findFirst: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  };
  const blogAuthorProfile = {
    findUnique: jest.fn(),
    findMany: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  };
  const blogAsset = {
    findUnique: jest.fn(),
    findMany: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  };
  const prisma = {
    blogPost,
    blogCategory,
    blogRevision,
    blogSlug,
    blogAuthorProfile,
    blogAsset,
    $transaction: jest.fn((ops: Promise<unknown>[]) => Promise.all(ops)),
  };
  blogPost.updateMany.mockResolvedValue({ count: 1 });
  blogPost.groupBy.mockResolvedValue([]);
  blogPost.findMany.mockResolvedValue([]);
  blogCategory.findMany.mockResolvedValue([]);

  const repository = new BlogRepository(prisma as never);
  return { repository, prisma, blogPost, blogCategory, tx: prisma };
}

describe('BlogRepository', () => {
  describe('conditionalBumpVersion', () => {
    it('bumps version and applies the patch when the expected version matches', async () => {
      const ctx = setup();
      const id = randomUUID();

      const categoryId = randomUUID();
      const count = await ctx.repository.conditionalBumpVersion(
        ctx.tx as never,
        id,
        2,
        { state: 'published', publishedCategoryId: categoryId },
      );

      expect(count).toBe(1);
      expect(ctx.blogPost.updateMany).toHaveBeenCalledWith({
        where: { id, version: 2 },
        data: {
          version: { increment: 1 },
          state: 'published',
          publishedCategoryId: categoryId,
        },
      });
    });

    it('returns 0 when the version moved on (no partial write)', async () => {
      const ctx = setup();
      ctx.blogPost.updateMany.mockResolvedValue({ count: 0 });

      const count = await ctx.repository.conditionalBumpVersion(
        ctx.tx as never,
        randomUUID(),
        2,
        { state: 'published' },
      );

      expect(count).toBe(0);
    });
  });

  describe('findReadyCategoryIds', () => {
    it('keeps only published categories with at least three posts', async () => {
      const ctx = setup();
      const ready = randomUUID();
      const thin = randomUUID();
      ctx.blogPost.groupBy.mockResolvedValue([
        { publishedCategoryId: ready, _count: { _all: 3 } },
        { publishedCategoryId: thin, _count: { _all: 2 } },
      ]);
      ctx.blogCategory.findMany.mockResolvedValue([{ id: ready }]);

      const result = await ctx.repository.findReadyCategoryIds();

      expect(ctx.blogCategory.findMany).toHaveBeenCalledWith({
        where: { id: { in: [ready] }, state: 'published' },
        select: { id: true },
      });
      expect(result).toEqual([ready]);
    });

    it('short-circuits when no category reaches the threshold', async () => {
      const ctx = setup();
      ctx.blogPost.groupBy.mockResolvedValue([
        { publishedCategoryId: randomUUID(), _count: { _all: 1 } },
      ]);

      const result = await ctx.repository.findReadyCategoryIds();

      expect(result).toEqual([]);
      expect(ctx.blogCategory.findMany).not.toHaveBeenCalled();
    });
  });

  describe('findPostById', () => {
    it('returns null for a malformed id without querying', async () => {
      const ctx = setup();

      const result = await ctx.repository.findPostById('not-a-uuid');

      expect(result).toBeNull();
      expect(ctx.blogPost.findUnique).not.toHaveBeenCalled();
    });
  });

  describe('listSitemapCategories', () => {
    it('orders ready categories by slug and slices the page', async () => {
      const ctx = setup();
      const catB = randomUUID();
      const catA = randomUUID();
      ctx.blogPost.groupBy.mockResolvedValue([
        { publishedCategoryId: catB, _count: { _all: 4 } },
        { publishedCategoryId: catA, _count: { _all: 3 } },
      ]);
      ctx.blogCategory.findMany.mockResolvedValue([
        { id: catB, slugs: [{ id: randomUUID(), slug: 'beta' }] },
        { id: catA, slugs: [{ id: randomUUID(), slug: 'alpha' }] },
      ]);

      const page = await ctx.repository.listSitemapCategories(1, 1);

      expect(page.map((c) => c.id)).toEqual([catB]);
    });
  });
});
