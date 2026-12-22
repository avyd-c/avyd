import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from 'src/prisma/prisma.service';
import { ItemRepository } from './item.repository';
import { FileService } from 'src/upload/file.service';
import { CreateCategoryDto } from '../dto/create-category.dto';
import { UpdateCategoryDto } from '../dto/update-category.dto';
import { dedupeTranslations } from '../localize.util';
import { withWireId } from 'src/common/utils/wire';
import { toUuidOrNull } from 'src/common/utils/uuid';
import {
  isPrismaCode,
  PRISMA_NOT_FOUND,
} from 'src/common/prisma/prisma-errors';
import type { TranslationResponse } from './menu.repository';

/** One category as the API has always carried it. */
interface CategoryTranslationRow {
  lang: string;
  name: string;
}

/** One stored category, exactly the fields the API reads. */
interface StoredCategoryRow {
  id: string;
  menuId: string;
  name: string;
  image: string;
  translations: CategoryTranslationRow[];
}

/** The wire shape of one category: the stored row plus the old `_id`. */
interface WireCategory extends StoredCategoryRow {
  _id: string;
}

/** Everything a category response needs from the row. */
const CATEGORY_INCLUDE = {
  translations: { orderBy: { lang: 'asc' as const } },
};

/**
 * Translation rows as nested child-table writes. `requireName` matches every
 * other category write: a category translation with no name is useless on a
 * storefront that renders only names.
 */
function translationCreate(row: TranslationResponse) {
  return {
    lang: row.lang,
    name: row.name?.trim() ?? '',
  };
}

function translationCreates(rows: TranslationResponse[]) {
  return rows.map(translationCreate);
}

/** Project a stored row to the wire shape, keeping the legacy `_id` key. */
function toWireCategory(row: StoredCategoryRow): WireCategory {
  return {
    ...withWireId(row),
    translations: row.translations.map((translation) => ({
      lang: translation.lang,
      name: translation.name ?? '',
    })),
  };
}

