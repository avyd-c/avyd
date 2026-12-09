import { isUuid, optionalUuid, toUuidOrNull } from './uuid';

const VALID = '3f1a2b3c-4d5e-4f60-8a9b-0c1d2e3f4a5b';

describe('uuid helpers', () => {
  it('accepts a canonical UUID in either case', () => {
    expect(isUuid(VALID)).toBe(true);
    expect(isUuid(VALID.toUpperCase())).toBe(true);
  });

  it('rejects a Mongo ObjectId, which is 24 hex characters', () => {
    expect(isUuid('507f1f77bcf86cd799439011')).toBe(false);
  });

  it('rejects a malformed UUID, and every non-string', () => {
    expect(isUuid('3f1a2b3c-4d5e-4f60-8a9b')).toBe(false);
    expect(isUuid(undefined)).toBe(false);
    expect(isUuid(null)).toBe(false);
    expect(isUuid(42)).toBe(false);
  });

  it('normalizes a valid id to lower case and returns null for the rest', () => {
    expect(toUuidOrNull(VALID.toUpperCase())).toBe(VALID);
    expect(toUuidOrNull('nope')).toBeNull();
  });

  it('treats empty input as "no id", never as a malformed one', () => {
    expect(optionalUuid(undefined)).toBeNull();
    expect(optionalUuid(null)).toBeNull();
    expect(optionalUuid('')).toBeNull();
    expect(optionalUuid(VALID)).toBe(VALID);
    expect(optionalUuid('nope')).toBeNull();
  });
});
