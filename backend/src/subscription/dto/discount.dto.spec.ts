import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateDiscountDto } from './create-discount.dto';
import { UpdateDiscountDto } from './update-discount.dto';

type DiscountDtoClass = new () => object;

/** The admin panel's HTTP gate for a promo-code body. */
async function validateBody(
  cls: DiscountDtoClass,
  body: Record<string, unknown>,
) {
  const instance = plainToInstance(cls, body);
  return validate(instance, { whitelist: true, forbidNonWhitelisted: true });
}

describe('discount DTO order scope (#197)', () => {
  it('accepts an explicit order scope on create and update', async () => {
    const created = await validateBody(CreateDiscountDto, {
      code: 'ORDER10',
      type: 'percent',
      value: 10,
      applicableToOrders: true,
    });
    const updated = await validateBody(UpdateDiscountDto, {
      id: 'a-uuid',
      applicableToOrders: false,
    });

    expect(created).toHaveLength(0);
    expect(updated).toHaveLength(0);
  });

  it('keeps the scope optional so a subscription code is unchanged', async () => {
    const body = { code: 'PLUS10', type: 'percent', value: 10 };

    expect(await validateBody(CreateDiscountDto, body)).toHaveLength(0);
    const instance = plainToInstance(CreateDiscountDto, body);
    expect(instance.applicableToOrders).toBeUndefined();
  });

  it('rejects a non-boolean scope instead of coercing it', async () => {
    const errors = await validateBody(CreateDiscountDto, {
      code: 'ORDER10',
      type: 'percent',
      value: 10,
      applicableToOrders: 'true',
    });

    expect(errors.some((e) => e.property === 'applicableToOrders')).toBe(true);
  });
});

describe('discount value by type (#464)', () => {
  const body = (type: string, value: number) => ({
    code: 'SAVE10',
    type,
    value,
  });

  it('rejects a fractional amount: an amount coupon is whole Toman', async () => {
    const errors = await validateBody(
      CreateDiscountDto,
      body('amount', 1000.5),
    );

    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('value');
    expect(errors[0].constraints).toEqual({
      discountValue: 'value must be an integer for an amount discount',
    });
  });

  it('accepts a fractional percent: a percentage may carry decimals', async () => {
    expect(
      await validateBody(CreateDiscountDto, body('percent', 10.5)),
    ).toHaveLength(0);
  });

  it('accepts a whole amount', async () => {
    expect(
      await validateBody(CreateDiscountDto, body('amount', 1000)),
    ).toHaveLength(0);
  });

  it('rejects a percent above 100', async () => {
    const errors = await validateBody(CreateDiscountDto, body('percent', 101));

    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('value');
    expect(errors[0].constraints).toEqual({
      discountValue:
        'value must not be greater than 100 for a percent discount',
    });
  });

  it('leaves a value without a type to the service, which knows the stored type', async () => {
    expect(
      await validateBody(UpdateDiscountDto, { id: 'a-uuid', value: 1000.5 }),
    ).toHaveLength(0);
  });
});
