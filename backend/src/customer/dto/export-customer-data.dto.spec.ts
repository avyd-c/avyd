import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { randomUUID } from 'crypto';
import { ExportCustomerDataDto } from './export-customer-data.dto';

function dto(overrides: Record<string, unknown> = {}) {
  return plainToInstance(ExportCustomerDataDto, overrides);
}

async function validateDto(value: object) {
  return validate(value, { whitelist: true, forbidNonWhitelisted: true });
}

describe('ExportCustomerDataDto (#229)', () => {
  it('defaults to json when no format is sent', () => {
    expect(dto().formatOrDefault).toBe('json');
  });

  it('keeps an explicit format', async () => {
    const instance = dto({ format: 'csv' });

    expect(await validateDto(instance)).toHaveLength(0);
    expect(instance.formatOrDefault).toBe('csv');
  });

  it('rejects an unsupported format', async () => {
    const errors = await validateDto(dto({ format: 'pdf' }));

    expect(errors.some((e) => e.property === 'format')).toBe(true);
  });

  it('rejects an unknown query field', async () => {
    const errors = await validateDto(dto({ customerId: randomUUID() }));

    expect(errors.length).toBeGreaterThan(0);
  });
});
