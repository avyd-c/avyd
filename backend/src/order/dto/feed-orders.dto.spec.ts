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

  it('accepts a continuation cursor pair', async () => {
    const cursorUpdatedAt = '2026-01-01T00:00:00.123Z';
    const cursorId = '3f0c8a2e-9d4b-4d7a-8a3e-2b6f1c5d9e10';
    const instance = plainToInstance(FeedOrdersDto, {
      cursorUpdatedAt,
      cursorId,
    });

    expect(instance.cursorUpdatedAt).toBe(cursorUpdatedAt);
    expect(instance.cursorId).toBe(cursorId);
    expect(
      await validateQuery({
        since: '2026-01-01T00:00:00.000Z',
        cursorUpdatedAt,
        cursorId,
      }),
    ).toHaveLength(0);
  });

  it('rejects half a cursor pair', async () => {
    const onlyDate = await validateQuery({
      cursorUpdatedAt: '2026-01-01T00:00:00.123Z',
    });
    expect(onlyDate).toHaveLength(1);
    expect(onlyDate[0].property).toBe('cursorId');

    const onlyId = await validateQuery({
      cursorId: '3f0c8a2e-9d4b-4d7a-8a3e-2b6f1c5d9e10',
    });
    expect(onlyId).toHaveLength(1);
    expect(onlyId[0].property).toBe('cursorUpdatedAt');
  });

  it('rejects a cursor timestamp that is not a date', async () => {
    const errors = await validateQuery({
      cursorUpdatedAt: 'yesterday',
      cursorId: '3f0c8a2e-9d4b-4d7a-8a3e-2b6f1c5d9e10',
    });

    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('cursorUpdatedAt');
    expect(Object.keys(errors[0].constraints ?? {})).toContain('isDateString');
  });

  it('rejects a cursor id that is not a uuid', async () => {
    const errors = await validateQuery({
      cursorUpdatedAt: '2026-01-01T00:00:00.123Z',
      cursorId: 'order-42',
    });

    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('cursorId');
    expect(Object.keys(errors[0].constraints ?? {})).toContain('isUuid');
  });

  it('rejects an undeclared field with the whitelist constraint', async () => {
    const errors = await validateQuery({ status: 'pending' });

    expect(errors).toHaveLength(1);
    expect(Object.keys(errors[0].constraints ?? {})).toContain(
      'whitelistValidation',
    );
  });
});
