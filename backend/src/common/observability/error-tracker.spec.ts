import { REDACTED } from './redaction';
import { StructuredLogErrorTracker } from './error-tracker';

function setup() {
  const write = jest
    .spyOn(process.stderr, 'write')
    .mockImplementation(() => true);
  const tracker = new StructuredLogErrorTracker();
  return { tracker, write };
}

function lastEntry(write: jest.SpyInstance): Record<string, unknown> {
  const [line] = write.mock.calls[write.mock.calls.length - 1] as [string];
  return JSON.parse(line) as Record<string, unknown>;
}

describe('StructuredLogErrorTracker', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('writes one JSON line with the request context', () => {
    const { tracker, write } = setup();

    tracker.capture(new TypeError('boom'), {
      requestId: 'req-1',
      method: 'GET',
      path: '/orders',
      status: 500,
      durationMs: 12,
    });

    expect(write).toHaveBeenCalledTimes(1);
    const [line] = write.mock.calls[0] as [string];
    expect(line.endsWith('\n')).toBe(true);
    expect(JSON.parse(line)).toMatchObject({
      level: 'error',
      type: 'exception',
      service: 'avyd-backend',
      requestId: 'req-1',
      method: 'GET',
      path: '/orders',
      status: 500,
      durationMs: 12,
      error: { name: 'TypeError', message: 'boom' },
    });
  });

  it('redacts secrets and phone numbers before writing', () => {
    const { tracker, write } = setup();
    const context = {
      requestId: 'req-1',
      path: '/pay?trackId=15966442233311&refId=REF-1',
      phone: '09121234567',
      payment: { trackId: '15966442233311', refId: 'REF-1' },
      password: 'hunter2',
    };

    tracker.capture(
      new Error('payment failed for 09121234567'),
      context as never,
    );

    const [line] = write.mock.calls[0] as [string];
    for (const secret of [
      '09121234567',
      '15966442233311',
      'REF-1',
      'hunter2',
    ]) {
      expect(line).not.toContain(secret);
    }
    expect(lastEntry(write)).toMatchObject({
      requestId: 'req-1',
      phone: REDACTED,
      password: REDACTED,
      payment: { trackId: REDACTED, refId: REDACTED },
    });
  });

  it('never lets a context key override the envelope', () => {
    const { tracker, write } = setup();

    tracker.capture(new Error('boom'), {
      requestId: 'req-1',
      level: 'debug',
      type: 'forged',
      service: 'forged',
    } as never);

    expect(lastEntry(write)).toMatchObject({
      level: 'error',
      type: 'exception',
      service: 'avyd-backend',
      requestId: 'req-1',
    });
  });

  it('keeps the error type and stack for a real Error', () => {
    const { tracker, write } = setup();

    tracker.capture(new RangeError('index out of range'), {});

    const entry = lastEntry(write);
    expect(entry.error as object).toMatchObject({
      name: 'RangeError',
      message: 'index out of range',
    });
    expect((entry.error as { stack?: string }).stack).toContain('RangeError');
  });

  it('records a thrown non-Error without crashing', () => {
    const { tracker, write } = setup();

    tracker.capture('plain string failure', {});

    expect(lastEntry(write).error).toEqual({
      name: 'NonError',
      message: 'plain string failure',
    });
  });
});
