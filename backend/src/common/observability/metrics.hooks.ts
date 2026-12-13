import type { FastifyInstance, FastifyRequest } from 'fastify';
import { MetricsService } from './metrics.service';

/**
 * Records HTTP metrics from Fastify's own lifecycle hooks.
 *
 * Hooks (not a Nest interceptor) because only the hooks see the final status
 * of a route that never reached a handler - guard rejections, 404s, throttled
 * requests - and because `onResponse` runs after the response, when the status
 * is settled. Registration must happen before Nest registers its routes, so
 * this is called from `buildFastifyAdapter()`, not a Nest lifecycle hook.
 */
export function registerMetricsHooks(
  fastify: FastifyInstance,
  metrics: MetricsService,
): void {
  // Request objects are per-request and short-lived: a WeakSet lets the guard
  // entries be collected with them.
  const startedAt = new WeakMap<FastifyRequest, bigint>();
  const settled = new WeakSet<FastifyRequest>();

  /** True exactly once per request, so a late hook cannot double-count. */
  function settle(request: FastifyRequest): boolean {
    if (settled.has(request)) return false;
    settled.add(request);
    return true;
  }

  fastify.addHook('onRequest', (request, _reply, done) => {
    startedAt.set(request, process.hrtime.bigint());
    metrics.requestStarted();
    done();
  });

  fastify.addHook('onResponse', (request, reply, done) => {
    const started = startedAt.get(request);
    startedAt.delete(request);
    if (settle(request)) {
      metrics.requestFinished({
        method: request.method,
        // The matched route pattern keeps the labels bounded; an unmatched
        // 404 has no pattern, so it collapses into one bucket.
        route: request.routeOptions?.url ?? 'unmatched',
        status: reply.statusCode,
        durationMs:
          started === undefined
            ? 0
            : Number(process.hrtime.bigint() - started) / 1e6,
      });
    }
    done();
  });

  fastify.addHook('onRequestAbort', (request, done) => {
    // The client went away before a response existed: no status or latency to
    // record, but the gauge must not leak.
    startedAt.delete(request);
    if (settle(request)) metrics.requestAborted();
    done();
  });
}
