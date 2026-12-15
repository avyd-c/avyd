import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createSign } from 'crypto';
import {
  Address,
  ChannelAdapter,
  ChannelName,
  CompiledContent,
  SendResult,
} from '../types';

/**
 * Firebase Cloud Messaging over the HTTP v1 API, without `firebase-admin`.
 *
 * The sender is three moves: sign a short-lived RS256 JWT with the service
 * account key, trade it for an OAuth2 access token, and POST one message per
 * device token. Node's `fetch` and `crypto` are enough for all three, so the
 * adapter adds no dependency to the backend.
 *
 * The token is cached until shortly before it expires and one request is
 * shared by every caller that arrives while it is in flight: an owner with
 * five devices must not mint five OAuth tokens for one order event.
 */

const OAUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const FCM_API_BASE = 'https://fcm.googleapis.com';
const FCM_SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
const REQUEST_TIMEOUT_MS = 10_000;
// Google's tokens live one hour; the fallback only covers a response that
// omitted `expires_in`, and the skew refreshes before the real expiry so a
// message never travels with a token that dies mid-flight.
const TOKEN_TTL_FALLBACK_SECONDS = 3600;
const TOKEN_EXPIRY_SKEW_MS = 60_000;
const ASSERTION_TTL_SECONDS = 3600;

interface FcmConfig {
  projectId: string;
  clientEmail: string;
  privateKey: string;
}

interface CachedToken {
  value: string;
  expiresAt: number;
}

interface FcmErrorBody {
  error?: {
    status?: string;
    message?: string;
    details?: Array<{ errorCode?: string }>;
  };
}

interface FcmResponseBody extends FcmErrorBody {
  name?: string;
}

/** A failure that happened before the message was sent (OAuth2 exchange). */
class FcmTokenError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'FcmTokenError';
  }
}

function blank(raw: string | null | undefined): string {
  return (raw ?? '').trim();
}

/**
 * The adapter is selected only when all three credentials are present. A
 * partial configuration falls back to the console adapter: a sender that
 * boots and then fails every message would be worse than one that sends none.
 */
export function isFcmConfigured(config: ConfigService): boolean {
  return (
    !!blank(config.get<string>('FCM_PROJECT_ID')) &&
    !!blank(config.get<string>('FCM_CLIENT_EMAIL')) &&
    !!blank(config.get<string>('FCM_PRIVATE_KEY'))
  );
}

/** base64url without padding, the encoding JWT requires. */
function base64url(value: string | Buffer): string {
  const bytes = typeof value === 'string' ? Buffer.from(value) : value;
  return bytes.toString('base64url');
}

/**
 * FCM `data` is a string map: the Android SDK hands every value to the app as
 * a string, and a nested object is rejected by the API. Arrays and objects are
 * therefore JSON-encoded, never dropped.
 */
function toStringMap(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (value === undefined || value === null) continue;
    out[key] =
      typeof value === 'string'
        ? value
        : typeof value === 'number' ||
            typeof value === 'boolean' ||
            typeof value === 'bigint'
          ? String(value)
          : JSON.stringify(value);
  }
  return out;
}

/**
 * FCM signals a dead token with the token-specific `UNREGISTERED` code, or a
 * 400 whose error status is `NOT_FOUND`.
 *
 * A bare 404 is deliberately NOT enough: a wrong or deleted project id makes
 * the project path answer 404, and the caller revokes the device on this
 * code - one bad FCM_PROJECT_ID would silently unregister every owner's
 * phones. The 404 + UNREGISTERED case is still a dead token.
 */
function isUnregistered(status: number, body: FcmErrorBody | null): boolean {
  const errorCode = body?.error?.details?.find(
    (detail) => typeof detail?.errorCode === 'string',
  )?.errorCode;
  if (errorCode === 'UNREGISTERED') return true;
  return status === 400 && body?.error?.status === 'NOT_FOUND';
}

function errorReason(err: unknown): string {
  if (!(err instanceof Error)) return 'unknown_error';
  const code = (err as { code?: unknown }).code;
  const own = typeof code === 'string' && code.length > 0 ? code : err.name;
  return own.slice(0, 32);
}

/**
 * A device token is a bearer capability: a log keeps no part of it, not even
 * the last four characters that `maskPhone` leaves for a phone number. The
 * length is kept so an operator can still tell a truncated token from a full
 * one without being able to replay either.
 */
function maskToken(token: string): string {
  return token ? `***(${token.length})` : '';
}

@Injectable()
export class FcmPushAdapter implements ChannelAdapter {
  readonly name: ChannelName = 'fcm';

  private readonly logger = new Logger(FcmPushAdapter.name);
  private cachedToken: CachedToken | null = null;
  private inflightToken: Promise<string> | null = null;

  constructor(private readonly configService: ConfigService) {}

