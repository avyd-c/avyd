import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  ORDER_PAYMENT_AUTHORITY_MAX_LENGTH,
  ORDER_PAYMENT_CALLBACK_STATUSES,
  VerifyOrderPaymentDto,
} from './verify-order-payment.dto';

function callbackDto(overrides: Record<string, unknown> = {}) {
  return plainToInstance(VerifyOrderPaymentDto, {
    Authority: 'A0000000000000000000000000000000001',
    Status: 'OK',
    ...overrides,
  });
}

async function validateDto(dto: object) {
  return validate(dto, { whitelist: true, forbidNonWhitelisted: true });
}

describe('VerifyOrderPaymentDto (#311)', () => {
  it('accepts a gateway authority and one of the callback statuses', async () => {
    expect(await validateDto(callbackDto())).toHaveLength(0);
  });

  it.each([...ORDER_PAYMENT_CALLBACK_STATUSES])(
    'accepts the %s status',
    async (Status) => {
      expect(await validateDto(callbackDto({ Status }))).toHaveLength(0);
    },
  );

  it('accepts an absent status: the gateway call decides', async () => {
    // A dropped Status must not lose a real payment, so it is never read as NOK.
    expect(await validateDto(callbackDto({ Status: undefined }))).toHaveLength(
      0,
    );
  });

  it('normalizes an empty status to absent, not to a validation error', async () => {
    // `?Status=` arrives as '': the frontend forwards it verbatim, and a 400
    // here would lose a payment the gateway already captured.
    for (const Status of ['', '   ']) {
      const dto = callbackDto({ Status });

      expect(await validateDto(dto)).toHaveLength(0);
      expect(dto.Status).toBeUndefined();
    }
  });

  it('rejects a status outside OK/NOK', async () => {
    for (const Status of ['ok', 'FAILED', 'CANCELED', 1]) {
      const errors = await validateDto(callbackDto({ Status }));

      expect(errors.some((e) => e.property === 'Status')).toBe(true);
    }
  });

  it('trims the authority before matching', async () => {
    const dto = callbackDto({ Authority: '  AUTH-1  ' });

    expect(await validateDto(dto)).toHaveLength(0);
    expect(dto.Authority).toBe('AUTH-1');
  });

  it('rejects a missing or blank authority', async () => {
    for (const Authority of [undefined, '', '   ']) {
      const errors = await validateDto(callbackDto({ Authority }));

      expect(errors.some((e) => e.property === 'Authority')).toBe(true);
    }
  });

  it('rejects an authority with characters a gateway token never carries', async () => {
    for (const Authority of ['AUTH 1', 'auth/1', 'a?b', '<script>']) {
      const errors = await validateDto(callbackDto({ Authority }));

      expect(errors.some((e) => e.property === 'Authority')).toBe(true);
    }
  });

  it('bounds the authority length', async () => {
    const atBound = 'a'.repeat(ORDER_PAYMENT_AUTHORITY_MAX_LENGTH);
    const overBound = 'a'.repeat(ORDER_PAYMENT_AUTHORITY_MAX_LENGTH + 1);

    expect(await validateDto(callbackDto({ Authority: atBound }))).toHaveLength(
      0,
    );
    const errors = await validateDto(callbackDto({ Authority: overBound }));
    expect(errors.some((e) => e.property === 'Authority')).toBe(true);
  });

  it('rejects an unknown field instead of trusting a client order id', async () => {
    const errors = await validateDto(callbackDto({ orderId: 'anything' }));

    expect(errors).toHaveLength(1);
  });
});
