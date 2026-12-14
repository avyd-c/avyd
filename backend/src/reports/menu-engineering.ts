/**
 * Pure menu-engineering analysis behind `ReportsService.getMenuEngineering`
 * (#283, slice A of #213).
 *
 * No Nest and no Prisma here: the repository supplies the owner's items, the
 * window's sold totals and the recorded recipe costs, and this module reduces
 * them to the classic four-way matrix. Every figure is an AGGREGATE per menu
 * item - no order, customer or employee row ever reaches this file - so the
 * result carries no customer PII.
 */

/** The four matrix classes, in wire order. No TS enum, per the backend rules. */
export const MENU_ENGINEERING_CLASSES = [
  'star',
  'plowhorse',
  'puzzle',
  'dog',
] as const;
export type MenuEngineeringClass = (typeof MENU_ENGINEERING_CLASSES)[number];

/** Hard cap on the rows one report returns; `totalRows` still counts them all. */
export const MENU_ENGINEERING_ROW_CAP = 200;

/**
 * Assistant-facing Persian explanation per class.
 *
 * Deliberately a documented mapping, not i18n catalogue keys: these strings
 * explain tool output to the model (and through it to the owner), they are
 * never thrown as an exception, and the `reports` i18n namespace is a
 * single-owner hot-spot. Promote them to `reports.json` if they ever reach the
 * wire as an error or a UI message.
 */
export const MENU_ENGINEERING_EXPLANATIONS: Record<
  MenuEngineeringClass,
  string
> = {
  star: 'ستاره: هم پرفروش است و هم حاشیه سود خوبی دارد؛ جایگاه آن را در منو حفظ کنید.',
  plowhorse:
    'اسب کار: پرفروش است اما حاشیه سود کمی دارد؛ قیمت یا هزینه مواد آن را بازبینی کنید.',
  puzzle:
    'معما: حاشیه سود خوبی دارد اما کم فروش می‌رود؛ آن را بیشتر معرفی کنید.',
  dog: 'سگ: هم کم‌فروش است و هم حاشیه سود کمی دارد؛ حذف یا بازطراحی آن را بررسی کنید.',
};

/** One menu item as the analysis sees it: live price plus recipe unit cost. */
export interface MenuEngineeringItemInput {
  id: string;
  name: string;
  /** Current menu price, Toman. */
  price: number;
  /** Recipe cost of one unit; `null` when the item has no active recipe. */
  unitCost: number | null;
}

/** One item's sold totals in the window, already aggregated. */
export interface MenuEngineeringSalesInput {
  menuItemId: string;
  unitsSold: number;
  revenue: number;
}

/** One row of the matrix. Aggregate item data only. */
export interface MenuEngineeringRow {
  menuItemId: string;
  name: string;
  /** Current menu price, Toman. */
  sellingPrice: number;
  /** Recipe unit cost; `0` when `costKnown` is false. */
  unitCost: number;
  /**
   * False when the item has no active recipe: its margin is the price, not a
   * real profit, and callers must say so instead of trusting the number.
   */
  costKnown: boolean;
  /** `sellingPrice - unitCost`, two decimals. */
  margin: number;
  /** `margin / sellingPrice * 100`, one decimal; `0` for a free item. */
  marginPercent: number;
  unitsSold: number;
  revenue: number;
  classification: MenuEngineeringClass;
  /** Persian one-liner from `MENU_ENGINEERING_EXPLANATIONS`. */
  explanation: string;
}

/** The matrix plus the medians it was classified against. */
export interface MenuEngineeringAnalysis {
  rows: MenuEngineeringRow[];
  /** Every analyzed item, before the cap. */
  totalRows: number;
  /** True when the cap dropped rows. */
  truncated: boolean;
  /** Median units sold across every analyzed item. */
  medianUnitsSold: number;
  /** Median unit margin across every analyzed item. */
  medianMargin: number;
}

