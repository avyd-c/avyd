import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { CACHE_MANAGER, Cache } from '@nestjs/cache-manager';
import { randomUUID } from 'crypto';
import { PrismaService } from 'src/prisma/prisma.service';
import { MenuRepository } from './menu.repository';
import { CreateMenuDto, UpdateMenuDto } from '../dto';
import { CreateCategoryDto } from '../dto/create-category.dto';
import { CategoryRepository } from './category.repository';
import { UpdateCategoryDto } from '../dto/update-category.dto';
import { CreateItemDto } from '../dto/create-item.dto';
import { ItemRepository } from './item.repository';
import { UpdateItemDto } from '../dto/update-item.dto';
import { ListMenusQueryDto } from '../dto/list-menu.dto';
import { TranslateMenuTextDto } from '../dto/translate-menu-text.dto';
import { TranslateMenuDto } from '../dto/translate-menu.dto';
import { MyMemoryTranslationProvider } from './mymemory-translation.provider';
import { DEFAULT_MENU_LANGUAGE } from '../menu-languages';
import type { MenuResponse, TranslationResponse } from './menu.repository';
import { mergeTranslation } from '../localize.util';
import { PlanLimitsService } from 'src/subscription/services/plan-limits.service';
import { MediaService } from 'src/media/services/media.service';
import { RecipeService } from 'src/inventory/services/recipe.service';
import type { InlineRecipeDto } from '../dto/inline-recipe.dto';
import { isUuid, toUuidOrNull } from 'src/common/utils/uuid';
import {
  ORDERING_METHODS,
  PAYMENT_METHODS,
  WORKING_DAYS,
} from 'src/user/user.constants';
import type {
  OrderingMethod,
  PaymentMethod,
  WorkingDay,
} from 'src/user/user.constants';
import { resolveOrderTypes } from 'src/order/order-status';
import type { OrderType } from 'src/order/order-status';

/** The contract discriminator: a UUID is a Media id, a path is not. */
function isMediaId(value: unknown): value is string {
  return typeof value === 'string' && value !== '' && isUuid(value);
}

/**
 * How long one localized public menu tree is cached (#252). The public menu is
 * the hottest anonymous read; a minute keeps an edit bounded without making
 * customers wait for a revalidation.
 */
const PUBLIC_MENU_TTL_MS = 60_000;

/**
 * The per-slug generation key. Every write replaces it with a fresh UUID, so
 * every language/version combination cached before the write becomes
 * unreachable without enumerating languages or deleting by pattern.
 */
const PUBLIC_MENU_VERSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const publicMenuVersionKey = (slug: string) => `menu:public:ver:${slug}`;

const publicMenuCacheKey = (
  slug: string,
  lang: string | undefined,
  version: string,
) => `menu:public:${slug}:${lang ?? 'default'}:v${version}`;

/**
 * The owner's business settings as the public storefront reads them (#205).
 *
 * Effective values: a list the owner never configured is every value in its
 * vocabulary, because an empty config is permissive. `orderTypes` is the
 * order-type half of `orderingMethods`.
 */
export interface PublicMenuBusiness {
  /**
   * Per-day opening range in week order. The key is omitted entirely when the
   * owner configured none; a client must never read an empty object as
   * "closed all week".
   */
  workingHours?: Partial<Record<WorkingDay, string>>;
  workingDays: WorkingDay[];
  orderingMethods: OrderingMethod[];
  orderTypes: OrderType[];
  paymentMethods: PaymentMethod[];
}

type PublicMenu = NonNullable<
  Awaited<ReturnType<MenuRepository['findMenuBySlug']>>
> & { orderingEnabled: boolean; business: PublicMenuBusiness };

/**
 * Stored working hours as a week-ordered day→range record.
 *
 * The column is free JSON, so unknown keys, non-strings and blanks are dropped
 * and only the seven `WorkingDay` keys survive. An empty record means "no
 * opening hours configured", which the payload omits.
 */
function normalizeWorkingHours(
  value: unknown,
): Partial<Record<WorkingDay, string>> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const record = value as Record<string, unknown>;
  const hours: Partial<Record<WorkingDay, string>> = {};
  for (const day of WORKING_DAYS) {
    const range = record[day];
    if (typeof range === 'string' && range.trim() !== '') hours[day] = range;
  }
  return hours;
}

/**
 * Stored working days as the known values, in the owner's order. `[]` when the
 * row carries none; an unknown value (only possible in legacy data) is dropped
 * rather than echoed to a public client.
 */
function normalizeWorkingDays(value: unknown): WorkingDay[] {
  if (!Array.isArray(value)) return [];
  const days = value as unknown[];
  return days.filter(
    (day): day is WorkingDay =>
      typeof day === 'string' &&
      (WORKING_DAYS as readonly string[]).includes(day),
  );
}

