import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FastifyReply } from 'fastify';
import { accessTokenTtlMs } from '../access-token-ttl';

/** Seconds. Matches the default 7d refresh-token lifetime. */
export const REFRESH_COOKIE_MAX_AGE = 7 * 24 * 60 * 60;

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

interface CookieScope {
  path: string;
  domain?: string;
  sameSite: 'lax' | 'strict' | 'none';
  secure: boolean;
}

/**
 * Single source of truth for auth cookie configuration.
 *
 * Both tokens live in HttpOnly cookies so browser JavaScript can never read
 * them. Same-origin deployment (browsers reach the API through Nginx on one
 * origin) means `SameSite=Lax` is sufficient; `None` is only needed for
 * genuine cross-site setups and requires `Secure`.
 */
@Injectable()
export class AuthCookieService {
  constructor(private readonly config: ConfigService) {}

  private scope(): CookieScope {
    const secure = this.config.get<string>('COOKIE_SECURE') === 'true';
    const configured = (
      this.config.get<string>('COOKIE_SAMESITE') || 'lax'
    ).toLowerCase();
    // `SameSite=None` without `Secure` is rejected by browsers; fall back.
    const sameSite =
      configured === 'none' && !secure
        ? 'lax'
        : (['lax', 'strict', 'none'] as const).includes(
              configured as 'lax' | 'strict' | 'none',
            )
          ? (configured as 'lax' | 'strict' | 'none')
          : 'lax';
    const domain = this.config.get<string>('COOKIE_DOMAIN');
    const scope: CookieScope = { path: '/', sameSite, secure };
    // `Domain=localhost` is invalid and makes browsers drop the cookie.
    if (domain && domain !== 'localhost') scope.domain = domain;
    return scope;
  }

  getAccessCookieOptions() {
    return {
      ...this.scope(),
      httpOnly: true,
      // `maxAge` is in seconds: round up so the cookie never dies before the
      // access token it carries.
      maxAge: Math.ceil(accessTokenTtlMs(this.config) / 1000),
    };
  }

  getRefreshCookieOptions() {
    return { ...this.scope(), httpOnly: true, maxAge: REFRESH_COOKIE_MAX_AGE };
  }

  setAuthCookies(res: FastifyReply, tokens: AuthTokens) {
    res.setCookie(
      'accessToken',
      tokens.accessToken,
      this.getAccessCookieOptions(),
    );
    res.setCookie(
      'refreshToken',
      tokens.refreshToken,
      this.getRefreshCookieOptions(),
    );
  }

  clearAuthCookies(res: FastifyReply) {
    // Clearing must repeat the set scope or the browser keeps the cookie.
    const { path, domain, sameSite, secure } = this.scope();
    const opts = { path, domain, sameSite, secure };
    res.clearCookie('accessToken', opts);
    res.clearCookie('refreshToken', opts);
  }
}
