import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ListSubscriptionsQueryDto } from './list-subscriptions.dto';

async function validateBody(body: Record<string, unknown>) {
  const instance = plainToInstance(ListSubscriptionsQueryDto, body);
  return validate(instance, { whitelist: true, forbidNonWhitelisted: true });
}

describe('ListSubscriptionsQueryDto', () => {
  it('coerces string paging params and defaults a missing pair', async () => {
    const instance = plainToInstance(ListSubscriptionsQueryDto, {
      page: '3',
      limit: '5',
    });

    expect(instance.pageNumber).toBe(3);
    expect(instance.pageSize).toBe(5);
    expect(await validateBody({ page: '3', limit: '5' })).toHaveLength(0);

    const blank = plainToInstance(ListSubscriptionsQueryDto, {});
    expect(blank.pageNumber).toBe(1);
    expect(blank.pageSize).toBe(20);
  });

  it('rejects a negative or zero page instead of a negative skip', async () => {
    expect(await validateBody({ page: '-1' })).not.toHaveLength(0);
    expect(await validateBody({ page: '0' })).not.toHaveLength(0);
  });

  it('rejects a non-numeric page instead of reaching the service as NaN', async () => {
    expect(await validateBody({ page: 'abc' })).not.toHaveLength(0);
  });

  it('rejects a limit above the cap instead of an unbounded scan', async () => {
    expect(await validateBody({ limit: '101' })).not.toHaveLength(0);
    expect(await validateBody({ limit: '999999' })).not.toHaveLength(0);
    expect(await validateBody({ limit: '0' })).not.toHaveLength(0);
  });
});
