import { ConfigService } from '@nestjs/config';
import {
  DEFAULT_ACCESS_TOKEN_TTL_MS,
  accessTokenTtlMs,
  parseDurationMs,
} from './access-token-ttl';

function configWith(values: Record<string, string | undefined>) {
  return {
    get: jest.fn((key: string) => values[key]),
  } as unknown as ConfigService;
}

describe('parseDurationMs', () => {
  it('parses the ms-style units a JWT lifetime is written in', () => {
    expect(parseDurationMs('15m', 1)).toBe(15 * 60 * 1000);
    expect(parseDurationMs('1h', 1)).toBe(60 * 60 * 1000);
    expect(parseDurationMs('900s', 1)).toBe(900 * 1000);
    expect(parseDurationMs('500ms', 1)).toBe(500);
    expect(parseDurationMs('7d', 1)).toBe(7 * 24 * 60 * 60 * 1000);
  });

  it('accepts the full ms grammar jsonwebtoken can sign (words, w/y, leading dot)', () => {
    // The signed token uses ms@2.1.3, so every form it accepts must derive
    // the same TTL the token really has.
    expect(parseDurationMs('2 days', 1)).toBe(2 * 24 * 60 * 60 * 1000);
    expect(parseDurationMs('1w', 1)).toBe(7 * 24 * 60 * 60 * 1000);
    expect(parseDurationMs('.5h', 1)).toBe(30 * 60 * 1000);
    expect(parseDurationMs('30 minutes', 1)).toBe(30 * 60 * 1000);
    expect(parseDurationMs('1 year', 1)).toBe(365.25 * 24 * 60 * 60 * 1000);
    expect(parseDurationMs('1 sec', 1)).toBe(1000);
    expect(parseDurationMs('1 msec', 1)).toBe(1);
  });

  it('treats a bare number as milliseconds, like the ms package jsonwebtoken uses', () => {
    expect(parseDurationMs('900', 1)).toBe(900);
  });

  it('falls back instead of crashing on an empty or malformed lifetime', () => {
    expect(parseDurationMs(undefined, 42)).toBe(42);
    expect(parseDurationMs('', 42)).toBe(42);
    expect(parseDurationMs('fifteen minutes', 42)).toBe(42);
    expect(parseDurationMs('15x', 42)).toBe(42);
    expect(parseDurationMs('m', 42)).toBe(42);
  });

  it('rejects a zero or negative lifetime, which can never be a real TTL', () => {
    // All three parse under the ms grammar; only the non-positive guard
    // rejects them, so a blacklist entry is never stored with no lifetime.
    expect(parseDurationMs('0s', 42)).toBe(42);
    expect(parseDurationMs('-5m', 42)).toBe(42);
    expect(parseDurationMs('-.5h', 42)).toBe(42);
  });

  it('falls back on a value longer than ms accepts', () => {
    // ms refuses strings over 100 characters, so jsonwebtoken signs a token
    // with no expiry there and the derived TTL must not guess one.
    expect(parseDurationMs('9'.repeat(400), 42)).toBe(42);
  });
});

describe('accessTokenTtlMs', () => {
  it('derives the lifetime from JWT_ACCESS_EXPIRES_IN', () => {
    expect(accessTokenTtlMs(configWith({ JWT_ACCESS_EXPIRES_IN: '1h' }))).toBe(
      60 * 60 * 1000,
    );
  });

  it('derives a multi-day lifetime from the full ms grammar', () => {
    expect(
      accessTokenTtlMs(configWith({ JWT_ACCESS_EXPIRES_IN: '2 days' })),
    ).toBe(2 * 24 * 60 * 60 * 1000);
  });

  it('defaults to the 15 minute signing fallback when the value is unset', () => {
    expect(DEFAULT_ACCESS_TOKEN_TTL_MS).toBe(15 * 60 * 1000);
    expect(accessTokenTtlMs(configWith({}))).toBe(15 * 60 * 1000);
  });

  it('defaults to 15 minutes for an unparseable value', () => {
    expect(
      accessTokenTtlMs(configWith({ JWT_ACCESS_EXPIRES_IN: 'soon' })),
    ).toBe(DEFAULT_ACCESS_TOKEN_TTL_MS);
  });
});
