import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import type { EmployeeCapability } from 'src/employee/employee-capabilities';
import { CapabilitiesGuard } from './capabilities.guard';
import { RolesGuard } from './roles.guard';
import { REQUIRED_CAPABILITIES } from '../decorators/capabilities.decorator';

const handler = () => undefined;

type GuardLike = { canActivate(ctx: ExecutionContext): boolean };

function setup(required?: readonly EmployeeCapability[]) {
  const reflector = { get: jest.fn(() => required) };
  const guard = new CapabilitiesGuard(reflector as never);
  return { guard, reflector };
}

function context(user?: Record<string, unknown>): ExecutionContext {
  return {
    getHandler: () => handler,
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as never;
}

const employeeWithOrdersWrite = {
  role: 'employee',
  capabilities: ['orders:write'],
};

/** Runs guards in the order Nest does: the first rejection stops the chain. */
function allows(
  guards: GuardLike[],
  user: Record<string, unknown> = employeeWithOrdersWrite,
) {
  const ctx = context(user);
  return guards.every((guard) => guard.canActivate(ctx));
}

function rolesOnly(allowed: string[]) {
  const reflector = { get: jest.fn(() => allowed) };
  return new RolesGuard(reflector as never);
}

describe('CapabilitiesGuard', () => {
  it('leaves a route with no capability requirement alone', () => {
    const { guard, reflector } = setup();

    expect(guard.canActivate(context())).toBe(true);
    expect(reflector.get).toHaveBeenCalledWith(REQUIRED_CAPABILITIES, handler);
  });

  it('lets the owner through without any capability claim', () => {
    const { guard } = setup(['orders:write']);

    expect(guard.canActivate(context({ role: 'user' }))).toBe(true);
  });

  it('lets the platform admin through without any capability claim', () => {
    const { guard } = setup(['orders:write']);

    expect(guard.canActivate(context({ role: 'admin' }))).toBe(true);
  });

  it('lets an employee holding every required capability through', () => {
    const { guard } = setup(['orders:read', 'orders:write']);
    const user = {
      role: 'employee',
      capabilities: ['orders:read', 'orders:write'],
    };

    expect(guard.canActivate(context(user))).toBe(true);
  });

  it('ignores capabilities beyond the required ones', () => {
    const { guard } = setup(['orders:read']);
    const user = {
      role: 'employee',
      capabilities: ['orders:read', 'media:write'],
    };

    expect(guard.canActivate(context(user))).toBe(true);
  });

  it('denies an employee missing one of the required capabilities', () => {
    const { guard } = setup(['orders:read', 'orders:write']);
    const ctx = context({ role: 'employee', capabilities: ['orders:read'] });

    expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
  });

  it('answers a denial with the capability key', () => {
    const { guard } = setup(['orders:read']);
    const ctx = context({ role: 'employee' });

    let caught: unknown;
    try {
      guard.canActivate(ctx);
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(ForbiddenException);
    expect((caught as ForbiddenException).message).toBe(
      'employee.capability_denied',
    );
  });

  it('denies an old employee token that carries no capability claim', () => {
    const { guard } = setup(['orders:read']);

    expect(() => guard.canActivate(context({ role: 'employee' }))).toThrow(
      ForbiddenException,
    );
  });

  it('still admits an old employee token where nothing is required', () => {
    const { guard } = setup();

    expect(guard.canActivate(context({ role: 'employee' }))).toBe(true);
  });

  it('denies an employee whose claim holds only unknown codes', () => {
    const { guard } = setup(['orders:read']);
    const ctx = context({ role: 'employee', capabilities: ['orders:delete'] });

    expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
  });

  it('fails closed when no authenticated user reached the guard', () => {
    const { guard } = setup(['orders:read']);

    expect(() => guard.canActivate(context())).toThrow(ForbiddenException);
  });

  it('treats a role outside the token union as unprivileged', () => {
    const { guard } = setup(['orders:read']);
    const ctx = context({ role: 'ghost', capabilities: [] });

    expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
  });

  describe('composed with RolesGuard', () => {
    it('admits an employee the role list includes', () => {
      const { guard } = setup(['orders:write']);
      const roles = rolesOnly(['user', 'admin', 'employee']);

      expect(allows([roles, guard])).toBe(true);
    });

    it('never lets a capability widen the role list', () => {
      const { guard } = setup(['orders:write']);
      const roles = rolesOnly(['user', 'admin']);

      // The roles guard runs first: an employee stays out of an owner route.
      expect(allows([roles, guard])).toBe(false);
    });

    it('denies an employee who lacks the capability', () => {
      const { guard } = setup(['orders:read']);
      const roles = rolesOnly(['user', 'admin', 'employee']);

      expect(() => allows([roles, guard])).toThrow(ForbiddenException);
    });
  });
});
