import { Logger } from '@nestjs/common';
import {
  ChannelAdapter,
  ChannelName,
  CompiledContent,
  SendResult,
} from '../types';
import { maskPhone } from './mask';

export interface MelipayamakConfig {
  username: string;
  password: string;
  // The `from` service line Melipayamak approved for this account. It has no
  // default: the value is account specific, so a deployment that has not set it
  // is not configured, not defaulted.
  sender: string;
  // The plain-SMS endpoint. The OTP endpoint is this url plus `SendOtp`, so the
  // two cannot disagree about host or path prefix.
  baseUrl?: string;
  // The approved pattern (متن پیش‌فرض) `bodyId`. Optional, and empty means
  // "send the text yourself": a shared line only accepts an approved pattern,
  // so this is what makes an OTP reachable on one, but a deployment without a
  // pattern must keep working through `SendOtp`/`SendSMS`.
  patternId?: string | null;
  timeoutMs?: number;
}

type ResolvedConfig = MelipayamakConfig & {
  baseUrl: string;
  patternId: string | null;
  timeoutMs: number;
};

// Every documented `ReturnValue` that is not the recId of an accepted send, with
// the short English text a caller gets. Codes the vendor adds later keep their
// number in the code (`melipayamak_<n>`) and fall back to a generic message, so
// an operator can look the number up instead of guessing. No TypeScript `enum`:
// a const map read as `MELIPAYAMAK_ERRORS[code]`.
const MELIPAYAMAK_ERRORS: Record<string, string> = {
  '0': 'wrong username or password',
  '2': 'insufficient credit',
  '3': 'daily send limit reached',
  '4': 'send volume limit reached',
  '5': 'invalid sender number',
  '6': 'system under maintenance',
  '7': 'message text contains a filtered word',
  '9': 'sending from public lines over the web service is not possible',
  '10': 'user is not active',
  '11': 'message was not sent',
  '12': 'user documents are incomplete',
  '14': 'message text contains a link',
  '15': 'sending to more than one mobile without "لغو11" is not possible',
  '16': 'recipient number not found',
  '17': 'message text is empty',
  '18': 'recipient number is invalid',
  '19': 'hourly send limit reached',
  '35': 'recipient is on the operator blacklist',
  // Below: the `BaseServiceNumber` (pattern) route only.
  '-10': 'a link is present among the sent variables',
  '-7': 'an error in the sender number, contact support',
  '-6': 'internal error, contact support',
  '-5': 'the sent variables do not match the pattern',
  '-4': 'the pattern body id is not valid or is not approved',
  '-3': 'the sending line is not defined in the system',
  '-2': 'only one mobile number is allowed per send',
  '-1': 'access to this web service is disabled',
  '-108': 'IP blocked for API misuse',
  '-109': 'the allowed-IP list must be configured',
  '-110': 'an ApiKey is required instead of a password',
  '-111': 'the requester is not valid',
};

const DEFAULT_BASE_URL = 'https://rest.payamak-panel.com/api/SendSMS';
const DEFAULT_TIMEOUT_MS = 10000;
const OTP_ENDPOINT = 'SendOtp';
const PLAIN_SMS_ENDPOINT = 'SendSMS';
// The pattern route (متن پیش‌فرض). It is a sibling of `SendOtp` and
// `SendSMS` under the same base, not a path inside either of them.
const PATTERN_ENDPOINT = 'BaseServiceNumber';

// Which vendor route one send takes. A pattern renders the message from an
// approved template and takes its arguments; `SendOtp` renders a fixed
// one-time-code text and takes the bare code; `SendSMS` sends the text as
// given.
type VendorRoute = 'otp' | 'plain' | 'pattern';

const ROUTE_ENDPOINT: Record<VendorRoute, string> = {
  otp: OTP_ENDPOINT,
  plain: PLAIN_SMS_ENDPOINT,
  pattern: PATTERN_ENDPOINT,
};

// A code the vendor generated: digits only, and long enough not to match an
// order number or a year. Anything else stays in the message text.
const OTP_CODE_PATTERN = /^\d{4,10}$/;

// The lowest value this adapter will read as a recId rather than an error.
// Every documented error code is below 100 (0-35) or negative, while a
// recId is a long-running global counter the vendor issues in the hundreds of
// thousands. The floor is set far above the documented errors on purpose, and
// the test is deliberately asymmetric: a small or unknown value is reported as
// a failure rather than guessed into a success. On an OTP send the two
// mistakes are not equal — a false success reports "we texted you" for a
// message that was never delivered, and only surfaces when the user reports a
// code they never got; a false failure is logged immediately.
const REC_ID_FLOOR = 1000;

