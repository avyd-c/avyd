import { DataResult, isResult, MessageResult, PaginatedResult } from './result';

describe('PaginatedResult', () => {
  it('rounds a partial last page up', () => {
    const result = new PaginatedResult([1, 2, 3], 2, 20, 42);

    expect(result.totalPages).toBe(3);
    expect(result.items).toHaveLength(3);
    expect(result.total).toBe(42);
  });

  it('does not round up an exact division', () => {
    expect(new PaginatedResult([], 1, 20, 40).totalPages).toBe(2);
  });

  it('degenerates a zero limit to one page', () => {
    expect(new PaginatedResult([], 1, 0, 10).totalPages).toBe(1);
  });

  it('reports zero pages for an empty result', () => {
    expect(new PaginatedResult([], 1, 20, 0).totalPages).toBe(0);
  });
});

describe('MessageResult', () => {
  it('keeps args undefined when none are passed', () => {
    expect(new MessageResult(null, 'auth.logout').args).toBeUndefined();
  });

  it('keeps a null payload as null', () => {
    expect(new MessageResult(null, 'auth.logout').data).toBeNull();
  });
});

describe('isResult', () => {
  it('is true for all three result types', () => {
    expect(isResult(new DataResult(null))).toBe(true);
    expect(isResult(new MessageResult(null, 'auth.logout'))).toBe(true);
    expect(isResult(new PaginatedResult([], 1, 20, 0))).toBe(true);
  });

  it('is false for a plain payload even when it carries a data field', () => {
    // This is the case the old `'success' in response` sniff mis-fired on.
    expect(isResult({ data: { id: 'a' } })).toBe(false);
  });

  it('is false for the legacy hand-built envelope', () => {
    expect(isResult({ message: 'x', statusCode: 200, success: true })).toBe(
      false,
    );
  });

  it('is false for the legacy { data, message } pair', () => {
    expect(isResult({ data: null, message: 'x' })).toBe(false);
  });

  it('is false for primitives, empty objects and arrays', () => {
    for (const value of [
      null,
      undefined,
      '',
      'hello',
      0,
      1,
      true,
      {},
      [],
      { message: 'x' },
    ]) {
      expect(isResult(value as unknown)).toBe(false);
    }
  });
});
