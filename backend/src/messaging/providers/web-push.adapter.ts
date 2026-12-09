import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ChannelAdapter,
  ChannelName,
  CompiledContent,
  SendResult,
} from '../types';
import { maskPhone } from './mask';
import {
  encryptPayload,
  generateVapidJwt,
  base64urlToBuffer,
} from './web-push-crypto';

export interface WebPushConfig {
  publicKey: string;
  privateKey: string;
  subject: string;
  expirySeconds: number;
}

type ResolvedConfig = WebPushConfig & {
  publicKey: string;
  privateKey: string;
  subject: string;
  expirySeconds: number;
};

function blank(raw: string | null | undefined): string {
  return (raw ?? '').trim();
}

function toPositiveInt(raw: string | undefined, defaultVal: number): number {
  if (raw === undefined || raw.trim() === '') return defaultVal;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0
    ? Math.trunc(parsed)
    : defaultVal;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function fetchReason(err: unknown): string {
  if (!(err instanceof Error)) return 'unknown_error';
  const code = (err as { code?: unknown }).code;
  const own = typeof code === 'string' && code.length > 0 ? code : err.name;
  return own.slice(0, 32);
}

@Injectable()
export class WebPushAdapter implements ChannelAdapter {
  readonly name: ChannelName = 'push';

  private readonly logger = new Logger(WebPushAdapter.name);

  constructor(private readonly configService: ConfigService) {}

  private resolve(): ResolvedConfig {
    return {
      publicKey: blank(this.configService.get<string>('VAPID_PUBLIC_KEY')),
      privateKey: blank(this.configService.get<string>('VAPID_PRIVATE_KEY')),
      subject: blank(this.configService.get<string>('VAPID_SUBJECT')),
      expirySeconds: clamp(
        toPositiveInt(
          this.configService.get<string>('VAPID_EXPIRY_SECONDS'),
          43200,
        ),
        60,
        86400,
      ),
    };
  }

  async send(
    compiled: CompiledContent,
    address: { to: string },
  ): Promise<SendResult> {
    // The compiled payload carries the subscription keys for this specific send
    const subscription = (compiled.data?.subscription ?? null) as unknown as {
      endpoint?: string;
      p256dh?: string;
      auth?: string;
    } | null;
    if (
      !subscription?.endpoint ||
      !subscription?.p256dh ||
      !subscription?.auth
    ) {
      return this.fail(
        'push_invalid_subscription',
        'push subscription missing endpoint/p256dh/auth',
        address.to,
      );
    }

    const config = this.resolve();
    if (!config.publicKey || !config.privateKey || !config.subject) {
      return this.fail(
        'push_not_configured',
        'VAPID keys not configured, push disabled',
        address.to,
      );
    }

    const textLength = (compiled.text ?? '').length;

    try {
      const uaPublic = base64urlToBuffer(subscription.p256dh);
      const authSecret = base64urlToBuffer(subscription.auth);
      const asPrivate = base64urlToBuffer(config.privateKey);
      const asPublic = base64urlToBuffer(config.publicKey);

      // Build JSON payload for the push
      const payloadJson = JSON.stringify({
        title: compiled.subject ?? 'آوید',
        body: compiled.text ?? '',
        tag: (compiled.data?.tag as unknown as string | undefined) ?? 'avyd',
        data:
          (compiled.data?.data as unknown as
            | Record<string, unknown>
            | undefined) ?? {},
      });

      // Encrypt payload
      const { ciphertext } = encryptPayload(
        payloadJson,
        uaPublic,
        authSecret,
        asPrivate,
        asPublic,
      );

      // Generate VAPID JWT
      const vapidToken = generateVapidJwt(
        asPrivate,
        asPublic,
        subscription.endpoint,
        config.subject,
        config.expirySeconds,
      );

      const response = await fetch(subscription.endpoint, {
        method: 'POST',
        headers: {
          'Content-Encoding': 'aes128gcm',
          'Content-Type': 'application/octet-stream',
          'Content-Length': ciphertext.length.toString(),
          TTL: '3600',
          Topic: 'avyd-order',
          Authorization: `vapid t=${vapidToken}, k=${config.publicKey}`,
        },
        body: ciphertext as unknown as BodyInit,
        signal: AbortSignal.timeout(10000),
        redirect: 'error',
      });

      if (!response.ok) {
        return this.fail(
          `push_http_${response.status}`,
          `web push returned HTTP ${response.status}`,
          address.to,
          textLength,
        );
      }

      this.logger.log(
        `[Push:webpush] to=${maskPhone(subscription.endpoint)} status=${response.status} textLength=${textLength}`,
      );
      return {
        success: true,
        providerMessageId: response.headers.get('content-id') ?? undefined,
      };
    } catch (err) {
      return this.fail(
        'push_network_error',
        'the message could not be handed to the push service',
        address.to,
        textLength,
        fetchReason(err),
      );
    }
  }

  private fail(
    code: string,
    message: string,
    to: string,
    textLength?: number,
    reason?: string,
  ): SendResult {
    this.logger.error(
      `[Push:webpush] to=${maskPhone(to)} code=${code} reason=${reason ?? '-'} textLength=${textLength ?? 0}`,
    );
    return { success: false, error: { code, message } };
  }
}
