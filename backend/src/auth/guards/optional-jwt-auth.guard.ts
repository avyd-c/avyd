import { Injectable } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';

/**
 * JWT guard that never rejects: a missing, expired or blacklisted token
 * resolves to `null` so public routes stay public while the controller can
 * still upgrade the response for a signed-in owner (#177).
 */
@Injectable()
export class OptionalJwtAuthGuard extends AuthGuard('jwt') {
  // Mirrors the `IAuthGuard.handleRequest` signature it overrides.
  handleRequest(err: any, user: any): any {
    if (err || !user) return null;
    return user;
  }
}