function blank(raw: string | null | undefined): string {
  return (raw ?? '').trim();
}

// A timeout is persisted as a plain number, so `12000ms` has to become `12000`.
function toPositiveInt(raw: string | undefined): number | undefined {
  if (raw === undefined || raw.trim() === '') return undefined;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : undefined;
}

// `process.env` is read here and never at import time, because
// `MessagingModule.register()` builds its adapters while `app.module.ts` is
// being required, which happens before `dotenv.config()` in `main.ts`.
function fromEnv(): Partial<MelipayamakConfig> {
  return {
    username: blank(process.env.MELIPAYAMAK_USERNAME),
    // Not trimmed: a password may legitimately begin or end with a space.
    password: process.env.MELIPAYAMAK_PASSWORD ?? '',
    sender: blank(process.env.MELIPAYAMAK_SENDER),
    baseUrl: blank(process.env.MELIPAYAMAK_BASE_URL) || DEFAULT_BASE_URL,
    // `null`, not `''`: an unset pattern must read as "no pattern", never as a
    // `bodyId` the vendor would reject with "not approved".
    patternId: blank(process.env.MELIPAYAMAK_PATTERN_ID) || null,
    timeoutMs:
      toPositiveInt(process.env.MELIPAYAMAK_TIMEOUT_MS) ?? DEFAULT_TIMEOUT_MS,
  };
}

// `err.name` or its own machine code (`ECONNRESET`, `ETIMEDOUT`), never
// `err.message`: that is free text which can quote the request, and the
// request body carries the OTP.
function fetchReason(err: unknown): string {
  if (!(err instanceof Error)) return 'unknown_error';
  const code = (err as { code?: unknown }).code;
  const own = typeof code === 'string' && code.length > 0 ? code : err.name;
  return own.slice(0, 32);
}

// What the vendor body means, once the HTTP layer is out of the way.
interface VendorReply {
  // The `ReturnValue`: a recId, or one of the documented error codes. `null`
  // when the body is not a `ReturnValue` at all.
  value: string | null;
  // Machine text for the log, present only in the REST envelope. The vendor's
  // own words, not a secret, and it is the only way to tell `Value: "0"` from
  // a request the web service never even looked at.
  reason?: string;
}

const INTEGER = /^-?\d+$/;

function integerOrNull(raw: string): string | null {
  return INTEGER.test(raw) ? raw : null;
}

// A scalar the vendor sent, as log text. Only strings and numbers are read:
// anything else (an object, an array, `null`) is `undefined` rather than
// `[object Object]` in a shipped log line.
function asText(raw: unknown): string | undefined {
  if (typeof raw === 'string') return raw;
  if (typeof raw === 'number' && Number.isFinite(raw)) return String(raw);
  return undefined;
}

/**
 * `rest.payamak-panel.com` answers with the REST envelope —
 * `{"Value":"<recId|error code>","RetStatus":1,"StrRetStatus":"Ok"}` — where
 * `Value` is the very `ReturnValue` the SOAP service returns as a bare
 * integer. Both are read, because a REST mirror or a sandbox can answer with
 * either, and reading the wrong one reports a send the vendor accepted as
 * "an unexpected response" (a false failure, but a silent dead end).
 */
function readReturnValue(body: string): VendorReply {
  const raw = (body ?? '').trim();

  // A REST envelope, and a rejected request can carry no `Value` at all, so
  // the envelope is parsed as JSON rather than scraped.
  if (raw.startsWith('{')) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return { value: null };
    }
    if (typeof parsed !== 'object' || parsed === null) return { value: null };

    const envelope = parsed as {
      Value?: unknown;
      RetStatus?: unknown;
      StrRetStatus?: unknown;
    };
    // `RetStatus` and `StrRetStatus` are read as text, never stringified from
    // an unknown shape: an object there would log `[object Object]` and tell an
    // operator nothing.
    const ret = asText(envelope.RetStatus);
    const value = envelope.Value;
    const text =
      typeof value === 'number'
        ? String(value)
        : typeof value === 'string'
          ? value.trim()
          : '';

    const str = asText(envelope.StrRetStatus);
    const reason =
      ret === undefined ? undefined : `ret_${ret}:${str ?? 'unknown'}`;
    return { value: integerOrNull(text), reason };
  }

  // SOAP, and a few REST hosts, answer with the bare integer string.
  return { value: integerOrNull(raw) };
}

