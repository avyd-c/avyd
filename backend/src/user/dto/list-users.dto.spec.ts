import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ListUsersQueryDto } from './list-users.dto';

async function validateQuery(query: Record<string, unknown>) {
  const instance = plainToInstance(ListUsersQueryDto, query);
  return validate(instance, { whitelist: true, forbidNonWhitelisted: true });
}

describe('ListUsersQueryDto', () => {
  it('defaults to the first page of twenty with no filters', () => {
    const instance = plainToInstance(ListUsersQueryDto, {});

    expect(instance.pageNumber).toBe(1);
    expect(instance.pageSize).toBe(20);
    expect(instance.searchOrDefault).toBe('');
    expect(instance.roleOrDefault).toBe('all');
  });

  it('accepts paging plus search and role filters', async () => {
    expect(
      await validateQuery({
        page: '2',
        limit: '10',
        search: 'ali',
        role: 'admin',
      }),
    ).toHaveLength(0);
  });

  it('rejects a role outside the allowlist instead of querying with it', async () => {
    const errors = await validateQuery({ role: 'superadmin' });

    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('role');
    expect(Object.keys(errors[0].constraints ?? {})).toContain('isIn');
  });

  it('rejects a limit above the cap', async () => {
    const errors = await validateQuery({ limit: 101 });

    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('limit');
  });

  it('rejects an undeclared field with the whitelist constraint', async () => {
    const errors = await validateQuery({ bogus: 1 });

    expect(errors).toHaveLength(1);
    expect(Object.keys(errors[0].constraints ?? {})).toContain(
      'whitelistValidation',
    );
  });
});
