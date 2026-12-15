import {
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { AuthService } from './services/auth.service';

const PASSWORD = 'secret';
const HASH = bcrypt.hashSync(PASSWORD, 4);

function setup() {
  const userService = {
    findByPhone: jest.fn(),
    findById: jest.fn(),
    create: jest.fn(),
    getUser: jest.fn(),
  };
  const otpService = { verifyOtp: jest.fn() };
  const tokenService = {
    generateTokens: jest.fn(),
    verifyRefreshToken: jest.fn(),
    extractSessionId: jest.fn(),
    invalidateTokens: jest.fn(),
    invalidateAllTokens: jest.fn(),
    invalidateSession: jest.fn(),
    revokeAllSessions: jest.fn(),
    clearAccountBlacklist: jest.fn(),
  };
  const employeeService = {
    findByUsername: jest.fn(),
    findByIdAny: jest.fn(),
  };
  const sessionService = {
    revokeSession: jest.fn(),
  };
  const deviceService = {
    revokeBySession: jest.fn(),
    revokeAll: jest.fn(),
  };
  const service = new AuthService(
    userService as never,
    otpService as never,
    tokenService as never,
    employeeService as never,
    sessionService as never,
    deviceService as never,
  );
  return {
    service,
    userService,
    otpService,
    tokenService,
    employeeService,
    sessionService,
    deviceService,
  };
}

/** A plain Prisma row, with the hash the service compares against. */
function userRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'uid-1',
    name: 'test',
    phonenumber: '09123456789',
    role: 'user',
    password: HASH,
    isActive: true,
    ...overrides,
  };
}

/** The owner row an employee's tenant lookup returns. */
function ownerRow(isActive = true) {
  return { id: 'owner-1', isActive };
}

/** An employee token lookup: only the owner id resolves to a user row. */
function ownerLookup(isActive = true) {
  return (id: string) =>
    Promise.resolve(id === 'owner-1' ? ownerRow(isActive) : null);
}

/** Captures Logger.warn for one test; the caller restores it. */
function captureWarn(): jest.SpyInstance {
  return jest
    .spyOn(Logger.prototype, 'warn')
    .mockImplementation(() => undefined);
}

