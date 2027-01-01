import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ListCustomersDto } from './list-customers.dto';

async function validateQuery(query: Record<string, unknown>) {
  const instance = plainToInstance(ListCustomersDto, query);
  return validate(instance, { whitelist: true, forbidNonWhitelisted: true });
}

function instanceOf(query: Record<string, unknown>) {
  return plainToInstance(ListCustomersDto, query);
}

describe('ListCustomersDto', () => {
  it('parses hasDebt from the query string forms', () => {
    expect(instanceOf({ hasDebt: 'true' }).hasDebt).toBe(true);
    expect(instanceOf({ hasDebt: 'false' }).hasDebt).toBe(false);
    expect(instanceOf({}).hasDebt).toBeUndefined();
  });

  it('accepts hasDebt=true with a search term', async () => {
    expect(
      await validateQuery({ hasDebt: 'true', search: 'علی' }),
    ).toHaveLength(0);
  });

  it('rejects a non-boolean hasDebt', async () => {
    const errors = await validateQuery({ hasDebt: 'yes-please' });
    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('hasDebt');
  });

  it('parses archived from the query string forms (archived customers view)', () => {
    expect(instanceOf({ archived: 'true' }).archived).toBe(true);
    expect(instanceOf({ archived: 'false' }).archived).toBe(false);
    expect(instanceOf({}).archived).toBeUndefined();
  });

  it('accepts archived=true with a search term and a hasDebt filter', async () => {
    expect(
      await validateQuery({
        archived: 'true',
        search: 'علی',
        hasDebt: 'true',
      }),
    ).toHaveLength(0);
  });

  it('rejects a non-boolean archived', async () => {
    const errors = await validateQuery({ archived: 'yes-please' });
    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('archived');
  });
});
