import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { ConfigService } from '@nestjs/config';
import { payloadType } from '../interfaces/jwt-payload.interface';
import { Cache, CACHE_MANAGER } from '@nestjs/cache-manager';
import { CustomFastifyRequest } from 'src/common/types/custom-request.interface';

interface CookieCarrier {
  cookies?: Record<string, string | undefined>;
}

/** Reads the HttpOnly access cookie so JS never handles the token. */
export function jwtCookieExtractor(
  req: CookieCarrier | undefined,
): string | null {
  return req?.cookies?.['accessToken'] ?? null;
}

/**
 * The account-wide `bl_user` entry is the instant access was revoked: an
 * access token issued before it is dead, one issued after it (a fresh login)
 * lives. A legacy `true` from an older deploy still means "reject every
 * token", and anything unreadable fails closed.
 */
export function isAccountAccessRevoked(
  stored: unknown,
  issuedAtSeconds?: number,
): boolean {
  if (stored === null || stored === undefined) return false;
  if (stored === true || stored === 'true') return true;

  const cutoff =
    typeof stored === 'number'
      ? stored
      : typeof stored === 'string' && stored.trim() !== ''
        ? Number(stored)
        : Number.NaN;
  if (!Number.isFinite(cutoff)) return true;
  if (typeof issuedAtSeconds !== 'number') return true;

  return issuedAtSeconds * 1000 < cutoff;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor(
    private readonly configService: ConfigService,
    @Inject(CACHE_MANAGER) private cacheManger: Cache,
  ) {
    const secret = configService.get<string>('JWT_ACCESS_SECRET');
    if (!secret) {
      throw new Error(
        'JWT_ACCESS_SECRET is not defined in environment variables',
      );
    }
    super({
      jwtFromRequest: ExtractJwt.fromExtractors([
        jwtCookieExtractor,
        ExtractJwt.fromAuthHeaderAsBearerToken(),
      ]),
      ignoreExpiration: false,
      secretOrKey: secret,
      passReqToCallback: true,
    });
  }

  async validate(
    req: CustomFastifyRequest,
    payload: payloadType & { iat?: number },
  ) {
    const token =
      jwtCookieExtractor(req) ??
      req.headers.authorization?.replace('Bearer ', '');

    const isBlacklist = await this.cacheManger.get(`bl_access:${token}`);
    if (isBlacklist) throw new UnauthorizedException();

    const revokedAt = await this.cacheManger.get(`bl_user:${payload.userId}`);
    if (isAccountAccessRevoked(revokedAt, payload.iat))
      throw new UnauthorizedException();

    // An employee token carries the owner's id, so a tenant suspension closes
    // every employee's access even though their own user key is untouched.
    const tenantSuspended = await this.cacheManger.get(
      `bl_owner:${payload.ownerId || payload.userId}`,
    );
    if (isAccountAccessRevoked(tenantSuspended, payload.iat))
      throw new UnauthorizedException();

    return {
      userId: payload.userId,
      ownerId: payload.ownerId || payload.userId,
      phonenumber: payload.phonenumber,
      username: payload.username,
      role: payload.role,
      // Capabilities are forwarded as issued, never re-derived here. The
      // capability guard intersects them with the route's requirement, so an
      // old token with no claim simply holds nothing.
      capabilities: payload.capabilities,
      // Session and device claims are forwarded, never re-derived: a legacy
      // access token simply carries neither and `sid` stays undefined.
      sid: payload.sid,
      did: payload.did,
    };
  }
}
