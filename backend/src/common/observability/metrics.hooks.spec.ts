import { registerMetricsHooks } from './metrics.hooks';

type Hook = (...args: unknown[]) => unknown;

function setup() {
  const registered = new Map<string, Hook>();
  const fastify = {
    addHook: jest.fn((name: string, handler: Hook) => {
      registered.set(name, handler);
    }),
  };
  const metrics = {
    requestStarted: jest.fn(),
    requestAborted: jest.fn(),
    requestFinished: jest.fn(),
  };

  registerMetricsHooks(fastify as never, metrics as never);

  function hook(name: string): Hook {
    const handler = registered.get(name);
    if (!handler) throw new Error(`${name} hook was not registered`);
    return handler;
  }

  return { fastify, metrics, hook };
}

function request(overrides: Record<string, unknown> = {}) {
  return {
    method: 'GET',
    routeOptions: { url: '/orders/:id' },
    ...overrides,
  };
}

describe('registerMetricsHooks', () => {
  it('registers the request, response and abort hooks exactly once', () => {
    const { fastify } = setup();

    expect(fastify.addHook).toHaveBeenCalledTimes(3);
    expect(fastify.addHook.mock.calls.map(([name]) => name)).toEqual([
      'onRequest',
      'onResponse',
      'onRequestAbort',
    ]);
  });

  it('counts a request as in flight from onRequest', () => {
    const { metrics, hook } = setup();
    const done = jest.fn();

    hook('onRequest')(request(), {}, done);

    expect(metrics.requestStarted).toHaveBeenCalledTimes(1);
    expect(done).toHaveBeenCalledTimes(1);
  });

  it('records route, status and duration on response', () => {
    const { metrics, hook } = setup();
    const req = request();
    hook('onRequest')(req, {}, jest.fn());

    hook('onResponse')(req, { statusCode: 500 }, jest.fn());

    expect(metrics.requestFinished).toHaveBeenCalledTimes(1);
    expect(metrics.requestFinished).toHaveBeenCalledWith({
      method: 'GET',
      route: '/orders/:id',
      status: 500,
      durationMs: expect.any(Number) as unknown,
    });
  });

  it('never labels with the raw url, only the route pattern', () => {
    const { metrics, hook } = setup();
    const req = request({
      url: '/orders/123e4567-e89b-12d3-a456-426614174000?phone=09121234567',
    });
    hook('onRequest')(req, {}, jest.fn());

    hook('onResponse')(req, { statusCode: 200 }, jest.fn());

    const call = metrics.requestFinished.mock.calls[0] as unknown[];
    const observation = call[0] as { route: string };
    expect(observation.route).toBe('/orders/:id');
    expect(JSON.stringify(observation)).not.toContain('123e4567');
    expect(JSON.stringify(observation)).not.toContain('09121234567');
  });

  it('collapses an unmatched 404 into one route label', () => {
    const { metrics, hook } = setup();
    const req = request({ routeOptions: {} });
    hook('onRequest')(req, {}, jest.fn());

    hook('onResponse')(req, { statusCode: 404 }, jest.fn());

    expect(metrics.requestFinished).toHaveBeenCalledWith(
      expect.objectContaining({ route: 'unmatched', status: 404 }),
    );
  });

  it('drops the gauge when the client aborts', () => {
    const { metrics, hook } = setup();
    const req = request();
    hook('onRequest')(req, {}, jest.fn());

    hook('onRequestAbort')(req, jest.fn());

    expect(metrics.requestAborted).toHaveBeenCalledTimes(1);
    expect(metrics.requestFinished).not.toHaveBeenCalled();
  });

  it('counts a request once even if abort and response both fire', () => {
    const { metrics, hook } = setup();
    const req = request();
    hook('onRequest')(req, {}, jest.fn());

    hook('onRequestAbort')(req, jest.fn());
    hook('onResponse')(req, { statusCode: 200 }, jest.fn());

    expect(metrics.requestAborted).toHaveBeenCalledTimes(1);
    expect(metrics.requestFinished).not.toHaveBeenCalled();
  });
});
