import { parseInventoryCsvReport } from "./import-csv";
import {
  importInventoryRowSchema,
  type ImportInventoryRowValues,
} from "./schemas";

/**
 * The parsed CSV batch waiting to be submitted, kept as one pure value.
 *
 * Four parallel `useState`s used to hold it, so a reset could forget one and
 * leave the batch (or the file name) behind after a successful import.
 */
export interface ImportDraft {
  rows: ImportInventoryRowValues[];
  invalidCount: number;
  truncated: number;
  fileName: string;
}

export const emptyImportDraft = (): ImportDraft => ({
  rows: [],
  invalidCount: 0,
  truncated: 0,
  fileName: "",
});

/**
 * Parse a picked CSV into the submit draft.
 *
 * Schema-invalid rows are dropped and counted, never posted: the backend
 * pipe is whitelist + forbidNonWhitelisted, so one bad row would reject the
 * whole batch instead of just itself.
 */
export function draftFromCsv(fileName: string, text: string): ImportDraft {
  const report = parseInventoryCsvReport(text);
  const rows: ImportInventoryRowValues[] = [];
  let invalidCount = 0;
  for (const candidate of report.rows) {
    const parsed = importInventoryRowSchema.safeParse(candidate);
    if (parsed.success) rows.push(parsed.data);
    else invalidCount += 1;
  }
  return {
    rows,
    invalidCount,
    truncated: report.truncated,
    fileName,
  };
}

/**
 * A successful import spends the batch: clearing the rows is what disables
 * «ثبت درون‌ریزی» and forces a fresh file, so the same batch cannot be posted
 * twice (duplicate items/stock). A failed import keeps the draft for a retry.
 */
export function draftAfterImport(
  draft: ImportDraft,
  succeeded: boolean
): ImportDraft {
  return succeeded ? emptyImportDraft() : draft;
}
