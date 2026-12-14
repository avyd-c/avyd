/**
 * The dining-room map's pure view logic: one occupancy classification per
 * table, its Persian text label and tone, and the floor-section grouping.
 *
 * `occupied` wins over `reserved` on purpose: a table with an open order is
 * busy now, whatever booking also covers the moment. `reserved` is still an
 * additive backend flag, never another meaning of `occupied`.
 */
import type { DsTone } from "@/libs/ds";
import { formatNumber } from "@/libs/price";
import type { FloorSectionType, TableType } from "./types";

export type Occupancy = "occupied" | "reserved" | "free";

/** The bucket id the map uses for tables with no (or a stale) floor section. */
export const UNGROUPED_SECTION_ID = "ungrouped";
export const UNGROUPED_SECTION_NAME = "بدون بخش";

export function occupancyOf(
  table: Pick<TableType, "occupied" | "reserved">
): Occupancy {
  if (table.occupied) return "occupied";
  if (table.reserved) return "reserved";
  return "free";
}

/** Always a TEXT label beside the colour, never colour alone. */
export const OCCUPANCY_LABEL: Record<Occupancy, string> = {
  occupied: "اشغال",
  reserved: "رزرو",
  free: "آزاد",
};

export const OCCUPANCY_TONE: Record<Occupancy, DsTone> = {
  occupied: "danger",
  reserved: "warning",
  free: "success",
};

/** One line of context under the badge. */
export function occupancyDetail(table: TableType): string {
  if (!table.isActive) return "این میز غیرفعال است و سفارش جدید نمی‌پذیرد.";
  if (table.occupied) {
    return `${formatNumber(table.activeOrderCount)} سفارش فعال روی این میز`;
  }
  if (table.reserved) return "رزرو فعال در بازه جاری";
  return "بدون سفارش فعال";
}

export interface TableSectionGroup {
  /** A floor-section id, or `UNGROUPED_SECTION_ID`. */
  id: string;
  name: string;
  sortOrder: number;
  tables: TableType[];
}

/**
 * Tables grouped by floor section, sections ordered by `sortOrder` then name.
 *
 * Every section is kept, even an empty one: the map is also where a new table
 * is filed, so an empty section must still be visible (with its add action).
 * Tables whose `floorSectionId` no longer exists fall into the trailing
 * «بدون بخش» bucket instead of disappearing. Tables inside a group are sorted
 * by label with numeric collation («میز ۲» before «میز ۱۰»).
 */
export function groupTablesByFloorSection(
  tables: TableType[],
  sections: FloorSectionType[]
): TableSectionGroup[] {
  const byId = new Map<string, TableSectionGroup>();
  for (const section of sections) {
    byId.set(section._id, {
      id: section._id,
      name: section.name,
      sortOrder: section.sortOrder,
      tables: [],
    });
  }

  const ungrouped: TableSectionGroup = {
    id: UNGROUPED_SECTION_ID,
    name: UNGROUPED_SECTION_NAME,
    sortOrder: Number.MAX_SAFE_INTEGER,
    tables: [],
  };

  for (const table of tables) {
    const group = table.floorSectionId
      ? byId.get(table.floorSectionId)
      : undefined;
    (group ?? ungrouped).tables.push(table);
  }

  const collator = new Intl.Collator("fa", { numeric: true });
  for (const group of byId.values()) {
    group.tables.sort((a, b) => collator.compare(a.label, b.label));
  }
  ungrouped.tables.sort((a, b) => collator.compare(a.label, b.label));

  const groups = [...byId.values()].sort(
    (a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, "fa")
  );
  if (ungrouped.tables.length > 0) groups.push(ungrouped);
  return groups;
}
