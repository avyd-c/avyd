import {
  BadRequestException,
  ConflictException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from 'src/prisma/prisma.service';
import { CreateMenuDto, UpdateMenuDto } from '../dto';
import { CategoryRepository } from './category.repository';
import { FileService } from 'src/upload/file.service';
import { DEFAULT_MENU_THEME, isMenuTheme, MenuThemeId } from '../menu-themes';
import {
  isMenuAccent,
  isMenuCardStyle,
  MENU_APPEARANCE_AUTO,
  MenuAccentId,
  MenuCardStyleId,
} from '../menu-appearance';
import { generateSlugFromName, normalizeSlug, resolveSlug } from '../slug.util';
import {
  DEFAULT_MENU_LANGUAGE,
  MenuLanguage,
  normalizeMenuLanguages,
} from '../menu-languages';
import { dedupeTranslations, localizeMenu } from '../localize.util';
import { toUuidOrNull, isUuid } from 'src/common/utils/uuid';
import {
  isPrismaCode,
  isUniqueViolation,
  PRISMA_NOT_FOUND,
} from 'src/common/prisma/prisma-errors';

export interface TranslationResponse {
  lang: string;
  name?: string;
  description?: string;
}

/** One category of a menu tree, as the API has always carried it. */
export interface MenuCategoryResponse {
  id: string;
  name: string;
  image: string;
  translations: { lang: string; name: string }[];
  items: MenuItemResponse[];
}

/** One item of a menu tree, as the API has always carried it. */
export interface MenuItemResponse {
  id: string;
  name: string;
  description: string;
  price: number;
  available: boolean;
  image: string;
  translations: { lang: string; name: string; description: string }[];
  optionGroups: {
    name: string;
    required: boolean;
    options: { name: string; priceDelta: number }[];
  }[];
}

export interface MenusResponse {
  id: string;
  name: string;
  image: string;
  slug: string;
  theme: string;
  description: string;
  languages: string[];
  defaultLanguage: string;
  categoriesCount: number;
  itemsCount: number;
}

export interface MenuResponse {
  id: string;
  name: string;
  image: string;
  slug: string;
  theme: MenuThemeId;
  accent: MenuAccentId | null;
  cardStyle: MenuCardStyleId | null;
  description: string;
  userId: string;
  /** Whether customers may place orders on this public menu, per owner plan. */
  orderingEnabled?: boolean;
  languages: string[];
  defaultLanguage: string;
  translations: TranslationResponse[];
  lang?: string;
  categoriesCount: number;
  itemsCount: number;
  categories: MenuCategoryResponse[];
}

/** One stored menu tree, exactly the fields the response mapper reads. */
interface StoredMenuRow {
  id: string;
  userId: string;
  name: string;
  image: string;
  slug: string;
  theme: string;
  accent: string | null;
  cardStyle: string | null;
  description: string;
  languages: string[];
  defaultLanguage: string;
  translations: { lang: string; name: string; description: string }[];
  categories: {
    id: string;
    name: string;
    image: string;
    translations: { lang: string; name: string }[];
    items: {
      id: string;
      name: string;
      description: string;
      price: number;
      available: boolean;
      image: string;
      translations: { lang: string; name: string; description: string }[];
      optionGroups: {
        name: string;
        required: boolean;
        options: { name: string; priceDelta: number }[];
      }[];
    }[];
  }[];
}

/**
 * Everything one menu tree needs in a single read.
 *
 * Child tables carry no inherent order, so both translation sets are ordered by
 * language and the menu's categories and items keep their insertion order —
 * the order the old embedded document and its array fields rendered in. Option
 * groups and their options keep the explicit `sortOrder` the client submitted.
 */
const MENU_TREE_INCLUDE = {
  translations: { orderBy: { lang: 'asc' as const } },
  categories: {
    orderBy: { createdAt: 'asc' as const },
    include: {
      translations: { orderBy: { lang: 'asc' as const } },
      items: {
        orderBy: { createdAt: 'asc' as const },
        include: {
          translations: { orderBy: { lang: 'asc' as const } },
          optionGroups: {
            orderBy: { sortOrder: 'asc' as const },
            include: { options: { orderBy: { sortOrder: 'asc' as const } } },
          },
        },
      },
    },
  },
};

/** The wire shape of a menu translation row. */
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
 * fills. An empty field means "this pass did not translate it", and writing ''
 * over it would erase a value another writer (a concurrent pass, the owner)
 * just stored (#495).
 */
function translationPatch(row: { name: string; description: string }) {
  return {
    ...(row.name ? { name: row.name } : {}),
    ...(row.description ? { description: row.description } : {}),
  };
}

@Injectable()
export class MenuRepository {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(forwardRef(() => CategoryRepository))
    private readonly categoryRepo: CategoryRepository,
    // Retained for constructor compatibility only. Image files are owned by
    // their Media rows now: replacing or deleting an entity never deletes a
    // file directly, the owner does so explicitly via DELETE /media/:id.
    private readonly fileService: FileService,
  ) {}

  private normalizeTheme(theme: unknown): MenuThemeId {
    if (isMenuTheme(theme)) return theme;
    return DEFAULT_MENU_THEME;
  }

  /**
   * NULL and anything outside the vocabulary both mean "the theme decides".
   *
   * There is no default accent: writing one here would silently override the
   * theme for every menu that never chose an accent.
   */
  private normalizeAccent(accent: unknown): MenuAccentId | null {
    return isMenuAccent(accent) ? accent : null;
  }

  private normalizeCardStyle(cardStyle: unknown): MenuCardStyleId | null {
    return isMenuCardStyle(cardStyle) ? cardStyle : null;
  }

  private async ensureUniqueSlug(
    slug: string,
    excludeId?: string,
  ): Promise<string> {
    const normalized = normalizeSlug(slug) || generateSlugFromName(slug);
    const exclude = toUuidOrNull(excludeId);
    let candidate = normalized;
    for (let attempt = 0; attempt < 10; attempt++) {
      const existing = await this.prisma.menu.findFirst({
        where: {
          slug: candidate,
          ...(exclude ? { id: { not: exclude } } : {}),
        },
        select: { id: true },
      });
      if (!existing) return candidate;
      candidate = `${normalized}-${Math.random().toString(36).slice(2, 8)}`
        .slice(0, 60)
        .replace(/-+$/, '');
    }
    throw new ConflictException('menu.slug_taken');
  }

  private findMenuTreeById(id: string) {
    return this.prisma.menu.findUnique({
      where: { id },
      include: MENU_TREE_INCLUDE,
    });
  }

  private findMenuTreeBySlug(slug: string) {
    return this.prisma.menu.findUnique({
      where: { slug },
      include: MENU_TREE_INCLUDE,
    });
  }

  /** True when the value is a stored Media id rather than a legacy path. */
  private isMediaId(value: unknown): value is string {
    return typeof value === 'string' && value !== '' && isUuid(value);
  }

  /**
   * One stored image value as the wire carries it: `''` stays `''`, a Media
   * id resolves through the batched lookup (a deleted/orphan id reads as
   * `''`, never null and never a dropped key), and a legacy path passes
   * through verbatim so mixed pre-backfill rows keep rendering.
   */
  private imageForResponse(value: unknown, paths: Map<string, string>): string {
    if (typeof value !== 'string' || value === '') return '';
    if (!this.isMediaId(value)) return value;
    return paths.get(value) ?? '';
  }

  /**
   * Resolves stored Media ids to paths with a single lookup per response
   * tree, never N+1 per item.
   */
  private async resolveMediaPaths(ids: string[]): Promise<Map<string, string>> {
    const paths = new Map<string, string>();
    const unique = [...new Set(ids.filter((id) => isUuid(id)))];
    if (unique.length === 0) return paths;
    const rows = await this.prisma.media.findMany({
      where: { id: { in: unique } },
      select: { id: true, path: true },
    });
    for (const row of rows) paths.set(row.id, row.path);
    return paths;
  }

  private async mapMenu(menu: StoredMenuRow): Promise<MenuResponse> {
    const ids: string[] = [];
    if (this.isMediaId(menu.image)) ids.push(menu.image);
    for (const cat of menu.categories) {
      if (this.isMediaId(cat.image)) ids.push(cat.image);
      for (const it of cat.items) {
        if (this.isMediaId(it.image)) ids.push(it.image);
      }
    }
    const paths = await this.resolveMediaPaths(ids);

    const categories = menu.categories.map((cat) => ({
      id: cat.id,
      name: cat.name,
      image: this.imageForResponse(cat.image, paths),
      translations: cat.translations.map((t) => ({
        lang: t.lang,
        name: t.name ?? '',
      })),
      items: cat.items.map((it) => ({
        id: it.id,
        name: it.name,
        description: it.description,
        price: it.price,
        available: it.available,
        image: this.imageForResponse(it.image, paths),
        translations: it.translations.map((t) => ({
          lang: t.lang,
          name: t.name ?? '',
          description: t.description ?? '',
        })),
        // Projected in `sortOrder` order; an item without groups reads as `[]`,
        // never null, so the storefront and order validation see one shape.
        optionGroups: it.optionGroups.map((group) => ({
          name: group.name,
          required: group.required,
          options: group.options.map((option) => ({
            name: option.name,
            priceDelta: option.priceDelta,
          })),
        })),
      })),
    }));

    const categoriesCount = categories.length;
    const itemsCount = categories.reduce(
      (acc: number, category) => acc + category.items.length,
      0,
    );

    return {
      id: menu.id,
      name: menu.name,
      userId: menu.userId,
      image: this.imageForResponse(menu.image, paths),
      slug: menu.slug ?? '',
      theme: this.normalizeTheme(menu.theme),
      accent: this.normalizeAccent(menu.accent),
      cardStyle: this.normalizeCardStyle(menu.cardStyle),
      description: menu.description ?? '',
      languages: menu.languages ?? [DEFAULT_MENU_LANGUAGE],
      defaultLanguage: menu.defaultLanguage ?? DEFAULT_MENU_LANGUAGE,
      translations: menu.translations.map((t) => ({
        lang: t.lang,
        name: t.name ?? '',
        description: t.description ?? '',
      })),
      categoriesCount,
      itemsCount,
      categories,
    };
  }

  async create(
    userId: string,
    dto: CreateMenuDto,
  ): Promise<MenuResponse | null> {
    const uid = toUuidOrNull(userId);
    if (!uid) return null;

    const requestedSlug = resolveSlug(dto.slug, dto.name);
    const slug = await this.ensureUniqueSlug(requestedSlug);
    const { languages, defaultLanguage } = normalizeMenuLanguages(
      dto.languages,
      dto.defaultLanguage,
    );
    const enabledLanguages: string[] = [...languages];

    try {
      const created = await this.prisma.menu.create({
        data: {
          userId: uid,
          name: dto.name,
          image: dto.image ?? '',
          slug,
          theme: this.normalizeTheme(dto.theme),
          accent: this.normalizeAccent(dto.accent),
          cardStyle: this.normalizeCardStyle(dto.cardStyle),
          description: dto.description ?? '',
          languages,
          defaultLanguage,
          translations: {
            create: translationCreates(
              dedupeTranslations(dto.translations).filter((t) =>
                enabledLanguages.includes(t.lang),
              ),
            ),
          },
        },
        select: { id: true },
      });

      const populated = await this.findMenuTreeById(created.id);

      if (!populated) return null;

      return this.mapMenu(populated);
    } catch (err) {
      // A concurrent create may still take the slug between the probe above
      // and this insert; it keeps the module's existing conflict key instead
      // of surfacing a raw unique violation as a 500.
      if (isUniqueViolation(err)) {
        throw new ConflictException('menu.slug_taken');
      }
      throw err;
    }
  }

  async findMenuById(menuId: string): Promise<MenuResponse | null> {
    const mid = toUuidOrNull(menuId);
    if (!mid) return null;

    const populated = await this.findMenuTreeById(mid);

    if (!populated) return null;

    return this.mapMenu(populated);
  }

  async findMenuBySlug(
    slug: string,
    lang?: string,
  ): Promise<MenuResponse | null> {
    const normalized = normalizeSlug(slug ?? '');
    if (!normalized) return null;
    const populated = await this.findMenuTreeBySlug(normalized);
    if (!populated) return null;
    return localizeMenu(await this.mapMenu(populated), lang);
  }

  async findMenusByUserId(
    userId: string,
    opts?: { search?: string; skip?: number; limit?: number },
  ): Promise<{ items: MenusResponse[]; total: number }> {
    const uid = toUuidOrNull(userId);
    if (!uid) return { items: [], total: 0 };

    const search = opts?.search?.trim();
    const where = {
      userId: uid,
      ...(search
        ? { name: { contains: search, mode: 'insensitive' as const } }
        : {}),
    };

    const total = await this.prisma.menu.count({ where });

    const skip = opts?.skip ?? 0;
    const limit = opts?.limit ?? 20;
    const menus = await this.prisma.menu.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip,
      take: limit,
      // Counts only: the list needs the sizes, never the whole tree.
      include: {
        _count: { select: { categories: true } },
        categories: { select: { _count: { select: { items: true } } } },
      },
    });

    // One lookup for the whole page, never one per menu.
    const paths = await this.resolveMediaPaths(
      menus.map((menu) => menu.image).filter((image) => this.isMediaId(image)),
    );
    const items = menus.map((menu) => ({
      id: menu.id,
      name: menu.name,
      image: this.imageForResponse(menu.image, paths),
      slug: menu.slug ?? '',
      theme: this.normalizeTheme(menu.theme),
      description: menu.description ?? '',
      languages: menu.languages ?? [DEFAULT_MENU_LANGUAGE],
      defaultLanguage: menu.defaultLanguage ?? DEFAULT_MENU_LANGUAGE,
      categoriesCount: menu._count.categories,
      itemsCount: menu.categories.reduce(
        (acc: number, category) => acc + category._count.items,
        0,
      ),
    }));
    return { items, total };
  }

  async update(userId: string, dto: UpdateMenuDto) {
    const uid = toUuidOrNull(userId);
    if (!uid) throw new NotFoundException('menu.menu_not_found');
    const mid = toUuidOrNull(dto.id);
    if (!mid) throw new NotFoundException('menu.menu_not_found');

    // Owner-scoped read: a foreign menu is absent, never 403.
    const existing = await this.prisma.menu.findFirst({
      where: { id: mid, userId: uid },
      select: {
        languages: true,
        defaultLanguage: true,
      },
    });
    if (!existing) throw new NotFoundException('menu.menu_not_found');

    let nextTheme: MenuThemeId | undefined;
    if (dto.theme !== undefined) {
      if (!isMenuTheme(dto.theme)) {
        throw new BadRequestException('menu.invalid_theme');
      }
      nextTheme = dto.theme;
    }

    // `auto` is the only way to CLEAR a stored override: an omitted field
    // keeps it, and multipart has no null. It is stored as NULL, which every
    // reader already treats as "the theme decides".
    let nextAccent: MenuAccentId | null | undefined;
    if (dto.accent !== undefined) {
      if (dto.accent === MENU_APPEARANCE_AUTO) nextAccent = null;
      else if (!isMenuAccent(dto.accent)) {
        throw new BadRequestException('menu.invalid_accent');
      } else nextAccent = dto.accent;
    }

    let nextCardStyle: MenuCardStyleId | null | undefined;
    if (dto.cardStyle !== undefined) {
      if (dto.cardStyle === MENU_APPEARANCE_AUTO) nextCardStyle = null;
      else if (!isMenuCardStyle(dto.cardStyle)) {
        throw new BadRequestException('menu.invalid_card_style');
      } else nextCardStyle = dto.cardStyle;
    }

    let nextSlug: string | undefined;
    if (dto.slug !== undefined) {
      const normalized = normalizeSlug(dto.slug);
      if (!normalized) throw new BadRequestException('menu.invalid_slug');
      const unique = await this.ensureUniqueSlug(normalized, mid);
      if (unique !== normalized) {
        throw new ConflictException('menu.slug_taken');
      }
      nextSlug = normalized;
    }

    let nextLanguages: MenuLanguage[] | undefined;
    let nextDefaultLanguage: MenuLanguage | undefined;
    if (dto.languages !== undefined || dto.defaultLanguage !== undefined) {
      const normalized = normalizeMenuLanguages(
        dto.languages ?? existing.languages,
        dto.defaultLanguage ?? existing.defaultLanguage,
      );
      nextLanguages = normalized.languages;
      nextDefaultLanguage = normalized.defaultLanguage;
    }

    const enabledLanguages: string[] = [
      ...(nextLanguages ?? existing.languages ?? [DEFAULT_MENU_LANGUAGE]),
    ];
    const translationRows =
      dto.translations !== undefined
        ? dedupeTranslations(dto.translations).filter((t) =>
            enabledLanguages.includes(t.lang),
          )
        : [];

    // No clear operation exists: an empty image leaves the stored value
    // untouched instead of erasing it.
    const hasImage = typeof dto.image === 'string' && dto.image !== '';
    const hasFields =
      dto.name !== undefined ||
      hasImage ||
      dto.description !== undefined ||
      nextTheme !== undefined ||
      nextAccent !== undefined ||
      nextCardStyle !== undefined ||
      nextSlug !== undefined ||
      nextLanguages !== undefined ||
      dto.translations !== undefined;

    if (!hasFields) {
      throw new BadRequestException('menu.no_fields_submitted');
    }

    try {
      const updated = await this.prisma.menu.update({
        where: { id: mid, userId: uid },
        data: {
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(typeof dto.image === 'string' && dto.image !== ''
            ? { image: dto.image }
            : {}),
          ...(dto.description !== undefined
            ? { description: dto.description }
            : {}),
          ...(nextTheme !== undefined ? { theme: nextTheme } : {}),
          ...(nextAccent !== undefined ? { accent: nextAccent } : {}),
          ...(nextCardStyle !== undefined ? { cardStyle: nextCardStyle } : {}),
          ...(nextSlug !== undefined ? { slug: nextSlug } : {}),
          ...(nextLanguages !== undefined && nextDefaultLanguage !== undefined
            ? {
                languages: nextLanguages,
                defaultLanguage: nextDefaultLanguage,
              }
            : {}),
          // Replace-when-present; a language change without explicit rows
          // prunes the rows of the languages that were just disabled.
          ...(dto.translations !== undefined
            ? {
                translations: {
                  deleteMany: {},
                  create: translationCreates(translationRows),
                },
              }
            : nextLanguages !== undefined
              ? {
                  translations: {
                    deleteMany: { lang: { notIn: enabledLanguages } },
                  },
                }
              : {}),
        },
        include: MENU_TREE_INCLUDE,
      });

      // The replaced image is deliberately NOT deleted: its Media row (and
      // file) survives replacement, and the owner deletes it explicitly via
      // DELETE /media/:id — which is what makes the 409 guard meaningful.
      return this.mapMenu(updated);
    } catch (err) {
      // The row vanished between the owner-scoped read and the write.
      if (isPrismaCode(err, PRISMA_NOT_FOUND)) {
        throw new NotFoundException('menu.menu_not_found');
      }
      // The slug probe above cannot see a concurrent create; keep the
      // module's existing conflict key instead of a raw unique violation.
      if (isUniqueViolation(err)) {
        throw new ConflictException('menu.slug_taken');
      }
      throw err;
    }
  }

  /**
   * Persist the rows of one whole-menu translation pass.
   *
   * Each row is upserted on its [menuId, lang] key instead of replacing the
   * whole set: two passes for different languages (or an owner edit landing
   * mid-pass) compose instead of silently deleting each other's rows (#495).
   * The update half carries only the fields the row fills, so an empty field
   * never erases a name or description someone else wrote.
   * `dedupeTranslations` is the same sanitiser every other write uses.
   */
  async setTranslations(
    menuId: string,
    translations: TranslationResponse[],
  ): Promise<void> {
    const mid = toUuidOrNull(menuId);
    if (!mid) throw new NotFoundException('menu.menu_not_found');

    const rows = dedupeTranslations(translations).map(translationCreate);
    // Nothing survived the sanitiser: an empty set must not clear the rows
    // another writer may have stored since the snapshot.
    if (rows.length === 0) return;

    try {
      await this.prisma.menu.update({
        where: { id: mid },
        data: {
          translations: {
            upsert: rows.map((row) => ({
              where: { menuId_lang: { menuId: mid, lang: row.lang } },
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

  async deleteMenuWithRelations(menuId: string, userId: string) {
    const mid = toUuidOrNull(menuId);
    const uid = toUuidOrNull(userId);
    if (!mid || !uid) {
      throw new NotFoundException('menu.menu_not_found');
    }

    const menu = await this.prisma.menu.findFirst({
      where: { id: mid, userId: uid },
      select: { id: true },
    });
    if (!menu) {
      throw new NotFoundException('menu.menu_not_found');
    }

    // #20: items, categories and the menu itself are one indivisible change.
    // A failure at any statement rolls the whole tree back instead of leaving
    // deleted items under a menu that still exists.
    await this.prisma.$transaction(async (tx) => {
      await this.categoryRepo.deleteCategories(mid, tx);

      // The menu image is deliberately NOT deleted: its Media row survives the
      // cascade, and the owner deletes it explicitly via DELETE /media/:id.
      // Ownership stays in the `where`, so a concurrent owner change can never
      // turn this into a foreign delete.
      await tx.menu.deleteMany({ where: { id: mid, userId: uid } });
    });
  }
}
