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
});
