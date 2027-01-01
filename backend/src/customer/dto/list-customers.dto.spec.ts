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
});
