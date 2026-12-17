import { PROFIT_LOSS_CSV_HEADER, buildProfitLossCsv } from './profit-loss-csv';
import type { ProfitLossReport } from './profit-loss';

function report(overrides: Partial<ProfitLossReport> = {}): ProfitLossReport {
  return {
    range: { from: '2026-01-10', to: '2026-01-12', days: 3 },
    revenue: 100_000,
    discounts: 10_000,
    refunds: 5_000,
    cogs: 20_000,
    grossProfit: 75_000,
    expenses: 15_000,
    netProfit: 60_000,
    cashFlow: { inflow: 100_000, outflow: 20_000, net: 80_000 },
    ...overrides,
  };
}

/** The document without its BOM and header line. */
function body(csv: string): string[] {
  return csv
    .replace(/^\uFEFF/, '')
    .split('\n')
    .slice(1)
    .filter(Boolean);
}

describe('buildProfitLossCsv', () => {
  it('prefixes the BOM and the documented header', () => {
    const csv = buildProfitLossCsv(report());

    expect(csv.startsWith(`\uFEFF${PROFIT_LOSS_CSV_HEADER}\n`)).toBe(true);
  });

  it('projects every figure as one section,metric,value row', () => {
    expect(body(buildProfitLossCsv(report()))).toEqual([
      'range,from,2026-01-10',
      'range,to,2026-01-12',
      'range,days,3',
      'profit_loss,revenue,100000',
      'profit_loss,discounts,10000',
      'profit_loss,refunds,5000',
      'profit_loss,cogs,20000',
      'profit_loss,gross_profit,75000',
      'profit_loss,expenses,15000',
      'profit_loss,net_profit,60000',
      'cash_flow,inflow,100000',
      'cash_flow,outflow,20000',
      'cash_flow,net,80000',
    ]);
  });

  it('quotes a field that carries a comma, doubling embedded quotes (RFC 4180)', () => {
    const csv = buildProfitLossCsv(
      report({
        range: { from: '2026-01-10, "copy"', to: '2026-01-12', days: 3 },
      }),
    );

    expect(body(csv)[0]).toBe('range,from,"2026-01-10, ""copy"""');
  });

  it('keeps a fractional COGS as its decimal text', () => {
    const csv = buildProfitLossCsv(report({ cogs: 0.3 }));

    expect(body(csv)).toContain('profit_loss,cogs,0.3');
  });

  it('keeps negative figures numeric instead of neutralizing them', () => {
    const csv = buildProfitLossCsv(
      report({
        netProfit: -3.5,
        cashFlow: { inflow: 0, outflow: 10, net: -10 },
      }),
    );

    expect(body(csv)).toContain('profit_loss,net_profit,-3.5');
    expect(body(csv)).toContain('cash_flow,net,-10');
  });

  it.each([
    ['=', "'=cmd"],
    ['+', "'+cmd"],
    ['-', "'-cmd"],
    ['@', "'@cmd"],
    ['\t', "'\tcmd"],
    // CR is also an RFC 4180 quoting trigger, so the neutralized cell is quoted.
    ['\r', `"'\rcmd"`],
  ])('defuses the %j range lead', (prefix, expected) => {
    const csv = buildProfitLossCsv(
      report({ range: { from: `${prefix}cmd`, to: '2026-01-12', days: 3 } }),
    );

    expect(body(csv)[0]).toBe(`range,from,${expected}`);
  });

  it('quotes a Persian range boundary with a comma, quote and newline', () => {
    const from = 'کافه "آوید", شعبه ۲\nتهران';
    const csv = buildProfitLossCsv(
      report({ range: { from, to: '2026-01-12', days: 3 } }),
    );

    expect(csv).toContain('range,from,"کافه ""آوید"", شعبه ۲\nتهران"');
  });

  it('keeps zero figures on the wire for a zeroed statement', () => {
    const csv = buildProfitLossCsv(
      report({
        range: { from: '2026-01-10', to: '2026-01-10', days: 1 },
        revenue: 0,
        discounts: 0,
        refunds: 0,
        cogs: 0,
        grossProfit: 0,
        expenses: 0,
        netProfit: 0,
        cashFlow: { inflow: 0, outflow: 0, net: 0 },
      }),
    );

    expect(body(csv)).toContain('profit_loss,net_profit,0');
    expect(body(csv)).toContain('cash_flow,net,0');
  });
});
