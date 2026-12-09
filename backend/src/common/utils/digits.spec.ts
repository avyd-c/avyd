import { otpDigits, toLatinDigits } from './digits';

describe('toLatinDigits', () => {
  it.each([
    ['09123456789', '09123456789'],
    ['۰۹۱۲۳۴۵۶۷۸۹', '09123456789'],
    ['٠٩١٢٣٤٥٦٧٨٩', '09123456789'],
    ['123456', '123456'],
  ])('maps %s to ASCII digits', (input, expected) => {
    expect(toLatinDigits(input)).toBe(expected);
  });

  it('leaves separators and every non-digit character alone', () => {
    expect(toLatinDigits(' ۱۲۳ ۴۵۶ ')).toBe(' 123 456 ');
    expect(toLatinDigits('12-34')).toBe('12-34');
    expect(toLatinDigits('abc')).toBe('abc');
  });

  it('passes a non-string through untouched', () => {
    expect(toLatinDigits(123456)).toBe(123456);
    expect(toLatinDigits(undefined)).toBeUndefined();
    expect(toLatinDigits(null)).toBeNull();
  });
});

describe('otpDigits', () => {
  it.each([
    ['۱۲۳۴۵۶', '123456'],
    ['١٢٣٤٥٦', '123456'],
    ['123456', '123456'],
    ['۱۲۳ ۴۵۶', '123456'],
    ['۱۲-۳۴-۵۶', '123456'],
    [' ۱۲۳۴۵۶ ', '123456'],
    // A Windows/Persian keyboard can paste a left-to-right mark.
    ['123\u200f456', '123456'],
  ])('folds %s to six ASCII digits', (input, expected) => {
    expect(otpDigits(input)).toBe(expected);
  });

  it('passes a non-string through untouched', () => {
    expect(otpDigits(123456)).toBe(123456);
    expect(otpDigits(undefined)).toBeUndefined();
  });
});
