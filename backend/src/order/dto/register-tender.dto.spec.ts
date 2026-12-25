import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { randomUUID } from 'crypto';
import { OrderTenderMethod } from '../../generated/prisma/client';
import { ORDER_TENDER_METHODS, RegisterTenderDto } from './register-tender.dto';

const orderId = randomUUID();

function tenderDto(overrides: Record<string, unknown> = {}) {
  return plainToInstance(RegisterTenderDto, {
    orderId,
    method: 'cash',
    amount: 30000,
    idempotencyKey: 'tender-1',
    ...overrides,
  });
}

async function validateDto(dto: object) {
  return validate(dto, { whitelist: true, forbidNonWhitelisted: true });
}

describe('RegisterTenderDto (#310)', () => {
  it('accepts an order id, one of the tender methods, a positive rial amount and a replay key', async () => {
    expect(await validateDto(tenderDto())).toHaveLength(0);
  });

  it('keeps the Prisma enum and the DTO list in the same order', () => {
    // The Prisma enum OrderTenderMethod mirrors this exact order; a reorder
    // on either side is a schema drift, not a style choice.
    const prismaMethods = Object.values(OrderTenderMethod);
    expect(prismaMethods).toEqual([...ORDER_TENDER_METHODS]);
  });

  it.each([...ORDER_TENDER_METHODS])(
    'accepts the %s method',
    async (method) => {
      expect(await validateDto(tenderDto({ method }))).toHaveLength(0);
    },
  );

  it('rejects a method outside the tender set', async () => {
    const errors = await validateDto(tenderDto({ method: 'wallet' }));

    expect(errors.some((e) => e.property === 'method')).toBe(true);
  });

  it('rejects the removed online method: online payment is no longer accepted', async () => {
    // The online order-payment flow was removed: `online` is not a tender
    // method any more, so the strict DTO validation rejects it (400) before
    // the service or the ledger ever see it.
    const errors = await validateDto(tenderDto({ method: 'online' }));

    expect(errors.some((e) => e.property === 'method')).toBe(true);
    expect([...ORDER_TENDER_METHODS]).not.toContain('online');
  });

  it('coerces a numeric string amount the way form bodies arrive', async () => {
    const dto = tenderDto({ amount: '30000' });

    expect(await validateDto(dto)).toHaveLength(0);
    expect(dto.amount).toBe(30000);
  });

  it.each([0, -100])('rejects a non-positive amount (%s)', async (amount) => {
    const errors = await validateDto(tenderDto({ amount }));

    expect(errors.some((e) => e.property === 'amount')).toBe(true);
  });

  it('rejects a fractional amount: the ledger stores whole rials', async () => {
    const errors = await validateDto(tenderDto({ amount: 10.5 }));

    expect(errors.some((e) => e.property === 'amount')).toBe(true);
  });

  it('rejects an amount above INT4: the column is 32-bit', async () => {
    const errors = await validateDto(tenderDto({ amount: 2147483648 }));

    expect(errors.some((e) => e.property === 'amount')).toBe(true);
  });

  it('accepts INT4_MAX itself: a tender must be able to reach a maximal total', async () => {
    expect(await validateDto(tenderDto({ amount: 2147483647 }))).toHaveLength(
      0,
    );
  });

  it('rejects a malformed order id', async () => {
    const errors = await validateDto(tenderDto({ orderId: 'nope' }));

    expect(errors.some((e) => e.property === 'orderId')).toBe(true);
  });

  it('accepts an optional gateway reference and trims it', async () => {
    const dto = tenderDto({ gatewayRef: '  ZP-123  ' });

    expect(await validateDto(dto)).toHaveLength(0);
    expect(dto.gatewayRef).toBe('ZP-123');
  });

  it('rejects a gateway reference longer than 100 characters', async () => {
    const errors = await validateDto(
      tenderDto({ gatewayRef: 'x'.repeat(101) }),
    );

    expect(errors.some((e) => e.property === 'gatewayRef')).toBe(true);
  });

  it('rejects a missing or empty idempotency key: a retry must be recognisable', async () => {
    for (const idempotencyKey of [undefined, '']) {
      const errors = await validateDto(tenderDto({ idempotencyKey }));

      expect(errors.some((e) => e.property === 'idempotencyKey')).toBe(true);
    }
  });

  it('trims the idempotency key before it is stored', async () => {
    const dto = tenderDto({ idempotencyKey: '  tender-9  ' });

    expect(await validateDto(dto)).toHaveLength(0);
    expect(dto.idempotencyKey).toBe('tender-9');
  });

  it('rejects an idempotency key longer than 100 characters', async () => {
    const errors = await validateDto(
      tenderDto({ idempotencyKey: 'k'.repeat(101) }),
    );

    expect(errors.some((e) => e.property === 'idempotencyKey')).toBe(true);
  });

  it('rejects an unknown field instead of persisting it', async () => {
    // paidAt is the server clock: a client can never backdate a payment.
    for (const extra of [{ paidAt: new Date() }, { userId: randomUUID() }]) {
      const errors = await validateDto(tenderDto(extra));

      expect(errors.length).toBeGreaterThan(0);
    }
  });
});
