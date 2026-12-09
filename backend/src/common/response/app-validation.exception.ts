import { HttpException, HttpStatus } from '@nestjs/common';
import type { ApiFieldError } from './types';

/**
 * A validation failure carrying per-field detail.
 *
 * The global `AllExceptionsFilter` collapses an `HttpException` response into a
 * single string, which throws away everything class-validator knew about which
 * field failed. This exception survives that collapse because the filter reads
 * its typed fields instead of `getResponse()`.
 */
export class AppValidationException extends HttpException {
  constructor(
    readonly fieldErrors: ApiFieldError[],
    readonly messageKey = 'common.validation_failed',
  ) {
    // Keep `getResponse()` well-formed too, so anything that still reads the
    // raw response (a non-global filter, a log line) sees a sane body.
    super({ message: messageKey, errors: fieldErrors }, HttpStatus.BAD_REQUEST);
  }
}
