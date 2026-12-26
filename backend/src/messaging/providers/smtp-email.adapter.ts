import { Logger } from '@nestjs/common';
import { createTransport, SMTPTransportOptions, Transporter } from 'nodemailer';
import {
  ChannelAdapter,
  ChannelName,
  CompiledContent,
  SendResult,
} from '../types';
import { maskEmail } from './mask';

export interface SmtpConfig {
  host: string;
  port: number;
  // Implicit TLS from the first byte, as port 465 speaks. `false` means "start
  // in the clear and upgrade with STARTTLS", which is what port 587 expects.
  secure: boolean;
  user: string;
  pass: string;
  from: string;
  // Rendered as `Name <address>`; omitted from the header when unset.
  fromName?: string;
  // The name announced with EHLO/HELO. Left unset unless an operator names it:
  // see the impersonation note in `transportOptions()` before changing that.
  heloName?: string;
  // Bounded send: connection/greeting/socket timeouts (ms).
  timeoutMs?: number;
}

// Submission (STARTTLS) is the default port; 465 is what `SMTP_SECURE=true`
// selects. An unset or unreadable `SMTP_PORT` falls back here rather than
// handing nodemailer a `NaN`.
const DEFAULT_PORT = 587;

// Stable machine codes: a caller can branch on them and an operator can grep for
// them. No TypeScript `enum`.
const SMTP_UNAVAILABLE = 'smtp_unavailable';
const SMTP_SEND_FAILED = 'smtp_send_failed';

function blank(raw: string | undefined): string {
  return (raw ?? '').trim();
}

// `SMTP_SECURE` is a string in the environment, so only the exact word `true`
// turns implicit TLS on. Anything else — `false`, `1`, `TRUE`, a typo, unset —
// leaves it off, so nodemailer upgrades the plain connection with STARTTLS.
function isSecure(raw: string | undefined): boolean {
  return raw === 'true';
}

