import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { GetReportsOverviewDto } from './get-reports-overview.dto';

/**
 * The query pipe is `whitelist + forbidNonWhitelisted + transform`, so the
 * comma form the reports page sends must survive `plainToInstance` exactly as
 * the service expects it: an array of section tokens, never a raw string.
 */
function transform(query: Record<string, unknown>): GetReportsOverviewDto {
  return plainToInstance(GetReportsOverviewDto, query);
}

describe('GetReportsOverviewDto', () => {
  it('splits one comma-separated include into section tokens', async () => {
    const dto = transform({ include: 'sales, breakdowns' });

    expect(dto.include).toEqual(['sales', 'breakdowns']);
    await expect(validate(dto)).resolves.toHaveLength(0);
  });

  it('keeps repeated include keys as the array Fastify already built', async () => {
    const dto = transform({ include: ['sales', 'shifts'] });

    expect(dto.include).toEqual(['sales', 'shifts']);
    await expect(validate(dto)).resolves.toHaveLength(0);
  });

  it('normalises an empty include to an explicit empty selection', async () => {
    const dto = transform({ include: '' });

    expect(dto.include).toEqual([]);
    await expect(validate(dto)).resolves.toHaveLength(0);
  });

  it('leaves an absent include undefined (all default sections server-side)', () => {
    const dto = transform({});

    expect(dto.include).toBeUndefined();
  });

  it('rejects an unknown section token', async () => {
    const errors = await validate(transform({ include: 'sales,bogus' }));

    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('include');
    expect(errors[0].constraints).toHaveProperty('isIn');
  });

  it('rejects an unparseable from/to', async () => {
    const errors = await validate(
      transform({ from: 'not-a-date', to: '2026-11-30' }),
    );

    expect(errors.map((error) => error.property)).toContain('from');
  });
});
