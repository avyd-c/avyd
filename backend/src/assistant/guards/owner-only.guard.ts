import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { CustomFastifyRequest } from 'src/common/types/custom-request.interface';

/**
 * Owner-only access for the assistant.
 *
 * `RolesGuard` can only apply the roles a route declares, and its refusal is the
 * framework's generic `Forbidden resource` message. The assistant has to refuse
 * an employee with the translated `assistant.owner_only` key, so this guard sits
 * before `RolesGuard` in the per-route chain and throws it itself.
 *
 * `JwtAuthGuard` runs ahead of both and has already populated `request.user`.
 * An absent user fails closed for the same reason as an employee.
 */
@Injectable()
export class OwnerOnlyGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<CustomFastifyRequest>();
    const role = request.user?.role;
    if (role !== 'user' && role !== 'admin') {
      throw new ForbiddenException('assistant.owner_only');
    }
    return true;
  }
}
