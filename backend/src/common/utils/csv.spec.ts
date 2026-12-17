import { toCsvField } from './csv';

describe('toCsvField', () => {
  describe('plain values', () => {
    it('leaves plain text untouched', () => {
      expect(toCsvField('Flour')).toBe('Flour');
      expect(toCsvField('آرد سفید')).toBe('آرد سفید');
    });

    it('renders null and undefined as empty', () => {
      expect(toCsvField(null)).toBe('');
      expect(toCsvField(undefined)).toBe('');
    });

    it('stringifies numbers, booleans and bigints as-is', () => {
      expect(toCsvField(5000)).toBe('5000');
      expect(toCsvField(0.3)).toBe('0.3');
      expect(toCsvField(true)).toBe('true');
      expect(toCsvField(false)).toBe('false');
      expect(toCsvField(10n)).toBe('10');
    });

    it('JSON-encodes objects instead of printing [object Object]', () => {
      // The JSON text carries quotes, so RFC 4180 quoting applies after it.
      expect(toCsvField({ a: 1 })).toBe('"{""a"":1}"');
    });
  });

  describe('RFC 4180 quoting', () => {
    it('quotes fields containing a comma', () => {
      expect(toCsvField('a,b')).toBe('"a,b"');
    });

    it('doubles embedded quotes and wraps the field', () => {
      expect(toCsvField('say "hi"')).toBe('"say ""hi"""');
    });

    it('quotes fields containing a line feed or a bare carriage return', () => {
      expect(toCsvField('a\nb')).toBe('"a\nb"');
      expect(toCsvField('a\rb')).toBe('"a\rb"');
    });

    it('keeps a Persian value with a comma, quote and newline as one quoted cell', () => {
      expect(toCsvField('کافه "آوید", شعبه ۲\nتهران')).toBe(
        '"کافه ""آوید"", شعبه ۲\nتهران"',
      );
    });
  });

  describe('spreadsheet formula neutralization (CWE-1236)', () => {
    it.each([
      ['=', "'=value"],
      ['+', "'+value"],
      ['-', "'-value"],
      ['@', "'@value"],
      ['\t', "'\tvalue"],
      // CR is also an RFC 4180 quoting trigger, so the neutralized cell is quoted.
      ['\r', `"'\rvalue"`],
    ])('defuses the %j formula lead', (prefix, expected) => {
      expect(toCsvField(`${prefix}value`)).toBe(expected);
    });

    it('neutralizes a real HYPERLINK payload before quoting it', () => {
      expect(toCsvField('=HYPERLINK("http://x","y")')).toBe(
        `"'=HYPERLINK(""http://x"",""y"")"`,
      );
    });

    it('leaves a formula character mid-field alone', () => {
      expect(toCsvField('total = 5')).toBe('total = 5');
      expect(toCsvField('a-b')).toBe('a-b');
    });

    it('keeps negative numbers numeric: only strings are neutralized', () => {
      expect(toCsvField(-3.5)).toBe('-3.5');
      expect(toCsvField('-3.5')).toBe("'-3.5");
    });

    it('does not double-prefix a value that is already apostrophe-guarded', () => {
      expect(toCsvField("'=1+1")).toBe("'=1+1");
    });
  });
});
