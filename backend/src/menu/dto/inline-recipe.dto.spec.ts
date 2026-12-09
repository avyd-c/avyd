import 'reflect-metadata';
import { randomUUID } from 'crypto';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateItemDto } from './create-item.dto';
import { UpdateItemDto } from './update-item.dto';

/**
 * The inline recipe is nested under `recipe[ingredients][0][...]` on the
 * multipart wire (`UploadFormInterceptor` reassembles those paths). These
 * pins prove the nested DTO is transformed and validated, not just carried as
 * an opaque object the service then has to defend against.
 */

const baseItem = () => ({
  categoryId: randomUUID(),
  name: 'پیتزا',
  price: 250000,
  available: true,
});

const recipe = () => ({
  ingredients: [
    { inventoryItemId: randomUUID(), qty: '150', unit: 'g' },
    { inventoryItemId: randomUUID(), qty: 2, unit: 'عدد', notes: 'رنده‌شده' },
  ],
  notes: 'برای یک پرس',
});

describe('inline recipe DTO', () => {
  it('accepts a nested recipe on a create and coerces the quantity', async () => {
    const dto = plainToInstance(CreateItemDto, {
      ...baseItem(),
      recipe: recipe(),
    });

    expect(
      await validate(dto, { whitelist: true, forbidNonWhitelisted: true }),
    ).toEqual([]);
    expect(dto.recipe?.ingredients[0].qty).toBe(150);
  });

  it('accepts a nested recipe on an update', async () => {
    const dto = plainToInstance(UpdateItemDto, {
      itemId: randomUUID(),
      recipe: recipe(),
    });

    expect(
      await validate(dto, { whitelist: true, forbidNonWhitelisted: true }),
    ).toEqual([]);
  });

  it('rejects an empty ingredients list', async () => {
    const dto = plainToInstance(CreateItemDto, {
      ...baseItem(),
      recipe: { ingredients: [] },
    });

    const errors = await validate(dto);
    expect(errors.map((error) => error.property)).toContain('recipe');
  });

  it('rejects an ingredient without a quantity', async () => {
    const dto = plainToInstance(CreateItemDto, {
      ...baseItem(),
      recipe: { ingredients: [{ inventoryItemId: randomUUID(), unit: 'g' }] },
    });

    const errors = await validate(dto);
    expect(errors.map((error) => error.property)).toContain('recipe');
  });
});
