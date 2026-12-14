/**
 * CSV projection of the profit-and-loss statement (#272).
 *
 * Pure functions, no Nest: the controller owns the reply and only sends what
 * this file builds. Quoting and the leading BOM are the inventory export's
 * helpers (`toCsvField`, `INVENTORY_CSV_BOM`) reused verbatim: RFC 4180
 * quoting survives a spreadsheet round-trip, and Excel on Windows misdetects
 * a BOM-less UTF-8 file.
 */
import {
  INVENTORY_CSV_BOM,
  toCsvField,
} from '../inventory/services/inventory-csv.service';
import type { ProfitLossReport } from './profit-loss';

/** Documented header: every row is `section,metric,value`. */
export const PROFIT_LOSS_CSV_HEADER = 'section,metric,value';

/** One `section,metric,value` row before quoting. */
type ProfitLossCsvRow = [
  section: string,
  metric: string,
  value: string | number,
];

/**
 * The whole statement as one CSV document.
 *
 * `range` first so the file is self-describing, then every P&L figure, then
 * the cash-flow block. The row order is the contract documented beside
 * `PROFIT_LOSS_CSV_HEADER`; snake_case metric names are stable identifiers,
 * never translated.
 */
export function buildProfitLossCsv(report: ProfitLossReport): string {
  const rows: ProfitLossCsvRow[] = [
    ['range', 'from', report.range.from],
    ['range', 'to', report.range.to],
    ['range', 'days', report.range.days],
    ['profit_loss', 'revenue', report.revenue],
    ['profit_loss', 'discounts', report.discounts],
    ['profit_loss', 'refunds', report.refunds],
    ['profit_loss', 'cogs', report.cogs],
    ['profit_loss', 'gross_profit', report.grossProfit],
    ['profit_loss', 'expenses', report.expenses],
    ['profit_loss', 'net_profit', report.netProfit],
    ['cash_flow', 'inflow', report.cashFlow.inflow],
    ['cash_flow', 'outflow', report.cashFlow.outflow],
    ['cash_flow', 'net', report.cashFlow.net],
  ];

  const lines = rows
    .map(([section, metric, value]) =>
      [toCsvField(section), toCsvField(metric), toCsvField(value)].join(','),
    )
    .join('\n');
  return `${INVENTORY_CSV_BOM}${PROFIT_LOSS_CSV_HEADER}\n${lines}\n`;
}
