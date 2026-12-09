import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ListMediaQueryDto } from './list-media-query.dto';

async function validateQuery(query: Record<string, unknown>) {
  const instance = plainToInstance(ListMediaQueryDto, query);
  return validate(instance, { whitelist: true, forbidNonWhitelisted: true });
}

describe('ListMediaQueryDto', () => {
  it('defaults to the first page of twenty', () => {
    const instance = plainToInstance(ListMediaQueryDto, {});

    expect(instance.pageNumber).toBe(1);
    expect(instance.pageSize).toBe(20);
  });

  it('coerces string paging params to numbers', async () => {
    expect(await validateQuery({ page: '2', limit: '10' })).toHaveLength(0);
  });

  it('rejects a page below the first', async () => {
    const errors = await validateQuery({ page: 0 });

    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('page');
  });

  it('rejects a limit above the cap instead of clamping it', async () => {
    const errors = await validateQuery({ limit: 101 });

    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('limit');
  });

  it('rejects an undeclared filter with the whitelist constraint', async () => {
    const errors = await validateQuery({ folder: 'menu' });

    expect(errors).toHaveLength(1);
    expect(Object.keys(errors[0].constraints ?? {})).toContain(
      'whitelistValidation',
    );
  });
});