describe('AuthService', () => {
  it('logs in with correct credentials and issues the user subject', async () => {
    const { service, userService, tokenService } = setup();
    const user = userRow();
    userService.findByPhone.mockResolvedValue(user);
    tokenService.generateTokens.mockResolvedValue({
      accessToken: 'a',
      refreshToken: 'r',
    });

    const result = await service.loginWithPassword('09123456789', PASSWORD);

    expect(result.accessToken).toBe('a');
    expect(result.refreshToken).toBe('r');
    expect(tokenService.generateTokens).toHaveBeenCalledWith(
      {
        id: 'uid-1',
        ownerId: 'uid-1',
        role: 'user',
        phonenumber: '09123456789',
      },
      undefined,
      {},
    );
  });

  it('rejects login for an unknown phone number', async () => {
    const { service, userService } = setup();
    userService.findByPhone.mockResolvedValue(null);

    await expect(
      service.loginWithPassword('09123456789', PASSWORD),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('rejects login with a wrong password', async () => {
    const { service, userService, tokenService } = setup();
    userService.findByPhone.mockResolvedValue(userRow());

    await expect(
      service.loginWithPassword('09123456789', 'wrong'),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(tokenService.generateTokens).not.toHaveBeenCalled();
  });

  it('rejects a password login for a user with no password set', async () => {
    const { service, userService } = setup();
    userService.findByPhone.mockResolvedValue(userRow({ password: null }));

    await expect(
      service.loginWithPassword('09123456789', PASSWORD),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects a password login for a disabled user', async () => {
    const { service, userService, tokenService } = setup();
    userService.findByPhone.mockResolvedValue(userRow({ isActive: false }));

    const err = await service
      .loginWithPassword('09123456789', PASSWORD)
      .catch((e: unknown) => e);

    expect(err).toBeInstanceOf(UnauthorizedException);
    expect((err as UnauthorizedException).message).toBe(
      'auth.account_disabled',
    );
    expect(tokenService.generateTokens).not.toHaveBeenCalled();
  });

  it('rejects OTP login with an invalid code', async () => {
    const { service, otpService } = setup();
    otpService.verifyOtp.mockResolvedValue(false);

    await expect(
      service.loginWithOtp('09123456789', '000000'),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('auto-registers unknown users on valid OTP login', async () => {
    const { service, userService, otpService, tokenService } = setup();
    otpService.verifyOtp.mockResolvedValue(true);
    userService.findByPhone.mockResolvedValue(null);
    const created = userRow({ password: null });
    userService.create.mockResolvedValue(created);
    tokenService.generateTokens.mockResolvedValue({
      accessToken: 'a',
      refreshToken: 'r',
    });

    const result = await service.loginWithOtp('09123456789', '123456');

    expect(userService.create).toHaveBeenCalledWith({
      phonenumber: '09123456789',
    });
    expect(tokenService.generateTokens).toHaveBeenCalledWith(
      {
        id: 'uid-1',
        ownerId: 'uid-1',
        role: 'user',
        phonenumber: '09123456789',
      },
      undefined,
      {},
    );
    expect(result.accessToken).toBe('a');
  });

  it('logs in existing users on valid OTP without duplicating the account', async () => {
    const { service, userService, otpService, tokenService } = setup();
    otpService.verifyOtp.mockResolvedValue(true);
    const existing = userRow();
    userService.findByPhone.mockResolvedValue(existing);
    tokenService.generateTokens.mockResolvedValue({
      accessToken: 'a',
      refreshToken: 'r',
    });

    await service.loginWithOtp('09123456789', '123456');

    expect(userService.create).not.toHaveBeenCalled();
    expect(tokenService.generateTokens).toHaveBeenCalledWith(
      {
        id: 'uid-1',
        ownerId: 'uid-1',
        role: 'user',
        phonenumber: '09123456789',
      },
      undefined,
      {},
    );
  });

  it('rejects an OTP login for an existing disabled user without minting', async () => {
    const { service, userService, otpService, tokenService } = setup();
    otpService.verifyOtp.mockResolvedValue(true);
    userService.findByPhone.mockResolvedValue(userRow({ isActive: false }));

    const err = await service
      .loginWithOtp('09123456789', '123456')
      .catch((e: unknown) => e);

    expect(err).toBeInstanceOf(UnauthorizedException);
    expect((err as UnauthorizedException).message).toBe(
      'auth.account_disabled',
    );
    expect(userService.create).not.toHaveBeenCalled();
    expect(tokenService.generateTokens).not.toHaveBeenCalled();
  });

  it('refreshes with a valid refresh token and rotates the pair', async () => {
    const { service, userService, tokenService } = setup();
    tokenService.verifyRefreshToken.mockResolvedValue({
      userId: 'uid-1',
      sessionId: 'sid-1',
    });
    userService.findById.mockResolvedValue(userRow());
    tokenService.generateTokens.mockResolvedValue({
      accessToken: 'new-a',
      refreshToken: 'new-r',
    });

    const result = await service.refreshToken('old-r');

    expect(result.accessToken).toBe('new-a');
    // The verified session is passed back, so the rotation keeps this device
    // while every other device keeps its own session.
    expect(tokenService.generateTokens).toHaveBeenCalledWith(
      {
        id: 'uid-1',
        ownerId: 'uid-1',
        role: 'user',
        phonenumber: '09123456789',
      },
      'sid-1',
      { deviceId: undefined },
    );
  });

  it('rejects refresh with an invalid token', async () => {
    const { service, tokenService } = setup();
    tokenService.verifyRefreshToken.mockResolvedValue(null);

    await expect(service.refreshToken('bogus')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('rejects refresh for a disabled user without rotating', async () => {
    const { service, userService, tokenService } = setup();
    tokenService.verifyRefreshToken.mockResolvedValue({
      userId: 'uid-1',
      sessionId: 'sid-1',
    });
    userService.findById.mockResolvedValue(userRow({ isActive: false }));

    const err = await service.refreshToken('r').catch((e: unknown) => e);

    expect(err).toBeInstanceOf(UnauthorizedException);
    expect((err as UnauthorizedException).message).toBe(
      'auth.account_disabled',
    );
    expect(tokenService.generateTokens).not.toHaveBeenCalled();
  });

  it('rejects refresh when neither a user nor an employee exists', async () => {
    const { service, userService, employeeService, tokenService } = setup();
    tokenService.verifyRefreshToken.mockResolvedValue({
      userId: 'uid-1',
      sessionId: 'sid-1',
    });
    userService.findById.mockResolvedValue(null);
    employeeService.findByIdAny.mockResolvedValue(null);

    await expect(service.refreshToken('r')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );

    // No subject, no rotation: nothing is issued for a ghost session.
    expect(tokenService.generateTokens).not.toHaveBeenCalled();
  });

  it('refreshes an employee session from the employee table', async () => {
    const { service, userService, employeeService, tokenService } = setup();
    tokenService.verifyRefreshToken.mockResolvedValue({
      userId: 'emp-1',
      sessionId: 'sid-e',
    });
    userService.findById.mockImplementation(ownerLookup());
    employeeService.findByIdAny.mockResolvedValue({
      id: 'emp-1',
      ownerId: 'owner-1',
      username: 'sara',
      isActive: true,
      permissions: ['orders:read'],
    });
    tokenService.generateTokens.mockResolvedValue({
      accessToken: 'a',
      refreshToken: 'r',
    });

    await service.refreshToken('r');

    expect(tokenService.generateTokens).toHaveBeenCalledWith(
      {
        id: 'emp-1',
        ownerId: 'owner-1',
        role: 'employee',
        username: 'sara',
        capabilities: ['orders:read'],
      },
      'sid-e',
      { deviceId: undefined },
    );
  });

  it('rejects refresh for a disabled employee without rotating', async () => {
    const { service, userService, employeeService, tokenService } = setup();
    tokenService.verifyRefreshToken.mockResolvedValue({
      userId: 'emp-1',
      sessionId: 'sid-e',
    });
    userService.findById.mockImplementation(ownerLookup());
    employeeService.findByIdAny.mockResolvedValue({
      id: 'emp-1',
      ownerId: 'owner-1',
      username: 'sara',
      isActive: false,
    });

    const err = await service.refreshToken('r').catch((e: unknown) => e);

    expect(err).toBeInstanceOf(UnauthorizedException);
    expect((err as UnauthorizedException).message).toBe(
      'auth.account_disabled',
    );
    expect(tokenService.generateTokens).not.toHaveBeenCalled();
  });

  it('logs an employee in with the bcrypt hash from the employee row', async () => {
    const { service, userService, employeeService, tokenService } = setup();
    userService.findById.mockResolvedValue(ownerRow());
    employeeService.findByUsername.mockResolvedValue({
      id: 'emp-1',
      ownerId: 'owner-1',
      username: 'sara',
      isActive: true,
      password: HASH,
      name: 'سارا',
      permissions: ['orders:read', 'shifts:write'],
    });
    tokenService.generateTokens.mockResolvedValue({
      accessToken: 'a',
      refreshToken: 'r',
    });

    const result = await service.loginEmployee('sara', PASSWORD);

    expect(tokenService.generateTokens).toHaveBeenCalledWith(
      {
        id: 'emp-1',
        ownerId: 'owner-1',
        role: 'employee',
        username: 'sara',
        capabilities: ['orders:read', 'shifts:write'],
      },
      undefined,
      {},
    );
    expect(result.accessToken).toBe('a');
    expect(result.user.role).toBe('employee');
  });

  it('rejects an employee login for a disabled employee after the password matches', async () => {
    const { service, userService, employeeService, tokenService } = setup();
    userService.findById.mockResolvedValue(ownerRow());
    employeeService.findByUsername.mockResolvedValue({
      id: 'emp-1',
      ownerId: 'owner-1',
      username: 'sara',
      isActive: false,
      password: HASH,
      name: 'سارا',
    });

    const err = await service
      .loginEmployee('sara', PASSWORD)
      .catch((e: unknown) => e);

    expect(err).toBeInstanceOf(UnauthorizedException);
    expect((err as UnauthorizedException).message).toBe(
      'auth.account_disabled',
    );
    expect(tokenService.generateTokens).not.toHaveBeenCalled();
  });

  it('rejects an employee login when the owning tenant is disabled', async () => {
    const { service, userService, employeeService, tokenService } = setup();
    userService.findById.mockResolvedValue(ownerRow(false));
    employeeService.findByUsername.mockResolvedValue({
      id: 'emp-1',
      ownerId: 'owner-1',
      username: 'sara',
      isActive: true,
      password: HASH,
      name: 'سارا',
    });

    const err = await service
      .loginEmployee('sara', PASSWORD)
      .catch((e: unknown) => e);

    expect(userService.findById).toHaveBeenCalledWith('owner-1');
    expect(err).toBeInstanceOf(UnauthorizedException);
    expect((err as UnauthorizedException).message).toBe(
      'auth.account_disabled',
    );
    expect(tokenService.generateTokens).not.toHaveBeenCalled();
  });

  it('refuses an employee login whose owner row is missing', async () => {
    const { service, userService, employeeService, tokenService } = setup();
    userService.findById.mockResolvedValue(null);
    employeeService.findByUsername.mockResolvedValue({
      id: 'emp-1',
      ownerId: 'owner-1',
      username: 'sara',
      isActive: true,
      password: HASH,
      name: 'سارا',
    });

    await expect(
      service.loginEmployee('sara', PASSWORD),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(tokenService.generateTokens).not.toHaveBeenCalled();
  });

  it('rejects an employee refresh when the owning tenant is disabled', async () => {
    const { service, userService, employeeService, tokenService } = setup();
    tokenService.verifyRefreshToken.mockResolvedValue({
      userId: 'emp-1',
      sessionId: 'sid-e',
    });
    userService.findById.mockImplementation(ownerLookup(false));
    employeeService.findByIdAny.mockResolvedValue({
      id: 'emp-1',
      ownerId: 'owner-1',
      username: 'sara',
      isActive: true,
    });

    const err = await service.refreshToken('r').catch((e: unknown) => e);

    expect(userService.findById).toHaveBeenCalledWith('owner-1');
    expect(err).toBeInstanceOf(UnauthorizedException);
    expect((err as UnauthorizedException).message).toBe(
      'auth.account_disabled',
    );
    expect(tokenService.generateTokens).not.toHaveBeenCalled();
  });

  it('still reports a wrong password for a disabled employee', async () => {
    const { service, employeeService } = setup();
    employeeService.findByUsername.mockResolvedValue({
      id: 'emp-1',
      ownerId: 'owner-1',
      username: 'sara',
      isActive: false,
      password: HASH,
      name: 'سارا',
    });

    const err = await service
      .loginEmployee('sara', 'wrong')
      .catch((e: unknown) => e);

    expect(err).toBeInstanceOf(UnauthorizedException);
    expect((err as UnauthorizedException).message).toBe(
      'auth.invalid_password',
    );
  });

  it('logout invalidates the session server-side', async () => {
    const { service, tokenService, deviceService } = setup();

    await service.logout('uid-1', 'access-token');

    // No refresh cookie, no session: only the access token is blacklisted and
    // the session id is never even read off a token.
    expect(tokenService.extractSessionId).not.toHaveBeenCalled();
    expect(tokenService.invalidateTokens).toHaveBeenCalledWith(
      'uid-1',
      'access-token',
      undefined,
    );
    // No session id, no device to revoke.
    expect(deviceService.revokeBySession).not.toHaveBeenCalled();
  });

  it('logout forwards the refresh cookie so only that session dies', async () => {
    const { service, tokenService, deviceService } = setup();
    tokenService.extractSessionId.mockReturnValue('sid-1');

    await service.logout('uid-1', 'access-token', 'refresh-token');

    expect(tokenService.extractSessionId).toHaveBeenCalledWith('refresh-token');
    expect(tokenService.invalidateTokens).toHaveBeenCalledWith(
      'uid-1',
      'access-token',
      'sid-1',
    );
    // The device registered by that session stops receiving notifications.
    expect(deviceService.revokeBySession).toHaveBeenCalledWith(
      'uid-1',
      'sid-1',
    );
  });

  it('logout falls back to the access-token session when no refresh cookie exists', async () => {
    const { service, tokenService, deviceService } = setup();

    await service.logout('uid-1', 'access-token', undefined, 'sid-access');

    expect(tokenService.extractSessionId).not.toHaveBeenCalled();
    expect(deviceService.revokeBySession).toHaveBeenCalledWith(
      'uid-1',
      'sid-access',
    );
    expect(tokenService.invalidateTokens).toHaveBeenCalledWith(
      'uid-1',
      'access-token',
      'sid-access',
    );
  });

  it('logout prefers the refresh session id over the access-token sid', async () => {
    const { service, tokenService, deviceService } = setup();
    tokenService.extractSessionId.mockReturnValue('sid-refresh');

    await service.logout(
      'uid-1',
      'access-token',
      'refresh-token',
      'sid-access',
    );

    expect(deviceService.revokeBySession).toHaveBeenCalledWith(
      'uid-1',
      'sid-refresh',
    );
  });

  it('logout revokes the device before the session tokens die', async () => {
    const { service, tokenService, deviceService } = setup();
    tokenService.extractSessionId.mockReturnValue('sid-1');

    await service.logout('uid-1', 'access-token', 'refresh-token');

    // The row is found by the session id, so it must be revoked while that
    // session is still the one being invalidated.
    expect(
      deviceService.revokeBySession.mock.invocationCallOrder[0],
    ).toBeLessThan(tokenService.invalidateTokens.mock.invocationCallOrder[0]);
  });

  it('logout still invalidates the tokens when device revocation fails', async () => {
    const warn = captureWarn();
    const { service, tokenService, deviceService } = setup();
    tokenService.extractSessionId.mockReturnValue('sid-1');
    deviceService.revokeBySession.mockRejectedValue(new Error('db down'));

    await service.logout('uid-1', 'access-token', 'refresh-token');

    // A stale device row is recoverable; a session left alive is not.
    expect(warn).toHaveBeenCalled();
    expect(tokenService.invalidateTokens).toHaveBeenCalledWith(
      'uid-1',
      'access-token',
      'sid-1',
    );
    warn.mockRestore();
  });

  it('logout-all invalidates every listed session', async () => {
    const { service, tokenService } = setup();

    await service.logoutAll('uid-1', 'access-token', ['sid-1', 'sid-2']);

    expect(tokenService.invalidateAllTokens).toHaveBeenCalledWith(
      'uid-1',
      'access-token',
      ['sid-1', 'sid-2'],
    );
  });

  it('logout-all revokes every device of the user before the tokens die', async () => {
    const { service, tokenService, deviceService } = setup();

    await service.logoutAll('uid-1', 'access-token', ['sid-1']);

    expect(deviceService.revokeAll).toHaveBeenCalledWith('uid-1');
    expect(deviceService.revokeAll.mock.invocationCallOrder[0]).toBeLessThan(
      tokenService.invalidateAllTokens.mock.invocationCallOrder[0],
    );
  });

  it('logout-all still invalidates the tokens when device revocation fails', async () => {
    const warn = captureWarn();
    const { service, tokenService, deviceService } = setup();
    deviceService.revokeAll.mockRejectedValue(new Error('db down'));

    await service.logoutAll('uid-1', 'access-token', ['sid-1']);

    expect(warn).toHaveBeenCalled();
    expect(tokenService.invalidateAllTokens).toHaveBeenCalledWith(
      'uid-1',
      'access-token',
      ['sid-1'],
    );
    warn.mockRestore();
  });

  it('returns the profile for the session endpoint', async () => {
    const { service, userService } = setup();
    userService.findById.mockResolvedValue({ id: 'uid-1' });
    userService.getUser.mockResolvedValue({ user: 'u' });

    await expect(service.getProfile('uid-1')).resolves.toEqual({ user: 'u' });
    expect(userService.getUser).toHaveBeenCalledWith('uid-1');
  });

  it('returns the employee profile with role "employee" on the /auth/me fallback', async () => {
    const { service, userService, employeeService } = setup();
    userService.findById.mockResolvedValue(null);
    employeeService.findByIdAny.mockResolvedValue({
      id: 'emp-1',
      ownerId: 'owner-1',
      username: 'sara',
      name: 'سارا',
      position: null,
      isActive: true,
      createdAt: new Date('2026-10-01T08:00:00.000Z'),
      updatedAt: new Date('2026-10-02T08:00:00.000Z'),
      cashRegisters: [],
    });

    const result = await service.getProfile('emp-1');

    expect(result.user.role).toBe('employee');
    expect(employeeService.findByIdAny).toHaveBeenCalledWith('emp-1');
    expect(userService.getUser).not.toHaveBeenCalled();
  });

  it('revokeAllSessions delegates to the token service', async () => {
    const { service, tokenService } = setup();
    tokenService.revokeAllSessions.mockResolvedValue(2);

    await expect(service.revokeAllSessions('uid-1')).resolves.toBe(2);
    expect(tokenService.revokeAllSessions).toHaveBeenCalledWith('uid-1');
  });

  it('clearAccountBlacklist delegates to the token service', async () => {
    const { service, tokenService } = setup();
    tokenService.clearAccountBlacklist.mockResolvedValue(undefined);

    await service.clearAccountBlacklist('uid-1');

    expect(tokenService.clearAccountBlacklist).toHaveBeenCalledWith('uid-1');
  });

  it('forwards the device identity to the token service on login', async () => {
    const { service, userService, tokenService } = setup();
    userService.findByPhone.mockResolvedValue(userRow());
    tokenService.generateTokens.mockResolvedValue({
      accessToken: 'a',
      refreshToken: 'r',
    });

    await service.loginWithPassword('09123456789', PASSWORD, {
      deviceId: 'device-1',
      deviceName: 'Chrome',
      userAgent: 'Mozilla/5.0',
    });

    expect(tokenService.generateTokens).toHaveBeenCalledWith(
      expect.anything(),
      undefined,
      {
        deviceId: 'device-1',
        deviceName: 'Chrome',
        userAgent: 'Mozilla/5.0',
      },
    );
  });

  it('carries the verified device id forward on refresh', async () => {
    const { service, userService, tokenService } = setup();
    tokenService.verifyRefreshToken.mockResolvedValue({
      userId: 'uid-1',
      sessionId: 'sid-1',
      deviceId: 'device-1',
    });
    userService.findById.mockResolvedValue(userRow());
    tokenService.generateTokens.mockResolvedValue({
      accessToken: 'new-a',
      refreshToken: 'new-r',
    });

    await service.refreshToken('old-r');

    // The device id rides through the rotation instead of being re-derived.
    expect(tokenService.generateTokens).toHaveBeenCalledWith(
      expect.anything(),
      'sid-1',
      { deviceId: 'device-1' },
    );
  });

  describe('revokeSession', () => {
    it('revokes the record and then its fingerprints', async () => {
      const { service, sessionService, tokenService } = setup();
      sessionService.revokeSession.mockResolvedValue(undefined);

      await service.revokeSession('uid-1', 'sid-1', 'access-token', true);

      expect(sessionService.revokeSession).toHaveBeenCalledWith(
        'uid-1',
        'sid-1',
      );
      expect(tokenService.invalidateSession).toHaveBeenCalledWith(
        'uid-1',
        'sid-1',
        'access-token',
        true,
      );
      // The account-wide logout paths must never run for one session.
      expect(tokenService.invalidateTokens).not.toHaveBeenCalled();
      expect(tokenService.invalidateAllTokens).not.toHaveBeenCalled();
    });

    it('revokes the devices of that session once the record is revoked', async () => {
      const { service, sessionService, tokenService, deviceService } = setup();
      sessionService.revokeSession.mockResolvedValue(undefined);

      await service.revokeSession('uid-1', 'sid-1', 'access-token', true);

      expect(deviceService.revokeBySession).toHaveBeenCalledWith(
        'uid-1',
        'sid-1',
      );
      // Only after the session is proven revocable…
      expect(
        sessionService.revokeSession.mock.invocationCallOrder[0],
      ).toBeLessThan(deviceService.revokeBySession.mock.invocationCallOrder[0]);
      // …and before its tokens die, like logout.
      expect(
        deviceService.revokeBySession.mock.invocationCallOrder[0],
      ).toBeLessThan(
        tokenService.invalidateSession.mock.invocationCallOrder[0],
      );
      // Never the whole account from a single-session route.
      expect(deviceService.revokeAll).not.toHaveBeenCalled();
    });

    it('never touches fingerprints for a foreign session', async () => {
      const { service, sessionService, tokenService, deviceService } = setup();
      sessionService.revokeSession.mockRejectedValue(
        new NotFoundException('auth.session_not_found'),
      );

      await expect(
        service.revokeSession('uid-1', 'foreign-session'),
      ).rejects.toBeInstanceOf(NotFoundException);

      expect(tokenService.invalidateSession).not.toHaveBeenCalled();
      // A foreign session's devices are not ours to revoke either.
      expect(deviceService.revokeBySession).not.toHaveBeenCalled();
    });

    it('invalidates the session even when device revocation fails', async () => {
      const warn = captureWarn();
      const { service, sessionService, tokenService, deviceService } = setup();
      sessionService.revokeSession.mockResolvedValue(undefined);
      deviceService.revokeBySession.mockRejectedValue(new Error('db down'));

      await service.revokeSession('uid-1', 'sid-1', 'access-token', true);

      expect(warn).toHaveBeenCalled();
      expect(tokenService.invalidateSession).toHaveBeenCalledWith(
        'uid-1',
        'sid-1',
        'access-token',
        true,
      );
      warn.mockRestore();
    });
  });
});
