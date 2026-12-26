import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from 'src/prisma/prisma.service';
import { CreateItemDto } from '../dto/create-item.dto';
import { FileService } from 'src/upload/file.service';
import { UpdateItemDto } from '../dto/update-item.dto';
import { dedupeTranslations } from '../localize.util';
import { withWireId } from 'src/common/utils/wire';
import { toUuidOrNull } from 'src/common/utils/uuid';
import {
  isPrismaCode,
  PRISMA_NOT_FOUND,
} from 'src/common/prisma/prisma-errors';
import type { TranslationResponse } from './menu.repository';

/** A translation row as the API has always carried it. */
interface ItemTranslationRow {
  lang: string;
  name: string;
  description: string;
}

/** One option group as the API has always carried it. */
interface ItemOptionGroupRow {
  name: string;
  required: boolean;
  options: { name: string; priceDelta: number }[];
}

/** One stored item, exactly the fields the response mapper reads. */
interface StoredItemRow {
  id: string;
  categoryId: string;
  name: string;
  description: string;
  price: number;
  available: boolean;
  image: string;
  translations: ItemTranslationRow[];
  optionGroups: ItemOptionGroupRow[];
}

/** The wire shape of one item: the stored row plus the old Mongo `_id`. */
interface WireItem extends StoredItemRow {
  _id: string;
}

/**
 * An owned item with the category and menu chain it was read through.
 *
 * The nesting is the shape the old `$lookup` aggregate produced: callers
 * (the assistant, the recipe service, this module's own service) read
 * `item.menu.languages` and `item.menu._id`, so the id keys stay `_id`.
 */
export interface PopulatedItem extends WireItem {
  category: {
    _id: string;
    id: string;
    menuId: string;
    name: string;
    image: string;
  };
  menu: {
    _id: string;
    id: string;
    userId: string;
    languages: string[];
    defaultLanguage: string;
  };
}

/** Everything a response needs from an item, in one include. */
const ITEM_DETAIL_INCLUDE = {
  translations: { orderBy: { lang: 'asc' as const } },
  optionGroups: {
    orderBy: { sortOrder: 'asc' as const },
    include: { options: { orderBy: { sortOrder: 'asc' as const } } },
  },
};

/** The detail include plus the owner chain an ownership read needs. */
const OWNED_ITEM_INCLUDE = {
  ...ITEM_DETAIL_INCLUDE,
  category: {
    select: {
      id: true,
      menuId: true,
      name: true,
      image: true,
      menu: {
        select: {
          id: true,
          userId: true,
          languages: true,
          defaultLanguage: true,
        },
      },
    },
  },
};

/** Translation rows as nested child-table writes. */
function translationCreate(row: TranslationResponse) {
  return {
    lang: row.lang,
    name: row.name?.trim() ?? '',
    description: row.description?.trim() ?? '',
  };
}

function translationCreates(rows: TranslationResponse[]) {
  return rows.map(translationCreate);
}

/**
 * The update half of a translation upsert: only the fields the row actually
 * fills, so an empty field never erases a value another writer stored (#495).
 */
function translationPatch(row: { name: string; description: string }) {
  return {
    ...(row.name ? { name: row.name } : {}),
    ...(row.description ? { description: row.description } : {}),
  };
}

/**
 * Option groups as nested child-table writes.
 *
 * `sortOrder` keeps the client's order: the old embedded arrays were rendered
 * verbatim, and a child table has no inherent order. Explicit null reads as
 * `[]`, like every other optional array on this module's wire.
 */
function optionGroupCreates(groups: CreateItemDto['optionGroups']) {
  if (!Array.isArray(groups)) return [];
  return groups.map((group, groupIndex) => ({
    name: group.name,
    required: group.required === true,
    sortOrder: groupIndex,
    options: {
      create: (Array.isArray(group.options) ? group.options : []).map(
        (option, optionIndex) => ({
          name: option.name,
          priceDelta: option.priceDelta,
          sortOrder: optionIndex,
        }),
      ),
    },
  }));
}

/** Project a stored row to the wire shape, keeping the legacy `_id` key. */
function toWireItem(row: StoredItemRow): WireItem {
  return {
    ...withWireId(row),
    translations: row.translations.map((translation) => ({
      lang: translation.lang,
      name: translation.name ?? '',
      description: translation.description ?? '',
    })),
    optionGroups: row.optionGroups.map((group) => ({
      name: group.name,
      required: group.required,
      options: group.options.map((option) => ({
        name: option.name,
        priceDelta: option.priceDelta,
      })),
    })),
  };
}

@Injectable()
export class ItemRepository {
  constructor(
    private readonly prisma: PrismaService,
    // Retained for constructor compatibility only. Image files are owned by
    // their Media rows now: replacing or deleting an entity never deletes a
    // file directly, the owner does so explicitly via DELETE /media/:id.
    private readonly fileService: FileService,
  ) {}

  async createItem(dto: CreateItemDto) {
    const created = await this.prisma.item.create({
      data: {
        categoryId: dto.categoryId,
        name: dto.name,
        description: dto.description ?? '',
        price: dto.price,
        available: dto.available,
        image: dto.image ?? '',
        translations: {
          create: translationCreates(dedupeTranslations(dto.translations)),
        },
        // Null-proof like translations: explicit null must read as `[]`,
        // never a required-relation violation.
        optionGroups: { create: optionGroupCreates(dto.optionGroups) },
      },
      include: ITEM_DETAIL_INCLUDE,
    });
    return toWireItem(created);
  }

