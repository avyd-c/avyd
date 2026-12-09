import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ListMenusQueryDto } from './list-menu.dto';

async function validateQuery(query: Record<string, unknown>) {
  const instance = plainToInstance(ListMenusQueryDto, query);
  return validate(instance, { whitelist: true, forbidNonWhitelisted: true });
}

describe('ListMenusQueryDto', () => {
  it('defaults to the first page of twenty', () => {
    const instance = plainToInstance(ListMenusQueryDto, {});

    expect(instance.pageNumber).toBe(1);
    expect(instance.pageSize).toBe(20);
  });

  it('accepts paging plus a search term', async () => {
    expect(
      await validateQuery({ page: '2', limit: '8', search: 'ناهار' }),
    ).toHaveLength(0);
  });

  it('rejects a page below the first', async () => {
    const errors = await validateQuery({ page: 0 });

    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('page');
  });

  it('rejects a search term above the length cap', async () => {
    const errors = await validateQuery({ search: 'x'.repeat(81) });

    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('search');
  });

  it('rejects an undeclared field with the whitelist constraint', async () => {
    const errors = await validateQuery({ bogus: 1 });

    expect(errors).toHaveLength(1);
    expect(Object.keys(errors[0].constraints ?? {})).toContain(
      'whitelistValidation',
    );
  });
});
