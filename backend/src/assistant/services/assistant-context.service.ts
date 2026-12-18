import { Inject, Injectable, Logger } from '@nestjs/common';
import { CACHE_MANAGER, Cache } from '@nestjs/cache-manager';
import { MenuRepository } from 'src/menu/services/menu.repository';
import type { MenuResponse } from 'src/menu/services/menu.repository';

/**
 * Redis key for one owner's assistant snapshot: `assistant:ctx:{userId}`.
 *
 * One key per owner, never a wildcard or a shared key: invalidating another
 * owner's snapshot would serve them stale numbers, and a global flush would
 * evict the auth/session keys that share this Redis.
 */
export function assistantContextKey(userId: string): string {
  return `assistant:ctx:${userId}`;
}

/**
 * How long a snapshot lives: ten minutes, in the milliseconds `cache-manager`
 * `set` takes. Mirrors the existing usage (`otp.service` stores a 3-minute
 * code as `180000`; `token.service` stores the access-token blacklist for the
 * configured access-token lifetime).
 */
export const ASSISTANT_CONTEXT_TTL_MS = 600_000;

/** One menu item as the snapshot sees it: identity and shelf name only. */
export interface AssistantContextItem {
  itemId: string;
  name: string;
  categoryId: string;
  categoryName: string;
}

/**
 * What one owner snapshot holds, plus when it was built (W0-14).
 *
 * Only names of shelves are kept. Prices are deliberately NOT snapshotted —
 * the confirmation card must always price from the live row — and neither are
 * sales numbers: those come from ReportsService, never from a cached copy.
 */
export interface AssistantContextSnapshot {
  items: AssistantContextItem[];
  builtAt: string;
}

/** Menus walked when collecting one owner's items. */
const MAX_MENUS_SCANNED = 25;

/**
 * One owner's cached view of the menu: the item names and shelf names a draft
 * can label. W0-14 removed prices and sales from it — a number shown on a
 * confirmation card is read live from the owning module, never from cache.
 *
 * Read-through: `getSnapshot` serves the cached row when it is still warm and
 * otherwise builds from the owner's menu trees and re-arms the TTL. Every cache
 * interaction is fail-open — a Redis outage degrades to live reads, it never
 * fails the question — and invalidation deletes exactly the owner's own key.
 */
@Injectable()
export class AssistantContextService {
  private readonly logger = new Logger(AssistantContextService.name);

  constructor(
    @Inject(CACHE_MANAGER) private readonly cache: Cache,
    private readonly menuRepository: MenuRepository,
  ) {}

  /**
   * The owner's snapshot, from cache when warm.
   *
   * A hit returns without touching any repository; a miss (or an expired or
   * unreadable row) builds from the owner's menu trees and caches for ten
   * minutes before returning.
   */
  async getSnapshot(userId: string): Promise<AssistantContextSnapshot> {
    const key = assistantContextKey(userId);
    let cached: AssistantContextSnapshot | undefined;
    try {
      cached =
        (await this.cache.get<AssistantContextSnapshot>(key)) ?? undefined;
    } catch {
      // Fail-open: an unreadable cache is treated as a miss and rebuilt from
      // the live rows below.
    }
    if (cached) return cached;
    const snapshot = await this.buildSnapshot(userId);
    try {
      await this.cache.set(key, snapshot, ASSISTANT_CONTEXT_TTL_MS);
    } catch {
      // Fail-open: the snapshot is still fresh for this caller; only the
      // next read will rebuild it again.
    }
    return snapshot;
  }

  /**
   * Rebuilds the snapshot from the live rows, without touching the cache.
   *
   * Items come from the owner's own menu trees (a foreign tree is skipped, so
   * it can never leak into this owner's row). No prices, no sales: those are
   * read live by the tool that needs them.
   */
  async buildSnapshot(userId: string): Promise<AssistantContextSnapshot> {
    return {
      items: await this.collectItems(userId),
      builtAt: new Date().toISOString(),
    };
  }

  /**
   * Drops exactly this owner's snapshot. Menu writes retire their own key;
   * after any confirmed assistant write (including inventory writes) the
   * assistant service calls this too. Fail-open: a cache outage is never a
   * reason to roll back a committed change.
   */
  async invalidate(userId: string): Promise<void> {
    try {
      await this.cache.del(assistantContextKey(userId));
    } catch {
      // Best-effort: the write already succeeded, and the next read rebuilds.
    }
  }

  /** Every item on every menu the owner holds, with its shelf name and id. */
  private async collectItems(userId: string): Promise<AssistantContextItem[]> {
    const { items: menus } = await this.menuRepository.findMenusByUserId(
      userId,
      { limit: MAX_MENUS_SCANNED },
    );
    const items: AssistantContextItem[] = [];
    for (const menu of menus ?? []) {
      const tree: MenuResponse | null = await this.menuRepository.findMenuById(
        menu.id,
      );
      if (!tree || tree.userId !== userId) continue;
      for (const category of tree.categories ?? []) {
        for (const item of category.items ?? []) {
          items.push({
            itemId: item.id,
            name: item.name,
            categoryId: category.id,
            categoryName: category.name,
          });
        }
      }
    }
    return items;
  }
}