/**
 * A configured closed vocabulary as effective values: nothing configured is
 * permissive (every value), and a stored value outside the vocabulary is
 * dropped rather than echoed to a public client.
 */
function effectiveMethods<T extends string>(
  stored: readonly string[] | null | undefined,
  vocabulary: readonly T[],
): T[] {
  if (!stored || stored.length === 0) return [...vocabulary];
  return vocabulary.filter((value) => stored.includes(value));
}

/**
 * Both recorded forms of one path. Media rows record `./uploads/...` while
 * legacy entity fields record `uploads/...`, so a lookup must try the value
 * with and without the prefix (deduped, so an already-prefixed value is not
 * doubled into `././...`).
 */
function mediaPathVariants(value: string): string[] {
  const bare = value.startsWith('./') ? value.slice(2) : value;
  return [...new Set([value, bare, `./${bare}`])];
}

/** The owner of a Media row as the caller's tenant key, or `''`. */
function ownerKey(ownerId: unknown): string {
  return toUuidOrNull(ownerId) ?? '';
}

/** What one atomic reprice proves about a row, for the caller's audit entry. */
export interface RepricedItem {
  itemId: string;
  before: number;
  after: number;
  slug: string;
  /** False when the post-write read disagreed with the requested price. */
  verified: boolean;
}

/** What resolving one incoming image string hands back. */
interface ResolvedImage {
  /** The value to persist: a Media id, or a kept legacy path. */
  stored: string;
  /** Set only when a row was minted for this write (for compensating). */
  freshMediaId?: string;
}

/**
 * Text fields one request may translate.
 *
 * Each field is one upstream call to a shared free endpoint, and the whole
 * pass runs inside a single HTTP request behind Nginx's default 60s proxy
 * timeout. Sixty fields keeps even a slow vendor pass inside that budget;
 * what does not fit is counted in `remaining` and the next pass picks it up,
 * which is safe because a pass only ever fills rows that are still empty.
 */
const MAX_TRANSLATIONS_PER_PASS = 60;

/** The three entities that carry translations, and their tree id. */
type TranslateEntityKind = 'menu' | 'category' | 'item';

/** One text field that still needs a translation into the target language. */
interface TranslateWorkItem {
  kind: TranslateEntityKind;
  id: string;
  field: 'name' | 'description';
  /** The source text in the menu's default language — never empty. */
  text: string;
  /** The entity's current rows, so the merge preserves its other fields. */
  current: TranslationResponse[];
}

/** What `translateMenu` hands back: the refreshed tree plus pass counters. */
export interface MenuTranslateMenuSummary {
  menu: MenuResponse;
  translated: number;
  failed: number;
  remaining: number;
  target: string;
}

@Injectable()
export class MenuService {
  constructor(
    private readonly menuRepo: MenuRepository,
    private readonly categoryRepo: CategoryRepository,
    private readonly itemRepo: ItemRepository,
    private readonly translator: MyMemoryTranslationProvider,
    // Appended last so the four dependencies above keep their positions, and
    // the only three callers are the creates below.
    private readonly planLimits: PlanLimitsService,
    // Appended after the plan gate. Records one Media row per uploaded image
    // (slice #117).
    private readonly mediaService: MediaService,
    // Appended last: the Media table behind image resolution (id attach, path
    // re-attach, compensating delete). `PrismaModule` is global, so no wider
    // import is needed.
    private readonly prisma: PrismaService,
    // Appended last. Clears the assistant context snapshot on writes; the
    // global CacheModule means no module import is needed. Optional so older
    // manual constructions keep working; the helper no-ops without it.
    @Optional() @Inject(CACHE_MANAGER) private readonly cache?: Cache,
    // Appended last, behind a forwardRef because InventoryModule also imports
    // this module (its recipe service owns the ingredient copy). Optional only
    // so unit tests that construct the service by hand keep compiling; the DI
    // container always supplies it in the app.
    @Optional()
    @Inject(forwardRef(() => RecipeService))
    private readonly recipeService?: RecipeService,
  ) {}

