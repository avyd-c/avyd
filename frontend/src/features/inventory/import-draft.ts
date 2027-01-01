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
  invalidRows: { row: number; message: string }[];
  invalidCount: number;
  truncated: number;
  fileName: string;
}

export const emptyImportDraft = (): ImportDraft => ({
  rows: [],
  invalidRows: [],
  invalidCount: 0,
  truncated: 0,
  fileName: "",
});

/**
 * Parse a picked CSV into the submit draft.
 *
 * Schema-invalid rows are dropped and counted, never posted: the backend
 * pipe is whitelist + forbidNonWhitelisted, so one bad row would reject the
 * whole batch instead of just itself. `invalidRows` keeps the first zod
 * issue per dropped candidate (1-based among the parsed candidate rows) so
 * the page can name the offending rows instead of only counting them.
 */
export function draftFromCsv(fileName: string, text: string): ImportDraft {
  const report = parseInventoryCsvReport(text);
  const rows: ImportInventoryRowValues[] = [];
  const invalidRows: { row: number; message: string }[] = [];
  report.rows.forEach((candidate, index) => {
    const parsed = importInventoryRowSchema.safeParse(candidate);
    if (parsed.success) rows.push(parsed.data);
    else
      invalidRows.push({
        row: index + 1,
        message: parsed.error.issues[0]?.message ?? "ردیف نامعتبر است",
      });
  });
  return {
    rows,
    invalidRows,
    invalidCount: invalidRows.length,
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
