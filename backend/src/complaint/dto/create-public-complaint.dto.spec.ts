import 'reflect-metadata';
import { AppValidationPipe } from 'src/common/pipes/app-validation.pipe';
import { AppValidationException } from 'src/common/response/app-validation.exception';
import type { ApiFieldError } from 'src/common/response/types';
import { CreatePublicComplaintDto } from './create-public-complaint.dto';

/**
 * The public submission is unauthenticated, so the token that later reads the
 * complaint must be server-generated only. The pipe is the wire's only gate:
 * `forbidNonWhitelisted` is what turns a client-sent token into a 400 instead
 * of a silently ignored field.
 */

function setup() {
  // Identity translation: assertions stay on keys, never on sentences.
  return new AppValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    translate: (key: string) => key,
  });
}

const VALID_BODY = {
  slug: 'lunch-menu',
  type: 'food_quality',
  text: 'غذای من سرد بود و قابل خوردن نبود',
};

async function bind(body: Record<string, unknown>) {
  return (await setup().transform(body, {
    type: 'body',
    metatype: CreatePublicComplaintDto,
  })) as CreatePublicComplaintDto;
}

async function fieldErrorsOf(
  body: Record<string, unknown>,
): Promise<ApiFieldError[]> {
  const failure = setup().transform(body, {
    type: 'body',
    metatype: CreatePublicComplaintDto,
  });
  await expect(failure).rejects.toBeInstanceOf(AppValidationException);
  const error = (await failure.catch(
    (e: unknown) => e,
  )) as AppValidationException;
  return error.fieldErrors;
}

function errorFor(errors: ApiFieldError[], field: string) {
  return errors.find((entry) => entry.field === field);
}

describe('CreatePublicComplaintDto strict validation', () => {
  it('accepts the documented body', async () => {
    const instance = await bind(VALID_BODY);

    expect(instance).toBeInstanceOf(CreatePublicComplaintDto);
    expect(instance.slug).toBe('lunch-menu');
  });

  it.each(['lookupToken', 'lookupTokenHash'])(
    'rejects a client-supplied %s: the token is server-only',
    async (field: string) => {
      const errors = await fieldErrorsOf({
        ...VALID_BODY,
        [field]: 'a'.repeat(64),
      });

      expect(errors.map((entry) => entry.field)).toContain(field);
      expect(errorFor(errors, field)?.code).toBe(
        'validation.whitelistValidation',
      );
    },
  );
});