  /**
   * Resolves a non-empty incoming image string to the value to store.
   *
   * Resolution order (the stored form is always a Media id or `''`):
   *  1. keep-pattern: the value equals the stored raw value, or the resolved
   *     path the last read showed — keep it, minting nothing. A row-less
   *     legacy resend keeps its path verbatim; a resend backed by a row
   *     recovers that row's id through it.
   *  2. a UUID attaches the caller's own Media row (gallery attach,
   *     no new row); a missing or foreign id is `media.media_not_found`,
   *     never 403.
   *  3. a path re-attaches the caller's recorded row for it, or — when no row
   *     exists — mints one FIRST via `mediaService.create` and stores its id.
   *     A failed mint rejects with `media.file_required`, and the caller
   *     deletes the minted row when its own write then fails.
   *
   * `raw` is the stored value when the loader returns it (category/item reads
   * are raw); `resolved` is the read-time path when it is not (the menu tree
   * is mapped). Callers never pass an empty or omitted value here: creates
   * store `''`, updates leave the stored value untouched.
   */
  private async resolveImageToStore(
    userId: string,
    incoming: string,
    opts: { raw?: unknown; resolved?: string } = {},
  ): Promise<ResolvedImage> {
    const { raw, resolved } = opts;
    if (typeof raw === 'string' && raw !== '' && incoming === raw) {
      return { stored: raw };
    }
    if (
      typeof resolved === 'string' &&
      resolved !== '' &&
      incoming === resolved &&
      !isMediaId(incoming)
    ) {
      const hit = await this.findOwnedMediaByPath(userId, incoming);
      // A hit recovers the backing row's id; a miss is a row-less legacy
      // resend, which keeps its path verbatim and mints nothing.
      return { stored: hit ?? incoming };
    }
    if (isMediaId(incoming)) {
      const media = await this.prisma.media.findUnique({
        where: { id: incoming },
        select: { id: true, ownerId: true },
      });
      if (!media || ownerKey(media.ownerId) !== ownerKey(userId)) {
        throw new NotFoundException('media.media_not_found');
      }
      return { stored: incoming };
    }
    const hit = await this.findOwnedMediaByPath(userId, incoming);
    if (hit) return { stored: hit };
    // No row: the interceptor just wrote this file, so its row is minted
    // first and its id is what the entity stores. A failure rejects with
    // `media.file_required` and nothing is written.
    const view = await this.mediaService.create(userId, { file: incoming });
    return { stored: view.id, freshMediaId: view.id };
  }

  /**
   * The caller's recorded row for a path, or null. Owner-scoped and trying
   * both recorded forms, so a re-attach reuses the row instead of minting a
   * duplicate.
   */
  private async findOwnedMediaByPath(
    userId: string,
    image: string,
  ): Promise<string | null> {
    const uid = toUuidOrNull(userId);
    if (!uid) return null;
    const hit = await this.prisma.media.findFirst({
      where: { path: { in: mediaPathVariants(image) }, ownerId: uid },
      select: { id: true },
    });
    return hit ? hit.id : null;
  }

  /**
   * Removes a row minted for a write that then failed, so a rejected write
   * leaves no orphan row. Best-effort: it must never mask the write error.
   */
  private async compensateFreshMedia(
    freshMediaId: string | undefined,
  ): Promise<void> {
    if (!freshMediaId) return;
    try {
      await this.prisma.media.deleteMany({ where: { id: freshMediaId } });
    } catch (err) {
      console.error('media compensate skipped:', err);
    }
  }

  /**
   * Clears this owner's assistant context snapshot (`assistant:ctx:{userId}`).
   *
   * Best-effort and fail-open: the write above already succeeded, and the
   * next read rebuilds the snapshot from the live rows (TTL 600s), so a
   * cache outage must never fail the menu write. Key format owned by
   * AssistantContextService.
   */
  private async invalidateAssistantContext(userId: string): Promise<void> {
    if (!this.cache) return;
    try {
      await this.cache.del(`assistant:ctx:${userId}`);
    } catch {
      // Best-effort: the write stands, the next read rebuilds.
    }
  }

  /**
   * Both projections of a menu write: the owner's assistant snapshot and the
   * public tree for that slug (#252). A missing slug is tolerated so an
   * id-only write still clears the owner snapshot.
   */
  private async invalidateMenuCaches(
    userId: string,
    slug?: string | null,
  ): Promise<void> {
    await this.invalidateAssistantContext(userId);
    await this.invalidatePublicMenu(slug);
  }

  /**
   * A counted write is charged to the owner's plan before it happens, never
   * after: the gate answers `ForbiddenException` with the message the plan
   * itself carries, and a refusal must leave the tenant exactly as it was. An
   * update or a delete is never gated — neither grows a tenant.
   */
  async createMenu(userId: string, dto: CreateMenuDto) {
    await this.planLimits.assertCanCreate(userId, 'menus');
    // A fresh path mints its Media row first: the row id is what the menu
    // stores, so the mint cannot be best-effort. Without an image the dto
    // travels untouched and the repository stores its `''` default.
    let write = dto;
    let freshMediaId: string | undefined;
    if (typeof dto.image === 'string' && dto.image !== '') {
      const resolved = await this.resolveImageToStore(userId, dto.image);
      write = { ...dto, image: resolved.stored };
      freshMediaId = resolved.freshMediaId;
    }
    try {
      const created = await this.menuRepo.create(userId, write);
      // A null means the freshly written row could not be reloaded: there is
      // no persisted menu to attach the row to, so the row goes too.
      if (!created) await this.compensateFreshMedia(freshMediaId);
      else await this.invalidateMenuCaches(userId, created.slug);
      return created;
    } catch (err) {
      await this.compensateFreshMedia(freshMediaId);
      throw err;
    }
  }

