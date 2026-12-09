import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateItemDto } from './create-item.dto';
import { ItemOptionDto, ItemOptionGroupDto } from './item-option-group.dto';

async function validateDto<T extends object>(
  cls: new () => T,
  plain: Record<string, unknown>,
) {
  const instance = plainToInstance(cls, plain);
  const errors = await validate(instance, {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  return { instance, errors };
}

function validGroup(overrides: Record<string, unknown> = {}) {
  return {
    name: 'Size',
    required: true,
    options: [
      { name: 'Small', priceDelta: 0 },
      { name: 'Large', priceDelta: 50000 },
    ],
    ...overrides,
  };
}

describe('ItemOptionGroupDto', () => {
  it('accepts a valid group and trims display names', async () => {
    const { instance, errors } = await validateDto(
      ItemOptionGroupDto,
      validGroup({ name: '  Size  ' }),
    );

    expect(errors).toHaveLength(0);
    expect(instance.name).toBe('Size');
    expect(instance.options[0].name).toBe('Small');
  });

  it('coerces a multipart string boolean to a real boolean', async () => {
    const { instance, errors } = await validateDto(ItemOptionGroupDto, {
      name: 'Size',
      required: 'true',
      options: [{ name: 'Small', priceDelta: 0 }],
    });

    expect(errors).toHaveLength(0);
    expect(instance.required).toBe(true);
  });

  it('coerces a multipart numeric string priceDelta to a number', async () => {
    const { instance, errors } = await validateDto(ItemOptionDto, {
      name: 'Cheese',
      priceDelta: '20000',
    });

    expect(errors).toHaveLength(0);
    expect(instance.priceDelta).toBe(20000);
  });

  it('rejects a group with no options', async () => {
    const { errors } = await validateDto(
      ItemOptionGroupDto,
      validGroup({ options: [] }),
    );

    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0].property).toBe('options');
  });

  it('rejects a group with more than 20 options', async () => {
    const options = Array.from({ length: 21 }, (_, i) => ({
      name: `Option ${i}`,
      priceDelta: 0,
    }));
    const { errors } = await validateDto(
      ItemOptionGroupDto,
      validGroup({ options }),
    );

    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0].property).toBe('options');
  });

  it('rejects a negative priceDelta', async () => {
    const { errors } = await validateDto(ItemOptionDto, {
      name: 'Cheese',
      priceDelta: -1000,
    });

    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0].property).toBe('priceDelta');
  });

  it('rejects an undeclared field with the whitelist constraint', async () => {
    const { errors } = await validateDto(ItemOptionDto, {
      name: 'Cheese',
      priceDelta: 0,
      price: 999,
    });

    expect(errors).toHaveLength(1);
    expect(Object.keys(errors[0].constraints ?? {})).toContain(
      'whitelistValidation',
    );
  });
});

describe('CreateItemDto optionGroups', () => {
  function validItem(overrides: Record<string, unknown> = {}) {
    return {
      categoryId: '3f1a2b3c-4d5e-4f60-8a9b-0c1d2e3f4a5b',
      name: 'برگر',
      price: 150000,
      available: true,
      ...overrides,
    };
  }

  it('accepts an item without optionGroups (legacy item)', async () => {
    const { errors } = await validateDto(CreateItemDto, validItem());

    expect(errors).toHaveLength(0);
  });

  it('accepts up to 10 option groups', async () => {
    const optionGroups = Array.from({ length: 10 }, (_, i) =>
      validGroup({ name: `Group ${i}` }),
    );
    const { errors } = await validateDto(
      CreateItemDto,
      validItem({ optionGroups }),
    );

    expect(errors).toHaveLength(0);
  });

  it('rejects more than 10 option groups', async () => {
    const optionGroups = Array.from({ length: 11 }, (_, i) =>
      validGroup({ name: `Group ${i}` }),
    );
    const { errors } = await validateDto(
      CreateItemDto,
      validItem({ optionGroups }),
    );

    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0].property).toBe('optionGroups');
  });
});