function toPort(raw: string | undefined): number {
  const parsed = Number.parseInt(blank(raw), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_PORT;
}

const DEFAULT_SMTP_TIMEOUT_MS = 10000;

function toTimeout(raw: string | undefined): number | undefined {
  const parsed = Number.parseInt(blank(raw), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

// `process.env` is read here and never at import time, because
// `MessagingModule.register()` builds its adapters while `app.module.ts` is
// being required, which happens before `dotenv.config()` in `main.ts`.
function fromEnv(): SmtpConfig {
  return {
    host: blank(process.env.SMTP_HOST),
    port: toPort(process.env.SMTP_PORT),
    secure: isSecure(process.env.SMTP_SECURE),
    user: blank(process.env.SMTP_USER),
    // Not trimmed: a password may legitimately begin or end with a space.
    pass: process.env.SMTP_PASS ?? '',
    from: blank(process.env.SMTP_FROM),
    fromName: blank(process.env.SMTP_FROM_NAME) || undefined,
    heloName: blank(process.env.SMTP_HELO_NAME) || undefined,
    timeoutMs: toTimeout(process.env.SMTP_TIMEOUT_MS),
  };
}

// A nodemailer failure carries a short machine code (`EAUTH`, `ECONNECTION`,
// `ETIMEDOUT`, …). Its `message` is the vendor's own text and can quote the
// recipient, so only the code is ever logged.
function vendorCode(err: unknown): string {
  const code = (err as { code?: unknown } | null | undefined)?.code;
  return typeof code === 'string' && code.length > 0
    ? code.slice(0, 32)
    : 'unknown_error';
}

export class SmtpEmailAdapter implements ChannelAdapter {
  readonly name: ChannelName = 'email';

  private readonly logger = new Logger(SmtpEmailAdapter.name);

  /**
   * Built on the first send and reused from then on: an SMTP handshake costs a
   * TCP connect, an EHLO, a STARTTLS upgrade and an AUTH round trip, and
   * `MessagingService` has no pool of its own, so a transport per message would
   * pay all of it every time. Null until the first send, which also keeps the
   * constructor free of side effects.
   */
  private cached: Transporter | null = null;

  constructor(private readonly config?: Partial<SmtpConfig>) {}

  // Config is resolved per send, never in the constructor: `MessagingModule`
  // builds its adapters while `app.module.ts` is being required, which happens
  // before `dotenv.config()` in `main.ts`. A constructor-time read would see the
  // image ENV (or the shell) and never a value that only exists in
  // `backend/.env`, so the vendor would be "configured" with blanks.
  private resolve(): SmtpConfig {
    return { ...fromEnv(), ...this.config };
  }

  /**
   * `send()` never throws: `MessagingService.send()` awaits it with no
   * try/catch, so an escaping error turns a routine OTP request into a 500
   * instead of a "we could not email you" result.
   */
  async send(
    compiled: CompiledContent,
    address: { to: string },
  ): Promise<SendResult> {
    // The compiled body can carry an OTP (`OtpStrategy` inlines the code), so
    // only its length is ever logged. Never log `compiled.text`, `subject` or
    // `html` here — logs are shipped and readable by anyone with host access.
    //
    // Read before the try on purpose: it touches nothing but the in-memory
    // compiled message, so it cannot fail, and the catch block needs it.
    const bodyLength = (compiled.html ?? compiled.text ?? '').length;

    try {
      const config = this.resolve();

      // Nothing to connect to: a deployment that never configured SMTP would
      // otherwise dial nodemailer's default host on every OTP request.
      if (!config.host) {
        this.logger.warn(
          `[EMAIL:smtp] to=${maskEmail(address.to)} code=${SMTP_UNAVAILABLE} ` +
            `message="SMTP_HOST is not set, so no email was sent" bodyLength=${bodyLength}`,
        );
        return {
          success: false,
          error: {
            code: SMTP_UNAVAILABLE,
            message: 'SMTP_HOST is not set, so no email was sent',
          },
        };
      }

      // The vendor can resolve the call with the recipient refused rather than
      // rejecting it, so a resolved promise is not yet a delivery.
      const info = await this.transporter(config).sendMail({
        from: config.fromName
          ? `${config.fromName} <${config.from}>`
          : config.from,
        to: address.to,
        subject: compiled.subject,
        ...(compiled.html ? { html: compiled.html } : { text: compiled.text }),
      });

      if (info.rejected?.length) {
        return this.fail(
          SMTP_SEND_FAILED,
          'the SMTP server rejected the recipient',
          address.to,
          bodyLength,
          'recipient_rejected',
        );
      }

      this.logger.log(
        `[EMAIL:smtp] to=${maskEmail(address.to)} messageId=${info.messageId} bodyLength=${bodyLength}`,
      );
      return { success: true, providerMessageId: info.messageId };
    } catch (err) {
      // DNS, refused connections, a TLS failure, a rejected login and a bad
      // recipient all land here, as does a throwing `createTransport`.
      return this.fail(
        SMTP_SEND_FAILED,
        'the message could not be handed to the SMTP server',
        address.to,
        bodyLength,
        vendorCode(err),
      );
    }
  }

  private transporter(config: SmtpConfig): Transporter {
    if (this.cached) return this.cached;
    this.cached = createTransport(this.transportOptions(config));
    return this.cached;
  }

  private transportOptions(config: SmtpConfig): SMTPTransportOptions {
    // EHLO NAME, NOT A COSMETIC FIELD: nodemailer sends `EHLO <name>` and falls
    // back to `os.hostname()` when it is absent. The production host
    // (`mail.avyd.ir`) answers `EHLO avyd.ir` — or any other
    // `*.avyd.ir` name — with `550 Bad HELO - Host impersonating domain
    // name`, and refuses to talk to us. `os.hostname()` is a container id, which
    // it accepts, so the key must stay absent unless an operator sets one
    // deliberately. DO NOT "fix" this by setting `name` to the sending domain:
    // that breaks every send in production. `EHLO tester` with AUTH PLAIN/LOGIN
    // is the verified-working combination.
    const options: SMTPTransportOptions = {
      host: config.host,
      port: config.port,
      secure: config.secure,
      // No `tls` key is ever set: the STARTTLS certificate of the production
      // host chains to a public CA (`*.avyd.ir`), so verification stays
      // on and `rejectUnauthorized: false` would silence a real MITM warning.
    };

    // No `auth` key at all without credentials: an object with empty strings
    // makes nodemailer attempt a login it cannot win.
    if (config.user) {
      options.auth = { user: config.user, pass: config.pass };
    }

    // `name` is only here because an operator configured `SMTP_HELO_NAME`. See
    // the impersonation note above before adding any other source for it.
    if (config.heloName) {
      options.name = config.heloName;
    }

    const timeout = config.timeoutMs ?? DEFAULT_SMTP_TIMEOUT_MS;
    options.connectionTimeout = timeout;
    options.greetingTimeout = timeout;
    options.socketTimeout = timeout;

    return options;
  }

  // `reason` is a machine code, never a sentence: the vendor's own error text
  // can quote the recipient address, and the recipient is masked here for that
  // reason (issue #31).
  private fail(
    code: string,
    message: string,
    to: string,
    bodyLength: number,
    reason: string,
  ): SendResult {
    this.logger.error(
      `[EMAIL:smtp] to=${maskEmail(to)} code=${code} reason=${reason} bodyLength=${bodyLength}`,
    );
    return { success: false, error: { code, message } };
  }
}
