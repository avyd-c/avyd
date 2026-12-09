import 'reflect-metadata';
import { randomUUID } from 'crypto';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateItemDto } from './create-item.dto';

function createDto(overrides: Record<string, unknown> = {}) {
  return plainToInstance(CreateItemDto, {
    categoryId: randomUUID(),
    name: 'پیتزا',
    available: true,
    price: 250000,
    ...overrides,
  });
}

async function validateDto(dto: object) {
  return validate(dto, { whitelist: true, forbidNonWhitelisted: true });
}

describe('CreateItemDto price (#241)', () => {
  it('accepts zero', async () => {
    const dto = createDto({ price: 0 });
    expect(await validateDto(dto)).toHaveLength(0);
  });

  it('accepts positive integers', async () => {
    const dto = createDto({ price: 250000 });
    expect(await validateDto(dto)).toHaveLength(0);
  });

  it('coerces a numeric string price', async () => {
    const dto = createDto({ price: '250000' });
    expect(await validateDto(dto)).toHaveLength(0);
    expect(dto.price).toBe(250000);
  });

  it('rejects a negative price', async () => {
    const errors = await validateDto(createDto({ price: -1 }));
    expect(errors.some((e) => e.property === 'price')).toBe(true);
  });

  it('rejects a fractional price', async () => {
    const errors = await validateDto(createDto({ price: 10.5 }));
    expect(errors.some((e) => e.property === 'price')).toBe(true);
  });
});
