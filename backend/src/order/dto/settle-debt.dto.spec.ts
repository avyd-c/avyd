import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { randomUUID } from 'crypto';
import { SettleDebtDto } from './settle-debt.dto';

const orderId = randomUUID();

function settleDto(overrides: Record<string, unknown> = {}) {
  return plainToInstance(SettleDebtDto, {
    orderId,
    amount: 50000,
    ...overrides,
  });
}

async function validateDto(dto: object) {
  return validate(dto, { whitelist: true, forbidNonWhitelisted: true });
}

describe('SettleDebtDto (#152)', () => {
  it('accepts an order id with a positive rial amount', async () => {
    expect(await validateDto(settleDto())).toHaveLength(0);
  });

  it('coerces a numeric string amount the way form bodies arrive', async () => {
    const dto = settleDto({ amount: '50000' });

    expect(await validateDto(dto)).toHaveLength(0);
    expect(dto.amount).toBe(50000);
  });

  it.each([0, -100])('rejects a non-positive amount (%s)', async (amount) => {
    const errors = await validateDto(settleDto({ amount }));

    expect(errors.some((e) => e.property === 'amount')).toBe(true);
  });

  it('rejects an amount above the per-payment ceiling', async () => {
    const errors = await validateDto(settleDto({ amount: 1000000001 }));

    expect(errors.some((e) => e.property === 'amount')).toBe(true);
  });

  it('rejects a fractional amount: the ledger stores whole rials', async () => {
    const errors = await validateDto(settleDto({ amount: 10.5 }));

    expect(errors.some((e) => e.property === 'amount')).toBe(true);
  });

  it('rejects a malformed order id', async () => {
    const errors = await validateDto(settleDto({ orderId: 'nope' }));

    expect(errors.some((e) => e.property === 'orderId')).toBe(true);
  });

  it('rejects an unknown field instead of persisting it', async () => {
    const errors = await validateDto(settleDto({ note: 'extra' }));

    expect(errors.length).toBeGreaterThan(0);
  });

  it('accepts an optional cash/card method (the mobile body without one still passes)', async () => {
    expect(await validateDto(settleDto({ method: 'cash' }))).toHaveLength(0);
    expect(await validateDto(settleDto({ method: 'card' }))).toHaveLength(0);
  });

  it.each(['online', 'credit', 'wallet'])(
    'rejects a settle method outside cash/card (%s)',
    async (method) => {
      const errors = await validateDto(settleDto({ method }));

      expect(errors.some((e) => e.property === 'method')).toBe(true);
    },
  );

  it('accepts an idempotency key and trims surrounding whitespace', async () => {
    const dto = settleDto({ idempotencyKey: '  settle-key-1  ' });

    expect(await validateDto(dto)).toHaveLength(0);
    expect(dto.idempotencyKey).toBe('settle-key-1');
  });

  it('treats a blank idempotency key as no key at all', async () => {
    const dto = settleDto({ idempotencyKey: '   ' });

    expect(await validateDto(dto)).toHaveLength(0);
    expect(dto.idempotencyKey).toBeUndefined();
  });

  it('rejects an idempotency key over the 80 character cap', async () => {
    const errors = await validateDto(
      settleDto({ idempotencyKey: 'k'.repeat(81) }),
    );

    expect(errors.some((e) => e.property === 'idempotencyKey')).toBe(true);
  });

  it('accepts an 80 character idempotency key', async () => {
    const dto = settleDto({ idempotencyKey: 'k'.repeat(80) });

    expect(await validateDto(dto)).toHaveLength(0);
  });
});
