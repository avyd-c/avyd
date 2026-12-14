import { randomUUID } from 'crypto';
import {
  analyzeMenuEngineering,
  classifyMenuItem,
  medianOf,
  MENU_ENGINEERING_EXPLANATIONS,
  MENU_ENGINEERING_ROW_CAP,
  MenuEngineeringItemInput,
  MenuEngineeringSalesInput,
} from './menu-engineering';

function menuItem(
  price: number,
  unitCost: number | null,
  overrides: Partial<MenuEngineeringItemInput> = {},
): MenuEngineeringItemInput {
  return { id: randomUUID(), name: 'آیتم', price, unitCost, ...overrides };
}

function sold(
  menuItemId: string,
  unitsSold: number,
  revenue: number,
): MenuEngineeringSalesInput {
  return { menuItemId, unitsSold, revenue };
}

describe('medianOf', () => {
  it('returns zero for an empty list', () => {
    expect(medianOf([])).toBe(0);
  });

  it('returns the middle value for an odd count', () => {
    expect(medianOf([5, 1, 3])).toBe(3);
  });

  it('averages the two middle values for an even count', () => {
    expect(medianOf([4, 1, 3, 2])).toBe(2.5);
  });

  it('does not reorder the caller array', () => {
    const values = [3, 1, 2];
    medianOf(values);
    expect(values).toEqual([3, 1, 2]);
  });
});

describe('classifyMenuItem', () => {
  it('splits the four classes against the medians', () => {
    expect(classifyMenuItem(10, 50, 5, 40)).toBe('star');
    expect(classifyMenuItem(10, 30, 5, 40)).toBe('plowhorse');
    expect(classifyMenuItem(4, 50, 5, 40)).toBe('puzzle');
    expect(classifyMenuItem(4, 30, 5, 40)).toBe('dog');
  });

  it('counts a tie at the median as the high side', () => {
    expect(classifyMenuItem(5, 40, 5, 40)).toBe('star');
  });

  it('keeps a tie at a zero median low - nothing sold, nothing earned', () => {
    expect(classifyMenuItem(0, 0, 0, 0)).toBe('dog');
  });

  it('still ranks the best of a negative-margin menu as high margin', () => {
    // Medians are relative thresholds: -5 is the best of [-10, -5].
    expect(classifyMenuItem(1, -5, 1, -5)).toBe('star');
    expect(classifyMenuItem(1, -10, 1, -5)).toBe('plowhorse');
    expect(classifyMenuItem(0, -10, 1, -5)).toBe('dog');
  });
});

