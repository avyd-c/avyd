import { UnauthorizedException } from '@nestjs/common';
import { JwtStrategy } from './jwt.strategy';

const USER_ID = '3f1a2b3c-4d5e-4f60-8a9b-0c1d2e3f4a5b';
const OWNER_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const EMPLOYEE_ID = '11111111-2222-4333-8444-555555555555';
const TOKEN = 'an-access-token';
const CUTOFF = 1_800_000_000_000;

function setup(entries: Record<string, unknown> = {}) {
  const cache = {
    get: jest.fn((key: string) => Promise.resolve(entries[key] ?? null)),
  };
  const config = { get: jest.fn(() => 'test-access-secret') };
  const strategy = new JwtStrategy(config as never, cache as never);
  return { strategy, cache };
}

function request() {
  return { cookies: { accessToken: TOKEN }, headers: {} } as never;
}

function payload(iat?: number) {
  return { userId: USER_ID, ownerId: USER_ID, role: 'user' as const, iat };
}

function employeePayload(iat?: number, ownerId = OWNER_ID) {
  return {
    userId: EMPLOYEE_ID,
    ownerId,
    role: 'employee' as const,
    iat,
  };
}

describe('JwtStrategy', () => {
  it('rejects an access token on its own blacklist entry', async () => {
    const { strategy } = setup({ [`bl_access:${TOKEN}`]: true });

    await expect(
      strategy.validate(request(), payload(CUTOFF / 1000 + 60)),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects every token while a legacy account-wide flag is stored', async () => {
    const { strategy } = setup({ [`bl_user:${USER_ID}`]: true });

    await expect(
      strategy.validate(request(), payload(CUTOFF / 1000 + 60)),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects an access token issued before the account cutoff', async () => {
    const { strategy } = setup({ [`bl_user:${USER_ID}`]: CUTOFF });

    await expect(
      strategy.validate(request(), payload(CUTOFF / 1000 - 1)),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('accepts an access token issued at or after the account cutoff', async () => {
    const { strategy } = setup({ [`bl_user:${USER_ID}`]: CUTOFF });

    // The cutoff carries milliseconds while `iat` is second-granularity, so the
    // comparison is strict: a token issued before the stored instant is dead,
    // one issued at or after it survives.
    await expect(
      strategy.validate(request(), payload(CUTOFF / 1000)),
    ).resolves.toMatchObject({ userId: USER_ID });
    await expect(
      strategy.validate(request(), payload(CUTOFF / 1000 + 1)),
    ).resolves.toMatchObject({ userId: USER_ID });
  });

  it('accepts when no blacklist entry is stored', async () => {
    const { strategy } = setup();

    await expect(
      strategy.validate(request(), payload(CUTOFF / 1000)),
    ).resolves.toMatchObject({ userId: USER_ID });
  });

  it('forwards the session and device claims of the access token', async () => {
    const { strategy } = setup();

    await expect(
      strategy.validate(request(), {
        ...payload(CUTOFF / 1000),
        sid: 'session-1',
        did: 'device-1',
      }),
    ).resolves.toMatchObject({ sid: 'session-1', did: 'device-1' });
  });

  it('forwards neither claim for a legacy access token', async () => {
    const { strategy } = setup();

    const user = await strategy.validate(request(), payload(CUTOFF / 1000));

    // No sid/did claim: routes fall back to "no current session" and the
    // implicit device, instead of failing.
    expect(user.sid).toBeUndefined();
    expect(user.did).toBeUndefined();
  });

  it('fails closed on a cutoff with no token issue time', async () => {
    const { strategy } = setup({ [`bl_user:${USER_ID}`]: CUTOFF });

    await expect(
      strategy.validate(request(), payload()),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects an employee access token while its tenant is suspended', async () => {
    const { strategy } = setup({ [`bl_owner:${OWNER_ID}`]: true });

    // The employee's own user key is clean: suspension is tenant-wide.
    await expect(
      strategy.validate(request(), employeePayload(CUTOFF / 1000 + 60)),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects the owner access token while its tenant is suspended', async () => {
    const { strategy } = setup({ [`bl_owner:${USER_ID}`]: true });

    await expect(
      strategy.validate(request(), payload(CUTOFF / 1000 + 60)),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('does not reject a token from another tenant', async () => {
    const { strategy } = setup({ [`bl_owner:${OWNER_ID}`]: true });

    await expect(
      strategy.validate(
        request(),
        employeePayload(CUTOFF / 1000, '99999999-8888-4777-8666-555555555555'),
      ),
    ).resolves.toMatchObject({ userId: EMPLOYEE_ID });
  });

  it('honours a tenant suspension cutoff for employee tokens', async () => {
    const { strategy } = setup({ [`bl_owner:${OWNER_ID}`]: CUTOFF });

    await expect(
      strategy.validate(request(), employeePayload(CUTOFF / 1000 - 1)),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(
      strategy.validate(request(), employeePayload(CUTOFF / 1000 + 1)),
    ).resolves.toMatchObject({ userId: EMPLOYEE_ID });
  });

  it('forwards the capability claim of an employee access token', async () => {
    const { strategy } = setup();

    await expect(
      strategy.validate(request(), {
        ...employeePayload(CUTOFF / 1000),
        capabilities: ['orders:read'],
      }),
    ).resolves.toMatchObject({ capabilities: ['orders:read'] });
  });

  it('forwards no capability claim for a legacy employee token', async () => {
    const { strategy } = setup();

    const user = await strategy.validate(
      request(),
      employeePayload(CUTOFF / 1000),
    );

    // No claim means no capabilities; routes that require none still pass.
    expect(user.capabilities).toBeUndefined();
  });
});
