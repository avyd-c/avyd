/**
 * CSV export for the reports page.
 *
 * `toCsv` is the whole testable rule: a UTF-8 BOM (so Excel opens the Persian
 * headers correctly), CRLF row endings, and RFC 4180 quoting — a cell that
 * contains a quote, comma or line break is wrapped and its quotes doubled.
 * Numbers are written as-is, never formatted with Persian digits, because a
 * spreadsheet has to read them back as numbers.
 *
 * `downloadCsv` is the tiny DOM side effect around it; it is not unit-tested
 * (there is no DOM environment in this package, by design).
 */

const BOM = "\uFEFF";
const CRLF = "\r\n";

/**
 * Quote one cell only when RFC 4180 requires it, and defuse a string that a
 * spreadsheet would treat as a formula (`=`, `+`, `-`, `@`, tab, CR). Numbers
 * stay numeric — `-3.5` must remain a number, not `'-3.5`.
 */
function csvCell(value: string | number): string {
  let text = String(value);
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

/**
 * Serialise rows to a CSV document. Every row ends with CRLF (including the
 * last one), and the document starts with a BOM.
 */
export function toCsv(rows: (string | number)[][]): string {
  const body = rows
    .map((row) => row.map((cell) => csvCell(cell)).join(","))
    .join(CRLF);
  return `${BOM}${body}${rows.length > 0 ? CRLF : ""}`;
}

/**
 * Trigger a browser download of `rows`. Guarded for the server so a stray
 * import can never touch `document` during SSR.
 */
export function downloadCsv(
  filename: string,
  rows: (string | number)[][]
): void {
  if (typeof window === "undefined") return;

  const blob = new Blob([toCsv(rows)], {
    type: "text/csv;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
