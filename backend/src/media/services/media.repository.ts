import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client';
import { toUuidOrNull } from '../../common/utils/uuid';
import { PrismaService } from '../../prisma/prisma.service';
import { toStorageKey } from '../../storage/storage.service';

/**
 * The entity that still points at a Media id. `Item.image` / `Menu.image` /
 * `Category.image` / `User.logo` all store the Media id string, so one
 * existence probe per table is enough to decide whether a delete is safe.
 */
export type MediaReference = 'Item' | 'Menu' | 'Category' | 'User';

/**
 * Every spelling a stored path can take for the same physical file.
 * `toStorageKey` is the canonical identity (`./uploads/a.jpg`, `uploads/a.jpg`
 * and `/a.jpg` all reduce to `a.jpg`); the extra forms are what legacy rows and
 * older clients write back. All safety comparisons use this set, so two
 * different spellings of one file can never slip past a delete guard.
 */
function mediaPathVariants(value: string): string[] {
  const key = toStorageKey(value);
  if (!key) return [];
  return [
    ...new Set([
      value,
      key,
      `uploads/${key}`,
      `./uploads/${key}`,
      `/uploads/${key}`,
    ]),
  ];
}

/**
 * The valid UUIDs in `ids`, lowercased and deduplicated.
 *
 * A malformed or repeated id is never handed to PostgreSQL: a non-UUID raises
 * `22P02` (a 500) and a duplicate broadens a delete for no reason.
 */
function normalizeIds(ids: string[]): string[] {
  const normalized = ids.map((id) => toUuidOrNull(id));
  return [...new Set(normalized.filter((id): id is string => id !== null))];
}

