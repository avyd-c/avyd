import { errorEnvelope, paginationMeta, successEnvelope } from './envelope';
import type { ApiFieldError } from './types';

function fieldError(): ApiFieldError {
  return { field: 'qty', code: 'validation.isInt', message: 'isInt' };
}

describe('successEnvelope', () => {
  it('emits exactly four keys when meta and errors are absent', () => {
    const response = successEnvelope('done', { id: 'a' });

    expect(Object.keys(response)).toEqual([
      'statusCode',
      'success',
      'message',
      'data',
    ]);
    expect(response).toEqual({
      statusCode: 200,
      success: true,
      message: 'done',
      data: { id: 'a' },
    });
  });

  it('keeps a null payload instead of substituting the wrapper', () => {
    // The old interceptor did `data ?? response`, which turned a null payload
    // into the wrapper object itself.
    expect(successEnvelope('nothing', null).data).toBeNull();
    expect(successEnvelope('nothing', null)).not.toHaveProperty('errors');
  });

  it('places meta last and never writes it as null', () => {
    const response = successEnvelope('listed', [], {
      page: 1,
      limit: 20,
      total: 0,
      totalPages: 0,
    });

    expect(Object.keys(response)).toEqual([
      'statusCode',
      'success',
      'message',
      'data',
      'meta',
    ]);
    expect(response.meta?.totalPages).toBe(0);
  });

  it('carries per-endpoint extra keys through meta', () => {
    const response = successEnvelope('low stock', [], {
      page: 1,
      limit: 20,
      total: 1,
      totalPages: 1,
      items: 3,
    });

    expect(response.meta?.items).toBe(3);
  });
});

describe('errorEnvelope', () => {
  it('nulls data and marks success false', () => {
    const response = errorEnvelope(404, 'menu_not_found');

    expect(response).toEqual({
      statusCode: 404,
      success: false,
      message: 'menu_not_found',
      data: null,
    });
    expect(response).not.toHaveProperty('meta');
    expect(response).not.toHaveProperty('errors');
  });

  it('omits errors when the list is empty', () => {
    expect(errorEnvelope(404, 'x', [])).not.toHaveProperty('errors');
  });

  it('appends errors after data', () => {
    const response = errorEnvelope(400, 'validation_failed', [fieldError()]);

    expect(Object.keys(response)).toEqual([
      'statusCode',
      'success',
      'message',
      'data',
      'errors',
    ]);
    expect(response.errors).toEqual([fieldError()]);
  });

  it('never carries meta, even on a 400', () => {
    expect(errorEnvelope(400, 'x', [fieldError()])).not.toHaveProperty('meta');
  });
});

describe('paginationMeta', () => {
  it('rounds a partial last page up', () => {
    expect(paginationMeta(2, 20, 42)).toEqual({
      page: 2,
      limit: 20,
      total: 42,
      totalPages: 3,
    });
  });

  it('does not round up an exact division', () => {
    expect(paginationMeta(1, 20, 40).totalPages).toBe(2);
  });

  it('degenerates a zero limit to one page rather than Infinity', () => {
    expect(paginationMeta(1, 0, 10).totalPages).toBe(1);
    expect(JSON.stringify(paginationMeta(1, 0, 10))).not.toContain('Infinity');
  });

  it('reports zero pages for an empty result', () => {
    expect(paginationMeta(1, 20, 0).totalPages).toBe(0);
  });
});
