import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { FeedOrdersDto } from './feed-orders.dto';

async function validateQuery(query: Record<string, unknown>) {
  const instance = plainToInstance(FeedOrdersDto, query);
  return validate(instance, { whitelist: true, forbidNonWhitelisted: true });
}

describe('FeedOrdersDto', () => {
  it('polls the newest twenty rows when the client sends nothing', () => {
    const instance = plainToInstance(FeedOrdersDto, {});

    expect(instance.feedLimit).toBe(20);
    expect(instance.since).toBeUndefined();
  });

  it('coerces a string limit from the query string to a number', async () => {
    const instance = plainToInstance(FeedOrdersDto, { limit: '5' });

    expect(instance.limit).toBe(5);
    expect(instance.feedLimit).toBe(5);
    expect(
      await validateQuery({ limit: '5', since: '2026-01-01T00:00:00.000Z' }),
    ).toHaveLength(0);
  });

  it('accepts an ISO timestamp as the delta cursor', async () => {
    const instance = plainToInstance(FeedOrdersDto, {
      since: '2026-01-01T00:00:00.000Z',
    });

    expect(instance.since).toBe('2026-01-01T00:00:00.000Z');
    expect(
      await validateQuery({ since: '2026-01-01T00:00:00.000Z' }),
    ).toHaveLength(0);
  });

  it('rejects a since that is not a date instead of polling with NaN', async () => {
    const errors = await validateQuery({ since: 'yesterday' });

    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('since');
    expect(Object.keys(errors[0].constraints ?? {})).toContain('isDateString');
  });

  it('rejects a non-numeric limit instead of reaching the service as NaN', async () => {
    const errors = await validateQuery({ limit: 'abc' });

    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('limit');
  });

  it('rejects a limit above the cap so one poll cannot drain the board', async () => {
    expect(await validateQuery({ limit: '101' })).toHaveLength(1);
    expect(await validateQuery({ limit: '0' })).toHaveLength(1);
  });

  it('rejects an undeclared field with the whitelist constraint', async () => {
    const errors = await validateQuery({ status: 'pending' });

    expect(errors).toHaveLength(1);
    expect(Object.keys(errors[0].constraints ?? {})).toContain(
      'whitelistValidation',
    );
  });
});
