import { normalizeIranPhone } from './phone';

describe('normalizeIranPhone', () => {
  it.each([
    ['09123456789', '09123456789'],
    ['۰۹۱۲۳۴۵۶۷۸۹', '09123456789'],
    ['٠٩١٢٣٤٥٦٧٨٩', '09123456789'],
    ['+989123456789', '09123456789'],
    ['+98 912 345 6789', '09123456789'],
    ['+98-912-345-6789', '09123456789'],
    ['+9809123456789', '09123456789'],
    ['00989123456789', '09123456789'],
    ['0098 912 345 6789', '09123456789'],
    ['989123456789', '09123456789'],
    ['9123456789', '09123456789'],
    [' 0912 345 6789 ', '09123456789'],
  ])('folds %s into the canonical 09 form', (input, expected) => {
    expect(normalizeIranPhone(input)).toBe(expected);
  });

  it('rejects a number that is still incomplete once normalized', () => {
    // The DTO's `@Matches` is what turns these into `user.phone_invalid`.
    expect(normalizeIranPhone('+98912')).toBe('912');
    expect(normalizeIranPhone('+9891234567890')).toBe('91234567890');
    expect(normalizeIranPhone('0912345678')).toBe('0912345678');
  });

  it('keeps a non-numeric value untouched so validation names the field', () => {
    expect(normalizeIranPhone('not a phone')).toBe('not a phone');
    expect(normalizeIranPhone('')).toBe('');
    expect(normalizeIranPhone(undefined)).toBeUndefined();
    expect(normalizeIranPhone(123)).toBe(123);
    // Mixed input keeps only its digits, so it still fails `@Matches` unless
    // the digits really are a mobile number.
    expect(normalizeIranPhone('abc123')).toBe('123');
  });
});
