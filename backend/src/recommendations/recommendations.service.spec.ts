import { randomUUID } from 'crypto';
import { RecommendationsService } from './recommendations.service';

const MENU_ID = randomUUID();

/** One catalog row as the Prisma read returns it. */
function catalogItem(name: string, available = true) {
  return { id: randomUUID(), name, available };
}

/** `count` morning-keyword rows, so the cap and the dedupe can be seen. */
function breakfastCatalog(count: number) {
  const rows: ReturnType<typeof catalogItem>[] = [];
  for (let index = 0; index < count; index++) {
    rows.push(catalogItem(`صبحانه ${index}`));
  }
  return rows;
}

/**
 * The one catalog read, emulating `{ available: true }` so the spec can
 * assert the service scopes its read to available items.
 */
function itemFindMany(catalog: ReturnType<typeof catalogItem>[]) {
  return jest.fn(
    (args?: { where?: { available?: boolean } }): Promise<unknown[]> =>
      Promise.resolve(
        args?.where?.available === true
          ? catalog.filter((entry) => entry.available !== false)
          : catalog,
      ),
  );
}

function setup(catalog: ReturnType<typeof catalogItem>[] = []) {
  const item = { findMany: itemFindMany(catalog) };
  const menu = { findUnique: jest.fn().mockResolvedValue({ id: MENU_ID }) };
  const service = new RecommendationsService({ item, menu } as never);
  return { service, item, menu };
}

function idsOf(result: { items: { itemId: string }[] }) {
  return result.items.map((entry) => entry.itemId);
}

describe('RecommendationsService', () => {
  describe('getRecommendations', () => {
    it('returns available breakfast-keyword items with morning_combo at hour 8', async () => {
      const breakfast = catalogItem('کروسان صبحانه');
      const cappuccino = catalogItem('Cappuccino Special');
      const plain = catalogItem('چلوکباب');
      const { service } = setup([plain, breakfast, cappuccino]);

      const result = await service.getRecommendations({
        menuId: MENU_ID,
        hour: 8,
      } as never);

      expect(idsOf(result)).toEqual([cappuccino.id, breakfast.id]);
      expect(result.items).toEqual([
        { itemId: cappuccino.id, reason: 'morning_combo' },
        { itemId: breakfast.id, reason: 'morning_combo' },
      ]);
    });

    it('returns herbal-keyword items with evening_drink at hour 19', async () => {
      const herbal = catalogItem('دمنوش آرامش');
      const tea = catalogItem('Herbal Tea Pot');
      const burger = catalogItem('برگر');
      const { service } = setup([burger, herbal, tea]);

      const result = await service.getRecommendations({
        menuId: MENU_ID,
        hour: 19,
      } as never);

      expect(result.items).toEqual([
        { itemId: tea.id, reason: 'evening_drink' },
        { itemId: herbal.id, reason: 'evening_drink' },
      ]);
    });

    it('returns only the known history id with history_repeat and drops the unknown one', async () => {
      const known = catalogItem('برگر');
      const unknownId = randomUUID();
      const { service, item } = setup([known]);

      const result = await service.getRecommendations({
        menuId: MENU_ID,
        history: [known.id, unknownId],
      } as never);

      expect(result.items).toEqual([
        { itemId: known.id, reason: 'history_repeat' },
      ]);
      // The unknown id is never echoed back.
      expect(idsOf(result)).not.toContain(unknownId);
      expect(item.findMany).toHaveBeenCalled();
    });

    it('returns an empty list for an empty query without touching the catalog', async () => {
      const { service, item } = setup([]);

      const result = await service.getRecommendations({} as never);

      expect(result).toEqual({ items: [] });
      expect(item.findMany).not.toHaveBeenCalled();
    });

    it('excludes unavailable items from history repeats and time-of-day picks', async () => {
      const hiddenBreakfast = catalogItem('صبحانه ویژه', false);
      const hiddenHistory = catalogItem('برگر', false);
      const visible = catalogItem('Cappuccino');
      const { service, item } = setup([
        hiddenBreakfast,
        hiddenHistory,
        visible,
      ]);

      const fromHistory = await service.getRecommendations({
        menuId: MENU_ID,
        history: [hiddenHistory.id],
      } as never);
      expect(fromHistory).toEqual({ items: [] });

      const morning = await service.getRecommendations({
        menuId: MENU_ID,
        hour: 8,
      } as never);
      expect(morning.items).toEqual([
        { itemId: visible.id, reason: 'morning_combo' },
      ]);
      expect(idsOf(morning)).not.toContain(hiddenBreakfast.id);
      // The one catalog read is scoped to the fields the rule table reads.
      expect(item.findMany).toHaveBeenCalledWith({
        where: { available: true, category: { menuId: MENU_ID } },
        select: { id: true, name: true },
      });
    });

    it('ignores dwellSeconds: the same input yields the same output', async () => {
      const breakfast = catalogItem('Breakfast Plate');
      const first = setup([breakfast]);
      const second = setup([breakfast]);

      const without = await first.service.getRecommendations({
        menuId: MENU_ID,
        hour: 8,
      } as never);
      const withDwell = await second.service.getRecommendations({
        menuId: MENU_ID,
        hour: 8,
        dwellSeconds: 120,
      } as never);

      expect(withDwell).toEqual(without);
    });

    it('ranks history repeats first, dedupes by itemId, and caps at 10 total', async () => {
      // 12 known available items; history names one that also matches the
      // morning rule, so the dedupe keeps the history_repeat occurrence first.
      const catalog = breakfastCatalog(12);
      const historyIds = catalog.map((entry) => entry.id);
      const { service } = setup(catalog);

      const result = await service.getRecommendations({
        menuId: MENU_ID,
        hour: 8,
        history: historyIds,
      } as never);

      expect(result.items).toHaveLength(10);
      expect(result.items[0]).toEqual({
        itemId: historyIds[0],
        reason: 'history_repeat',
      });
      // Every history id appears once, with the history reason winning.
      expect(idsOf(result)).toEqual(historyIds.slice(0, 10));
      expect(
        result.items.every((entry) => entry.reason === 'history_repeat'),
      ).toBe(true);
    });

    it('returns an empty list for an hour outside both windows with no history', async () => {
      const breakfast = catalogItem('صبحانه');
      const herbal = catalogItem('دمنوش');
      const { service } = setup([breakfast, herbal]);

      const result = await service.getRecommendations({
        menuId: MENU_ID,
        hour: 14,
      } as never);

      expect(result).toEqual({ items: [] });
    });
  });
});
