import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { randomUUID } from 'crypto';
import { ListOrdersDto } from './list-orders.dto';

async function validateQuery(query: Record<string, unknown>) {
  const instance = plainToInstance(ListOrdersDto, query);
  return validate(instance, { whitelist: true, forbidNonWhitelisted: true });
}

describe('ListOrdersDto', () => {
  it('defaults to the first page of twenty with no filters', () => {
    const instance = plainToInstance(ListOrdersDto, {});

    expect(instance.pageNumber).toBe(1);
    expect(instance.pageSize).toBe(20);
  });

  it('accepts paging plus status, type and search filters', async () => {
    expect(
      await validateQuery({
        page: '2',
        limit: '10',
        status: 'pending',
        type: 'dine_in',
        search: 'A-10',
      }),
    ).toHaveLength(0);
  });

  it('rejects a status outside the machine instead of querying with it', async () => {
    const errors = await validateQuery({ status: 'flying' });

    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('status');
    expect(Object.keys(errors[0].constraints ?? {})).toContain('isIn');
  });

  it('accepts the cashier report filters (cashRegisterId, paymentMethod, from, to, employeeId)', async () => {
    const cashRegisterId = randomUUID();
    const employeeId = randomUUID();

    expect(
      await validateQuery({
        cashRegisterId,
        employeeId,
        paymentMethod: 'card',
        from: '2026-09-01',
        to: '2026-09-30',
      }),
    ).toHaveLength(0);
  });

  it('rejects an unknown payment method instead of querying with it', async () => {
    const errors = await validateQuery({ paymentMethod: 'bitcoin' });

    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('paymentMethod');
    expect(Object.keys(errors[0].constraints ?? {})).toContain('isIn');
  });

  it('rejects a non-UUID cashRegisterId and a non-date from', async () => {
    const registerErrors = await validateQuery({ cashRegisterId: 'nope' });
    expect(registerErrors).toHaveLength(1);
    expect(registerErrors[0].property).toBe('cashRegisterId');

    const dateErrors = await validateQuery({ from: 'not-a-date' });
    expect(dateErrors).toHaveLength(1);
    expect(dateErrors[0].property).toBe('from');
  });

  it('rejects an undeclared field with the whitelist constraint', async () => {
    const errors = await validateQuery({ owner: 'x' });

    expect(errors).toHaveLength(1);
    expect(Object.keys(errors[0].constraints ?? {})).toContain(
      'whitelistValidation',
    );
  });
});