@Injectable()
export class MediaRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(data: Prisma.MediaUncheckedCreateInput) {
    return this.prisma.media.create({ data });
  }

  /** A malformed id can only be absent — never a `22P02` 500. */
  async findById(id: string) {
    const mediaId = toUuidOrNull(id);
    if (!mediaId) return null;
    return this.prisma.media.findUnique({ where: { id: mediaId } });
  }

  /**
   * The caller's rows among `ids`, in one owner-scoped query.
   *
   * Ownership is part of the `where`, never a filter applied afterwards: a
   * foreign id is simply absent, which is exactly how the service reports
   * "not found" without revealing that the row exists.
   */
  async findByIds(ownerId: string, ids: string[]) {
    const uid = toUuidOrNull(ownerId);
    const safeIds = normalizeIds(ids);
    if (!uid || safeIds.length === 0) return [];
    return this.prisma.media.findMany({
      where: { ownerId: uid, id: { in: safeIds } },
    });
  }

  /**
   * The caller's row for one stored path, or null.
   *
   * Media rows record `./uploads/...` while callers may hand back
   * `uploads/...` (the `./` prefix is dropped in transit), so the dedupe
   * probe tries both spellings — the same variants `menu.service` resolves
   * with. Scoped to the owner: a colliding path owned by another tenant is
   * never returned here.
   */
  async findByPath(ownerId: string, filePath: string) {
    const variants = mediaPathVariants(filePath);
    return this.prisma.media.findFirst({
      where: { ownerId, path: { in: variants } },
    });
  }

  /**
   * One page of the caller's own files. The `ownerId` filter is the only
   * authorization that happens here — there is no `?owner=` parameter, so a
   * caller can never widen the scope. `id: 'desc'` breaks createdAt ties so
   * pagination is stable when many rows share a timestamp.
   *
   * Paging arrives pre-validated (`ListMediaQueryDto` owns the bounds), so
   * this method only applies it — no clamping, no defaults beyond the first
   * page of twenty.
   */
  async findByOwner(
    ownerId: string,
    opts?: { skip?: number; limit?: number; search?: string },
  ) {
    const skip = opts?.skip ?? 0;
    const take = opts?.limit ?? 20;
    const search = opts?.search?.trim();
    const where: Prisma.MediaWhereInput = {
      ownerId,
      ...(search
        ? {
            OR: [
              { filename: { contains: search, mode: 'insensitive' } },
              { mimetype: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [items, total] = await this.prisma.$transaction([
      this.prisma.media.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip,
        take,
      }),
      this.prisma.media.count({ where }),
    ]);

    return { items, total };
  }

  /**
   * The first entity that still references this Media id, or null.
   *
   * Current writes store a Media id, so the id probes come first and bail as
   * soon as one hits. `filePath`, when supplied, adds a second round over every
   * canonical spelling: a legacy entity that stored the repo-relative path
   * verbatim (`./uploads/...` vs `uploads/...`) must still block the delete of
   * those same bytes. A path is not a foreign key, but it is the only handle
   * those older rows have.
   */
  async findReferencingEntity(
    mediaId: string,
    filePath?: string,
  ): Promise<MediaReference | null> {
    const id = toUuidOrNull(mediaId);
    if (id) {
      const item = await this.prisma.item.findFirst({
        where: { image: id },
        select: { id: true },
      });
      if (item) return 'Item';

      const menu = await this.prisma.menu.findFirst({
        where: { image: id },
        select: { id: true },
      });
      if (menu) return 'Menu';

      const category = await this.prisma.category.findFirst({
        where: { image: id },
        select: { id: true },
      });
      if (category) return 'Category';

      const user = await this.prisma.user.findFirst({
        where: { logo: id },
        select: { id: true },
      });
      if (user) return 'User';
    }

    const variants = filePath ? mediaPathVariants(filePath) : [];
    if (variants.length === 0) return null;

    const [item, menu, category, user] = await Promise.all([
      this.prisma.item.findFirst({
        where: { image: { in: variants } },
        select: { id: true },
      }),
      this.prisma.menu.findFirst({
        where: { image: { in: variants } },
        select: { id: true },
      }),
      this.prisma.category.findFirst({
        where: { image: { in: variants } },
        select: { id: true },
      }),
      this.prisma.user.findFirst({
        where: { logo: { in: variants } },
        select: { id: true },
      }),
    ]);
    if (item) return 'Item';
    if (menu) return 'Menu';
    if (category) return 'Category';
    if (user) return 'User';

    return null;
  }

  /**
   * Every id in `ids` that a batch delete would still break.
   *
   * The batch counterpart of `findReferencingEntity`: it must answer for the
   * whole request before the service writes anything, so all four tables are
   * asked in one round of queries instead of one probe per id.
   */
  async findReferencingIds(ids: string[]): Promise<Set<string>> {
    const safeIds = normalizeIds(ids);
    if (safeIds.length === 0) return new Set<string>();

    const [items, menus, categories, users] = await Promise.all([
      this.prisma.item.findMany({
        where: { image: { in: safeIds } },
        select: { image: true },
      }),
      this.prisma.menu.findMany({
        where: { image: { in: safeIds } },
        select: { image: true },
      }),
      this.prisma.category.findMany({
        where: { image: { in: safeIds } },
        select: { image: true },
      }),
      this.prisma.user.findMany({
        where: { logo: { in: safeIds } },
        select: { logo: true },
      }),
    ]);

    const referenced = new Set<string>();
    for (const row of items) referenced.add(row.image);
    for (const row of menus) referenced.add(row.image);
    for (const row of categories) referenced.add(row.image);
    for (const row of users) {
      if (row.logo !== null) referenced.add(row.logo);
    }
    return referenced;
  }

  /**
   * True when a row OTHER than the ones being deleted points at the same
   * physical file as `filePath`, whatever spelling it recorded.
   *
   * `path` is unique only as a raw string, so `./uploads/x.jpg` and
   * `uploads/x.jpg` coexist as two rows over one file. That is exactly the
   * path-claim shape: a foreign row and a victim row with different spellings.
   * Deleting either would unlink bytes the other still names, so the guard is
   * path-wide and owner-agnostic — the existence of the duplicate, not an
   * entity reference, is already enough to make the delete unsafe.
   */
  async isPathClaimedByOtherRow(
    filePath: string,
    excludeIds: string[],
  ): Promise<boolean> {
    const variants = mediaPathVariants(filePath);
    if (variants.length === 0) return false;
    const excluded = normalizeIds(excludeIds);
    const sibling = await this.prisma.media.findFirst({
      where: {
        path: { in: variants },
        ...(excluded.length > 0 ? { id: { notIn: excluded } } : {}),
      },
      select: { id: true },
    });
    return Boolean(sibling);
  }

  /**
   * Removes the caller's own rows among `ids` in a single statement.
   *
   * One `deleteMany` is one transaction: PostgreSQL removes all matching rows
   * or none. The `ownerId` scope is repeated here so a probe that raced its
   * own delete can never widen the write across tenants.
   */
  async deleteManyByIds(ownerId: string, ids: string[]): Promise<number> {
    const uid = toUuidOrNull(ownerId);
    const safeIds = normalizeIds(ids);
    if (!uid || safeIds.length === 0) return 0;
    const deleted = await this.prisma.media.deleteMany({
      where: { ownerId: uid, id: { in: safeIds } },
    });
    return deleted.count;
  }

  /** `deleteMany` keeps the old "already gone is not an error" behaviour. */
  async deleteById(id: string): Promise<boolean> {
    const mediaId = toUuidOrNull(id);
    if (!mediaId) return false;
    const deleted = await this.prisma.media.deleteMany({
      where: { id: mediaId },
    });
    return deleted.count > 0;
  }

  /** Total files and bytes for one owner (the library header + quota). */
  async statsByOwner(
    ownerId: string,
  ): Promise<{ count: number; bytes: number }> {
    const uid = toUuidOrNull(ownerId);
    if (!uid) return { count: 0, bytes: 0 };
    const agg = await this.prisma.media.aggregate({
      where: { ownerId: uid },
      _count: { _all: true },
      _sum: { size: true },
    });
    return { count: agg._count._all, bytes: agg._sum.size ?? 0 };
  }

  /** Patch folder/tags on one owned row (null folder clears the label). */
  async updateById(
    id: string,
    data: { folder?: string | null; tags?: string[] },
  ) {
    const mediaId = toUuidOrNull(id);
    if (!mediaId) return null;
    try {
      return await this.prisma.media.update({
        where: { id: mediaId },
        data: {
          ...(data.folder !== undefined ? { folder: data.folder } : {}),
          ...(data.tags !== undefined ? { tags: data.tags } : {}),
        },
      });
    } catch {
      return null;
    }
  }
}
