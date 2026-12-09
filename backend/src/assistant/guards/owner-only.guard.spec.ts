import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { payloadType } from 'src/auth/interfaces/jwt-payload.interface';
import { OwnerOnlyGuard } from './owner-only.guard';

/** A token payload with the tenant filled in; only `role` varies here. */
function payload(role: payloadType['role']): payloadType {
  return { userId: randomUUID(), ownerId: randomUUID(), role };
}

/** The guard reads nothing but `request.user`. */
function contextFor(user: payloadType): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as never;
}

describe('OwnerOnlyGuard', () => {
  it('admits the business owner', () => {
    const guard = new OwnerOnlyGuard();

    expect(guard.canActivate(contextFor(payload('user')))).toBe(true);
  });

  it('admits an admin', () => {
    const guard = new OwnerOnlyGuard();

    expect(guard.canActivate(contextFor(payload('admin')))).toBe(true);
  });

  it('refuses an employee with assistant.owner_only, not the generic forbidden', () => {
    const guard = new OwnerOnlyGuard();

    let thrown: unknown;
    try {
      guard.canActivate(contextFor(payload('employee')));
    } catch (error) {
      thrown = error;
    }

    // The AC is a translated 403: an English "Forbidden resource" from
    // RolesGuard would not carry the key.
    expect(thrown).toBeInstanceOf(ForbiddenException);
    expect((thrown as ForbiddenException).message).toBe('assistant.owner_only');
    expect((thrown as ForbiddenException).getStatus()).toBe(403);
  });
});
