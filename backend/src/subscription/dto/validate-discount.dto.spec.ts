import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ValidateDiscountDto } from './validate-discount.dto';

/** The quote endpoint's HTTP gate; mirrors the purchase DTO's term list. */
async function validateBody(body: Record<string, unknown>) {
  const instance = plainToInstance(ValidateDiscountDto, body);
  return validate(instance, { whitelist: true, forbidNonWhitelisted: true });
}

describe('ValidateDiscountDto', () => {
  it('accepts exactly the three catalogue terms', async () => {
    for (const months of [1, 6, 12]) {
      expect(
        await validateBody({
          code: 'WELCOME10',
          planKey: 'plus',
          durationInMonths: String(months),
        }),
      ).toHaveLength(0);
    }
  });

  it('rejects the retired 3-month term with the subscription message key', async () => {
    const errors = await validateBody({
      code: 'WELCOME10',
      planKey: 'plus',
      durationInMonths: 3,
    });

    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('durationInMonths');
    expect(errors[0].constraints?.isIn).toBe('subscription.duration_invalid');
  });

  it('trims and uppercases the code, and rejects an empty one', async () => {
    const instance = plainToInstance(ValidateDiscountDto, {
      code: ' welcome10 ',
      planKey: 'plus',
      durationInMonths: '6',
    });

    expect(instance.code).toBe('WELCOME10');
    expect(instance.durationInMonths).toBe(6);
    const empty = await validateBody({
      code: '   ',
      planKey: 'plus',
      durationInMonths: 1,
    });
    expect(empty.some((error) => error.property === 'code')).toBe(true);
  });

  it('rejects an unknown plan key and an unknown body field', async () => {
    expect(
      await validateBody({ code: 'X', planKey: 'gold', durationInMonths: 1 }),
    ).not.toHaveLength(0);
    expect(
      await validateBody({
        code: 'X',
        planKey: 'plus',
        durationInMonths: 1,
        discount: 10,
      }),
    ).not.toHaveLength(0);
  });
});
