import 'reflect-metadata';
import { randomUUID } from 'crypto';
import { AppValidationPipe } from 'src/common/pipes/app-validation.pipe';
import { AppValidationException } from 'src/common/response/app-validation.exception';
import type { ApiFieldError } from 'src/common/response/types';
import { NotifyComplaintDto } from './notify-complaint.dto';

/**
 * The notify body only names the complaint: the reply that gets sent and the
 * recipient channel come from the stored row. So the wire accepts a UUID id
 * and rejects everything else, including a hand-picked channel.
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

async function bind(body: Record<string, unknown>) {
  return (await setup().transform(body, {
    type: 'body',
    metatype: NotifyComplaintDto,
  })) as NotifyComplaintDto;
}

async function fieldErrorsOf(
  body: Record<string, unknown>,
): Promise<ApiFieldError[]> {
  const failure = setup().transform(body, {
    type: 'body',
    metatype: NotifyComplaintDto,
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

describe('NotifyComplaintDto strict validation', () => {
  it('accepts a UUID complaintId', async () => {
    const complaintId = randomUUID();

    const instance = await bind({ complaintId });

    expect(instance).toBeInstanceOf(NotifyComplaintDto);
    expect(instance.complaintId).toBe(complaintId);
  });

  it('rejects a missing complaintId', async () => {
    const errors = await fieldErrorsOf({});

    expect(errors.map((entry) => entry.field)).toContain('complaintId');
    expect(errorFor(errors, 'complaintId')?.code).toBe('validation.isNotEmpty');
  });

  it('rejects a non-UUID complaintId', async () => {
    const errors = await fieldErrorsOf({ complaintId: 'not-a-uuid' });

    expect(errorFor(errors, 'complaintId')?.code).toBe('validation.isUuid');
  });

  it('rejects unknown extra keys (the owner never picks a channel)', async () => {
    const errors = await fieldErrorsOf({
      complaintId: randomUUID(),
      channel: 'sms',
    });

    expect(errors.map((entry) => entry.field)).toContain('channel');
    expect(errorFor(errors, 'channel')?.code).toBe(
      'validation.whitelistValidation',
    );
  });
});
