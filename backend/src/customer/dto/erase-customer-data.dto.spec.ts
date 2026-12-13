import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { randomUUID } from 'crypto';
import { EraseCustomerDataDto } from './erase-customer-data.dto';

const customerId = randomUUID();

function dto(overrides: Record<string, unknown> = {}) {
  return plainToInstance(EraseCustomerDataDto, {
    customerId,
    confirm: true,
    ...overrides,
  });
}

async function validateDto(value: object) {
  return validate(value, { whitelist: true, forbidNonWhitelisted: true });
}

describe('EraseCustomerDataDto (#229)', () => {
  it('accepts a UUID and the literal confirm flag', async () => {
    expect(await validateDto(dto())).toHaveLength(0);
  });

  it('trims the optional reason', () => {
    expect(dto({ reason: '  درخواست مشتری  ' }).reason).toBe('درخواست مشتری');
  });

  it('rejects a missing or false confirm with the i18n key', async () => {
    for (const confirm of [undefined, false]) {
      const errors = await validateDto(dto({ confirm }));
      const confirmError = errors.find((e) => e.property === 'confirm');
      expect(confirmError).toBeDefined();
      expect(Object.values(confirmError?.constraints ?? {})).toContain(
        'customer.erase_confirmation_required',
      );
    }
  });

  it('rejects an unknown field instead of persisting it', async () => {
    expect((await validateDto(dto({ extra: 'x' }))).length).toBeGreaterThan(0);
  });

  it('rejects a reason over 200 characters', async () => {
    const errors = await validateDto(dto({ reason: 'x'.repeat(201) }));

    expect(errors.some((e) => e.property === 'reason')).toBe(true);
  });

  it('rejects a malformed customer id', async () => {
    const errors = await validateDto(dto({ customerId: 'nope' }));

    expect(errors.some((e) => e.property === 'customerId')).toBe(true);
  });
});
