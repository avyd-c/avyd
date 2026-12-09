import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  GetRecommendationsDto,
  RecommendationItem,
  RecommendationReason,
  RecommendationsResponse,
} from './dto/get-recommendations.dto';

/**
 * Morning window (inclusive): breakfast pairings fire inside these hours.
 */
export const RECOMMENDATIONS_MORNING_START = 5;
export const RECOMMENDATIONS_MORNING_END = 11;

/**
 * Evening window (inclusive): herbal drinks fire inside these hours.
 */
export const RECOMMENDATIONS_EVENING_START = 17;
export const RECOMMENDATIONS_EVENING_END = 22;

/**
 * Time-of-day rule table: one window plus the name fragments that select it.
 *
 * Matching is a case-insensitive substring on the item name — the catalog has
 * no meal-slot field (slice 1 is rule-based), so the name carries the signal.
 * At most `RECOMMENDATIONS_TIME_PICK_MAX` items per window, ordered by name
 * ascending (code-unit order) for determinism.
 */
export const MORNING_KEYWORDS = [
  'کاپوچینو',
  'cappuccino',
  'کروسان',
  'croissant',
  'صبحانه',
  'breakfast',
] as const;

export const EVENING_KEYWORDS = ['دمنوش', 'herbal'] as const;

/**
 * Cap per time-of-day window; the merged list is capped separately.
 */
export const RECOMMENDATIONS_TIME_PICK_MAX = 3;

/**
 * Cap on the merged recommendation list.
 */
export const RECOMMENDATIONS_MAX_ITEMS = 10;

interface CatalogEntry {
  itemId: string;
  name: string;
}

function orderByNameAscending(entries: CatalogEntry[]): CatalogEntry[] {
  return [...entries].sort((left, right) =>
    left.name < right.name ? -1 : left.name > right.name ? 1 : 0,
  );
}

function matchesAnyKeyword(name: string, keywords: readonly string[]): boolean {
  const lowered = name.toLowerCase();
  return keywords.some((keyword) => lowered.includes(keyword.toLowerCase()));
}

/**
 * Rule-based recommendations over the menu catalog (slice 1).
 *
 * No login, no ownership: the device volunteers its local hour and the ids it
 * has already seen. Only `available` items participate; history ids absent
 * from the catalog (or unavailable) are dropped silently, never echoed.
 * `dwellSeconds` is informational and never affects the output.
 */
@Injectable()
export class RecommendationsService {
  constructor(private readonly prisma: PrismaService) {}

  async getRecommendations(
    query: GetRecommendationsDto,
  ): Promise<RecommendationsResponse> {
    const hour = query.hour;
    const history = query.history ?? [];

    // Resolve the menu scope first so an unknown/invalid menu is rejected
    // (translated 404) even when the rest of the query is empty.
    let resolvedMenuId: string | null = null;
    if (query.menuId || query.slug) {
      const menu = query.menuId
        ? await this.prisma.menu.findUnique({
            where: { id: query.menuId },
            select: { id: true },
          })
        : await this.prisma.menu.findUnique({
            where: { slug: query.slug as string },
            select: { id: true },
          });
      if (!menu) throw new NotFoundException('menu.menu_not_found');
      resolvedMenuId = menu.id;
    } else {
      // No scope: never scan the global catalog. Return an empty list.
      return { items: [] };
    }

    // Empty input short-circuits: no catalog read, no 500, just an empty list.
    if (hour === undefined && history.length === 0) {
      return { items: [] };
    }

    const catalog = await this.readAvailableCatalog(resolvedMenuId);
    const byId = new Map(catalog.map((entry) => [entry.itemId, entry]));

    // History repeats first, in the device's own order; unknown or
    // unavailable ids resolve to nothing and are dropped silently.
    const historyPicks: RecommendationItem[] = [];
    for (const itemId of history) {
      const entry = byId.get(itemId);
      if (entry) {
        historyPicks.push({ itemId, reason: 'history_repeat' });
      }
    }

    // Then the time-of-day window, if the device reported an hour for it.
    let timePicks: RecommendationItem[] = [];
    if (hour !== undefined) {
      const reason: RecommendationReason | null =
        hour >= RECOMMENDATIONS_MORNING_START &&
        hour <= RECOMMENDATIONS_MORNING_END
          ? 'morning_combo'
          : hour >= RECOMMENDATIONS_EVENING_START &&
              hour <= RECOMMENDATIONS_EVENING_END
            ? 'evening_drink'
            : null;
      if (reason !== null) {
        const keywords =
          reason === 'morning_combo' ? MORNING_KEYWORDS : EVENING_KEYWORDS;
        timePicks = orderByNameAscending(
          catalog.filter((entry) => matchesAnyKeyword(entry.name, keywords)),
        )
          .slice(0, RECOMMENDATIONS_TIME_PICK_MAX)
          .map((entry) => ({ itemId: entry.itemId, reason }));
      }
    }

    // Merge: history first, dedupe by itemId keeping the first occurrence
    // (so the history reason wins on overlap), capped at 10 total.
    const seen = new Set<string>();
    const items: RecommendationItem[] = [];
    for (const pick of [...historyPicks, ...timePicks]) {
      if (!seen.has(pick.itemId)) {
        seen.add(pick.itemId);
        items.push(pick);
        if (items.length >= RECOMMENDATIONS_MAX_ITEMS) break;
      }
    }
    return { items };
  }

  /**
   * The available catalog, reduced to the two fields the rule table needs.
   *
   * One read serves both the history resolution and the time-of-day scan, so
   * the merge never re-queries per id. The ids are UUID strings now, which is
   * exactly what the device's history carries.
   */
  private async readAvailableCatalog(menuId: string): Promise<CatalogEntry[]> {
    const rows = await this.prisma.item.findMany({
      where: { available: true, category: { menuId } },
      select: { id: true, name: true },
    });
    return rows.map((row) => ({ itemId: row.id, name: row.name }));
  }
}
