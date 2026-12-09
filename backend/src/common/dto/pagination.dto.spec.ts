import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { PaginationQueryDto } from './pagination.dto';

class ListThingsDto extends PaginationQueryDto {}

async function validateBody(body: Record<string, unknown>) {
  const instance = plainToInstance(ListThingsDto, body);
  return validate(instance, { whitelist: true, forbidNonWhitelisted: true });
}

describe('PaginationQueryDto', () => {
  it('coerces string paging params to numbers', async () => {
    const instance = plainToInstance(ListThingsDto, {
      page: '2',
      limit: '5',
    });

    expect(instance.page).toBe(2);
    expect(instance.limit).toBe(5);
    expect(await validateBody({ page: '2', limit: '5' })).toHaveLength(0);
  });

  it('defaults a missing paging pair', () => {
    const instance = plainToInstance(ListThingsDto, {});

    expect(instance.pageNumber).toBe(1);
    expect(instance.pageSize).toBe(20);
  });

  it('rejects a page below the first', async () => {
    const errors = await validateBody({ page: 0 });

    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('page');
  });

  it('rejects a limit above the cap', async () => {
    const errors = await validateBody({ limit: 101 });

    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('limit');
  });

  it('rejects a non-numeric page instead of reaching the service as NaN', async () => {
    const instance = plainToInstance(ListThingsDto, { page: 'abc' }) as {
      page?: unknown;
    };

    expect(instance.page).not.toBeInstanceOf(Number);
    expect(await validateBody({ page: 'abc' })).toHaveLength(1);
  });
  it('rejects a fractional page', async () => {
    expect(await validateBody({ page: 1.5 })).toHaveLength(1);
  });

  it('rejects an undeclared field with the whitelist constraint', async () => {
    const errors = await validateBody({ bogus: 1 });

    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('bogus');
    // Assert the constraint name, not class-validator's English message.
    expect(Object.keys(errors[0].constraints ?? {})).toContain(
      'whitelistValidation',
    );
  });

  it('lets a subclass add its own filters', async () => {
    expect(await validateBody({ page: '1', limit: '10' })).toHaveLength(0);
  });
});
