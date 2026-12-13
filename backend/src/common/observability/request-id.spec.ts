import { randomUUID } from 'node:crypto';
import { resolveRequestId } from './request-id';

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

describe('resolveRequestId', () => {
  it('keeps a sane incoming x-request-id', () => {
    const id = randomUUID();

    expect(resolveRequestId(id)).toBe(id);
    expect(resolveRequestId('checkout:req-42.abc_DEF')).toBe(
      'checkout:req-42.abc_DEF',
    );
  });

  it('keeps the first value when the header repeats', () => {
    expect(resolveRequestId(['first-id', 'second-id'])).toBe('first-id');
  });

  it('trims surrounding whitespace before accepting the header', () => {
    expect(resolveRequestId('  req-7  ')).toBe('req-7');
  });

  it.each([
    ['empty', ''],
    ['blank', '   '],
    ['inner whitespace', 'not a request id'],
    ['log injection', 'req-1\nERROR fake line'],
    ['markup', '<script>alert(1)</script>'],
    ['too long', 'a'.repeat(129)],
  ])('replaces a %s header with a fresh uuid', (_label, header) => {
    const id = resolveRequestId(header);

    expect(id).toMatch(UUID);
    expect(id).not.toBe(header);
  });

  it('generates a distinct uuid per request when the header is absent', () => {
    const first = resolveRequestId(undefined);
    const second = resolveRequestId(undefined);

    expect(first).toMatch(UUID);
    expect(second).toMatch(UUID);
    expect(first).not.toBe(second);
  });

  it('accepts a 128 character header and rejects 129', () => {
    const longest = 'a'.repeat(128);

    expect(resolveRequestId(longest)).toBe(longest);
    expect(resolveRequestId(`${longest}a`)).toMatch(UUID);
  });
});
