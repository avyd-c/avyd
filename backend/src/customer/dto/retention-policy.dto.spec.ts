import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate, type ValidationError } from 'class-validator';
import { UpdateRetentionPoliciesDto } from './retention-policy.dto';

function dto(policies: unknown) {
  return plainToInstance(UpdateRetentionPoliciesDto, { policies });
}

async function validateDto(value: object) {
  return validate(value, { whitelist: true, forbidNonWhitelisted: true });
}

/** The constraint messages at every depth of the nested validation tree. */
function nestedMessages(errors: ValidationError[]): string[] {
  return errors.flatMap((error) => [
    ...Object.values(error.constraints ?? {}),
    ...nestedMessages(error.children ?? []),
  ]);
}

describe('UpdateRetentionPoliciesDto (#229)', () => {
  it('accepts one policy per known category', async () => {
    const errors = await validateDto(
      dto([
        { category: 'assistant_conversations', retentionDays: 30 },
        { category: 'order_pii', retentionDays: 0 },
      ]),
    );

    expect(errors).toHaveLength(0);
  });

  it('coerces a numeric string the way form bodies arrive', async () => {
    const instance = dto([{ category: 'order_pii', retentionDays: '30' }]);

    expect(await validateDto(instance)).toHaveLength(0);
    expect(instance.policies[0].retentionDays).toBe(30);
  });

  it('rejects an unknown category', async () => {
    const errors = await validateDto(
      dto([{ category: 'legacy', retentionDays: 1 }]),
    );

    expect(errors.some((e) => e.property === 'policies')).toBe(true);
  });

  it.each([-1, 3651, 1.5, 'many'])(
    'rejects retentionDays %s with the i18n key',
    async (days) => {
      const errors = await validateDto(
        dto([{ category: 'order_pii', retentionDays: days }]),
      );

      expect(nestedMessages(errors)).toContain(
        'customer.retention_days_invalid',
      );
    },
  );

  it('rejects an empty list and more than the two categories', async () => {
    expect(
      (await validateDto(dto([]))).some((e) => e.property === 'policies'),
    ).toBe(true);

    const tooMany = dto([
      { category: 'assistant_conversations', retentionDays: 1 },
      { category: 'order_pii', retentionDays: 1 },
      { category: 'order_pii', retentionDays: 2 },
    ]);
    expect(
      (await validateDto(tooMany)).some((e) => e.property === 'policies'),
    ).toBe(true);
  });

  it('leaves duplicate categories to the service', async () => {
    // The DTO validates shape only: rejecting a duplicate needs the i18n key
    // and is a business rule, so the service owns it.
    const errors = await validateDto(
      dto([
        { category: 'order_pii', retentionDays: 1 },
        { category: 'order_pii', retentionDays: 2 },
      ]),
    );

    expect(errors).toHaveLength(0);
  });
});
