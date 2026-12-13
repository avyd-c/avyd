import { MetricsService, sharedMetricsService } from './metrics.service';

function setup() {
  return { metrics: new MetricsService() };
}

/** The first exposition line for `name`, with or without labels. */
function line(body: string, name: string): string {
  const found = body
    .split('\n')
    .find(
      (entry) => entry.startsWith(`${name}{`) || entry.startsWith(`${name} `),
    );
  if (!found) throw new Error(`metric ${name} not found in:\n${body}`);
  return found;
}

/** The trailing numeric sample value of that line. */
function value(body: string, name: string): number {
  const found = line(body, name);
  return Number(found.slice(found.lastIndexOf(' ') + 1));
}

describe('MetricsService', () => {
  it('serves the registry with the Prometheus content type', async () => {
    const { metrics } = setup();

    const snapshot = await metrics.snapshot();

    expect(snapshot.contentType).toContain('text/plain');
    expect(snapshot.contentType).toContain('version=0.0.4');
  });

  it('includes the default process metrics', async () => {
    const { metrics } = setup();

    const { body } = await metrics.snapshot();

    expect(body).toContain('process_cpu_user_seconds_total');
  });

  it('tracks in-flight requests while they are being served', async () => {
    const { metrics } = setup();
    metrics.requestStarted();
    metrics.requestStarted();

    const busy = value(
      (await metrics.snapshot()).body,
      'avyd_http_requests_in_flight',
    );
    expect(busy).toBe(2);

    metrics.requestFinished({
      method: 'GET',
      route: '/',
      status: 200,
      durationMs: 5,
    });

    const after = value(
      (await metrics.snapshot()).body,
      'avyd_http_requests_in_flight',
    );
    expect(after).toBe(1);
  });

  it('counts a completed request and observes its latency', async () => {
    const { metrics } = setup();
    metrics.requestStarted();

    metrics.requestFinished({
      method: 'GET',
      route: '/orders/:id',
      status: 200,
      durationMs: 25,
    });

    const { body } = await metrics.snapshot();
    const counter = line(body, 'avyd_http_requests_total');
    expect(counter).toContain('method="GET"');
    expect(counter).toContain('route="/orders/:id"');
    expect(counter).toContain('status="200"');
    expect(value(body, 'avyd_http_requests_total')).toBe(1);
    expect(value(body, 'avyd_http_request_duration_seconds_count')).toBe(1);
    expect(value(body, 'avyd_http_request_duration_seconds_sum')).toBe(0.025);
  });

  it('counts a 5xx as an error but not a 4xx', async () => {
    const { metrics } = setup();

    metrics.requestStarted();
    metrics.requestFinished({
      method: 'GET',
      route: '/orders/:id',
      status: 404,
      durationMs: 1,
    });
    const afterClientError = (await metrics.snapshot()).body;
    expect(afterClientError).not.toContain('avyd_http_errors_total{');

    metrics.requestStarted();
    metrics.requestFinished({
      method: 'GET',
      route: '/orders/:id',
      status: 500,
      durationMs: 1,
    });
    const { body } = await metrics.snapshot();
    expect(line(body, 'avyd_http_errors_total')).toContain('status="500"');
    expect(value(body, 'avyd_http_errors_total')).toBe(1);
    // Both requests were started and finished: the gauge is back to zero.
    expect(value(body, 'avyd_http_requests_in_flight')).toBe(0);
  });

  it('collapses an unknown method into one bounded series', async () => {
    const { metrics } = setup();
    metrics.requestStarted();

    metrics.requestFinished({
      method: 'TRACE',
      route: '/orders',
      status: 200,
      durationMs: 1,
    });

    const { body } = await metrics.snapshot();
    expect(line(body, 'avyd_http_requests_total')).toContain('method="other"');
    expect(body).not.toContain('TRACE');
  });

  it('normalises a lowercase method to its canonical label', async () => {
    const { metrics } = setup();
    metrics.requestStarted();

    metrics.requestFinished({
      method: 'get',
      route: '/',
      status: 200,
      durationMs: 1,
    });

    const { body } = await metrics.snapshot();
    expect(line(body, 'avyd_http_requests_total')).toContain('method="GET"');
  });

  it('only drops the gauge for an aborted request', async () => {
    const { metrics } = setup();
    metrics.requestStarted();

    metrics.requestAborted();

    const { body } = await metrics.snapshot();
    expect(value(body, 'avyd_http_requests_in_flight')).toBe(0);
    expect(body).not.toContain('avyd_http_requests_total{');
  });

  it('shares one registry through sharedMetricsService', () => {
    expect(sharedMetricsService()).toBe(sharedMetricsService());
  });
});
