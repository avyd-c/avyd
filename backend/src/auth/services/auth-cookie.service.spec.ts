import { ConfigService } from '@nestjs/config';
import { AuthCookieService } from './auth-cookie.service';

function configWith(values: Record<string, string | undefined>) {
  return {
    get: jest.fn((key: string) => values[key]),
  } as unknown as ConfigService;
}

describe('AuthCookieService', () => {
  it('marks both cookies HttpOnly so JS can never read tokens', () => {
    const service = new AuthCookieService(configWith({}));
    expect(service.getAccessCookieOptions().httpOnly).toBe(true);
    expect(service.getRefreshCookieOptions().httpOnly).toBe(true);
  });

  it('uses second-based maxAge matching the token lifetimes', () => {
    const service = new AuthCookieService(configWith({}));
    expect(service.getAccessCookieOptions().maxAge).toBe(15 * 60);
    expect(service.getRefreshCookieOptions().maxAge).toBe(7 * 24 * 3600);
  });

  it('derives the access cookie lifetime from JWT_ACCESS_EXPIRES_IN (1h)', () => {
    const service = new AuthCookieService(
      configWith({ JWT_ACCESS_EXPIRES_IN: '1h' }),
    );
    // Seconds, not milliseconds: 1h is 3600s on the cookie.
    expect(service.getAccessCookieOptions().maxAge).toBe(3600);
  });

  it('derives a second configured lifetime (45m) for the access cookie', () => {
    const service = new AuthCookieService(
      configWith({ JWT_ACCESS_EXPIRES_IN: '45m' }),
    );
    expect(service.getAccessCookieOptions().maxAge).toBe(45 * 60);
  });

  it('falls back to the 15 minute access cookie for an invalid or empty lifetime', () => {
    const invalid = new AuthCookieService(
      configWith({ JWT_ACCESS_EXPIRES_IN: 'soon' }),
    );
    expect(invalid.getAccessCookieOptions().maxAge).toBe(15 * 60);

    const empty = new AuthCookieService(
      configWith({ JWT_ACCESS_EXPIRES_IN: '' }),
    );
    expect(empty.getAccessCookieOptions().maxAge).toBe(15 * 60);
  });

  it('defaults to Lax + non-secure for same-origin http deployments', () => {
    const service = new AuthCookieService(configWith({}));
    expect(service.getAccessCookieOptions().sameSite).toBe('lax');
    expect(service.getAccessCookieOptions().secure).toBe(false);
  });

  it('omits domain for localhost so browsers accept the cookie', () => {
    const localhost = new AuthCookieService(
      configWith({ COOKIE_DOMAIN: 'localhost' }),
    );
    expect(localhost.getAccessCookieOptions().domain).toBeUndefined();
    expect(localhost.getRefreshCookieOptions().domain).toBeUndefined();

    const unset = new AuthCookieService(configWith({}));
    expect(unset.getAccessCookieOptions().domain).toBeUndefined();
  });

  it('passes through a real production domain and secure flags from env', () => {
    const service = new AuthCookieService(
      configWith({
        COOKIE_DOMAIN: 'example.com',
        COOKIE_SECURE: 'true',
        COOKIE_SAMESITE: 'strict',
      }),
    );
    const opts = service.getAccessCookieOptions();
    expect(opts.domain).toBe('example.com');
    expect(opts.secure).toBe(true);
    expect(opts.sameSite).toBe('strict');
  });

  it('sets and clears both cookies with identical scoping options', () => {
    const service = new AuthCookieService(configWith({}));
    const res = { setCookie: jest.fn(), clearCookie: jest.fn() };

    service.setAuthCookies(res as never, {
      accessToken: 'a',
      refreshToken: 'r',
    });
    expect(res.setCookie).toHaveBeenCalledTimes(2);
    expect(res.setCookie).toHaveBeenCalledWith(
      'accessToken',
      'a',
      expect.objectContaining({ httpOnly: true, path: '/' }),
    );
    expect(res.setCookie).toHaveBeenCalledWith(
      'refreshToken',
      'r',
      expect.objectContaining({ httpOnly: true, path: '/' }),
    );

    service.clearAuthCookies(res as never);
    expect(res.clearCookie).toHaveBeenCalledTimes(2);
    const setCalls = res.setCookie.mock.calls as Array<
      [string, string, Record<string, unknown>]
    >;
    const clearCalls = res.clearCookie.mock.calls as Array<
      [string, Record<string, unknown>]
    >;
    const setAccessOpts = setCalls[0][2];
    const clearAccessOpts = clearCalls[0][1];
    // Clear must mirror set scoping or the browser keeps the cookie.
    expect(clearAccessOpts.path).toBe(setAccessOpts.path);
    expect(clearAccessOpts.domain).toBe(setAccessOpts.domain);
    expect(clearAccessOpts.sameSite).toBe(setAccessOpts.sameSite);
    expect(clearAccessOpts.secure).toBe(setAccessOpts.secure);
  });
});
