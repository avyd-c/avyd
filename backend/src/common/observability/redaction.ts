/** The placeholder written in place of a secret. */
export const REDACTED = '[REDACTED]';

/**
 * Keys whose value never reaches a log line. Compared after stripping `-` and
 * `_` and lower-casing, so `set-cookie`, `setCookie` and `set_cookie` all hit,
 * and `refId`/`ref_id`/`referenceId` share one entry.
 */
const SENSITIVE_KEYS = new Set([
  'authorization',
  'cookie',
  'setcookie',
  'password',
  'newpassword',
  'oldpassword',
  'confirmpassword',
  'otp',
  'otpcode',
  'token',
  'accesstoken',
  'refreshtoken',
  'idtoken',
  'apikey',
  'secret',
  'authority',
  'refid',
  'referenceid',
  'phone',
  'phonenumber',
  'mobile',
  'nationalid',
  'cardnumber',
  'cvv',
  'pin',
]);

function isSensitiveKey(key: string): boolean {
  const normalized = key.replace(/[-_]/g, '').toLowerCase();
  // Header-style keys keep their `x` prefix after normalisation
  // (`x-api-key` becomes `xapikey`); the bare name is tried too.
  const bare = normalized.startsWith('x') ? normalized.slice(1) : normalized;
  return SENSITIVE_KEYS.has(normalized) || SENSITIVE_KEYS.has(bare);
}

/** One digit in any script: ASCII, Persian or Arabic-Indic. */
const PHONE_DIGIT = '[0-9\\u06F0-\\u06F9\\u0660-\\u0669]';

/** The leading 9 and the trunk 0, in those same scripts. */
const NINE_DIGIT = '[9\\u06F9\\u0669]';
const ZERO_DIGIT = '[0\\u06F0\\u0660]';

/**
 * Optional separator between digit groups: space, tab, parentheses, dot or
 * dash. Never `\s`, so a number cannot span a line break in a stack trace.
 */
const PHONE_SEPARATOR = '[ \\t().-]?';

/**
 * Iranian mobile numbers in free text: `09123456789`, `+989123456789`,
 * `00989123456789`, the bare `9123456789`, and the grouped or non-ASCII
 * spellings (`0912-345-6789`, `+98 912 345 6789`, `۰۹۱۲۳۴۵۶۷۸۹`). There is no
 * key to match when a number is embedded in a path, an error message or a
 * stack, so the value itself is masked. The prefix is deliberately optional:
 * over-masking a digit run is harmless, a leaked phone number is not.
 */
const MOBILE_NUMBER = new RegExp(
  `(?:\\+98${PHONE_SEPARATOR}|0098${PHONE_SEPARATOR}|${ZERO_DIGIT})?` +
    `${NINE_DIGIT}(?:${PHONE_SEPARATOR}${PHONE_DIGIT}){9}`,
  'g',
);

/**
 * Sensitive query parameters glued into free text (a path, a message or a
 * stack). The key-based pass cannot see them once they are part of a URL
 * string, so the value after `=` is masked up to the next separator.
 */
const SENSITIVE_QUERY_VALUE =
  /((?:^|[?&])(?:authority|ref_?id|reference_?id|token|access_?token|refresh_?token|phone|phone_?number|otp|password|code)=)[^&\s#]+/gi;

/** Mask every phone number, payment ref and token in `value`. */
export function redactText(value: string): string {
  return value
    .replace(MOBILE_NUMBER, REDACTED)
    .replace(SENSITIVE_QUERY_VALUE, `$1${REDACTED}`);
}

/**
 * Mask every sensitive key and every phone number in `value`, recursively.
 *
 * Depth is bounded so a cyclic or adversarial object can never turn a log call
 * into an infinite walk; past the limit the tail is dropped, not followed.
 */
export function redactContext(value: unknown, depth = 0): unknown {
  if (depth > 8) return '[TRUNCATED]';
  if (typeof value === 'string') return redactText(value);
  if (Array.isArray(value)) {
    return value.map((entry) => redactContext(entry, depth + 1));
  }
  if (value instanceof Error) {
    return { name: value.name, message: redactText(value.message) };
  }
  if (typeof value === 'object' && value !== null) {
    const redacted: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      redacted[key] = isSensitiveKey(key)
        ? REDACTED
        : redactContext(entry, depth + 1);
    }
    return redacted;
  }
  return value;
}

/**
 * The slice of a request the logger needs. Structural on purpose: Fastify
 * types the pino `req` serializer with the raw `IncomingMessage`, while at
 * runtime it receives the Fastify request. Both have `method`/`url`; only the
 * Fastify one carries the correlation id.
 */
export interface LoggableRequest {
  method?: string;
  url?: string;
  id?: string | number;
}

/**
 * Pino request serializer. Only the method, the path and the correlation id
 * are logged: the query string carries phone numbers, payment authorities and
 * tokens, and the headers carry the auth cookies.
 */
export function serializeRequest(request: LoggableRequest): {
  method?: string;
  url: string;
  id?: string;
} {
  return {
    method: request.method,
    url: (request.url ?? '').split('?')[0],
    id: request.id === undefined ? undefined : String(request.id),
  };
}

/** Pino response serializer: the status code is the only safe field. */
export function serializeResponse(reply: { statusCode: number }): {
  statusCode: number;
} {
  return { statusCode: reply.statusCode };
}

/**
 * Pino error serializer: redacted message/stack plus the machine code. It
 * accepts anything because a thrown value is not always an `Error`
 * (`throw 'string'`, a rejected plain object) and logging must not throw.
 */
export function serializeError(error: unknown): {
  type: string;
  message: string;
  code?: unknown;
  stack: string;
} {
  if (!(error instanceof Error)) {
    return { type: 'NonError', message: redactText(String(error)), stack: '' };
  }
  const code = (error as Error & { code?: unknown }).code;
  return {
    type: error.name,
    message: redactText(error.message),
    ...(code === undefined ? {} : { code }),
    stack: redactText(error.stack ?? ''),
  };
}
