import {
  INVENTORY_CSV_BOM,
  INVENTORY_CSV_HEADER,
  exportInventoryRows,
  toCsvField,
  toInventoryCsvRow,
  type InventoryCsvItem,
} from './inventory-csv.service';

function item(overrides: Partial<InventoryCsvItem> = {}): InventoryCsvItem {
  return {
    _id: 'abc123',
    name: 'Flour',
    baseUnit: 'g',
    currentStock: 5000,
    minStock: 1000,
    ...overrides,
  };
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

  it('quotes fields containing a newline', () => {
    expect(toCsvField('a\nb')).toBe('"a\nb"');
  });

  it('quotes fields containing a bare carriage return', () => {
    expect(toCsvField('a\rb')).toBe('"a\rb"');
  });

  it('renders null and undefined as empty', () => {
    expect(toCsvField(null)).toBe('');
    expect(toCsvField(undefined)).toBe('');
  });

  it('stringifies numbers as-is', () => {
    expect(toCsvField(5000)).toBe('5000');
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
    expect(toCsvField('آرد, "سفید"\nخط')).toBe('"آرد, ""سفید""\nخط"');
  });

  it('keeps a negative number numeric: only strings are neutralized', () => {
    expect(toCsvField(-3.5)).toBe('-3.5');
  });
});

describe('toInventoryCsvRow', () => {
  it('maps one item to the header column order', () => {
    expect(toInventoryCsvRow(item())).toBe('abc123,Flour,g,5000,1000,false');
  });

  it('flags low stock when currentStock is at or below minStock', () => {
    expect(toInventoryCsvRow(item({ currentStock: 1000 }))).toContain(
      ',1000,true',
    );
    expect(toInventoryCsvRow(item({ currentStock: 999 }))).toContain(
      ',999,1000,true',
    );
  });

  it('escapes a name containing a comma', () => {
    expect(toInventoryCsvRow(item({ name: 'آرد, سفید' }))).toBe(
      'abc123,"آرد, سفید",g,5000,1000,false',
    );
  });

  it('neutralizes a formula-shaped item name', () => {
    expect(toInventoryCsvRow(item({ name: '=SUM(A1)' }))).toBe(
      "abc123,'=SUM(A1),g,5000,1000,false",
    );
  });

  it('coerces non-finite stock to zero instead of writing NaN', () => {
    expect(toInventoryCsvRow(item({ currentStock: Number.NaN }))).toBe(
      'abc123,Flour,g,0,1000,true',
    );
  });
});

describe('exportInventoryRows', () => {
  async function collect(items: InventoryCsvItem[]): Promise<string[]> {
    const chunks: string[] = [];
    for await (const chunk of exportInventoryRows(items)) {
      chunks.push(chunk);
    }
    return chunks;
  }

  it('yields the BOM-prefixed header first, then one line per item', async () => {
    const chunks = await collect([
      item(),
      item({ _id: 'def456', name: 'Sugar', currentStock: 200 }),
    ]);

    expect(chunks).toHaveLength(3);
    expect(chunks[0]).toBe(`${INVENTORY_CSV_BOM}${INVENTORY_CSV_HEADER}\n`);
    expect(chunks[1]).toBe('abc123,Flour,g,5000,1000,false\n');
    expect(chunks[2]).toBe('def456,Sugar,g,200,1000,true\n');
  });

  it('yields only the header when the collection is empty', async () => {
    const chunks = await collect([]);

    expect(chunks).toEqual([`${INVENTORY_CSV_BOM}${INVENTORY_CSV_HEADER}\n`]);
  });
});
