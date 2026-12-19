import type { FastifyReply } from 'fastify';

/**
 * Public URL prefix the uploads tree is served under. Nginx proxies
 * `/api/uploads/` to it unchanged (`nginx/snippets/proxy-locations.conf`).
 */
export const UPLOADS_URL_PREFIX = '/uploads/';

/**
 * Uploaded bytes are immutable (UUID filenames, never overwritten), so a year
 * of edge caching is safe. Nginx mirrors this exact value for
 * `/api/uploads/*`; direct backend reads (local dev, health) get it here.
 */
export const UPLOADS_CACHE_CONTROL = 'public, max-age=31536000, immutable';

/**
 * `setHeaders` for the `@fastify/static` registration.
 *
 * v11 calls it as `fn(reply, path, stat)` with the Fastify reply, so the
 * header is set through `reply.header`. It runs only for a successfully
 * resolved file; 4xx/5xx responses never reach it and stay uncached.
 */
export function setUploadCacheHeaders(reply: FastifyReply): void {
  reply.header('Cache-Control', UPLOADS_CACHE_CONTROL);
}

/**
 * Options for the `@fastify/static` registration that serves `uploadsRoot`
 * read-only at {@link UPLOADS_URL_PREFIX}. `main.ts` registers it; the spec
 * boots the same options against a temp directory.
 */
export function buildUploadStaticOptions(uploadsRoot: string) {
  return {
    root: uploadsRoot,
    prefix: UPLOADS_URL_PREFIX,
    setHeaders: setUploadCacheHeaders,
  };
}
