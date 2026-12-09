import {
  ArgumentMetadata,
  ValidationPipe,
  ValidationPipeOptions,
} from '@nestjs/common';
import type { ValidationError } from 'class-validator';
import { AppValidationException } from '../response/app-validation.exception';
import { flattenValidationErrors } from '../response/validation-errors';

/**
 * The global input pipe.
 *
 * It is a plain `ValidationPipe` with `exceptionFactory` replaced, so the
 * strictness (`whitelist`, `forbidNonWhitelisted`, `transform`) and the
 * successful path are exactly what they were. Only the failure shape changes:
 * per-field `ApiFieldError[]` instead of a comma-joined English string.
 *
 * The translation hook is injected rather than importing `I18nService`, which
 * keeps the whole class spec-testable with a stub.
 */

/** How the pipe renders an i18n key into the request language. */
export type TranslateFn = (
  key: string,
  args?: Record<string, unknown>,
) => string;

export interface AppValidationPipeOptions extends ValidationPipeOptions {
  translate: TranslateFn;
}

export class AppValidationPipe extends ValidationPipe {
  constructor(private readonly appOptions: AppValidationPipeOptions) {
    super({
      ...appOptions,
      // `ValidationPipe` stores this as `protected exceptionFactory`; building it
      // here is what replaces Nest's default `BadRequestException`.
      exceptionFactory: (errors: ValidationError[]) =>
        new AppValidationException(
          flattenValidationErrors(errors, appOptions.translate),
        ),
    });
  }

  /**
   * `class-validator` throws a bare `TypeError` for a `null`/`undefined` body,
   * which `main.ts`'s global filter turned into a 500. Coerce a body to an
   * empty object first so it becomes the 400 it always should have been.
   *
   * Body-only on purpose: passing `{}` for an absent *primitive* query/param
   * makes class-transformer render `String({})` — a literal
   * `"[object Object]"`, which is how an absent `?lang=` used to reach a
   * handler. A missing query/param stays undefined.
   */
  async transform(
    value: unknown,
    metadata?: ArgumentMetadata,
  ): Promise<unknown> {
    const body = metadata?.type === 'body' ? (value ?? {}) : value;
    return super.transform(body, metadata as ArgumentMetadata);
  }
}