/** The matrix plus the effective window it was read over. */
export interface MenuEngineeringReport extends MenuEngineeringAnalysis {
  /**
   * Effective window as local `YYYY-MM-DD` day keys after the reports clamp:
   * a bare date and a noon instant of the same day echo identically.
   */
  range: { from: string; to: string; days: number };
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

function roundPercent(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * Statistical median; `0` for an empty list. An even count averages the two
 * middle values, so a two-item menu splits exactly between them.
 */
export function medianOf(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[middle];
  return (sorted[middle - 1] + sorted[middle]) / 2;
}

/**
 * Whether a metric is on the HIGH side of its median.
 *
 * Ties go to the high side (`>=`) so a uniform menu never labels every item a
 * dog. A zero median means there is nothing to be above - no sale and no
 * margin at all - so a tie at zero stays low.
 */
function isHigh(value: number, median: number): boolean {
  if (median === 0) return value > 0;
  return value >= median;
}

/** The classic four-way split; the medians are the thresholds. */
export function classifyMenuItem(
  unitsSold: number,
  margin: number,
  medianUnitsSold: number,
  medianMargin: number,
): MenuEngineeringClass {
  const popular = isHigh(unitsSold, medianUnitsSold);
  const profitable = isHigh(margin, medianMargin);
  if (popular && profitable) return 'star';
  if (popular) return 'plowhorse';
  if (profitable) return 'puzzle';
  return 'dog';
}

/**
 * Deterministic wire order: highest revenue first, then units, then name and
 * id as the stable tie-breakers. Unsold rows therefore sink to the bottom and
 * the cap always drops the least interesting rows, never a random subset.
 */
function compareRows(
  left: MenuEngineeringRow,
  right: MenuEngineeringRow,
): number {
  if (left.revenue !== right.revenue) return right.revenue - left.revenue;
  if (left.unitsSold !== right.unitsSold) {
    return right.unitsSold - left.unitsSold;
  }
  if (left.name !== right.name) return left.name < right.name ? -1 : 1;
  if (left.menuItemId === right.menuItemId) return 0;
  return left.menuItemId < right.menuItemId ? -1 : 1;
}

/** One item's sold totals, summed across every sales row. */
type SoldTotals = { unitsSold: number; revenue: number };

/**
 * Reduce one window's items and sales to the matrix.
 *
 * Rules, in one place:
 * - a sold line with no matching menu item (the item was deleted) is ignored:
 *   there is nothing to classify or price;
 * - several sales rows for one item are summed, so the caller may pass
 *   per-day or per-order lines without changing the result;
 * - an item with no recipe keeps `costKnown: false` and a zero cost: the
 *   margin is then the price, explicitly flagged, never a guessed cost;
 * - classification is RELATIVE: the popularity median is computed over every
 *   analyzed item (including unsold ones) BEFORE the cap, so truncating the
 *   list never changes a surviving row's class;
 * - the MARGIN median only uses rows whose cost is known: an unknown-cost
 *   row's margin is its price, and letting it in would move the threshold for
 *   items whose margin is real. With no known cost at all it is 0.
 */
export function analyzeMenuEngineering(
  items: readonly MenuEngineeringItemInput[],
  sales: readonly MenuEngineeringSalesInput[],
): MenuEngineeringAnalysis {
  const soldByItem = new Map<string, SoldTotals>();
  for (const line of sales) {
    const current = soldByItem.get(line.menuItemId) ?? {
      unitsSold: 0,
      revenue: 0,
    };
    current.unitsSold += line.unitsSold;
    current.revenue += line.revenue;
    soldByItem.set(line.menuItemId, current);
  }

  const measured = items.map((item) => {
    const sold = soldByItem.get(item.id);
    const costKnown = item.unitCost !== null;
    const unitCost = item.unitCost ?? 0;
    const margin = roundMoney(item.price - unitCost);
    return {
      item,
      unitsSold: sold?.unitsSold ?? 0,
      revenue: sold?.revenue ?? 0,
      unitCost,
      costKnown,
      margin,
      marginPercent:
        item.price > 0 ? roundPercent((margin / item.price) * 100) : 0,
    };
  });

  const medianUnitsSold = medianOf(measured.map((row) => row.unitsSold));
  // Known-cost rows only: a recipe-less row's margin is its price, and one
  // expensive unknown item must not move the threshold for real margins.
  const medianMargin = medianOf(
    measured.filter((row) => row.costKnown).map((row) => row.margin),
  );

  const rows: MenuEngineeringRow[] = measured.map((row) => {
    const classification = classifyMenuItem(
      row.unitsSold,
      row.margin,
      medianUnitsSold,
      medianMargin,
    );
    return {
      menuItemId: row.item.id,
      name: row.item.name,
      sellingPrice: row.item.price,
      unitCost: row.unitCost,
      costKnown: row.costKnown,
      margin: row.margin,
      marginPercent: row.marginPercent,
      unitsSold: row.unitsSold,
      revenue: row.revenue,
      classification,
      explanation: MENU_ENGINEERING_EXPLANATIONS[classification],
    };
  });

  rows.sort(compareRows);
  const totalRows = rows.length;
  const capped = rows.slice(0, MENU_ENGINEERING_ROW_CAP);
  return {
    rows: capped,
    totalRows,
    truncated: capped.length < totalRows,
    medianUnitsSold,
    medianMargin,
  };
}