  async findItemById(id: string) {
    const iid = toUuidOrNull(id);
    if (!iid) return null;
    const row = await this.prisma.item.findUnique({
      where: { id: iid },
      include: ITEM_DETAIL_INCLUDE,
    });
    return row ? toWireItem(row) : null;
  }

  async findOwnedItemById(
    userId: string,
    itemId: string,
  ): Promise<PopulatedItem | null> {
    const uid = toUuidOrNull(userId);
    const iid = toUuidOrNull(itemId);
    if (!uid || !iid) return null;

    // Ownership is part of the read: a foreign item is absent, never 403.
    const row = await this.prisma.item.findFirst({
      where: { id: iid, category: { menu: { userId: uid } } },
      include: OWNED_ITEM_INCLUDE,
    });
    if (!row) return null;

    const { category, ...item } = row;
    return {
      ...toWireItem(item),
      category: withWireId({
        id: category.id,
        menuId: category.menuId,
        name: category.name,
        image: category.image,
      }),
      menu: withWireId({
        id: category.menu.id,
        userId: category.menu.userId,
        languages: category.menu.languages,
        defaultLanguage: category.menu.defaultLanguage,
      }),
    };
  }

  async updateItem(userId: string, dto: UpdateItemDto) {
    const iid = toUuidOrNull(dto.itemId);
    const uid = toUuidOrNull(userId);
    if (!iid || !uid) return null;

    // Ownership first: a foreign id reports as absent, never as forbidden,
    // and a rejected write must never reach the update.
    const owned = await this.findOwnedItemById(userId, iid);
    if (!owned) return null;

    // The replaced image is deliberately NOT deleted: its Media row (and file)
    // survives replacement, and the owner deletes it explicitly via
    // DELETE /media/:id.
    try {
      const updated = await this.prisma.item.update({
        where: { id: iid, category: { menu: { userId: uid } } },
        data: {
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(dto.description !== undefined
            ? { description: dto.description }
            : {}),
          ...(dto.price !== undefined ? { price: dto.price } : {}),
          ...(dto.available !== undefined ? { available: dto.available } : {}),
          // An item holds exactly one image and there is no way to clear it,
          // so an empty `image` counts as "no file part was attached" — the
          // stored value stands and is never written back as ''.
          ...(typeof dto.image === 'string' && dto.image !== ''
            ? { image: dto.image }
            : {}),
          // Replace-when-present like the old embedded arrays; explicit null
          // reads as `[]`.
          ...(dto.translations !== undefined
            ? {
                translations: {
                  deleteMany: {},
                  create: translationCreates(
                    dedupeTranslations(dto.translations),
                  ),
                },
              }
            : {}),
          ...(dto.optionGroups !== undefined
            ? {
                optionGroups: {
                  deleteMany: {},
                  create: optionGroupCreates(dto.optionGroups),
                },
              }
            : {}),
        },
        include: ITEM_DETAIL_INCLUDE,
      });
      return toWireItem(updated);
    } catch (err) {
      // The row vanished between the ownership read and the write: nothing was
      // persisted.
      if (isPrismaCode(err, PRISMA_NOT_FOUND)) return null;
      throw err;
    }
  }

  /**
   * Persist the rows of one whole-menu translation pass.
   *
   * Each row is upserted on its [itemId, lang] key instead of replacing the
   * whole set, so a concurrent pass for another language (or an owner edit)
   * keeps its rows (#495). The update half carries only the fields the row
   * fills, so an empty field never erases a stored value.
   */
  async setTranslations(
    itemId: string,
    translations: TranslationResponse[],
  ): Promise<void> {
    const iid = toUuidOrNull(itemId);
    if (!iid) return;

    const rows = dedupeTranslations(translations).map(translationCreate);
    // Nothing survived the sanitiser: an empty set must not clear the rows
    // another writer may have stored since the snapshot.
    if (rows.length === 0) return;

    try {
      await this.prisma.item.update({
        where: { id: iid },
        data: {
          translations: {
            upsert: rows.map((row) => ({
              where: { itemId_lang: { itemId: iid, lang: row.lang } },
              create: row,
              update: translationPatch(row),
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

  async deleteItem(userId: string, itemId: string) {
    const uid = toUuidOrNull(userId);
    if (!uid) return null;
    // Ownership first: a foreign id reports as absent, and a rejected delete
    // must never reach the write.
    const owned = await this.findOwnedItemById(userId, itemId);
    if (!owned) return null;

    const removed = await this.prisma.item.deleteMany({
      where: { id: owned.id, category: { menu: { userId: uid } } },
    });
    if (removed.count === 0) return null;

    // The item image is deliberately NOT deleted: its Media row survives the
    // delete, and the owner deletes it explicitly via DELETE /media/:id.
    return owned;
  }

  /**
   * Delete the items of whole categories. An interactive transaction client
   * may be supplied by a parent delete so this statement and the parent row
   * commit or roll back together (#20); without one, the statement stands
   * alone. The Media rows (and files) behind the images deliberately survive.
   */
  async deleteItemsCategories(
    categoryIds: string[],
    tx?: Prisma.TransactionClient,
  ) {
    const ids = categoryIds
      .map((categoryId) => toUuidOrNull(categoryId))
      .filter((categoryId): categoryId is string => categoryId !== null);
    if (ids.length === 0) return;
    const db = tx ?? this.prisma;
    await db.item.deleteMany({ where: { categoryId: { in: ids } } });
  }
}