export class MelipayamakSmsAdapter implements ChannelAdapter {
  readonly name: ChannelName = 'sms';

  private readonly logger = new Logger(MelipayamakSmsAdapter.name);

  constructor(private readonly config?: Partial<MelipayamakConfig>) {}

  // Config is resolved per send, never in the constructor: `MessagingModule`
  // builds its adapters while `app.module.ts` is being required, which happens
  // before `dotenv.config()` in `main.ts`. A constructor-time read would see
  // the image ENV (or the shell) and never a value that only exists in
  // `backend/.env`, so the vendor would be "configured" with blanks.
  private resolve(): ResolvedConfig {
    const merged = { ...fromEnv(), ...this.config };
    // Normalised to `string` here rather than left `string | undefined`: an
    // injected `Partial` can carry an explicit `undefined`, which would
    // otherwise overwrite the env value and post the literal text
    // "undefined" as a credential. A blank result is still caught by
    // `missing()` below, which is the single place that decides "not
    // configured" — so trimming here cannot turn a misconfiguration into a
    // silent send.
    return {
      username: blank(merged.username),
      password: merged.password ?? '',
      sender: blank(merged.sender),
      baseUrl: blank(merged.baseUrl) || DEFAULT_BASE_URL,
      patternId: blank(merged.patternId) || null,
      timeoutMs:
        toPositiveInt(merged.timeoutMs?.toString()) ?? DEFAULT_TIMEOUT_MS,
    };
  }

  /**
   * The vendor path for one send. `MELIPAYAMAK_BASE_URL` is a *prefix* and the
   * route name is appended to it, which is what the documented default
   * (`https://rest.payamak-panel.com/api/SendSMS`) expects: all three routes
   * (`SendOtp`, `SendSMS`, `BaseServiceNumber`) are siblings under it, and the
   * bare prefix itself is a 404.
   *
   * The one base that must not be appended to is one that already names the
   * OTP route — `.../api/SendSMS/SendOtp`, the value this deployment was
   * configured with. Appending produced `/SendOtp/SendOtp`, which the vendor
   * answers with a 404 HTML page rather than a `ReturnValue`, so every OTP
   * send failed as `melipayamak_http_404` and the operator only learned it
   * from the log. Read verbatim for an OTP send, and re-pointed at the sibling
   * route for a plain or a pattern one, so no path doubles the segment.
   */
  private endpoint(baseUrl: string, route: VendorRoute): string {
    const trimmed = baseUrl.replace(/\/+$/, '');
    const otpPath = /\/sendotp$/i;

    if (otpPath.test(trimmed)) {
      if (route === 'otp') return trimmed;
      return `${trimmed.replace(otpPath, '')}/${ROUTE_ENDPOINT[route]}`;
    }
    return `${trimmed}/${ROUTE_ENDPOINT[route]}`;
  }

  /**
   * `send()` never throws: `MessagingService.send()` awaits it with no
   * try/catch, so an escaping error turns a routine OTP request into a 500
   * instead of a "we could not text you" result.
   */
  async send(
    compiled: CompiledContent,
    address: { to: string },
  ): Promise<SendResult> {
    // The compiled body can carry an OTP (`OtpStrategy` inlines the code), so
    // only its length is ever logged, and the text itself is never passed to a
    // logger. Never log `compiled.text`, `subject` or `html` here — logs are
    // shipped and readable by anyone with host access (issue #31).
    const textLength = (compiled.text ?? '').length;

    try {
      const config = this.resolve();
      // Nothing to send as: a deployment that never configured the vendor
      // would otherwise post a blank `from` and be told, by the vendor, that
      // its sender number is invalid.
      const missing = this.missing(config);
      if (missing) {
        return this.fail(
          'melipayamak_not_configured',
          `MELIPAYAMAK_${missing.toUpperCase()} is not set, so no SMS was sent`,
          address.to,
          textLength,
          `missing_${missing}`,
        );
      }

      // Only a real code is routed to a code-shaped vendor route; anything else
      // is sent as the formatted text. See `otpCode`.
      const code = this.otpCode(compiled);
      const patternId = config.patternId;
      // A configured pattern wins over `SendOtp`: it is the only route an
      // approved shared service line accepts, and the pattern renders the
      // message itself. Without a code there is nothing to fill the pattern's
      // arguments with, so such a message keeps going out as plain text.
      const route: VendorRoute =
        code !== null && patternId !== null
          ? 'pattern'
          : code !== null
            ? 'otp'
            : 'plain';
      const url = this.endpoint(config.baseUrl, route);

      const params = new URLSearchParams();
      params.set('username', config.username);
      params.set('password', config.password);
      params.set('to', address.to);
      // Which approved template filled the text. It is not a secret, and it is
      // the difference between a pattern that was never approved (`-4`) and a
      // send that never reached the pattern at all.
      const detail = route === 'pattern' ? ` pattern=${patternId}` : undefined;
      if (code !== null && patternId !== null) {
        // `text` is the ordered argument list of the pattern: this one takes a
        // single `{0}`, the code. `from` is not sent — the approved pattern is
        // bound to its shared line, and the vendor rejects an unbound one.
        params.set('bodyId', patternId);
        params.set('text', code);
      } else {
        params.set('from', config.sender);
        if (code !== null) {
          params.set('code', code);
        } else {
          params.set('text', compiled.text ?? '');
        }
      }

      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        // `URLSearchParams` owns the percent-encoding: the text is Persian and
        // must leave as UTF-8 form fields, which a hand-rolled
        // `encodeURIComponent` + `&` join gets subtly wrong.
        body: params.toString(),
        // A hung vendor call must not pin the request open until the client
        // gives up.
        signal: AbortSignal.timeout(config.timeoutMs),
      });