  async getMenusByUserId(userId: string, query: ListMenusQueryDto) {
    const skip = (query.pageNumber - 1) * query.pageSize;
    return await this.menuRepo.findMenusByUserId(userId, {
      search: query.search,
      skip,
      limit: query.pageSize,
    });
  }

  async getMenuById(userId: string, menuId: string) {
    const menu = await this.menuRepo.findMenuById(menuId);
    if (!menu || menu.userId !== userId)
      throw new NotFoundException('menu.menu_not_found');
    return menu;
  }

  async getPublicMenuBySlug(slug: string, lang?: string): Promise<PublicMenu> {
    // The global validation pipe can hand a primitive query param an empty
    // object when it is absent; treat anything that is not a non-empty string
    // as "no language", so both the cache key and the localizer see the
    // menu's default instead of `[object Object]`.
    const requestedLang =
      typeof lang === 'string' && lang.trim() ? lang.trim() : undefined;
    const version = await this.publicMenuVersion(slug);
    const key = publicMenuCacheKey(slug, requestedLang, version);
    const cached = await this.readPublicMenu(key);
    if (cached) return cached;

    const menu = await this.menuRepo.findMenuBySlug(slug, requestedLang);
    if (!menu) throw new NotFoundException('menu.menu_not_found');
    // Ordering is a paid capability: a free-plan owner's public menu is still
    // readable, but customers may not place orders through it.
    let orderingEnabled = true;
    try {
      const plan = await this.planLimits.resolvePlan(menu.userId);
      orderingEnabled = plan.limits?.orders === true;
    } catch {
      orderingEnabled = true;
    }
    const business = await this.readPublicBusiness(menu.userId);
    const payload: PublicMenu = { ...menu, orderingEnabled, business };
    await this.writePublicMenu(key, payload);
    return payload;
  }

  /**
   * The menu owner's business settings for the public storefront (#205).
   *
   * Read from the owner row, never from the menu: the settings belong to the
   * business. A missing row or a failed read is `{}`-equivalent (permissive),
   * because the menu itself must never be lost to a settings lookup, and an
   * empty config means every method is available.
   */
  private async readPublicBusiness(
    userId: string,
  ): Promise<PublicMenuBusiness> {
    let row: {
      workingHours: unknown;
      workingDays: unknown;
      ordering_methods: string[];
      payment_methods: string[];
    } | null = null;
    try {
      row = await this.prisma.user.findUnique({
        where: { id: userId },
        select: {
          workingHours: true,
          workingDays: true,
          ordering_methods: true,
          payment_methods: true,
        },
      });
    } catch (err) {
      // Permissive: a settings outage must never hide the menu itself, but a
      // permanent failure must not look like "no settings" either.
      console.error('public menu business settings skipped:', err);
    }
    const workingHours = normalizeWorkingHours(row?.workingHours);
    const orderingMethods = effectiveMethods(
      row?.ordering_methods,
      ORDERING_METHODS,
    );
    return {
      ...(Object.keys(workingHours).length > 0 ? { workingHours } : {}),
      workingDays: normalizeWorkingDays(row?.workingDays),
      orderingMethods,
      orderTypes: resolveOrderTypes(orderingMethods),
      paymentMethods: effectiveMethods(row?.payment_methods, PAYMENT_METHODS),
    };
  }

  /** The slug's current generation, or `0` before the first write. */
  private async publicMenuVersion(slug: string): Promise<string> {
    if (!this.cache) return 'live';
    try {
      return (await this.cache.get<string>(publicMenuVersionKey(slug))) ?? '0';
    } catch {
      // Fail-open: a cache outage degrades to a live read.
      return 'live';
    }
  }

  private async readPublicMenu(key: string): Promise<PublicMenu | null> {
    if (!this.cache) return null;
    try {
      return (await this.cache.get<PublicMenu>(key)) ?? null;
    } catch {
      return null;
    }
  }

  private async writePublicMenu(
    key: string,
    payload: PublicMenu,
  ): Promise<void> {
    if (!this.cache) return;
    try {
      await this.cache.set(key, payload, PUBLIC_MENU_TTL_MS);
    } catch {
      // Best-effort: the response is already built.
    }
  }