  /**
   * Sends one notification+data message to one device token.
   *
   * The token is `target.to`: the caller fans out over the owner's devices
   * and turns a `push_unregistered` result into a revocation. A failure is a
   * `SendResult`, never a throw - delivery is best effort.
   */
  async send(compiled: CompiledContent, target: Address): Promise<SendResult> {
    const config = this.resolveConfig();
    if (!config) {
      return this.fail(
        'push_not_configured',
        'FCM service account is not configured',
        target?.to ?? '',
      );
    }

    const token = (target?.to ?? '').trim();
    if (!token) {
      return this.fail(
        'push_invalid_token',
        'missing FCM registration token',
        '',
      );
    }

    try {
      const accessToken = await this.getAccessToken(config);
      const response = await fetch(
        `${FCM_API_BASE}/v1/projects/${encodeURIComponent(config.projectId)}/messages:send`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            message: this.buildMessage(token, compiled),
          }),
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
          redirect: 'error',
        },
      );
      const payload = await this.readJson(response);

      if (response.ok) {
        this.logger.debug(
          `[Push:fcm] to=${maskToken(token)} status=${response.status}`,
        );
        return { success: true, providerMessageId: payload?.name };
      }

      // A token the API no longer accepts is dropped so the next send mints
      // a fresh one instead of replaying the rejected value until expiry.
      if (response.status === 401) this.cachedToken = null;

      if (isUnregistered(response.status, payload)) {
        return this.fail(
          'push_unregistered',
          'the FCM registration token is no longer valid',
          token,
        );
      }
      return this.fail(
        `push_http_${response.status}`,
        `FCM returned HTTP ${response.status}`,
        token,
      );
    } catch (err) {
      if (err instanceof FcmTokenError) {
        return this.fail(err.code, 'could not get an FCM access token', token);
      }
      return this.fail(
        'push_network_error',
        'the message could not be handed to FCM',
        token,
        errorReason(err),
      );
    }
  }

  private resolveConfig(): FcmConfig | null {
    const projectId = blank(this.configService.get<string>('FCM_PROJECT_ID'));
    const clientEmail = blank(
      this.configService.get<string>('FCM_CLIENT_EMAIL'),
    );
    // .env values are single-line: the PEM newlines arrive escaped.
    const rawPrivateKey = blank(
      this.configService.get<string>('FCM_PRIVATE_KEY'),
    );
    const privateKey = rawPrivateKey.replace(/\\n/g, '\n');
    if (!projectId || !clientEmail || !privateKey) return null;
    return { projectId, clientEmail, privateKey };
  }

  private buildMessage(token: string, compiled: CompiledContent) {
    const title = (compiled.subject ?? '').trim() || 'آوید';
    // `data` is `Record<string, any>`: narrow once instead of trusting it.
    const rawTag = compiled.data?.tag as unknown;
    const tag = typeof rawTag === 'string' ? rawTag : undefined;
    return {
      token,
      notification: { title, body: compiled.text ?? '' },
      data: toStringMap(compiled.data?.data as unknown),
      // A newer order status replaces the older notification on the device,
      // the same collapse the web-push `tag` gives.
      ...(tag ? { android: { notification: { tag } } } : {}),
    };
  }

  /** Signs the service-account assertion the OAuth2 exchange consumes. */
  private buildAssertion(config: FcmConfig): string {
    const issuedAt = Math.floor(Date.now() / 1000);
    const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const claims = base64url(
      JSON.stringify({
        iss: config.clientEmail,
        scope: FCM_SCOPE,
        aud: OAUTH_TOKEN_URL,
        iat: issuedAt,
        exp: issuedAt + ASSERTION_TTL_SECONDS,
      }),
    );
    const signer = createSign('RSA-SHA256');
    signer.update(`${header}.${claims}`);
    return `${header}.${claims}.${base64url(signer.sign(config.privateKey))}`;
  }

  private getAccessToken(config: FcmConfig): Promise<string> {
    const cached = this.cachedToken;
    if (cached && cached.expiresAt > Date.now()) {
      return Promise.resolve(cached.value);
    }
    if (!this.inflightToken) {
      const request = this.requestAccessToken(config);
      this.inflightToken = request.finally(() => {
        this.inflightToken = null;
      });
    }
    return this.inflightToken;
  }

  private async requestAccessToken(config: FcmConfig): Promise<string> {
    const body = new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: this.buildAssertion(config),
    });
    const response = await fetch(OAUTH_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      redirect: 'error',
    });
    if (!response.ok) {
      throw new FcmTokenError(
        'push_auth_failed',
        `token endpoint answered HTTP ${response.status}`,
      );
    }
    const payload = (await response.json()) as {
      access_token?: string;
      expires_in?: number;
    };
    if (!payload.access_token) {
      throw new FcmTokenError(
        'push_auth_failed',
        'token endpoint returned no access_token',
      );
    }
    const ttlSeconds =
      Number(payload.expires_in) > 0
        ? Number(payload.expires_in)
        : TOKEN_TTL_FALLBACK_SECONDS;
    this.cachedToken = {
      value: payload.access_token,
      expiresAt: Date.now() + ttlSeconds * 1000 - TOKEN_EXPIRY_SKEW_MS,
    };
    return payload.access_token;
  }

  private async readJson(response: Response): Promise<FcmResponseBody | null> {
    try {
      return (await response.json()) as FcmResponseBody;
    } catch {
      // An error page or an empty 200 has no JSON body; the status still
      // decides the result.
      return null;
    }
  }

  private fail(
    code: string,
    message: string,
    to: string,
    reason?: string,
  ): SendResult {
    this.logger.warn(
      `[Push:fcm] to=${maskToken(to)} code=${code} reason=${reason ?? '-'}`,
    );
    return { success: false, error: { code, message } };
  }
}
