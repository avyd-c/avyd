import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { randomUUID } from 'crypto';
import { RefundOrderDto } from './refund-order.dto';

const orderId = randomUUID();

function refundDto(overrides: Record<string, unknown> = {}) {
  return plainToInstance(RefundOrderDto, {
    orderId,
    amount: 30000,
    idempotencyKey: 'refund-1',
    ...overrides,
  });
}

async function validateDto(dto: object) {
  return validate(dto, { whitelist: true, forbidNonWhitelisted: true });
}

describe('RefundOrderDto (#198)', () => {
  it('accepts an order id, a positive rial amount and a replay key', async () => {
    expect(await validateDto(refundDto())).toHaveLength(0);
  });

  it('coerces a numeric string amount the way form bodies arrive', async () => {
    const dto = refundDto({ amount: '30000' });

    expect(await validateDto(dto)).toHaveLength(0);
    expect(dto.amount).toBe(30000);
  });

  it('accepts an optional reason up to the cancel-reason length', async () => {
    expect(
      await validateDto(refundDto({ reason: 'مشتری پشیمان شد' })),
    ).toHaveLength(0);
  });

  it.each([0, -100])('rejects a non-positive amount (%s)', async (amount) => {
    const errors = await validateDto(refundDto({ amount }));

    expect(errors.some((e) => e.property === 'amount')).toBe(true);
  });

  it('rejects an amount above the per-refund ceiling', async () => {
    const errors = await validateDto(refundDto({ amount: 1000000001 }));

    expect(errors.some((e) => e.property === 'amount')).toBe(true);
  });

  it('rejects a fractional amount: the ledger stores whole rials', async () => {
    const errors = await validateDto(refundDto({ amount: 10.5 }));

    expect(errors.some((e) => e.property === 'amount')).toBe(true);
  });

  it('rejects a malformed order id', async () => {
    const errors = await validateDto(refundDto({ orderId: 'nope' }));

    expect(errors.some((e) => e.property === 'orderId')).toBe(true);
  });

  it('rejects a missing or empty idempotency key: a retry must be recognisable', async () => {
    for (const idempotencyKey of [undefined, '']) {
      const errors = await validateDto(refundDto({ idempotencyKey }));

      expect(errors.some((e) => e.property === 'idempotencyKey')).toBe(true);
    }
  });

  it('rejects a reason longer than 500 characters', async () => {
    const errors = await validateDto(refundDto({ reason: 'x'.repeat(501) }));

    expect(errors.some((e) => e.property === 'reason')).toBe(true);
  });

  it('rejects an unknown field instead of persisting it', async () => {
    const errors = await validateDto(refundDto({ note: 'extra' }));

    expect(errors.length).toBeGreaterThan(0);
  });
});
