import { Injectable } from '@nestjs/common';
import {
  collectDefaultMetrics,
  Counter,
  Gauge,
  Histogram,
  Registry,
} from 'prom-client';

/** One completed request, as the Fastify lifecycle hooks measured it. */
export interface RequestObservation {
  method: string;
  /** The matched route pattern (`/orders/:id`), never the raw path. */
  route: string;
  status: number;
  durationMs: number;
}

/**
 * HTTP methods that keep their own metric series. Anything else collapses to
 * `other`: the method comes off the wire, and an arbitrary token per request
 * would grow the label set without bound.
 */
export const METRIC_METHODS = [
  'GET',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
  'HEAD',
  'OPTIONS',
] as const;

export type MetricMethod = (typeof METRIC_METHODS)[number] | 'other';

/** The bounded `method` label for a request method. */
export function metricMethod(method: string): MetricMethod {
  const upper = method.toUpperCase();
  const known = METRIC_METHODS.find((entry) => entry === upper);
  return known ?? 'other';
}

export interface MetricsSnapshot {
  contentType: string;
  body: string;
}

/**
 * The process metrics registry behind `GET /health/metrics`.
 *
 * Labels are deliberately low-cardinality: the route is the Fastify pattern,
 * not the URL, so an id in a path never creates a new time series. Default
 * process metrics (event loop lag, heap, cpu) come from prom-client itself.
 *
 * Alerting rules (owned by docs/06-infrastructure/observability.md) are built
 * from these series: the 5xx rate of `avyd_http_errors_total`, the p95/p99 of
 * the duration histogram, and `avyd_http_requests_in_flight` for saturation.
 */
@Injectable()
export class MetricsService {
  private readonly registry = new Registry();

  private readonly requests = new Counter({
    name: 'avyd_http_requests_total',
    help: 'HTTP requests completed, by method, matched route and status.',
    labelNames: ['method', 'route', 'status'],
    registers: [this.registry],
  });

  private readonly requestDuration = new Histogram({
    name: 'avyd_http_request_duration_seconds',
    help: 'HTTP request duration in seconds, by method, matched route and status.',
    labelNames: ['method', 'route', 'status'],
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
    registers: [this.registry],
  });

  private readonly inFlight = new Gauge({
    name: 'avyd_http_requests_in_flight',
    help: 'HTTP requests currently being served.',
    registers: [this.registry],
  });

  private readonly errors = new Counter({
    name: 'avyd_http_errors_total',
    help: 'HTTP responses with a 5xx status, by method, matched route and status.',
    labelNames: ['method', 'route', 'status'],
    registers: [this.registry],
  });

  constructor() {
    collectDefaultMetrics({ register: this.registry });
  }

  requestStarted(): void {
    this.inFlight.inc();
  }

  /** A client aborted before a response existed: only the gauge moves. */
  requestAborted(): void {
    this.inFlight.dec();
  }

  requestFinished(observation: RequestObservation): void {
    this.inFlight.dec();
    const labels = {
      method: metricMethod(observation.method),
      route: observation.route,
      status: String(observation.status),
    };
    this.requests.inc(labels);
    this.requestDuration.observe(labels, observation.durationMs / 1000);
    // Only server-side failures count as errors; 4xx are normal client
    // outcomes and are already visible on the request counter.
    if (observation.status >= 500) {
      this.errors.inc(labels);
    }
  }

  async snapshot(): Promise<MetricsSnapshot> {
    return {
      contentType: this.registry.contentType,
      body: await this.registry.metrics(),
    };
  }
}

let shared: MetricsService | undefined;

/**
 * The one registry of this process.
 *
 * The Fastify hooks are registered on the adapter before Nest's routes exist,
 * while `MetricsController` is resolved by DI afterwards; both must read the
 * same counters, and a module-level singleton is the only meeting point.
 * Tests construct their own `MetricsService` instead of sharing this one.
 */
export function sharedMetricsService(): MetricsService {
  shared ??= new MetricsService();
  return shared;
}
