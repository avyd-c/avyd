import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  ORDER_PAYMENT_TRACK_ID_MAX_LENGTH,
  VerifyOrderPaymentDto,
} from './verify-order-payment.dto';

function callbackDto(overrides: Record<string, unknown> = {}) {
  return plainToInstance(VerifyOrderPaymentDto, {
    trackId: '15966442233311',
    success: '1',
    status: '100',
    ...overrides,
  });
}

async function validateDto(dto: object) {
  return validate(dto, { whitelist: true, forbidNonWhitelisted: true });
}

describe('VerifyOrderPaymentDto (#311)', () => {
  it('accepts a numeric trackId and the Zibal callback params', async () => {
    expect(await validateDto(callbackDto())).toHaveLength(0);
  });

  it.each(['0', '1'])('accepts the success=%s callback', async (success) => {
    expect(await validateDto(callbackDto({ success }))).toHaveLength(0);
  });

  it('accepts an absent success: the gateway call decides', async () => {
    // A dropped `success` must not lose a real payment, so it is never read
    // as a failure.
    expect(await validateDto(callbackDto({ success: undefined }))).toHaveLength(
      0,
    );
  });

  it('normalizes an empty success or status to absent, not a validation error', async () => {
    // `?success=` arrives as '': the frontend forwards it verbatim, and a 400
    // here would lose a payment the gateway already captured.
    for (const success of ['', '   ']) {
      const dto = callbackDto({ success });

      expect(await validateDto(dto)).toHaveLength(0);
      expect(dto.success).toBeUndefined();
    }
    for (const status of ['', '   ']) {
      const dto = callbackDto({ status });

      expect(await validateDto(dto)).toHaveLength(0);
      expect(dto.status).toBeUndefined();
    }
  });

  it('rejects a success value outside 0/1', async () => {
    for (const success of ['2', 'ok', 'OK', 'true', 1]) {
      const errors = await validateDto(callbackDto({ success }));

      expect(errors.some((e) => e.property === 'success')).toBe(true);
    }
  });

  it('accepts a signed numeric status and rejects a non-numeric one', async () => {
    for (const status of ['100', '201', '-9', '0']) {
      expect(await validateDto(callbackDto({ status }))).toHaveLength(0);
    }
    for (const status of ['OK', 'NOK', 'abc', '1.5']) {
      const errors = await validateDto(callbackDto({ status }));

      expect(errors.some((e) => e.property === 'status')).toBe(true);
    }
    const errors = await validateDto(callbackDto({ status: '123456789' }));
    expect(errors.some((e) => e.property === 'status')).toBe(true);
  });

  it('trims and bounds the optional orderId echo', async () => {
    const dto = callbackDto({ orderId: '  order-1  ' });

    expect(await validateDto(dto)).toHaveLength(0);
    expect(dto.orderId).toBe('order-1');

    const errors = await validateDto(callbackDto({ orderId: 'a'.repeat(129) }));
    expect(errors.some((e) => e.property === 'orderId')).toBe(true);
  });

  it('trims the trackId before matching', async () => {
    const dto = callbackDto({ trackId: '  111111  ' });

    expect(await validateDto(dto)).toHaveLength(0);
    expect(dto.trackId).toBe('111111');
  });

  it('rejects a missing or blank trackId', async () => {
    for (const trackId of [undefined, '', '   ']) {
      const errors = await validateDto(callbackDto({ trackId }));

      expect(errors.some((e) => e.property === 'trackId')).toBe(true);
    }
  });

  it('rejects a trackId with characters a numeric gateway id never carries', async () => {
    for (const trackId of ['AUTH-1', '111 111', '111/222', 'a?b', '<script>']) {
      const errors = await validateDto(callbackDto({ trackId }));

      expect(errors.some((e) => e.property === 'trackId')).toBe(true);
    }
  });

  it('bounds the trackId length', async () => {
    const atBound = '1'.repeat(ORDER_PAYMENT_TRACK_ID_MAX_LENGTH);
    const overBound = '1'.repeat(ORDER_PAYMENT_TRACK_ID_MAX_LENGTH + 1);

    expect(await validateDto(callbackDto({ trackId: atBound }))).toHaveLength(
      0,
    );
    const errors = await validateDto(callbackDto({ trackId: overBound }));
    expect(errors.some((e) => e.property === 'trackId')).toBe(true);
  });

  it('rejects an unknown field instead of trusting a client amount', async () => {
    const errors = await validateDto(callbackDto({ amount: 1000 }));

    expect(errors).toHaveLength(1);
  });
});
