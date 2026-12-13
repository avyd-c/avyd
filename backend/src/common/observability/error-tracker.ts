import { Injectable } from '@nestjs/common';
import { redactContext, redactText } from './redaction';

/**
 * Minimal request context attached to a captured error. `AllExceptionsFilter`
 * fills only these fields; the tracker redacts whatever it receives before it
 * writes anything, so a future caller cannot leak a secret by accident.
 */
export interface ErrorContext {
  requestId?: string;
  method?: string;
  path?: string;
  status?: number;
  durationMs?: number;
}

/**
 * The seam between the app and an error-tracking product. The default
 * implementation writes a structured JSON line; swapping in a vendor is a
 * provider change in `CommonModule`, never a change in the filter.
 */
export interface ErrorTracker {
  capture(error: unknown, context: ErrorContext): void;
}

/** DI token: an interface disappears at runtime, so it needs a real value. */
export const ERROR_TRACKER = Symbol('ERROR_TRACKER');

function describeError(error: unknown): Record<string, unknown> {
  if (error instanceof Error) {
    return {
      name: error.name,
      message: redactText(error.message),
      stack: error.stack === undefined ? undefined : redactText(error.stack),
    };
  }
  return { name: 'NonError', message: redactText(String(error)) };
}

/**
 * Default tracker: one machine-parseable JSON line on stderr.
 *
 * It writes to stderr directly instead of going through Nest's `Logger`
 * because the Logger prefixes the payload with `[Nest] … ERROR […]`, which a
 * log collector cannot parse as JSON. The context is redacted here, at the
 * boundary, so no caller can bypass it.
 */
@Injectable()
export class StructuredLogErrorTracker implements ErrorTracker {
  capture(error: unknown, context: ErrorContext): void {
    const entry = {
      // Context first: a context key must never override the fixed envelope
      // fields (`level`, `type`, `time`, `service`) below.
      ...(redactContext(context) as Record<string, unknown>),
      level: 'error',
      type: 'exception',
      time: new Date().toISOString(),
      service: 'avyd-backend',
      error: describeError(error),
    };
    process.stderr.write(`${JSON.stringify(entry)}\n`);
  }
}
