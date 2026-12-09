import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { PurchaseSubscriptionDto } from './purchase-subscription.dto';

/**
 * The HTTP gate for a purchase. The service refuses an unknown term too, but
 * this is the 400 a client actually sees, so the message key is pinned here.
 */
async function validateBody(body: Record<string, unknown>) {
  const instance = plainToInstance(PurchaseSubscriptionDto, body);
  return validate(instance, { whitelist: true, forbidNonWhitelisted: true });
}

describe('PurchaseSubscriptionDto', () => {
  it('accepts exactly the three catalogue terms', async () => {
    for (const months of [1, 6, 12]) {
      expect(
        await validateBody({
          planKey: 'plus',
          durationInMonths: String(months),
        }),
      ).toHaveLength(0);
    }
  });

  it('rejects the retired 3-month term with the subscription message key', async () => {
    const errors = await validateBody({
      planKey: 'plus',
      durationInMonths: 3,
    });

    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('durationInMonths');
    // The filter translates this key; a generic `validation.isIn` would lose
    // the catalogue's own "this duration is not sold" wording.
    expect(errors[0].constraints?.isIn).toBe('subscription.duration_invalid');
  });

  it('rejects an unknown plan key and an unknown body field', async () => {
    expect(
      await validateBody({ planKey: 'gold', durationInMonths: 1 }),
    ).not.toHaveLength(0);
    // `whitelist + forbidNonWhitelisted` is the global pipe's contract: a
    // client may not smuggle a price or a plan id into the request.
    expect(
      await validateBody({ planKey: 'plus', durationInMonths: 1, price: 1 }),
    ).not.toHaveLength(0);
  });

  it('coerces a string term and normalises the discount code', async () => {
    const instance = plainToInstance(PurchaseSubscriptionDto, {
      planKey: 'plus',
      durationInMonths: '6',
      discountCode: ' welcome10 ',
    });

    expect(instance.durationInMonths).toBe(6);
    expect(instance.discountCode).toBe('WELCOME10');
    expect(
      await validate(instance, {
        whitelist: true,
        forbidNonWhitelisted: true,
      }),
    ).toHaveLength(0);
  });
});
