/**
 * CSV cell encoding shared by every export (customers, inventory, profit/loss).
 *
 * Two jobs, in this order:
 *
 * 1. Neutralize spreadsheet formulas (CWE-1236): a *string* starting with
 *    `=`, `+`, `-`, `@`, TAB or CR is prefixed with `'`, so Excel and
 *    LibreOffice read it as text instead of evaluating it. Numbers are exempt
 *    on purpose: a negative P&L figure must stay numeric.
 * 2. Quote per RFC 4180: a field containing a comma, quote, LF or CR is
 *    wrapped in quotes with its embedded quotes doubled.
 */

/** The leads a spreadsheet treats as the start of a formula. */
const FORMULA_LEAD = /^[=+\-@\t\r]/;

/** One CSV cell: neutralize a formula-shaped string, then quote it. */
export function toCsvField(value: unknown): string {
  const text = asText(value);
  const safe =
    typeof value === 'string' && FORMULA_LEAD.test(text) ? `'${text}` : text;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

function asText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (
    typeof value === 'number' ||
    typeof value === 'boolean' ||
    typeof value === 'bigint'
  ) {
    return String(value);
  }
  return JSON.stringify(value) ?? '';
}