  /**
   * Retires every cached language/version of one slug by replacing its
   * generation key. Old payloads stay in Redis only until their TTL; no
   * pattern delete and no language enumeration is needed.
   */
  private async invalidatePublicMenu(
    slug: string | null | undefined,
  ): Promise<void> {
    if (!this.cache || !slug) return;
    try {
      await this.cache.set(
        publicMenuVersionKey(slug),
        randomUUID(),
        PUBLIC_MENU_VERSION_TTL_MS,
      );
    } catch {
      // Best-effort: the 60s payload TTL bounds any staleness.
    }
  }

  async updateMenu(userId: string, dto: UpdateMenuDto) {
    // Loaded first so a foreign id 404s with the same key as before without
    // writing any Media row. The tree is mapped, so `existing.image` is the
    // resolved path the keep-pattern compares against.
    const existing = await this.menuRepo.findMenuById(dto.id);
    if (!existing || existing.userId !== userId)
      throw new NotFoundException('menu.menu_not_found');
    // There is no clear operation: an omitted or empty image leaves the stored
    // value untouched, so the key is dropped rather than written back as ''.
    const write: UpdateMenuDto = { ...dto };
    if (write.image === '') delete write.image;
    let freshMediaId: string | undefined;
    if (typeof write.image === 'string' && write.image !== '') {
      const resolved = await this.resolveImageToStore(userId, write.image, {
        resolved: existing.image,
      });
      write.image = resolved.stored;
      freshMediaId = resolved.freshMediaId;
    }
    try {
      const updated = await this.menuRepo.update(userId, write);
      await this.invalidateMenuCaches(userId, existing.slug);
      // A rename changes the public path: retire the new slug as well.
      if (updated?.slug && updated.slug !== existing.slug) {
        await this.invalidatePublicMenu(updated.slug);
      }
      return updated;
    } catch (err) {
      await this.compensateFreshMedia(freshMediaId);
      throw err;
    }
  }

  async deleteMenuWithRelations(menuId: string, userId: string) {
    // The slug is needed to retire the public tree; the delete itself still
    // enforces ownership and is the authority on whether the row existed.
    const menu = await this.menuRepo.findMenuById(menuId);
    await this.menuRepo.deleteMenuWithRelations(menuId, userId);
    await this.invalidateMenuCaches(userId, menu?.slug);
  }

  private assertTranslationLangs(
    translations: { lang: string }[] | undefined,
    menuLanguages: string[] | undefined,
  ) {
    if (!translations || translations.length === 0) return;
    const enabled = menuLanguages ?? ['fa'];
    const invalid = translations.some((t) => !enabled.includes(t.lang));
    if (invalid) {
      throw new BadRequestException('menu.invalid_language');
    }
  }

  async createCategory(userId: string, dto: CreateCategoryDto) {
    await this.planLimits.assertCanCreate(userId, 'categories');
    const menu = await this.menuRepo.findMenuById(dto.menuId);
    if (!menu || menu.userId !== userId)
      throw new NotFoundException('menu.menu_not_found');

    this.assertTranslationLangs(dto.translations, menu.languages);
    let write = dto;
    let freshMediaId: string | undefined;
    if (typeof write.image === 'string' && write.image !== '') {
      const resolved = await this.resolveImageToStore(userId, write.image);
      write = { ...dto, image: resolved.stored };
      freshMediaId = resolved.freshMediaId;
    }
    try {
      await this.categoryRepo.cerateCategory(write);
      await this.invalidateMenuCaches(userId, menu.slug);
    } catch (err) {
      await this.compensateFreshMedia(freshMediaId);
      throw err;
    }
    return await this.menuRepo.findMenuById(dto.menuId);
  }

  async updateCategory(userId: string, dto: UpdateCategoryDto) {
    const category = await this.categoryRepo.findCategoryById(dto.categoryId);
    if (!category) throw new NotFoundException('menu.category_not_found');
    const menu = await this.menuRepo.findMenuById(category.menuId);
    if (!menu || menu.userId !== userId)
      throw new NotFoundException('menu.category_not_found');
    this.assertTranslationLangs(dto.translations, menu.languages);
    // The category read is the raw row, so its image is the stored value the
    // keep-pattern compares against. No clear operation: '' is dropped.
    const write: UpdateCategoryDto = { ...dto };
    if (write.image === '') delete write.image;
    let freshMediaId: string | undefined;
    if (typeof write.image === 'string' && write.image !== '') {
      const resolved = await this.resolveImageToStore(userId, write.image, {
        raw: category.image,
      });
      write.image = resolved.stored;
      freshMediaId = resolved.freshMediaId;
    }
    try {
      await this.categoryRepo.updateCategory(userId, write);
      await this.invalidateMenuCaches(userId, menu.slug);
    } catch (err) {
      await this.compensateFreshMedia(freshMediaId);
      throw err;
    }

    return await this.menuRepo.findMenuById(menu.id);
  }

