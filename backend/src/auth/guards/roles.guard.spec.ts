import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Roles } from '../decorators/roles.decorator';
import { RolesGuard } from './roles.guard';

const handler = () => undefined;

function setup(roles?: readonly string[]) {
  const reflector = { get: jest.fn(() => roles) };
  const guard = new RolesGuard(reflector as never);
  return { guard, reflector };
}

function context(
  user?: Record<string, unknown>,
  route: () => unknown = handler,
) {
  const getRequest = jest.fn(() => ({ user }));
  const ctx: ExecutionContext = {
    getHandler: () => route,
    switchToHttp: () => ({ getRequest }),
  } as never;
  return { ctx, getRequest };
}

describe('RolesGuard', () => {
  it('leaves a route without @Roles open, without reading the request', () => {
    const { guard, reflector } = setup();
    const { ctx, getRequest } = context();

    expect(guard.canActivate(ctx)).toBe(true);
    expect(reflector.get).toHaveBeenCalledWith('roles', handler);
    expect(getRequest).not.toHaveBeenCalled();
  });

  it('admits every role the route lists', () => {
    const { guard } = setup(['user', 'admin', 'employee']);

    for (const role of ['user', 'admin', 'employee']) {
      expect(guard.canActivate(context({ role }).ctx)).toBe(true);
    }
  });

  it('denies a role the route does not list', () => {
    const { guard } = setup(['user', 'admin']);

    expect(guard.canActivate(context({ role: 'employee' }).ctx)).toBe(false);
  });

  it('does not let an admin through a route that omits admin', () => {
    const { guard } = setup(['user']);

    expect(guard.canActivate(context({ role: 'admin' }).ctx)).toBe(false);
  });

  it('matches role names case-sensitively', () => {
    const { guard } = setup(['admin']);

    expect(guard.canActivate(context({ role: 'Admin' }).ctx)).toBe(false);
    expect(guard.canActivate(context({ role: 'ADMIN' }).ctx)).toBe(false);
    expect(guard.canActivate(context({ role: 'admin' }).ctx)).toBe(true);
  });

  it('denies a token that carries no role', () => {
    const { guard } = setup(['user', 'admin']);

    expect(guard.canActivate(context({}).ctx)).toBe(false);
  });

  it('denies everyone when @Roles() lists no role', () => {
    const { guard } = setup([]);

    expect(guard.canActivate(context({ role: 'admin' }).ctx)).toBe(false);
  });

  it('expects JwtAuthGuard to have populated the user', () => {
    const { guard } = setup(['user']);

    // RolesGuard dereferences request.user: reached anonymously it fails
    // with a TypeError, not a 401/403. Every route pairs it with
    // JwtAuthGuard, which rejects the request first.
    expect(() => guard.canActivate(context().ctx)).toThrow(TypeError);
  });

  describe('against the real @Roles metadata', () => {
    class RestrictedRoute {
      @Roles('user', 'admin')
      handler(): boolean {
        return true;
      }
    }

    // `Reflect.get` reads the method bound-free, the way Nest hands the
    // handler to the reflector.
    const restrictedHandler = Reflect.get(
      RestrictedRoute.prototype,
      'handler',
    ) as () => unknown;

    function allows(role: string): boolean {
      const guard = new RolesGuard(new Reflector());
      return guard.canActivate(context({ role }, restrictedHandler).ctx);
    }

    it('reads the metadata key the decorator writes', () => {
      expect(allows('user')).toBe(true);
      expect(allows('admin')).toBe(true);
      expect(allows('employee')).toBe(false);
    });
  });
});
