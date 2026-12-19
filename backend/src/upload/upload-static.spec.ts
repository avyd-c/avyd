import {
  buildUploadStaticOptions,
  setUploadCacheHeaders,
  UPLOADS_CACHE_CONTROL,
  UPLOADS_URL_PREFIX,
} from './upload-static';

/**
 * Unit coverage for the `/uploads/` static registration shared by `main.ts`.
 *
 * The route-level behaviour (200 with the cache header, 404 for a miss,
 * traversal refusal) is exercised against the real `@fastify/static` v11 in a
 * booted Node process instead of Jest: v11 pulls an ESM-only
 * `content-disposition`, which Jest's CommonJS transform cannot parse.
 * `nginx` proxies `/api/uploads/` unchanged, so the prefix pinned here is the
 * public contract.
 */
describe('setUploadCacheHeaders', () => {
  it('sets one year of immutable caching through the Fastify reply', () => {
    const header = jest.fn();

    // v11 hands `setHeaders` the Fastify reply (v8 handed the raw
    // ServerResponse), so the header must go through `reply.header`.
    setUploadCacheHeaders({ header } as never);

    expect(header).toHaveBeenCalledWith(
      'Cache-Control',
      'public, max-age=31536000, immutable',
    );
  });

  it('keeps the literal Nginx mirrors for /api/uploads/', () => {
    // nginx/snippets/proxy-locations.conf repeats this exact value; changing
    // one side alone would make direct and proxied reads cache differently.
    expect(UPLOADS_CACHE_CONTROL).toBe('public, max-age=31536000, immutable');
  });
});

describe('buildUploadStaticOptions', () => {
  it('mounts the uploads root at the public prefix', () => {
    const options = buildUploadStaticOptions('/srv/uploads');

    expect(options.root).toBe('/srv/uploads');
    expect(options.prefix).toBe(UPLOADS_URL_PREFIX);
    expect(options.setHeaders).toBe(setUploadCacheHeaders);
  });
});
