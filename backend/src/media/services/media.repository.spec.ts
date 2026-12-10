import { randomUUID } from 'crypto';
import { MediaRepository } from './media.repository';

const ownerId = randomUUID();
const otherOwnerId = randomUUID();

function setup() {
  const media = {
    create: jest.fn(),
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    findMany: jest.fn(),
    count: jest.fn(),
    deleteMany: jest.fn(),
    aggregate: jest.fn(),
    update: jest.fn(),
  };
  const item = { findFirst: jest.fn(), findMany: jest.fn() };
  const menu = { findFirst: jest.fn(), findMany: jest.fn() };
  const category = { findFirst: jest.fn(), findMany: jest.fn() };
  const user = { findFirst: jest.fn(), findMany: jest.fn() };

  media.findMany.mockResolvedValue([]);
  media.count.mockResolvedValue(0);
  item.findFirst.mockResolvedValue(null);
  menu.findFirst.mockResolvedValue(null);
  category.findFirst.mockResolvedValue(null);
  user.findFirst.mockResolvedValue(null);
  item.findMany.mockResolvedValue([]);
  menu.findMany.mockResolvedValue([]);
  category.findMany.mockResolvedValue([]);
  user.findMany.mockResolvedValue([]);
  media.deleteMany.mockResolvedValue({ count: 0 });

  const prisma = {
    media,
    item,
    menu,
    category,
    user,
    // Prisma's array form opens one transaction and resolves every operation.
    $transaction: jest.fn((ops: Promise<unknown>[]) => Promise.all(ops)),
  };

  const repository = new MediaRepository(prisma as never);

  return { repository, prisma, media, item, menu, category, user };
}

