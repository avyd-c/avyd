import {
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { AuthController } from './auth.controller';
import { ResponseFactory } from 'src/common/response/response.factory';
import { MessageResult } from 'src/common/response/result';

function setup() {
  const authService = {
    loginWithPassword: jest.fn(),
    loginWithOtp: jest.fn(),
    refreshToken: jest.fn(),
    getProfile: jest.fn(),
    logout: jest.fn(),
    logoutAll: jest.fn(),
  };
  const authCookies = {
    setAuthCookies: jest.fn(),
    clearAuthCookies: jest.fn(),
  };
  const otpService = { sendOtpSms: jest.fn() };
  const passwordService = { setPassword: jest.fn(), forgotPassword: jest.fn() };
  const sessionService = { listForUser: jest.fn(), revokeAll: jest.fn() };
  const controller = new AuthController(
    authService as never,
    authCookies as never,
    otpService as never,
    passwordService as never,
    new ResponseFactory(),
    sessionService as never,
  );
  const res = {};
  return {
    controller,
    authService,
    authCookies,
    otpService,
    passwordService,
    sessionService,
    res,
  };
}

describe('AuthController', () => {
  it('issues HttpOnly cookies on password login', async () => {
    const { controller, authService, authCookies, res } = setup();
    authService.loginWithPassword.mockResolvedValue({
      user: { _id: 'u1' },
      accessToken: 'a',
      refreshToken: 'r',
    });

    const result = await controller.loginWithPassword(
      { phonenumber: '09123456789', password: 'secret' } as never,
      res as never,
    );

    expect(authCookies.setAuthCookies).toHaveBeenCalledWith(res, {
      accessToken: 'a',
      refreshToken: 'r',
    });
    // The controller returns a key, never a rendered sentence — the
    // interceptor translates it in the request language.
    expect(result).toBeInstanceOf(MessageResult);
    expect(result.messageKey).toBe('auth.login_success');
    expect(result.data).toEqual({ user: { _id: 'u1' } });
  });

  it('issues cookies on OTP login', async () => {
    const { controller, authService, authCookies, res } = setup();
    authService.loginWithOtp.mockResolvedValue({
      user: { _id: 'u1' },
      accessToken: 'a',
      refreshToken: 'r',
    });

    const result = await controller.loginWithOtp(
      { phonenumber: '09123456789', code: '123456' } as never,
      res as never,
    );
    expect(authCookies.setAuthCookies).toHaveBeenCalledWith(res, {
      accessToken: 'a',
      refreshToken: 'r',
    });
    expect(result).toBeInstanceOf(MessageResult);
    expect((result as MessageResult<unknown>).messageKey).toBe(
      'auth.login_success',
    );
  });

  it('answers a delivered OTP with a message-only result', async () => {
    const { controller, otpService } = setup();
    otpService.sendOtpSms.mockResolvedValue({ success: true });

    const result = await controller.sendOtp({
      phonenumber: '09123456789',
    } as never);

    expect(result).toBeInstanceOf(MessageResult);
    expect(result.messageKey).toBe('auth.otp_send');
    expect(result.data).toBeNull();
  });

  it('throws a bare key when the SMS transport fails', async () => {
    const { controller, otpService } = setup();
    otpService.sendOtpSms.mockResolvedValue({ success: false });

    const failure = controller.sendOtp({
      phonenumber: '09123456789',
    } as never);

    await expect(failure).rejects.toBeInstanceOf(ServiceUnavailableException);
    await expect(failure).rejects.toThrow('auth.otp_send_failed');
    // No success is reported, so the caller never waits for a code that
    // will not arrive.
  });

  it('rejects refresh when the cookie is missing', async () => {
    const { controller, res } = setup();
    await expect(
      controller.refreshToken({ cookies: {} } as never, res as never),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rotates cookies on refresh', async () => {
    const { controller, authService, authCookies, res } = setup();
    authService.refreshToken.mockResolvedValue({
      accessToken: 'new-a',
      refreshToken: 'new-r',
    });

    await controller.refreshToken(
      { cookies: { refreshToken: 'old-r' } } as never,
      res as never,
    );
    expect(authService.refreshToken).toHaveBeenCalledWith('old-r');
    expect(authCookies.setAuthCookies).toHaveBeenCalledWith(res, {
      accessToken: 'new-a',
      refreshToken: 'new-r',
    });
  });

  it('exposes the session profile with a message key', async () => {
    const { controller, authService } = setup();
    authService.getProfile.mockResolvedValue({ user: 'u' });
    const result = await controller.getMe({
      user: { userId: 'u1' },
    } as never);
    expect(authService.getProfile).toHaveBeenCalledWith('u1');
    expect(result).toBeInstanceOf(MessageResult);
    expect(result.messageKey).toBe('user.info_sent_successfully');
    expect(result.data).toEqual({ user: 'u' });
  });

  it('reports a first-time password set distinctly from a change', async () => {
    const { controller, passwordService } = setup();
    passwordService.setPassword.mockResolvedValue({ hadPassword: false });

    const setResult = await controller.setPassword(
      { user: { userId: 'u1' } } as never,
      { newPassword: 'secret12' } as never,
    );
    expect(setResult.messageKey).toBe('auth.password_set');
    expect(setResult.data).toBeNull();

    passwordService.setPassword.mockResolvedValue({ hadPassword: true });
    const changeResult = await controller.setPassword(
      { user: { userId: 'u1' } } as never,
      { password: 'old', newPassword: 'secret12' } as never,
    );
    expect(changeResult.messageKey).toBe('auth.password_updated');
  });

  it('answers a forgotten password with a message-only result', async () => {
    const { controller, passwordService } = setup();
    passwordService.forgotPassword.mockResolvedValue(undefined);

    const result = await controller.forgotPassword({
      phonenumber: '09123456789',
      otp: '123456',
      password: 'secret12',
    } as never);

    expect(result).toBeInstanceOf(MessageResult);
    expect(result.messageKey).toBe('auth.password_updated');
    expect(result.data).toBeNull();
  });

  it('logout blacklists the request bearer token and clears cookies', async () => {
    const { controller, authService, authCookies, res } = setup();
    authService.logout.mockResolvedValue(undefined);

    const result = await controller.logout(
      {
        user: { userId: 'u1' },
        headers: { authorization: 'Bearer abc' },
        cookies: {},
      } as never,
      res as never,
    );

    expect(authCookies.clearAuthCookies).toHaveBeenCalledWith(res);
    // No refresh cookie, no session: only the access token is blacklisted.
    expect(authService.logout).toHaveBeenCalledWith('u1', 'abc', undefined);
    expect(result).toBeInstanceOf(MessageResult);
    expect(result.messageKey).toBe('auth.logout');
  });

  it('logout forwards the refresh cookie so only that session dies', async () => {
    const { controller, authService, authCookies, res } = setup();
    authService.logout.mockResolvedValue(undefined);

    await controller.logout(
      {
        user: { userId: 'u1' },
        headers: {},
        cookies: { accessToken: 'cookie-token', refreshToken: 'refresh-token' },
      } as never,
      res as never,
    );

    expect(authCookies.clearAuthCookies).toHaveBeenCalledWith(res);
    expect(authService.logout).toHaveBeenCalledWith(
      'u1',
      'cookie-token',
      'refresh-token',
    );
  });

  it('logout falls back to the access cookie when no bearer header exists', async () => {
    const { controller, authService, res } = setup();
    authService.logout.mockResolvedValue(undefined);

    await controller.logout(
      {
        user: { userId: 'u1' },
        headers: {},
        cookies: { accessToken: 'cookie-token' },
      } as never,
      res as never,
    );

    expect(authService.logout).toHaveBeenCalledWith(
      'u1',
      'cookie-token',
      undefined,
    );
  });

  it('lists the sessions of the caller only', async () => {
    const { controller, sessionService } = setup();
    sessionService.listForUser.mockResolvedValue([
      {
        id: 's1',
        createdAt: '2026-01-01T00:00:00.000Z',
        lastUsedAt: '2026-01-01T00:00:00.000Z',
      },
    ]);

    const result = await controller.getSessions({
      user: { userId: 'u1' },
      // A caller asking for someone else's sessions must get their own.
      query: { userId: 'attacker' },
      body: { userId: 'attacker' },
    } as never);

    expect(sessionService.listForUser).toHaveBeenCalledTimes(1);
    expect(sessionService.listForUser).toHaveBeenCalledWith('u1');
    expect(sessionService.listForUser).not.toHaveBeenCalledWith('attacker');
    expect(result).toBeInstanceOf(MessageResult);
    expect(result.messageKey).toBe('common.operation_successful');
    expect(result.data).toEqual([
      {
        id: 's1',
        createdAt: '2026-01-01T00:00:00.000Z',
        lastUsedAt: '2026-01-01T00:00:00.000Z',
      },
    ]);
  });

  it('returns an empty session list, never null, when the caller has none', async () => {
    const { controller, sessionService } = setup();
    sessionService.listForUser.mockResolvedValue([]);
    const req = { user: { userId: 'u1' } };

    const result = await controller.getSessions(req as never);

    expect(result).toBeInstanceOf(MessageResult);
    expect(result.messageKey).toBe('common.operation_successful');
    expect(result.data).toEqual([]);
  });

  it('logout-all revokes every session, blacklists the token and clears the cookies', async () => {
    const { controller, authService, authCookies, sessionService, res } =
      setup();
    sessionService.listForUser.mockResolvedValue([
      {
        id: 's1',
        createdAt: '2026-01-01T00:00:00.000Z',
        lastUsedAt: '2026-01-01T00:00:00.000Z',
      },
    ]);
    sessionService.revokeAll.mockResolvedValue(1);
    authService.logoutAll.mockResolvedValue(undefined);

    const result = await controller.logoutAll(
      {
        user: { userId: 'u1' },
        headers: { authorization: 'Bearer abc' },
        cookies: {},
      } as never,
      res as never,
    );

    expect(sessionService.revokeAll).toHaveBeenCalledWith('u1');
    // The sessions are listed before the index is cleared: those ids are what
    // sign-out-everywhere deletes from the fingerprint store.
    expect(authService.logoutAll).toHaveBeenCalledWith('u1', 'abc', ['s1']);
    expect(authCookies.clearAuthCookies).toHaveBeenCalledWith(res);
    expect(result).toBeInstanceOf(MessageResult);
    expect(result.messageKey).toBe('auth.logout_all_success');
    expect(result.data).toEqual({ revokedCount: 1 });
  });

  it('logout-all succeeds with nothing to revoke, so signing out twice works', async () => {
    const { controller, authService, authCookies, sessionService, res } =
      setup();
    sessionService.listForUser.mockResolvedValue([]);
    sessionService.revokeAll.mockResolvedValue(0);
    authService.logoutAll.mockResolvedValue(undefined);

    // Idempotent by contract: 0 revoked is a success, never an error, and the
    // caller is still signed out locally.
    const result = await controller.logoutAll(
      {
        user: { userId: 'u1' },
        headers: {},
        cookies: { accessToken: 'cookie-token' },
      } as never,
      res as never,
    );

    expect(result).toBeInstanceOf(MessageResult);
    expect(result.messageKey).toBe('auth.logout_all_success');
    expect(result.data).toEqual({ revokedCount: 0 });
    expect(authService.logoutAll).toHaveBeenCalledWith(
      'u1',
      'cookie-token',
      [],
    );
    expect(authCookies.clearAuthCookies).toHaveBeenCalledWith(res);
  });
});