  async deleteCategory(categoryId: string, userId: string) {
    const category = await this.categoryRepo.findCategoryById(categoryId);
    if (!category) throw new NotFoundException('menu.category_not_found');
    const menu = await this.menuRepo.findMenuById(category.menuId);
    if (!menu || menu.userId !== userId)
      throw new NotFoundException('menu.category_not_found');

    await this.categoryRepo.deleteCategory(userId, categoryId);
    await this.invalidateMenuCaches(userId, menu.slug);

    return await this.menuRepo.findMenuById(menu.id);
  }

  /**
   * Reprice a bounded set of items as one indivisible change (W0-04).
   *
   * The order is the invariant: ONE owner-scoped read proves every id and
   * collects the slugs, ALL updates run in one interactive transaction, ONE
   * owner-scoped read proves every stored price, and only then is each distinct
   * slug's public cache retired together with the owner's assistant snapshot.
   * A foreign id in the middle therefore leaves no partial reprice, and a
   * driver failure part-way through the loop cannot leave a success on the wire.
   */
  async repriceItems(
    userId: string,
    rows: { itemId: string; price: number }[],
  ): Promise<RepricedItem[]> {
    if (rows.length === 0) return [];
    const ids = [...new Set(rows.map((row) => row.itemId))];
    const select = {
      id: true,
      price: true,
      category: { select: { menu: { select: { slug: true } } } },
    } as const;
    const where = {
      id: { in: ids },
      category: { menu: { userId } },
    } as const;

    const found = await this.prisma.item.findMany({ where, select });
    // A missing row and a foreign row are the same answer: the ownership
    // predicate is part of the read, so nothing here confirms another tenant.
    if (found.length !== ids.length) {
      throw new NotFoundException('menu.item_not_found');
    }
    const before = new Map<string, number>(
      found.map((row): [string, number] => [row.id, row.price]),
    );
    const slugById = new Map<string, string>(
      found.map((row): [string, string] => [row.id, row.category.menu.slug]),
    );
    const slugs = [...new Set(slugById.values())];

    await this.prisma.$transaction(async (tx) => {
      for (const row of rows) {
        await tx.item.update({
          where: { id: row.itemId },
          data: { price: row.price },
        });
      }
    });

    // The post-write read, scoped to the same owner. Only a stored value that
    // matches what we meant to write may be reported as applied.
    const verified = await this.prisma.item.findMany({ where, select });
    const after = new Map<string, number>(
      verified.map((row): [string, number] => [row.id, row.price]),
    );
    const result = rows.map((row) => ({
      itemId: row.itemId,
      before: before.get(row.itemId) ?? 0,
      after: row.price,
      slug: slugById.get(row.itemId) ?? '',
      verified: after.get(row.itemId) === row.price,
    }));

    // A mismatch is reported, not thrown from here: the transaction has
    // already committed, so the caller must keep the claim, record the audit
    // rows and surface the failure without inviting a duplicate reprice. Only
    // a fully verified batch retires cached public menus and the snapshot.
    if (result.every((row) => row.verified)) {
      for (const slug of slugs) {
        await this.invalidateMenuCaches(userId, slug);
      }
    }
    return result;
  }

  /**
   * Write the optional recipe that travels with an item create/update.
   *
   * An absent (or empty) recipe means "leave the stored recipe alone" — the
   * menu editor omits it on an edit that never opened the ingredients section.
   * Ingredient validation, unit checks and versioning stay in `RecipeService`,
   * so this is only the hand-off.
   */
  private async applyInlineRecipe(
    userId: string,
    menuItemId: string | undefined,
    recipe: InlineRecipeDto | undefined,
  ): Promise<void> {
    if (!menuItemId || !recipe?.ingredients?.length) return;
    if (!this.recipeService) {
      throw new BadRequestException('inventory.recipe_unavailable');
    }
    await this.recipeService.upsertRecipe(userId, {
      menuItemId,
      ingredients: recipe.ingredients,
      notes: recipe.notes,
    });
  }