      if (!response.ok) {
        return this.fail(
          `melipayamak_http_${response.status}`,
          'melipayamak returned an HTTP error instead of a ReturnValue',
          address.to,
          textLength,
          `http_${response.status}`,
          detail,
        );
      }

      const body = await response.text();
      // A REST envelope, or a bare integer: see `readReturnValue`.
      const reply = readReturnValue(body);

      // `ReturnValue` is a plain integer string in REST mode, and the vendor
      // overloads it: a large number is the recId of an accepted send, while a
      // small one is an error code. Reading `> 0` as success is therefore
      // wrong — `3` means "daily send limit reached", not "recId 3" — so the
      // value has to clear a floor before it counts as a recId.
      if (reply.value === null) {
        return this.fail(
          'melipayamak_unexpected_response',
          'melipayamak returned a body that is not a ReturnValue',
          address.to,
          textLength,
          reply.reason ?? 'not_a_return_value',
          detail,
        );
      }

      const recId = Number(reply.value);
      if (recId >= REC_ID_FLOOR) {
        this.logger.log(
          `[SMS:melipayamak] to=${maskPhone(address.to)} recId=${recId}${detail} textLength=${textLength}`,
        );
        return { success: true, providerMessageId: reply.value };
      }

      const message =
        MELIPAYAMAK_ERRORS[reply.value] ?? 'melipayamak rejected the send';
      return this.fail(
        `melipayamak_${reply.value}`,
        message,
        address.to,
        textLength,
        reply.reason,
        detail,
      );
    } catch (err) {
      // DNS, TLS, a refused socket, a reset and the `AbortSignal` timeout all
      // land here.
      return this.fail(
        'melipayamak_network_error',
        'the message could not be handed to the melipayamak web service',
        address.to,
        textLength,
        fetchReason(err),
      );
    }
  }

  private otpCode(compiled: CompiledContent): string | null {
    const raw: unknown = compiled.data?.code;
    const code = typeof raw === 'number' ? String(raw) : raw;
    if (typeof code !== 'string') return null;
    const trimmed = code.trim();
    return OTP_CODE_PATTERN.test(trimmed) ? trimmed : null;
  }

  // `username`, `password` and `sender` are the credentials and the service
  // line: all three are required and none has a usable default. Returns the
  // name of the first one that is missing, so the result names what to set.
  private missing(config: ResolvedConfig): string | null {
    if (!config.username) return 'username';
    if (!config.password) return 'password';
    // `sender` is only required for the otp/plain routes; a pattern-only
    // deployment (patternId set) uses the shared service line and has no from.
    if (!config.sender && !config.patternId) return 'sender';
    return null;
  }

  // Only machine codes and lengths are logged: the vendor's own text can quote
  // the recipient, and the recipient is masked here for that reason.
  private fail(
    code: string,
    message: string,
    to: string,
    textLength: number,
    reason?: string,
    detail?: string,
  ): SendResult {
    this.logger.error(
      `[SMS:melipayamak] to=${maskPhone(to)} code=${code} reason=${reason ?? '-'}${detail ?? ''} textLength=${textLength}`,
    );
    return { success: false, error: { code, message } };
  }
}
