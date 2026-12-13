import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { CustomFastifyRequest } from 'src/common/types/custom-request.interface';
import type { EmployeeCapability } from 'src/employee/employee-capabilities';
import { missingCapabilities } from 'src/employee/employee-capabilities';
import { REQUIRED_CAPABILITIES } from '../decorators/capabilities.decorator';

/**
 * Enforces `@RequireCapabilities` for employee callers.
 *
 * Placement is `@UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard)`: the
 * JWT guard fills `request.user`, the roles guard applies the route's role
 * list, and this guard narrows employees to the capabilities they were
 * granted. It never widens access: a route that excludes `employee` in
 * `@Roles` is already refused before this runs.
 *
 * Owner and admin tokens are never capability-limited. For an employee, a
 * token minted before capabilities existed carries no claim and therefore
 * holds nothing (default deny) — but only routes that actually require a
 * capability are affected, so an old token keeps working everywhere else.
 */
@Injectable()
export class CapabilitiesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.get<EmployeeCapability[] | undefined>(
      REQUIRED_CAPABILITIES,
      context.getHandler(),
    );
    // No requirement on the route: nothing to check, no claim needed.
    if (!required || required.length === 0) return true;

    const request = context.switchToHttp().getRequest<CustomFastifyRequest>();
    const user = request.user;

    // The tenant owner and the platform admin are the tenant itself: full
    // access, unchanged behaviour.
    if (user && (user.role === 'user' || user.role === 'admin')) return true;

    // Default deny: no user, no claim, or a partial claim all fail closed.
    if (!user || missingCapabilities(user.capabilities, required).length > 0) {
      throw new ForbiddenException('employee.capability_denied');
    }
    return true;
  }
}