  /**
   * The item half of an item create: plan gate, ownership, image resolution,
   * the write and its cache invalidation. No recipe — the caller owns that
   * decision. `menuId` is returned only so `createItem` can reload the tree it
   * has always returned; the assistant uses the id and slug alone.
   */
  async createItemCore(
    userId: string,
    dto: CreateItemDto,
  ): Promise<{ id?: string; slug?: string; menuId?: string }> {
    await this.planLimits.assertCanCreate(userId, 'items');
    const category = await this.categoryRepo.findCategoryById(dto.categoryId);
    if (!category) throw new NotFoundException('menu.category_not_found');
    const menu = await this.menuRepo.findMenuById(category.menuId);
    if (!menu || menu.userId !== userId)
      throw new NotFoundException('menu.category_not_found');

    this.assertTranslationLangs(dto.translations, menu.languages);
    let write = dto;
    let freshMediaId: string | undefined;
    if (typeof write.image === 'string' && write.image !== '') {
      const resolved = await this.resolveImageToStore(userId, write.image);
      write = { ...dto, image: resolved.stored };
      freshMediaId = resolved.freshMediaId;
    }
    let created: { _id?: string } | undefined;
    try {
      created = await this.itemRepo.createItem(write);
      await this.invalidateMenuCaches(userId, menu.slug);
    } catch (err) {
      await this.compensateFreshMedia(freshMediaId);
      throw err;
    }
    return { id: created?._id, slug: menu.slug, menuId: menu.id };
  }

  async createItem(userId: string, dto: CreateItemDto) {
    const created = await this.createItemCore(userId, dto);

    // Outside the media-compensating try: the item and its image are already
    // persisted, so a recipe rejection must not delete the upload it belongs
    // to. The owner sees the recipe error and can retry from the item form.
    await this.applyInlineRecipe(userId, created.id, dto.recipe);

    return this.menuRepo.findMenuById(created.menuId ?? '');
  }

  async updateItem(userId: string, dto: UpdateItemDto) {
    const item = await this.itemRepo.findOwnedItemById(userId, dto.itemId);
    if (!item) throw new NotFoundException('menu.item_not_found');

    // `image: ''` is what a multipart form without a file part sends: it means
    // "no image supplied", never "erase the image". An empty image is a
    // legitimate state now that a menu, category or item may be created without
    // one (the AI assistant cannot upload a file), so an owner must be able to
    // edit such a row and add the photo later. The previous guard rejected that
    // edit, which contradicted its own stated intent of keeping an imageless row
    // repairable.

    this.assertTranslationLangs(dto.translations, item.menu.languages);

    // The owned-item read is raw, so its image is the stored value the
    // keep-pattern compares against. No clear operation: '' is dropped and
    // the stored image stands.
    const write: UpdateItemDto = { ...dto };
    if (write.image === '') delete write.image;
    let freshMediaId: string | undefined;
    if (typeof write.image === 'string' && write.image !== '') {
      const resolved = await this.resolveImageToStore(userId, write.image, {
        raw: item.image,
      });
      write.image = resolved.stored;
      freshMediaId = resolved.freshMediaId;
    }

    let updatedItem: unknown;
    try {
      updatedItem = await this.itemRepo.updateItem(userId, write);
    } catch (err) {
      await this.compensateFreshMedia(freshMediaId);
      throw err;
    }
    // The row vanished between the ownership read and the write: nothing was
    // persisted, so a minted row would be orphaned.
    if (!updatedItem) {
      await this.compensateFreshMedia(freshMediaId);
      throw new NotFoundException('menu.item_not_found');
    }
    const refreshed = await this.menuRepo.findMenuById(item.menu._id);
    await this.invalidateMenuCaches(userId, refreshed?.slug);

    await this.applyInlineRecipe(userId, dto.itemId, dto.recipe);

    return refreshed;
  }

  async deleteItem(itemId: string, userId: string) {
    const item = await this.itemRepo.findOwnedItemById(userId, itemId);
    if (!item) throw new NotFoundException('menu.item_not_found');

    await this.itemRepo.deleteItem(userId, itemId);
    const refreshed = await this.menuRepo.findMenuById(item.menu._id);
    await this.invalidateMenuCaches(userId, refreshed?.slug);

    return refreshed;
  }

  /**
   * Translate one piece of menu text. Nothing is read or written: the answer
   * is not tenant data, it is a rendering of text the caller already owns, so
   * there is no menu, no owner and nothing to persist.
   *
   * The pair is checked here rather than in the controller because it is a
   * business rule, not a transport concern, and a `fa → fa` request is
   * meaningless to every caller of this method.
   */
  async translateMenuText(dto: TranslateMenuTextDto) {
    if (dto.from === dto.to) {
      throw new BadRequestException('menu.translate_same_language');
    }

    const text = await this.translator.translate(dto.text, dto.from, dto.to);
    return { text, from: dto.from, to: dto.to };
  }

