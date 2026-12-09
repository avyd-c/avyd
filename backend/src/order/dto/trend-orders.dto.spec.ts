import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { TREND_DEFAULT_DAYS, TrendOrdersDto } from './trend-orders.dto';

async function validateQuery(query: Record<string, unknown>) {
  const instance = plainToInstance(TrendOrdersDto, query);
  return validate(instance, { whitelist: true, forbidNonWhitelisted: true });
}

describe('TrendOrdersDto', () => {
  it('reads a seven day window when the client sends nothing', () => {
    const instance = plainToInstance(TrendOrdersDto, {});

    expect(instance.days).toBeUndefined();
    expect(instance.trendDays).toBe(TREND_DEFAULT_DAYS);
    expect(instance.trendDays).toBe(7);
  });

  it('coerces a string window from the query string to a number', async () => {
    const instance = plainToInstance(TrendOrdersDto, { days: '7' });

    expect(instance.days).toBe(7);
    expect(typeof instance.days).toBe('number');
    expect(instance.trendDays).toBe(7);
    expect(await validateQuery({ days: '7' })).toHaveLength(0);
  });

  it('passes an explicit window through instead of the default', async () => {
    const instance = plainToInstance(TrendOrdersDto, { days: 30 });

    expect(instance.trendDays).toBe(30);
    expect(await validateQuery({ days: 30 })).toHaveLength(0);
  });

  it('rejects a non-numeric window instead of reaching NaN', async () => {
    const errors = await validateQuery({ days: 'abc' });

    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('days');
    expect(Object.keys(errors[0].constraints ?? {})).toContain('isInt');
  });

  it('rejects a zero window so the series is never empty', async () => {
    const errors = await validateQuery({ days: 0 });

    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('days');
    expect(Object.keys(errors[0].constraints ?? {})).toContain('min');
  });

  it('rejects a window past the thirty day cap', async () => {
    const errors = await validateQuery({ days: 31 });

    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('days');
    expect(Object.keys(errors[0].constraints ?? {})).toContain('max');
    // 30 is the boundary and must stay accepted — the cap is inclusive.
    expect(await validateQuery({ days: 30 })).toHaveLength(0);
  });

  it('rejects a fractional window instead of rounding it', async () => {
    expect(await validateQuery({ days: '7.5' })).toHaveLength(1);
  });

  it('rejects an undeclared field with the whitelist constraint', async () => {
    const errors = await validateQuery({ status: 'pending' });

    expect(errors).toHaveLength(1);
    expect(Object.keys(errors[0].constraints ?? {})).toContain(
      'whitelistValidation',
    );
  });
});
