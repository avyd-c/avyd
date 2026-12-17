/**
 * CSV helpers for the inventory export (#113). Pure functions, no Nest
 * dependencies — the service streams them row by row so an export never
 * loads the whole collection into memory.
 *
 * The leading BOM (`\uFEFF`) is deliberate: Excel on Windows misdetects a
 * BOM-less UTF-8 file and renders Persian names as mojibake. Plain-text
 * readers ignore the BOM.
 */
import { toCsvField } from '../../common/utils/csv';

export const INVENTORY_CSV_BOM = '\uFEFF';

export const INVENTORY_CSV_HEADER =
  'id,name,baseUnit,currentStock,minStock,lowStock';

/** The only fields the export reads — never a whole document. */
export interface InventoryCsvItem {
  _id: unknown;
  name: unknown;
  baseUnit: unknown;
  currentStock: unknown;
  minStock: unknown;
}

/**
 * Kept exported from here for existing importers (the profit/loss export
 * reuses it): the cell encoding (formula neutralization + RFC 4180 quoting)
 * now lives in the shared `common/utils/csv.ts`.
 */
export { toCsvField };

function asId(id: unknown): string {
  if (typeof id === 'string') return id;
  if (
    typeof id === 'object' &&
    id !== null &&
    'toHexString' in id &&
    typeof (id as { toHexString: unknown }).toHexString === 'function'
  ) {
    return (id as { toHexString: () => string }).toHexString();
  }
  return '';
}

function asNumber(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

/** One item as a header-ordered CSV line (no trailing newline). */
export function toInventoryCsvRow(item: InventoryCsvItem): string {
  const current = asNumber(item.currentStock);
  const minimum = asNumber(item.minStock);
  return [
    toCsvField(asId(item._id)),
    toCsvField(item.name),
    toCsvField(item.baseUnit),
    toCsvField(current),
    toCsvField(minimum),
    toCsvField(current <= minimum),
  ].join(',');
}

/**
 * Header plus one line per item, lazily. The caller hands a paged async
 * iterable (or a plain array) and pulls — nothing is buffered beyond the row
 * being written. `for await` accepts both, which is what the specs feed it.
 */
export async function* exportInventoryRows(
  items: AsyncIterable<InventoryCsvItem> | Iterable<InventoryCsvItem>,
): AsyncGenerator<string> {
  yield `${INVENTORY_CSV_BOM}${INVENTORY_CSV_HEADER}\n`;
  for await (const item of items) {
    yield `${toInventoryCsvRow(item)}\n`;
  }
}