  /**
   * Translate a whole menu into one language: its own name and description,
   * every category name and every item name and description.
   *
   * Two rules make the bulk action safe to run twice. It only fills rows that
   * are still empty, so a translation the owner typed by hand is never
   * overwritten; and it is bounded by `MAX_TRANSLATIONS_PER_PASS`, so a menu
   * larger than one pass reports the rest in `remaining` and finishes on the
   * next click rather than pinning the request open until the client gives
   * up.
   *
   * A vendor failure on one field is skipped, not fatal: the count of failed
   * fields rides along in the summary and the pass continues, because one
   * untranslatable word must not abandon forty already-translated ones.
   */
  async translateMenu(
    userId: string,
    dto: TranslateMenuDto,
  ): Promise<MenuTranslateMenuSummary> {
    const menu = await this.menuRepo.findMenuById(dto.id);
    if (!menu || menu.userId !== userId)
      throw new NotFoundException('menu.menu_not_found');

    if (!(menu.languages ?? []).includes(dto.to))
      throw new BadRequestException('menu.invalid_language');
    const from = menu.defaultLanguage ?? DEFAULT_MENU_LANGUAGE;
    if (dto.to === from)
      throw new BadRequestException('menu.translate_same_language');

    const work = this.buildTranslateWork(menu, dto.to);
    const pass = work.slice(0, MAX_TRANSLATIONS_PER_PASS);

    // One bucket per entity: a menu with a name and a description to
    // translate is written once, with both fields merged in.
    const buckets = new Map<
      string,
      { kind: TranslateEntityKind; id: string; rows: TranslationResponse[] }
    >();

    let translated = 0;
    let failed = 0;

    for (const item of pass) {
      try {
        const text = await this.translator.translate(item.text, from, dto.to);
        const key = `${item.kind}:${item.id}`;
        const bucket = buckets.get(key) ?? {
          kind: item.kind,
          id: item.id,
          rows: item.current,
        };
        // One field per merge: a name and a description of the same entity
        // land as two merges over one bucket, so neither erases the other.
        const patch =
          item.field === 'name' ? { name: text } : { description: text };
        bucket.rows = mergeTranslation(bucket.rows, dto.to, patch);
        buckets.set(key, bucket);
        translated++;
      } catch {
        // The provider carries the reason as a bare i18n key it already
        // logged; here the vendor answer is not the caller's business.
        failed++;
      }
    }

    for (const { kind, id, rows } of buckets.values()) {
      if (kind === 'menu') await this.menuRepo.setTranslations(id, rows);
      else if (kind === 'category')
        // A category row has no `description` in its schema, so the normalised
        // row the merge produces is narrowed here instead of trusting a
        // strict-mode strip the schema never advertises.
        await this.categoryRepo.setTranslations(
          id,
          rows.map((row) => ({ lang: row.lang, name: row.name })),
        );
      else await this.itemRepo.setTranslations(id, rows);
    }
    await this.invalidateMenuCaches(userId, menu.slug);

    // Reload so the response — and the dashboard that renders it — shows the
    // tree as it now stands, not the pre-pass snapshot the work list was
    // built from.
    const refreshed = await this.menuRepo.findMenuById(dto.id);

    return {
      menu: refreshed as MenuResponse,
      translated,
      failed,
      remaining: work.length - translated,
      target: dto.to,
    };
  }

  /**
   * Every text field that is still empty in `to` and non-empty in the menu's
   * default language, in a stable order: the menu itself, then each category
   * and its items in tree order.
   *
   * The source is always the stored base value: the base fields *are* the
   * default language (`localize.util.ts` falls back to them), so a menu whose
   * default is English translates from English without a special case.
   */
  private buildTranslateWork(
    menu: MenuResponse,
    to: string,
  ): TranslateWorkItem[] {
    const work: TranslateWorkItem[] = [];

    const filled = (
      translations: TranslationResponse[] | undefined,
      field: 'name' | 'description',
    ): boolean =>
      (translations ?? []).some((t) => t.lang === to && !!t[field]?.trim());

    if (!filled(menu.translations, 'name') && menu.name?.trim())
      work.push({
        kind: 'menu',
        id: menu.id,
        field: 'name',
        text: menu.name,
        current: menu.translations ?? [],
      });

    if (!filled(menu.translations, 'description') && menu.description?.trim())
      work.push({
        kind: 'menu',
        id: menu.id,
        field: 'description',
        text: menu.description,
        current: menu.translations ?? [],
      });

    for (const category of menu.categories ?? []) {
      if (!filled(category.translations, 'name') && category.name?.trim())
        work.push({
          kind: 'category',
          id: category.id,
          field: 'name',
          text: category.name,
          current: category.translations ?? [],
        });

      for (const item of category.items ?? []) {
        if (!filled(item.translations, 'name') && item.name?.trim())
          work.push({
            kind: 'item',
            id: item.id,
            field: 'name',
            text: item.name,
            current: item.translations ?? [],
          });

        if (
          !filled(item.translations, 'description') &&
          item.description?.trim()
        )
          work.push({
            kind: 'item',
            id: item.id,
            field: 'description',
            text: item.description,
            current: item.translations ?? [],
          });
      }
    }

    return work;
  }
}
