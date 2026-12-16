import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { randomUUID } from 'crypto';
import { UpdateSupplierDto } from './update-supplier.dto';

function dto(overrides: Record<string, unknown> = {}) {
  return plainToInstance(UpdateSupplierDto, {
    id: randomUUID(),
    ...overrides,
  });
}

function validateDto(value: object) {
  return validate(value, { whitelist: true, forbidNonWhitelisted: true });
}

/** The failing property names, for a compact assertion. */
function failed(errors: { property: string }[]): string[] {
  return errors.map((error) => error.property);
}

describe('UpdateSupplierDto (#204)', () => {
  it('accepts an id-only body (an empty edit is the service 400, not a DTO error)', async () => {
    expect(await validateDto(dto())).toHaveLength(0);
  });

  it('rejects null for every non-nullable field instead of letting it reach Prisma', async () => {
    // `@IsOptional` would skip every validator for null; `@ValidateIf` keeps
    // the type checks running, so the service never sees a null it would
    // forward to a non-nullable column (a generic 500).
    for (const field of ['name', 'phone', 'address', 'notes', 'isActive']) {
      const errors = await validateDto(dto({ [field]: null }));

      expect(failed(errors)).toContain(field);
    }
  });

  it('accepts null email as the explicit clear of the stored address', async () => {
    expect(await validateDto(dto({ email: null }))).toHaveLength(0);
  });

  it('rejects an empty name when the field is present', async () => {
    expect(failed(await validateDto(dto({ name: '   ' })))).toContain('name');
  });

  it('rejects a malformed email but accepts a real one', async () => {
    expect(failed(await validateDto(dto({ email: 'not-an-email' })))).toContain(
      'email',
    );
    expect(
      await validateDto(dto({ email: 'supplier@example.com' })),
    ).toHaveLength(0);
  });

  it('rejects a non-boolean isActive', async () => {
    expect(failed(await validateDto(dto({ isActive: 'yes' })))).toContain(
      'isActive',
    );
  });
});
