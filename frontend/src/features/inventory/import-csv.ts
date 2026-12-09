import type { ImportInventoryRowValues } from "./schemas";

/** Backend cap: at most 40 rows per POST /inventory/import. */
export const IMPORT_CSV_MAX_ROWS = 40;

const KNOWN_HEADERS = [
  "itemId",
  "name",
  "unit",
  "minStock",
  "minStockUnit",
  "description",
  "allowNegative",
] as const;

/**
 * Split one CSV line on commas, honouring double-quoted cells
 * (`"a, b"` stays one cell, `""` is an escaped quote).
 */
function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      cells.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  cells.push(current);
  return cells;
}

function parseAllowNegative(value: string): boolean | undefined {
  const normalized = value.trim().toLowerCase();
  if (normalized === "true" || normalized === "1") return true;
  if (normalized === "false" || normalized === "0") return false;
  return undefined;
}

/**
 * Parse the inventory import CSV into exact backend rows.
 *
 * Expected header (any column order, extra columns ignored):
 * `itemId,name,unit,minStock,minStockUnit,description,allowNegative`
 *
 * Trims every cell, skips fully-empty lines, caps at 40 data rows.
 * Only known fields are ever set, so the result posts verbatim to
 * POST /inventory/import (whitelist pipe safe).
 */
export function parseInventoryCsv(text: string): ImportInventoryRowValues[] {
  return parseInventoryCsvReport(text).rows;
}

export interface InventoryCsvReport {
  rows: ImportInventoryRowValues[];
  /** Non-empty data lines seen after the header (before the 40-row cap). */
  total: number;
  /** Rows dropped by the 40-row cap (total - rows.length, floor 0). */
  truncated: number;
}

/** Same as parseInventoryCsv but also reports the truncation count. */
export function parseInventoryCsvReport(text: string): InventoryCsvReport {
  const lines = text.split(/\r?\n/);
  let headerIndex = -1;
  let headerMap = new Map<string, number>();
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].trim() === "") continue;
    headerMap = new Map<string, number>(
      splitCsvLine(lines[i]).map(
        (cell, index): [string, number] => [cell.trim(), index]
      )
    );
    headerIndex = i;
    break;
  }
  if (headerIndex === -1) return { rows: [], total: 0, truncated: 0 };

  const dataLines: string[] = [];
  for (let i = headerIndex + 1; i < lines.length; i += 1) {
    if (lines[i].trim() === "") continue;
    const cells = splitCsvLine(lines[i]);
    const cell = (header: string): string => {
      const index = headerMap.get(header);
      if (index === undefined) return "";
      return (cells[index] ?? "").trim();
    };
    let hasValue = false;
    for (const header of KNOWN_HEADERS) {
      if (cell(header) !== "") {
        hasValue = true;
        break;
      }
    }
    if (hasValue) dataLines.push(lines[i]);
  }
  const total = dataLines.length;

  const rows: ImportInventoryRowValues[] = [];
  for (let i = 0; i < dataLines.length; i += 1) {
    if (rows.length >= IMPORT_CSV_MAX_ROWS) break;
    const line = dataLines[i];
    const cells = splitCsvLine(line);
    const cell = (header: string): string => {
      const index = headerMap.get(header);
      if (index === undefined) return "";
      return (cells[index] ?? "").trim();
    };

    const record: Record<string, string> = {};
    for (const header of KNOWN_HEADERS) {
      const value = cell(header);
      if (value !== "") record[header] = value;
    }
    if (Object.keys(record).length === 0) continue;

    const row: ImportInventoryRowValues = {
      name: record.name ?? "",
      unit: (record.unit ?? "") as ImportInventoryRowValues["unit"],
    };
    const itemId = record.itemId;
    if (itemId !== undefined && itemId !== "") row.itemId = itemId;
    const minStockRaw = record.minStock;
    if (minStockRaw !== undefined && minStockRaw !== "") {
      const parsed = Number(minStockRaw);
      if (Number.isFinite(parsed)) row.minStock = parsed;
    }
    const minStockUnit = record.minStockUnit;
    if (minStockUnit !== undefined && minStockUnit !== "") {
      row.minStockUnit =
        minStockUnit as ImportInventoryRowValues["minStockUnit"];
    }
    const description = record.description;
    if (description !== undefined && description !== "")
      row.description = description;
    const allowNegativeRaw = record.allowNegative;
    if (allowNegativeRaw !== undefined && allowNegativeRaw !== "") {
      const parsed = parseAllowNegative(allowNegativeRaw);
      if (parsed !== undefined) row.allowNegative = parsed;
    }
    rows.push(row);
  }
  return { rows, total, truncated: Math.max(0, total - rows.length) };
}