@Injectable()
export class CategoryRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly itemRepo: ItemRepository,
    // Retained for constructor compatibility only. Image files are owned by
    // their Media rows now: replacing or deleting an entity never deletes a
    // file directly, the owner does so explicitly via DELETE /media/:id.
    private readonly fileService: FileService,
  ) {}

  async cerateCategory(dto: CreateCategoryDto) {
    const created = await this.prisma.category.create({
      data: {
        menuId: dto.menuId,
        name: dto.name,
        image: dto.image ?? '',
        translations: {
          create: translationCreates(
            dedupeTranslations(dto.translations, { requireName: true }),
          ),
        },
      },
      include: CATEGORY_INCLUDE,
    });
    return toWireCategory(created);
  }

  async findCategoryById(categoryId: string) {
    const cid = toUuidOrNull(categoryId);
    if (!cid) return null;
    const row = await this.prisma.category.findUnique({
      where: { id: cid },
      include: CATEGORY_INCLUDE,
    });
    return row ? toWireCategory(row) : null;
  }

  /**
   * The category behind an id, proven to belong to the owner: the read joins
   * the row to its menu and matches the menu's owner, so a category that only
   * ever lived under another owner's menu comes back as absent.
   */
  async findOwnedCategoryById(
    userId: string,
    categoryId: string,
  ): Promise<Record<string, unknown> | null> {
    const uid = toUuidOrNull(userId);
    const cid = toUuidOrNull(categoryId);
    if (!uid || !cid) return null;
    const row = await this.prisma.category.findFirst({
      where: { id: cid, menu: { userId: uid } },
      include: CATEGORY_INCLUDE,
    });
    // A fresh object literal keeps the `Record<string, unknown>` return type
    // usable by callers that only read the row.
    return row ? { ...toWireCategory(row) } : null;
  }

  async findCategoriesByMenuId(menuId: string) {
    const mid = toUuidOrNull(menuId);
    if (!mid) return [];
    const rows = await this.prisma.category.findMany({
      where: { menuId: mid },
      include: CATEGORY_INCLUDE,
      orderBy: { createdAt: 'asc' },
    });
    return rows.map(toWireCategory);
  }

  async updateCategory(userId: string, dto: UpdateCategoryDto) {
    // Ownership first: a foreign id reports as absent, and a rejected update
    // must never reach the write.
    const owned = await this.findOwnedCategoryById(userId, dto.categoryId);
    if (!owned) throw new NotFoundException('menu.category_not_found');

    const cid = toUuidOrNull(dto.categoryId);
    if (!cid) throw new NotFoundException('menu.category_not_found');

    // No clear operation exists: an empty image leaves the stored value
    // untouched instead of erasing it.
    const hasImage = typeof dto.image === 'string' && dto.image !== '';
    const hasTranslations = dto.translations !== undefined;

    if (dto.name === undefined && !hasImage && !hasTranslations) {
      throw new BadRequestException('menu.no_fields_submitted');
    }

    // The replaced image is deliberately NOT deleted: its Media row survives
    // replacement, and the owner deletes it explicitly via DELETE /media/:id.
    try {
      await this.prisma.category.update({
        where: { id: cid },
        data: {
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(typeof dto.image === 'string' && dto.image !== ''
            ? { image: dto.image }
            : {}),
          ...(hasTranslations
            ? {
                translations: {
                  deleteMany: {},
                  create: translationCreates(
                    dedupeTranslations(dto.translations, {
                      requireName: true,
                    }),
                  ),
                },
              }
            : {}),
        },
        select: { id: true },
      });
    } catch (err) {
      // The row vanished between the ownership read and the write.
      if (isPrismaCode(err, PRISMA_NOT_FOUND)) {
        throw new NotFoundException('menu.category_not_found');
      }
      throw err;
    }
  }

  /**
   * Persist the rows of one whole-menu translation pass.
   *
   * Each row is upserted on its [categoryId, lang] key instead of replacing the
   * whole set, so a concurrent pass for another language (or an owner edit)
   * keeps its rows (#495). `requireName` matches every other category write: a
   * category translation with no name is useless on a storefront that renders
   * only names.
   */
  async setTranslations(
    categoryId: string,
    translations: TranslationResponse[],
  ): Promise<void> {
    const cid = toUuidOrNull(categoryId);
    if (!cid) throw new NotFoundException('menu.category_not_found');

    const rows = dedupeTranslations(translations, { requireName: true }).map(
      translationCreate,
    );
    // Nothing survived the sanitiser: an empty set must not clear the rows
    // another writer may have stored since the snapshot.
    if (rows.length === 0) return;

    try {
      await this.prisma.category.update({
        where: { id: cid },
        data: {
          translations: {
            upsert: rows.map((row) => ({
              where: { categoryId_lang: { categoryId: cid, lang: row.lang } },
              create: row,
              // `requireName` guarantees the one field a category row has.
              update: { name: row.name },
            })),
          },
        },
        select: { id: true },
      });
    } catch (err) {
      // The old `updateOne` silently matched nothing; a vanished row is not an
      // error for a best-effort translation write.
      if (isPrismaCode(err, PRISMA_NOT_FOUND)) return;
      throw err;
    }
  }

  async deleteCategory(userId: string, categoryId: string) {
    // Ownership first: a foreign id reports as absent, and a rejected delete
    // must never reach the row or its items.
    const owned = await this.findOwnedCategoryById(userId, categoryId);
    if (!owned) throw new NotFoundException('menu.category_not_found');

    const cid = toUuidOrNull(categoryId);
    if (!cid) throw new NotFoundException('menu.category_not_found');

    // #20: the items and the category row are one indivisible change. A
    // failure in either statement rolls the other back — a transient DB error
    // can no longer leave a category with half of its items missing.
    await this.prisma.$transaction(async (tx) => {
      await this.itemRepo.deleteItemsCategories([cid], tx);
      const removed = await tx.category.deleteMany({
        where: { id: cid },
      });
      if (removed.count === 0) {
        throw new NotFoundException('menu.category_not_found');
      }
    });

    // The category image is deliberately NOT deleted: its Media row survives
    // the cascade, and the owner deletes it explicitly via DELETE /media/:id.
  }

  async deleteCategories(menuId: string, tx?: Prisma.TransactionClient) {
    const mid = toUuidOrNull(menuId);
    if (!mid) return;

    const run = async (db: Prisma.TransactionClient) => {
      const categories = await this.findCategoriesByMenuId(mid);
      const categoryIds = categories.map((category) => category.id);

      if (categoryIds.length > 0) {
        await this.itemRepo.deleteItemsCategories(categoryIds, db);
      }

      // Category images are deliberately NOT deleted: their Media rows survive
      // the cascade, and the owner deletes them explicitly via DELETE /media/:id.
      await db.category.deleteMany({ where: { menuId: mid } });
    };

    // A parent menu delete already owns a transaction: join it instead of
    // opening a nested one that could commit independently (#20).
    if (tx) await run(tx);
    else await this.prisma.$transaction(run);
  }
}
