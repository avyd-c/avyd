import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { randomUUID } from 'crypto';
import { ListDebtDto } from './list-debt.dto';

async function validateQuery(query: Record<string, unknown>) {
  const instance = plainToInstance(ListDebtDto, query);
  return validate(instance, { whitelist: true, forbidNonWhitelisted: true });
}

describe('ListDebtDto', () => {
  it('defaults to the first page with no filters', () => {
    const instance = plainToInstance(ListDebtDto, {});
    expect(instance.pageNumber).toBe(1);
    expect(instance.pageSize).toBe(20);
  });

  it('accepts search, one customer and an open/settled status', async () => {
    const customerId = randomUUID();
    expect(
      await validateQuery({ search: ' 0912 ', customerId, status: 'open' }),
    ).toHaveLength(0);
    expect(await validateQuery({ status: 'settled' })).toHaveLength(0);
    expect(await validateQuery({ status: 'all' })).toHaveLength(0);
  });

  it('trims the search term before validation', () => {
    const instance = plainToInstance(ListDebtDto, { search: '  سارا  ' });
    expect(instance.search).toBe('سارا');
  });

  it('rejects a status outside open/settled/all', async () => {
    const errors = await validateQuery({ status: 'overdue' });
    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('status');
    expect(Object.keys(errors[0].constraints ?? {})).toContain('isIn');
  });

  it('rejects a non-UUID customerId', async () => {
    const errors = await validateQuery({ customerId: 'nope' });
    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('customerId');
  });

  it('rejects an undeclared field with the whitelist constraint', async () => {
    const errors = await validateQuery({ phone: '0912' });
    expect(errors).toHaveLength(1);
    expect(Object.keys(errors[0].constraints ?? {})).toContain(
      'whitelistValidation',
    );
  });
});
