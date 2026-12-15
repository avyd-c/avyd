import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  ListCustomerPointsDto,
  POINTS_REASONS,
} from './list-customer-points.dto';

async function validateQuery(query: Record<string, unknown>) {
  const instance = plainToInstance(ListCustomerPointsDto, query);
  return validate(instance, { whitelist: true, forbidNonWhitelisted: true });
}

describe('ListCustomerPointsDto (#322)', () => {
  it('accepts every ledger reason', async () => {
    for (const reason of POINTS_REASONS) {
      expect(await validateQuery({ reason })).toHaveLength(0);
    }
  });

  it('accepts no filter at all', async () => {
    expect(await validateQuery({})).toHaveLength(0);
  });

  it('rejects a reason outside the ledger vocabulary', async () => {
    const errors = await validateQuery({ reason: 'refund' });

    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('reason');
    expect(Object.keys(errors[0].constraints ?? {})).toContain('isIn');
  });

  it('coerces the query-string page and limit', () => {
    const instance = plainToInstance(ListCustomerPointsDto, {
      page: '2',
      limit: '5',
    });

    expect(instance.pageNumber).toBe(2);
    expect(instance.pageSize).toBe(5);
  });

  it('bounds the page size at the shared 100 cap', async () => {
    const errors = await validateQuery({ limit: 101 });

    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('limit');
  });
});