describe('MediaRepository', () => {
  describe('findById', () => {
    it('returns null for a malformed id instead of querying with it', async () => {
      const ctx = setup();

      const result = await ctx.repository.findById('not-a-uuid');

      expect(result).toBeNull();
      // PostgreSQL raises 22P02 on a non-UUID id, which would surface as a 500.
      expect(ctx.media.findUnique).not.toHaveBeenCalled();
    });

    it('looks the record up by UUID', async () => {
      const ctx = setup();
      ctx.media.findUnique.mockResolvedValue({
        id: ownerId,
        filename: 'a.jpg',
      });

      const result = await ctx.repository.findById(ownerId);

      expect(ctx.media.findUnique).toHaveBeenCalledWith({
        where: { id: ownerId },
      });
      expect(result).toMatchObject({ id: ownerId });
    });
  });

  describe('findByIds', () => {
    it("fetches the caller's rows in one owner-scoped query, normalizing and deduplicating ids", async () => {
      const ctx = setup();
      const mediaId = randomUUID();
      const row = { id: mediaId, path: './uploads/media/a.jpg' };
      ctx.media.findMany.mockResolvedValue([row]);

      // Upper-case UUIDs are the same id, and a malformed id can only ever be
      // absent — passing it to PostgreSQL would raise 22P02.
      const result = await ctx.repository.findByIds(ownerId, [
        mediaId.toUpperCase(),
        mediaId,
        'not-a-uuid',
      ]);

      expect(ctx.media.findMany).toHaveBeenCalledTimes(1);
      expect(ctx.media.findMany).toHaveBeenCalledWith({
        where: { ownerId, id: { in: [mediaId] } },
      });
      expect(result).toEqual([row]);
    });

    it("never queries with another owner's id filter", async () => {
      const ctx = setup();
      const mediaId = randomUUID();

      await ctx.repository.findByIds(ownerId, [mediaId]);

      const query = (
        ctx.media.findMany.mock.calls[0] as unknown as unknown[]
      )[0] as { where: Record<string, unknown> };
      expect(query.where).toMatchObject({ ownerId });
      expect(JSON.stringify(query.where)).not.toContain(otherOwnerId);
    });

    it('returns an empty list without querying when no id is a valid UUID', async () => {
      const ctx = setup();

      await expect(
        ctx.repository.findByIds(ownerId, ['not-a-uuid']),
      ).resolves.toEqual([]);
      expect(ctx.media.findMany).not.toHaveBeenCalled();
    });
  });

  describe('findByOwner', () => {
    it("filters on the owner so another user's files can never be returned", async () => {
      const ctx = setup();

      await ctx.repository.findByOwner(ownerId);

      const query = (
        ctx.media.findMany.mock.calls[0] as unknown as unknown[]
      )[0] as {
        where: Record<string, unknown>;
      };
      expect(query.where).toEqual({ ownerId });
      // The foreign owner is not part of the query in any shape.
      expect(JSON.stringify(query.where)).not.toContain(otherOwnerId);
    });

    it("counts only that owner's rows", async () => {
      const ctx = setup();

      await ctx.repository.findByOwner(ownerId);

      expect(ctx.media.count).toHaveBeenCalledWith({ where: { ownerId } });
    });

    it('sorts newest first, breaking ties on id', async () => {
      const ctx = setup();

      await ctx.repository.findByOwner(ownerId);

      expect(ctx.media.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        }),
      );
    });

    it('defaults to the first twenty rows', async () => {
      const ctx = setup();

      const result = await ctx.repository.findByOwner(ownerId);

      expect(result).toEqual({ items: [], total: 0 });
      expect(ctx.media.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ skip: 0, take: 20 }),
      );
    });

    it('applies the caller-supplied window instead of clamping it', async () => {
      const ctx = setup();

      await ctx.repository.findByOwner(ownerId, { skip: 20, limit: 10 });

      // Bounds are the query DTO's job now (`ListMediaQueryDto` 400s a hostile
      // page); the repository applies what it is given.
      expect(ctx.media.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ skip: 20, take: 10 }),
      );
    });

    it('reports the total count alongside the page of rows', async () => {
      const ctx = setup();
      ctx.media.count.mockResolvedValue(42);

      const result = await ctx.repository.findByOwner(ownerId, {
        skip: 0,
        limit: 20,
      });

      expect(result.total).toBe(42);
    });
  });

  describe('findReferencingEntity', () => {
    // These specs assert the QUERY SHAPE against mocked delegates, so they
    // cannot prove a live asset is ever detected. New menu/user writes store a
    // Media id, so the probes are live for them, but a legacy row still
    // holding a repo-relative path is deliberately not matched: a path is not
    // a foreign key. Do not read a green run here as full coverage.
    it('matches on the stored media ID, not on a path', async () => {
      const ctx = setup();
      const mediaId = randomUUID();

      await ctx.repository.findReferencingEntity(mediaId);

      const query = (
        ctx.item.findFirst.mock.calls[0] as unknown as unknown[]
      )[0] as {
        where: Record<string, unknown>;
      };
      expect(query.where).toEqual({ image: mediaId });
      // No path fallback: a stored path is not a foreign key.
      expect(query.where).not.toHaveProperty('path');
    });

    it('reports which entity still points at the file', async () => {
      const ctx = setup();
      ctx.menu.findFirst.mockResolvedValue({ id: randomUUID() });

      const result = await ctx.repository.findReferencingEntity(randomUUID());

      expect(result).toBe('Menu');
    });

    it('returns null when nothing references the file', async () => {
      const ctx = setup();

      const result = await ctx.repository.findReferencingEntity(randomUUID());

      expect(result).toBeNull();
    });

    it('checks all four reference points — item image, menu image, category image and user logo', async () => {
      const ctx = setup();
      const mediaId = randomUUID();

      await ctx.repository.findReferencingEntity(mediaId);

      expect(ctx.item.findFirst).toHaveBeenCalledWith({
        where: { image: mediaId },
        select: { id: true },
      });
      expect(ctx.menu.findFirst).toHaveBeenCalledWith({
        where: { image: mediaId },
        select: { id: true },
      });
      expect(ctx.category.findFirst).toHaveBeenCalledWith({
        where: { image: mediaId },
        select: { id: true },
      });
      expect(ctx.user.findFirst).toHaveBeenCalledWith({
        where: { logo: mediaId },
        select: { id: true },
      });
    });

    it('stops at the first hit — a reference is enough to block a delete', async () => {
      const ctx = setup();
      ctx.item.findFirst.mockResolvedValue({ id: randomUUID() });

      await ctx.repository.findReferencingEntity(randomUUID());

      expect(ctx.menu.findFirst).not.toHaveBeenCalled();
      expect(ctx.category.findFirst).not.toHaveBeenCalled();
      expect(ctx.user.findFirst).not.toHaveBeenCalled();
    });

    it('returns null for a malformed id without probing any collection', async () => {
      const ctx = setup();

      const result = await ctx.repository.findReferencingEntity('not-a-uuid');

      expect(result).toBeNull();
      expect(ctx.item.findFirst).not.toHaveBeenCalled();
      expect(ctx.menu.findFirst).not.toHaveBeenCalled();
      expect(ctx.category.findFirst).not.toHaveBeenCalled();
      expect(ctx.user.findFirst).not.toHaveBeenCalled();
    });

    it('also matches an entity that stores a canonical path spelling instead of an id', async () => {
      // Legacy rows store the repo-relative path verbatim. A delete must not
      // destroy a file such a row still points at, whatever spelling it used.
      const ctx = setup();
      ctx.item.findFirst
        .mockResolvedValueOnce(null) // id probe
        .mockResolvedValueOnce({ id: randomUUID() }); // path probe

      const result = await ctx.repository.findReferencingEntity(
        randomUUID(),
        './uploads/media/a.jpg',
      );

      expect(result).toBe('Item');
      expect(ctx.item.findFirst).toHaveBeenLastCalledWith({
        where: {
          image: {
            in: [
              './uploads/media/a.jpg',
              'media/a.jpg',
              'uploads/media/a.jpg',
              '/uploads/media/a.jpg',
            ],
          },
        },
        select: { id: true },
      });
    });

    it('returns null when the id and every path spelling are unreferenced', async () => {
      const ctx = setup();

      const result = await ctx.repository.findReferencingEntity(
        randomUUID(),
        './uploads/media/a.jpg',
      );

      expect(result).toBeNull();
      expect(ctx.item.findFirst).toHaveBeenCalledTimes(2);
    });
  });

  describe('isPathClaimedByOtherRow', () => {
    it('finds a sibling row that spells the same file differently and excludes the rows being deleted', async () => {
      // The exact attack shape: two Media rows, `./uploads/media/x.jpg` and
      // `uploads/media/x.jpg`, pointing at one physical file.
      const ctx = setup();
      const ownId = randomUUID();
      ctx.media.findFirst.mockResolvedValueOnce({ id: randomUUID() });

      await expect(
        ctx.repository.isPathClaimedByOtherRow('./uploads/media/x.jpg', [
          ownId,
        ]),
      ).resolves.toBe(true);

      expect(ctx.media.findFirst).toHaveBeenCalledWith({
        where: {
          path: {
            in: [
              './uploads/media/x.jpg',
              'media/x.jpg',
              'uploads/media/x.jpg',
              '/uploads/media/x.jpg',
            ],
          },
          id: { notIn: [ownId] },
        },
        select: { id: true },
      });
    });

    it('returns false when no other row points at the same canonical file', async () => {
      const ctx = setup();
      ctx.media.findFirst.mockResolvedValueOnce(null);

      await expect(
        ctx.repository.isPathClaimedByOtherRow('uploads/media/x.jpg', [
          randomUUID(),
        ]),
      ).resolves.toBe(false);
    });

    it('does not query when the path has no storage key', async () => {
      const ctx = setup();

      await expect(
        ctx.repository.isPathClaimedByOtherRow('', [randomUUID()]),
      ).resolves.toBe(false);
      expect(ctx.media.findFirst).not.toHaveBeenCalled();
    });
  });

  describe('findReferencingIds', () => {
    it('reports every requested id that any of the four tables still references', async () => {
      const ctx = setup();
      const itemMedia = randomUUID();
      const menuMedia = randomUUID();
      const categoryMedia = randomUUID();
      const logoMedia = randomUUID();
      const unusedMedia = randomUUID();
      ctx.item.findMany.mockResolvedValue([{ image: itemMedia }]);
      ctx.menu.findMany.mockResolvedValue([{ image: menuMedia }]);
      ctx.category.findMany.mockResolvedValue([{ image: categoryMedia }]);
      ctx.user.findMany.mockResolvedValue([{ logo: logoMedia }]);

      const result = await ctx.repository.findReferencingIds([
        itemMedia,
        menuMedia,
        categoryMedia,
        logoMedia,
        unusedMedia,
      ]);

      expect(result).toEqual(
        new Set([itemMedia, menuMedia, categoryMedia, logoMedia]),
      );
    });

    it('queries all four reference points with the normalized unique ids', async () => {
      const ctx = setup();
      const mediaId = randomUUID();

      await ctx.repository.findReferencingIds([
        mediaId.toUpperCase(),
        mediaId,
        'not-a-uuid',
      ]);

      expect(ctx.item.findMany).toHaveBeenCalledWith({
        where: { image: { in: [mediaId] } },
        select: { image: true },
      });
      expect(ctx.menu.findMany).toHaveBeenCalledWith({
        where: { image: { in: [mediaId] } },
        select: { image: true },
      });
      expect(ctx.category.findMany).toHaveBeenCalledWith({
        where: { image: { in: [mediaId] } },
        select: { image: true },
      });
      expect(ctx.user.findMany).toHaveBeenCalledWith({
        where: { logo: { in: [mediaId] } },
        select: { logo: true },
      });
    });

    it('returns an empty set when nothing references the ids', async () => {
      const ctx = setup();

      const result = await ctx.repository.findReferencingIds([
        randomUUID(),
        randomUUID(),
      ]);

      expect(result.size).toBe(0);
    });

    it('queries nothing for malformed ids', async () => {
      const ctx = setup();

      const result = await ctx.repository.findReferencingIds(['not-a-uuid']);

      expect(result.size).toBe(0);
      expect(ctx.item.findMany).not.toHaveBeenCalled();
      expect(ctx.menu.findMany).not.toHaveBeenCalled();
      expect(ctx.category.findMany).not.toHaveBeenCalled();
      expect(ctx.user.findMany).not.toHaveBeenCalled();
    });
  });

  describe('deleteManyByIds', () => {
    it("deletes only the caller's own rows and reports the removed count", async () => {
      const ctx = setup();
      const first = randomUUID();
      const second = randomUUID();
      ctx.media.deleteMany.mockResolvedValue({ count: 2 });

      const deleted = await ctx.repository.deleteManyByIds(ownerId, [
        first.toUpperCase(),
        first,
        second,
        'not-a-uuid',
      ]);

      expect(ctx.media.deleteMany).toHaveBeenCalledTimes(1);
      expect(ctx.media.deleteMany).toHaveBeenCalledWith({
        where: { ownerId, id: { in: [first, second] } },
      });
      expect(deleted).toBe(2);
    });

    it('deletes nothing when no id is a valid UUID', async () => {
      const ctx = setup();

      await expect(
        ctx.repository.deleteManyByIds(ownerId, ['not-a-uuid']),
      ).resolves.toBe(0);
      expect(ctx.media.deleteMany).not.toHaveBeenCalled();
    });
  });

  describe('findByPath', () => {
    it('scopes the dedupe lookup to the caller and matches both path spellings', async () => {
      // Media rows record `./uploads/...` while callers may hand back
      // `uploads/...`; the dedupe probe must try both so a retry finds its
      // own first insert instead of colliding on the unique path.
      const ctx = setup();
      ctx.media.findFirst.mockResolvedValue(null);

      await ctx.repository.findByPath(ownerId, './uploads/media/a.jpg');

      expect(ctx.media.findFirst).toHaveBeenCalledWith({
        where: {
          ownerId,
          path: {
            in: [
              './uploads/media/a.jpg',
              'media/a.jpg',
              'uploads/media/a.jpg',
              '/uploads/media/a.jpg',
            ],
          },
        },
      });
    });

    it("never returns another owner's row for the same path", async () => {
      const ctx = setup();
      ctx.media.findFirst.mockResolvedValue(null);

      await ctx.repository.findByPath(ownerId, 'uploads/media/a.jpg');

      const query = (
        ctx.media.findFirst.mock.calls[0] as unknown as unknown[]
      )[0] as { where: Record<string, unknown> };
      expect(query.where).toMatchObject({ ownerId });
      expect(JSON.stringify(query.where)).not.toContain(otherOwnerId);
    });
  });

  describe('create', () => {
    it('inserts the row and returns it', async () => {
      const ctx = setup();
      const created = { id: randomUUID(), filename: 'a.jpg' };
      ctx.media.create.mockResolvedValue(created);
      const data = {
        ownerId,
        path: './uploads/media/a.jpg',
        filename: 'a.jpg',
        mimetype: 'image/jpeg',
        size: 1,
        width: 1,
        height: 1,
        tags: [],
      };

      const result = await ctx.repository.create(data);

      expect(result).toBe(created);
      expect(ctx.media.create).toHaveBeenCalledWith({ data });
    });
  });

  describe('deleteById', () => {
    it('removes the row by id', async () => {
      const ctx = setup();
      const mediaId = randomUUID();
      ctx.media.deleteMany.mockResolvedValue({ count: 1 });

      const result = await ctx.repository.deleteById(mediaId);

      expect(ctx.media.deleteMany).toHaveBeenCalledWith({
        where: { id: mediaId },
      });
      expect(result).toBe(true);
    });

    it('reports false when the row was already gone', async () => {
      const ctx = setup();
      ctx.media.deleteMany.mockResolvedValue({ count: 0 });

      await expect(ctx.repository.deleteById(randomUUID())).resolves.toBe(
        false,
      );
    });

    it('refuses a malformed id rather than letting the query fail', async () => {
      const ctx = setup();

      const result = await ctx.repository.deleteById('not-a-uuid');

      expect(result).toBe(false);
      expect(ctx.media.deleteMany).not.toHaveBeenCalled();
    });
  });

  describe('statsByOwner', () => {
    it('aggregates count and bytes for one owner', async () => {
      const ctx = setup();
      ctx.media.aggregate.mockResolvedValue({
        _count: { _all: 2 },
        _sum: { size: 300 },
      });

      await expect(ctx.repository.statsByOwner(ownerId)).resolves.toEqual({
        count: 2,
        bytes: 300,
      });
      expect(ctx.media.aggregate).toHaveBeenCalledWith({
        where: { ownerId },
        _count: { _all: true },
        _sum: { size: true },
      });
    });

    it('reports zero for a malformed owner without querying', async () => {
      const ctx = setup();

      await expect(ctx.repository.statsByOwner('nope')).resolves.toEqual({
        count: 0,
        bytes: 0,
      });
      expect(ctx.media.aggregate).not.toHaveBeenCalled();
    });
  });

  describe('updateById', () => {
    it('patches folder and tags', async () => {
      const ctx = setup();
      const updated = { id: randomUUID(), folder: 'hero' };
      ctx.media.update.mockResolvedValue(updated);

      const result = await ctx.repository.updateById(updated.id, {
        folder: 'hero',
        tags: ['a'],
      });

      expect(ctx.media.update).toHaveBeenCalledWith({
        where: { id: updated.id },
        data: { folder: 'hero', tags: ['a'] },
      });
      expect(result).toBe(updated);
    });

    it('returns null for a malformed id', async () => {
      const ctx = setup();

      await expect(
        ctx.repository.updateById('nope', { folder: 'x' }),
      ).resolves.toBeNull();
      expect(ctx.media.update).not.toHaveBeenCalled();
    });
  });
});
