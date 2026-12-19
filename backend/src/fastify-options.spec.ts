import fastify from 'fastify';
import {
  buildFastifyOptions,
  FASTIFY_LOG_REDACT_PATHS,
  FASTIFY_TRUST_PROXY_HOPS,
} from './fastify-options';
import { REDACTED } from './common/observability/redaction';

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function rawRequest(headers: Record<string, string | string[] | undefined>) {
  return { headers } as never;
}

describe('buildFastifyOptions', () => {
  it('keeps exactly one trusted proxy hop', () => {
    const trustProxy = buildFastifyOptions().trustProxy;

    // The trust function is proxy-addr's exact equivalent of the numeric hop
    // count (`(address, hop) => hop < n`): the closest hop is trusted, the
    // next one already is not.
    expect(typeof trustProxy).toBe('function');
    const trust = trustProxy as (address: string, hop: number) => boolean;
    expect(trust('203.0.113.9', FASTIFY_TRUST_PROXY_HOPS - 1)).toBe(true);
    expect(trust('203.0.113.9', FASTIFY_TRUST_PROXY_HOPS)).toBe(false);
  });

  it('never lets Fastify read an unvalidated request-id header', () => {
    expect(buildFastifyOptions().requestIdHeader).toBe(false);
  });

  it('accepts a sane incoming x-request-id', () => {
    const options = buildFastifyOptions();

    const id = options.genReqId?.(rawRequest({ 'x-request-id': 'client-1' }));

    expect(id).toBe('client-1');
  });

  it('replaces a malformed x-request-id with a fresh uuid', () => {
    const options = buildFastifyOptions();
    const header = 'bad id\nwith a newline';

    const id = options.genReqId?.(rawRequest({ 'x-request-id': header }));

    expect(id).not.toBe(header);
    expect(id).toMatch(UUID);
  });

  it('names every credential and payment field for pino redaction', () => {
    expect(FASTIFY_LOG_REDACT_PATHS).toEqual(
      expect.arrayContaining([
        'req.headers.authorization',
        'req.headers.cookie',
        'res.headers["set-cookie"]',
        'req.cookies.accessToken',
        'req.cookies.refreshToken',
        'authority',
        'refId',
        'phone',
        'password',
        'otp',
      ]),
    );
  });

  it('wires the redaction paths into the logger', () => {
    const logger = buildFastifyOptions().logger as unknown as {
      redact: { paths: string[] };
    };

    expect(logger.redact.paths).toBe(FASTIFY_LOG_REDACT_PATHS);
  });

  it('censors the same secrets nested inside a body', () => {
    expect(FASTIFY_LOG_REDACT_PATHS).toEqual(
      expect.arrayContaining([
        '*.authorization',
        '*.cookie',
        '*.password',
        '*.otp',
        '*.authority',
        '*.refId',
        '*.phone',
        '*.token',
      ]),
    );
  });

  it('censors a nested body through the pino redact config', async () => {
    const lines: string[] = [];
    const app = fastify({
      logger: {
        level: 'info',
        redact: { paths: FASTIFY_LOG_REDACT_PATHS, censor: REDACTED },
        stream: { write: (line: string) => lines.push(line) },
      },
    });
    await app.ready();

    app.log.info({ body: { password: 'hunter2', otp: '123456' } });
    await app.close();

    const line = lines.find((entry) => entry.includes('"body"'));
    if (line === undefined)
      throw new Error('the body log line was not written');
    const entry = JSON.parse(line) as Record<string, unknown>;
    expect(entry.body).toEqual({ password: REDACTED, otp: REDACTED });
  });
});
