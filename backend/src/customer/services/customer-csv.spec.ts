import {
  CUSTOMER_CSV_BOM,
  CUSTOMER_CSV_HEADER,
  buildCustomerCsv,
  toCsvField,
  type CustomerCsvCustomer,
  type CustomerCsvDebt,
  type CustomerCsvOrder,
} from './customer-csv';

function customer(overrides: Partial<CustomerCsvCustomer> = {}) {
  return {
    id: 'c1',
    name: 'علی',
    phone: '09123456789',
    notes: '',
    createdAt: new Date('2026-01-01T10:00:00.000Z'),
    ...overrides,
  } satisfies CustomerCsvCustomer;
}

function order(overrides: Partial<CustomerCsvOrder> = {}): CustomerCsvOrder {
  return {
    id: 'o1',
    customerId: 'c1',
    orderNumber: 'A-1001',
    status: 'completed',
    createdAt: new Date('2026-01-02T10:00:00.000Z'),
    total: 250000,
    ...overrides,
  };
}

function debt(overrides: Partial<CustomerCsvDebt> = {}): CustomerCsvDebt {
  return { orderId: 'o1', total: 250000, paid: 100000, ...overrides };
}

/** Body lines, without the BOM-prefixed header. */
function body(csv: string): string[] {
  return csv
    .split('\n')
    .slice(1)
    .filter((line) => line !== '');
}

describe('toCsvField', () => {
  it('leaves plain Persian text untouched', () => {
    expect(toCsvField('آرد سفید')).toBe('آرد سفید');
  });

  it('quotes fields containing a comma', () => {
    expect(toCsvField('a,b')).toBe('"a,b"');
  });

  it('doubles embedded quotes and wraps the field', () => {
    expect(toCsvField('say "hi"')).toBe('"say ""hi"""');
  });

  it('quotes fields containing a line break', () => {
    expect(toCsvField('a\nb')).toBe('"a\nb"');
    expect(toCsvField('a\rb')).toBe('"a\rb"');
  });

  it('renders null and undefined as empty', () => {
    expect(toCsvField(null)).toBe('');
    expect(toCsvField(undefined)).toBe('');
  });

  it('neutralizes every spreadsheet formula prefix', () => {
    for (const prefix of ['=', '+', '-', '@', '\t']) {
      expect(toCsvField(`${prefix}cmd`)).toBe(`'${prefix}cmd`);
    }
    // CR doubles as a quoting trigger, so it is neutralized inside quotes.
    expect(toCsvField('\rcmd')).toBe(`"'\rcmd"`);
  });

  it('neutralizes a formula-shaped name and still quotes a Persian one', () => {
    expect(toCsvField('=HYPERLINK("http://x","y")')).toBe(
      `"'=HYPERLINK(""http://x"",""y"")"`,
    );
    expect(toCsvField('کافه "آوید", شعبه ۲\nتهران')).toBe(
      '"کافه ""آوید"", شعبه ۲\nتهران"',
    );
  });
});

describe('buildCustomerCsv', () => {
  it('starts with the BOM-prefixed exact header', () => {
    const csv = buildCustomerCsv({ customers: [], orders: [], debts: [] });

    expect(csv).toBe(`${CUSTOMER_CSV_BOM}${CUSTOMER_CSV_HEADER}\n`);
  });

  it('projects one row per order with its debt columns', () => {
    const csv = buildCustomerCsv({
      customers: [customer()],
      orders: [order()],
      debts: [debt()],
    });

    expect(body(csv)).toEqual([
      'c1,علی,09123456789,,A-1001,completed,2026-01-02T10:00:00.000Z,250000,250000,100000',
    ]);
  });

  it('keeps one empty row for a customer with no orders', () => {
    const csv = buildCustomerCsv({
      customers: [customer()],
      orders: [],
      debts: [],
    });

    // Ten columns: three customer values, then the empty notes cell and the
    // six empty order/debt cells.
    expect(body(csv)).toEqual([`c1,علی,09123456789${','.repeat(7)}`]);
  });

  it('leaves debt cells empty when the order has no ledger row', () => {
    const csv = buildCustomerCsv({
      customers: [customer()],
      orders: [order()],
      debts: [],
    });

    // Empty is not 0: a settled debt is 0/0, no debt row is a different fact.
    expect(body(csv)[0]).toBe(
      'c1,علی,09123456789,,A-1001,completed,2026-01-02T10:00:00.000Z,250000,,',
    );
  });

  it('groups by customer createdAt asc, then order', () => {
    const older = customer({
      id: 'c-old',
      createdAt: new Date('2025-01-01T00:00:00.000Z'),
    });
    const newer = customer({
      id: 'c-new',
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
    });

    const csv = buildCustomerCsv({
      customers: [newer, older],
      orders: [
        order({
          id: 'o-late',
          customerId: 'c-old',
          orderNumber: 'A-2',
          createdAt: new Date('2025-03-01T00:00:00.000Z'),
        }),
        order({
          id: 'o-early',
          customerId: 'c-old',
          orderNumber: 'A-1',
          createdAt: new Date('2025-02-01T00:00:00.000Z'),
        }),
      ],
      debts: [],
    });

    expect(body(csv).map((line) => line.split(',')[4])).toEqual([
      'A-1',
      'A-2',
      '',
    ]);
    expect(body(csv)[2].startsWith('c-new')).toBe(true);
  });

  it('quotes a name containing a comma and a quote', () => {
    const csv = buildCustomerCsv({
      customers: [customer({ name: 'کافه "آوید", شعبه ۲' })],
      orders: [],
      debts: [],
    });

    expect(body(csv)[0]).toContain('"کافه ""آوید"", شعبه ۲"');
  });

  it('neutralizes formula-shaped customer fields supplied by the public order endpoint', () => {
    const csv = buildCustomerCsv({
      customers: [
        customer({ name: '=HYPERLINK("http://x","y")', notes: '@SUM(1+1)' }),
      ],
      orders: [],
      debts: [],
    });

    // The leading apostrophe makes Excel/LibreOffice read the cell as text,
    // never as a formula.
    expect(body(csv)[0]).toBe(
      `c1,"'=HYPERLINK(""http://x"",""y"")",09123456789,'@SUM(1+1)${','.repeat(6)}`,
    );
  });

  it('ignores orders whose customer is not live', () => {
    const csv = buildCustomerCsv({
      customers: [customer()],
      orders: [
        order({ id: 'orphan', customerId: null }),
        order({ id: 'foreign', customerId: 'deleted-customer' }),
      ],
      debts: [],
    });

    // The customer still gets its empty row; no orphan order leaks in.
    expect(body(csv)).toEqual([`c1,علی,09123456789${','.repeat(7)}`]);
  });
});
