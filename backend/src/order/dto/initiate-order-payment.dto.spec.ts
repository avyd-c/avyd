import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { randomUUID } from 'crypto';
import { InitiateOrderPaymentDto } from './initiate-order-payment.dto';

function initiateDto(overrides: Record<string, unknown> = {}) {
  return plainToInstance(InitiateOrderPaymentDto, {
    orderId: randomUUID(),
    ...overrides,
  });
}

async function validateDto(dto: object) {
  return validate(dto, { whitelist: true, forbidNonWhitelisted: true });
}

describe('InitiateOrderPaymentDto (#311)', () => {
  it('accepts an order id', async () => {
    expect(await validateDto(initiateDto())).toHaveLength(0);
  });

  it('rejects a malformed or missing order id', async () => {
    for (const orderId of ['nope', undefined, '']) {
      const errors = await validateDto(initiateDto({ orderId }));

      expect(errors.some((e) => e.property === 'orderId')).toBe(true);
    }
  });

  it('rejects a client-proposed amount: the amount is server-derived', async () => {
    // The strict pipe is the whole guard: `amount` is undeclared here, so a
    // client can never propose the money it is charged.
    const errors = await validateDto(initiateDto({ amount: 1000 }));

    expect(errors).toHaveLength(1);
  });
});
