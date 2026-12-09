import { FastifyAdapter } from '@nestjs/platform-fastify';

/**
 * Trusted proxy hops in front of the backend (#136).
 *
 * Exactly one: Nginx (`nginx/nginx.conf`) is the sole reverse proxy in both
 * compose stacks, and it appends the client address to `X-Forwarded-For`
 * (`$proxy_add_x_forwarded_for`) on `/api/*`. A hop count — rather than
 * `trustProxy: true` — resolves `req.ip` to the entry Nginx appended (the
 * real client) instead of the left-most entry, which any client can spoof to
 * hop throttle buckets. `ThrottlerGuard` keys its bucket on `req.ip`, so
 * without this every client behind Nginx shares one per-deployment bucket.
 */
export const FASTIFY_TRUST_PROXY_HOPS = 1;

/**
 * The adapter `main.ts` boots with (and the e2e suite mirrors). One owner for
 * the Fastify server options: read them here, never inline a second
 * `new FastifyAdapter(...)` with its own options.
 */
export function buildFastifyAdapter(): FastifyAdapter {
  return new FastifyAdapter({
    ignoreTrailingSlash: true,
    trustProxy: FASTIFY_TRUST_PROXY_HOPS,
  });
}
