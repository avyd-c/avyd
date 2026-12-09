import { INestApplication } from '@nestjs/common';
import { I18nService } from 'nestjs-i18n';
import { ResponseInterceptor } from './interceptors/response.interceptor';
import { AllExceptionsFilter } from './filters/all-exceptions.filter';
import { AppValidationPipe } from './pipes/app-validation.pipe';

/**
 * The wire contract, applied in one place. `main.ts` calls this at boot and
 * the e2e suite calls it on its test application, so what ships and what is
 * asserted are the same pipeline: `Result` → envelope, per-field 400s,
 * translated 429s. A route that bypasses it in production bypasses it in the
 * test too, instead of the test silently asserting a different stack.
 */
export function applyHttpGlobals(app: INestApplication): void {
  app.useGlobalInterceptors(app.get(ResponseInterceptor));
  app.useGlobalFilters(app.get(AllExceptionsFilter));

  // I18nService is generic; its t() signature cannot be satisfied without the
  // full translation map at compile time. The runtime behaviour is correct —
  // only keys that exist in the json catalogs are passed.
  const i18n = app.get(I18nService);
  const t = i18n.t.bind(i18n) as (
    key: string,
    args?: Record<string, unknown>,
  ) => string;

  const translate = (key: string, args?: Record<string, unknown>): string => {
    if (args && Object.keys(args).length > 0) {
      return t(key, args);
    }
    return t(key);
  };

  app.useGlobalPipes(
    new AppValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      translate,
    }),
  );
}
