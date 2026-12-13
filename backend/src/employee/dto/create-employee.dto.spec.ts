import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { EMPLOYEE_CAPABILITIES } from '../employee-capabilities';
import { CreateEmployeeDto, UpdateEmployeeDto } from './create-employee.dto';

const base = { username: 'sara', password: 'secret1', name: 'سارا' };

function create(overrides: Record<string, unknown> = {}) {
  return plainToInstance(CreateEmployeeDto, { ...base, ...overrides });
}

function update(overrides: Record<string, unknown> = {}) {
  return plainToInstance(UpdateEmployeeDto, overrides);
}

function invalidFields(errors: { property: string }[]) {
  return errors.map((error) => error.property);
}

describe('employee permission DTOs', () => {
  it('accepts the whole known vocabulary', async () => {
    const errors = await validate(
      create({ permissions: [...EMPLOYEE_CAPABILITIES] }),
    );

    expect(errors).toHaveLength(0);
  });

  it('accepts an omitted permissions field (none granted)', async () => {
    const errors = await validate(create());

    expect(errors).toHaveLength(0);
  });

  it('rejects an unknown capability', async () => {
    const errors = await validate(create({ permissions: ['orders:delete'] }));

    expect(invalidFields(errors)).toContain('permissions');
  });

  it('rejects a permissions value that is not an array', async () => {
    const errors = await validate(create({ permissions: 'orders:read' }));

    expect(invalidFields(errors)).toContain('permissions');
  });

  it('rejects more codes than the vocabulary defines', async () => {
    const tooMany = Array.from(
      { length: EMPLOYEE_CAPABILITIES.length + 1 },
      () => 'orders:read',
    );

    const errors = await validate(create({ permissions: tooMany }));

    expect(invalidFields(errors)).toContain('permissions');
  });

  it('accepts a valid grant on update', async () => {
    const errors = await validate(update({ permissions: ['shifts:read'] }));

    expect(errors).toHaveLength(0);
  });

  it('rejects an unknown capability on update', async () => {
    const errors = await validate(update({ permissions: ['shifts:delete'] }));

    expect(invalidFields(errors)).toContain('permissions');
  });
});
