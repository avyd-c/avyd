import { FastifyAdapter } from '@nestjs/platform-fastify';
import type { FastifyInstance, FastifyServerOptions } from 'fastify';
import { resolveRequestId } from './common/observability/request-id';
import { registerMetricsHooks } from './common/observability/metrics.hooks';
import {
  MetricsService,
  sharedMetricsService,
} from './common/observability/metrics.service';
import {
  REDACTED,
  serializeError,
  serializeRequest,
  serializeResponse,
} from './common/observability/redaction';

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
 * Header/body paths the Fastify logger masks if they ever reach a log line.
 *
 * The request serializer below already drops the query string and all
 * headers, so this list is defence in depth for future log calls - and it is
 * the single place that names what counts as a secret: auth cookies
 * (`accessToken`/`refreshToken` live in `cookie`/`set-cookie`), authorization,
 * phone numbers, payment refs (`authority`/`refId`), passwords and OTPs.
 */
export const FASTIFY_LOG_REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["set-cookie"]',
  'req.headers["x-access-token"]',
  'req.headers["x-refresh-token"]',
  'req.headers["x-api-key"]',
  'req.cookies.accessToken',
  'req.cookies.refreshToken',
  'res.headers["set-cookie"]',
  // Wildcards catch the same keys one level down (a body, an error's
  // metadata, a captured context) where an exact path cannot reach.
  '*.authorization',
  '*.cookie',
  '*.accessToken',
  '*.refreshToken',
  '*.password',
  '*.otp',
  '*.authority',
  '*.refId',
  '*.phone',
  '*.phonenumber',
  '*.token',
  'password',
  'otp',
  'authority',
  'refId',
  'phone',
  'phonenumber',
];

/**
 * The adapter `main.ts` boots with (and the e2e suite mirrors). One owner for
 * the Fastify server options: read them here, never inline a second
 * `new FastifyAdapter(...)` with its own options.
 */
export function buildFastifyOptions(): FastifyServerOptions {
  return {
    ignoreTrailingSlash: true,
    // proxy-addr compiles a numeric hop count to exactly `hop < n`; fastify
    // 5.12's types no longer accept the number directly, so the equivalent
    // trust function is written out instead of casting.
    trustProxy: (_address, hop) => hop < FASTIFY_TRUST_PROXY_HOPS,
    // Only `x-request-id` is accepted, and only after `resolveRequestId`
    // validated it. Fastify's own `request-id` header path would bypass that
    // validation, so it is disabled.
    requestIdHeader: false,
    genReqId: (request) => resolveRequestId(request.headers['x-request-id']),
    logger: {
      // Jest boots this adapter in the e2e suite; silence the request lines
      // there instead of asserting around log noise.
      level:
        process.env.LOG_LEVEL ??
        (process.env.NODE_ENV === 'test' ? 'silent' : 'info'),
      redact: { paths: FASTIFY_LOG_REDACT_PATHS, censor: REDACTED },
      serializers: {
        req: serializeRequest,
        res: serializeResponse,
        err: serializeError,
      },
    },
  };
}

export function buildFastifyAdapter(
  metrics: MetricsService = sharedMetricsService(),
): FastifyAdapter {
  const adapter = new FastifyAdapter(buildFastifyOptions());
  // Registered here, before Nest adds its routes: Fastify copies the hooks
  // into the route context at registration time, so a later (Nest lifecycle)
  // registration would silently miss every route.
  registerMetricsHooks(adapter.getInstance<FastifyInstance>(), metrics);
  return adapter;
}
