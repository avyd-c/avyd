import 'reflect-metadata';
import { randomUUID } from 'crypto';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UpdateItemDto } from './update-item.dto';

function updateDto(overrides: Record<string, unknown> = {}) {
  return plainToInstance(UpdateItemDto, {
    itemId: randomUUID(),
    ...overrides,
  });
}

async function validateDto(dto: object) {
  return validate(dto, { whitelist: true, forbidNonWhitelisted: true });
}

describe('UpdateItemDto price (#241)', () => {
  it('accepts an update without price', async () => {
    const dto = updateDto();
    expect(await validateDto(dto)).toHaveLength(0);
  });

  it('accepts zero', async () => {
    const dto = updateDto({ price: 0 });
    expect(await validateDto(dto)).toHaveLength(0);
  });

  it('accepts positive integers', async () => {
    const dto = updateDto({ price: 250000 });
    expect(await validateDto(dto)).toHaveLength(0);
  });

  it('coerces a numeric string price', async () => {
    const dto = updateDto({ price: '250000' });
    expect(await validateDto(dto)).toHaveLength(0);
    expect(dto.price).toBe(250000);
  });

  it('rejects a negative price', async () => {
    const errors = await validateDto(updateDto({ price: -1 }));
    expect(errors.some((e) => e.property === 'price')).toBe(true);
  });

  it('rejects a fractional price', async () => {
    const errors = await validateDto(updateDto({ price: 10.5 }));
    expect(errors.some((e) => e.property === 'price')).toBe(true);
  });
});