describe('analyzeMenuEngineering', () => {
  describe('margin math', () => {
    it('computes the absolute and percent margin from the live price and the recipe cost', () => {
      const item = menuItem(100, 40);

      const result = analyzeMenuEngineering([item], []);

      expect(result.rows[0]).toMatchObject({
        sellingPrice: 100,
        unitCost: 40,
        costKnown: true,
        margin: 60,
        marginPercent: 60,
      });
    });

    it('rounds a fractional cost to two decimals and the percent to one', () => {
      const item = menuItem(3, 1);

      const result = analyzeMenuEngineering([item], []);

      // 3 - 1 = 2; 2 / 3 * 100 = 66.666…
      expect(result.rows[0]).toMatchObject({
        margin: 2,
        marginPercent: 66.7,
      });
    });

    it('rounds a float recipe cost instead of leaking binary noise', () => {
      const item = menuItem(100, 33.333);

      const result = analyzeMenuEngineering([item], []);

      expect(result.rows[0].margin).toBe(66.67);
      expect(result.rows[0].marginPercent).toBe(66.7);
    });

    it('reports a zero percent for a free item instead of dividing by zero', () => {
      const result = analyzeMenuEngineering([menuItem(0, 0)], []);

      expect(result.rows[0]).toMatchObject({ margin: 0, marginPercent: 0 });
    });

    it('keeps a negative margin negative', () => {
      const result = analyzeMenuEngineering([menuItem(10, 15)], []);

      expect(result.rows[0]).toMatchObject({
        margin: -5,
        marginPercent: -50,
      });
    });

    it('falls back to a zero cost with costKnown false when there is no recipe', () => {
      const result = analyzeMenuEngineering([menuItem(120, null)], []);

      expect(result.rows[0]).toMatchObject({
        unitCost: 0,
        costKnown: false,
        // The margin is the price, explicitly flagged - never a guessed cost.
        margin: 120,
        marginPercent: 100,
      });
    });

    it('keeps a real zero recipe cost known', () => {
      const result = analyzeMenuEngineering([menuItem(50, 0)], []);

      expect(result.rows[0]).toMatchObject({ unitCost: 0, costKnown: true });
    });
  });

  describe('sales', () => {
    it('sums several sold rows of one item', () => {
      const item = menuItem(100, 40);

      const result = analyzeMenuEngineering(
        [item],
        [sold(item.id, 2, 200), sold(item.id, 3, 300)],
      );

      expect(result.rows[0]).toMatchObject({ unitsSold: 5, revenue: 500 });
    });

    it('ignores a sold line whose item no longer exists', () => {
      const item = menuItem(100, 40);

      const result = analyzeMenuEngineering(
        [item],
        [sold(randomUUID(), 9, 900), sold(item.id, 1, 100)],
      );

      expect(result.rows).toHaveLength(1);
      expect(result.rows[0]).toMatchObject({ unitsSold: 1, revenue: 100 });
    });

    it('keeps an unsold item in the matrix with zero totals', () => {
      const item = menuItem(100, 40);

      const result = analyzeMenuEngineering([item], []);

      expect(result.rows[0]).toMatchObject({ unitsSold: 0, revenue: 0 });
      expect(result.totalRows).toBe(1);
    });
  });

  describe('classification', () => {
    it('labels the four quadrants from the medians', () => {
      const items = [
        menuItem(100, 20, { name: 'A' }), // margin 80
        menuItem(100, 80, { name: 'B' }), // margin 20
        menuItem(100, 20, { name: 'C' }), // margin 80
        menuItem(100, 80, { name: 'D' }), // margin 20
      ];
      const sales = [
        sold(items[0].id, 10, 1000),
        sold(items[1].id, 10, 1000),
        sold(items[2].id, 1, 100),
        sold(items[3].id, 1, 100),
      ];

      const result = analyzeMenuEngineering(items, sales);

      // units median (1+10)/2 = 5.5; margin median (20+80)/2 = 50.
      expect(result.medianUnitsSold).toBe(5.5);
      expect(result.medianMargin).toBe(50);
      expect(
        result.rows.map((row) => [row.name, row.classification] as const),
      ).toEqual([
        ['A', 'star'],
        ['B', 'plowhorse'],
        ['C', 'puzzle'],
        ['D', 'dog'],
      ]);
    });

    it('labels a uniform menu as all stars (ties go high)', () => {
      const items = [menuItem(100, 40), menuItem(100, 40)];
      const sales = [sold(items[0].id, 5, 500), sold(items[1].id, 5, 500)];

      const result = analyzeMenuEngineering(items, sales);

      expect(result.rows.map((row) => row.classification)).toEqual([
        'star',
        'star',
      ]);
    });

    it('treats a zero popularity median as no popularity', () => {
      const cheap = menuItem(100, 90, { name: 'کم‌سود' }); // margin 10
      const rich = menuItem(100, 80, { name: 'پرسود' }); // margin 20

      const result = analyzeMenuEngineering([cheap, rich], []);

      // Nothing sold: median units is 0, so nobody is popular.
      expect(result.medianUnitsSold).toBe(0);
      expect(
        result.rows.map((row) => [row.name, row.classification] as const),
      ).toEqual([
        // margin median 15.
        ['پرسود', 'puzzle'],
        ['کم‌سود', 'dog'],
      ]);
    });

    it('keeps an unknown-cost row out of the margin median', () => {
      const cheap = menuItem(100, 90, { name: 'کم‌سود' }); // margin 10
      const rich = menuItem(100, 70, { name: 'پرسود' }); // margin 30
      const unknown = menuItem(1000, null, { name: 'بدون‌رسپی' });

      const withUnknown = analyzeMenuEngineering([cheap, rich, unknown], []);
      const knownOnly = analyzeMenuEngineering([cheap, rich], []);

      // Known margins are [10, 30] → median 20. Including the unknown row's
      // price-based 1000 would move it to 30 and change the threshold.
      expect(withUnknown.medianMargin).toBe(20);
      expect(withUnknown.medianMargin).toBe(knownOnly.medianMargin);

      const knownRows = withUnknown.rows.filter((row) => row.costKnown);
      const knownClasses = knownRows.map((row) => row.classification);
      // 10 < 20 → dog; 30 >= 20 → puzzle.
      expect(knownClasses).toEqual(['puzzle', 'dog']);
      expect(knownClasses).toEqual(
        knownOnly.rows.map((row) => row.classification),
      );

      // The unknown row is still reported, flagged as missing its cost.
      const unknownRow = withUnknown.rows.find((row) => !row.costKnown)!;
      expect(unknownRow.costKnown).toBe(false);
      expect(unknownRow.menuItemId).toBe(unknown.id);
    });

    it('attaches the documented Persian explanation of each class', () => {
      const items = [
        menuItem(100, 20, { name: 'A' }),
        menuItem(100, 80, { name: 'B' }),
        menuItem(100, 20, { name: 'C' }),
        menuItem(100, 80, { name: 'D' }),
      ];
      const sales = [
        sold(items[0].id, 10, 1000),
        sold(items[1].id, 10, 1000),
        sold(items[2].id, 1, 100),
        sold(items[3].id, 1, 100),
      ];

      const result = analyzeMenuEngineering(items, sales);

      const classes = result.rows.map((row) => row.classification);
      expect(new Set(classes)).toEqual(
        new Set(['star', 'plowhorse', 'puzzle', 'dog']),
      );
      for (const row of result.rows) {
        expect(row.explanation).toBe(
          MENU_ENGINEERING_EXPLANATIONS[row.classification],
        );
      }
    });
  });

  describe('empty data', () => {
    it('returns an empty matrix with zero medians when there are no items', () => {
      expect(analyzeMenuEngineering([], [])).toEqual({
        rows: [],
        totalRows: 0,
        truncated: false,
        medianUnitsSold: 0,
        medianMargin: 0,
      });
    });

    it('marks every row costKnown false when no item has a recipe', () => {
      const items = [menuItem(100, null), menuItem(150, null)];

      const result = analyzeMenuEngineering(items, []);

      const allCostUnknown = result.rows.every(
        (row) => row.costKnown === false,
      );
      const allZeroCost = result.rows.every((row) => row.unitCost === 0);
      expect(allCostUnknown).toBe(true);
      expect(allZeroCost).toBe(true);
      // No known margin at all: the threshold is 0, not a price.
      expect(result.medianMargin).toBe(0);
    });
  });

  describe('capping', () => {
    function manyItems(count: number) {
      return Array.from({ length: count }, (_, index) =>
        menuItem(100, 0, { name: `آیتم ${index}` }),
      );
    }

    it('caps the rows at the limit while totalRows counts the whole menu', () => {
      const items = manyItems(MENU_ENGINEERING_ROW_CAP + 1);
      const sales = items.map((item, index) =>
        sold(item.id, index + 1, (index + 1) * 100),
      );

      const result = analyzeMenuEngineering(items, sales);

      expect(result.rows).toHaveLength(MENU_ENGINEERING_ROW_CAP);
      expect(result.totalRows).toBe(MENU_ENGINEERING_ROW_CAP + 1);
      expect(result.truncated).toBe(true);
      // Highest revenue first; the weakest row is the one dropped.
      expect(result.rows[0].menuItemId).toBe(
        items[MENU_ENGINEERING_ROW_CAP].id,
      );
      expect(result.rows.some((row) => row.menuItemId === items[0].id)).toBe(
        false,
      );
    });

    it('is not truncated at exactly the limit', () => {
      const result = analyzeMenuEngineering(
        manyItems(MENU_ENGINEERING_ROW_CAP),
        [],
      );

      expect(result.rows).toHaveLength(MENU_ENGINEERING_ROW_CAP);
      expect(result.totalRows).toBe(MENU_ENGINEERING_ROW_CAP);
      expect(result.truncated).toBe(false);
    });

    it('computes the medians over the whole menu before the cap', () => {
      // 101 low-sellers (margin 10, revenue 100) and 100 best-sellers (margin
      // 20, revenue 1000). Ordered by revenue, the cap keeps every best-seller
      // and 100 low-sellers, so the CAPPED margin median would be 15; the
      // whole-menu median is the 101st value of 101x10 + 100x20, i.e. 10.
      const low = Array.from({ length: 101 }, () => menuItem(100, 90));
      const high = Array.from({ length: 100 }, () => menuItem(100, 80));
      const sales = [
        ...low.map((item) => sold(item.id, 1, 100)),
        ...high.map((item) => sold(item.id, 10, 1000)),
      ];

      const result = analyzeMenuEngineering([...low, ...high], sales);

      expect(result.rows).toHaveLength(MENU_ENGINEERING_ROW_CAP);
      expect(result.medianMargin).toBe(10);
      // Every surviving low-seller ties the whole-menu median and stays high.
      const survivors = result.rows.filter((row) => row.margin === 10);
      expect(survivors).toHaveLength(100);
      expect(survivors.every((row) => row.classification === 'star')).toBe(
        true,
      );
    });
  });

  describe('deterministic ordering', () => {
    it('breaks a revenue and units tie by name', () => {
      const first = menuItem(100, 0, { name: 'ب' });
      const second = menuItem(100, 0, { name: 'ا' });
      const sales = [sold(first.id, 1, 100), sold(second.id, 1, 100)];

      const result = analyzeMenuEngineering([first, second], sales);

      expect(result.rows.map((row) => row.name)).toEqual(['ا', 'ب']);
    });

    it('breaks a full tie by item id', () => {
      const lower = menuItem(100, 0, {
        id: '00000000-0000-4000-8000-000000000001',
        name: 'یکسان',
      });
      const higher = menuItem(100, 0, {
        id: '00000000-0000-4000-8000-000000000002',
        name: 'یکسان',
      });

      const result = analyzeMenuEngineering([higher, lower], []);

      expect(result.rows.map((row) => row.menuItemId)).toEqual([
        lower.id,
        higher.id,
      ]);
    });
  });
});
