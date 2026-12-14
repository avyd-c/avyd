import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { GetProfitLossDto } from './get-profit-loss.dto';

/**
 * The query pipe is `whitelist + forbidNonWhitelisted + transform`, so the
 * query string must survive `plainToInstance` exactly as the service expects
 * it: two ISO date strings.
 */
function transform(query: Record<string, unknown>): GetProfitLossDto {
  return plainToInstance(GetProfitLossDto, query);
}

describe('GetProfitLossDto', () => {
  it('accepts bare calendar dates', async () => {
    const dto = transform({ from: '2026-01-01', to: '2026-01-31' });

    expect(dto).toEqual({ from: '2026-01-01', to: '2026-01-31' });
    await expect(validate(dto)).resolves.toHaveLength(0);
  });

  it('accepts full ISO instants', async () => {
    const dto = transform({
      from: '2026-01-01T00:00:00.000Z',
      to: '2026-01-31T23:59:59.999Z',
    });

    await expect(validate(dto)).resolves.toHaveLength(0);
  });

  it('requires both ends of the range', async () => {
    const errors = await validate(transform({ from: '2026-01-01' }));

    expect(errors.map((error) => error.property)).toContain('to');
    // A missing value reports the same keyed message as a bad one.
    expect(errors[0].constraints).toEqual({
      isDateString: 'reports.invalid_range',
    });
  });

  it('rejects an unparseable from or to', async () => {
    const errors = await validate(
      transform({ from: 'not-a-date', to: '2026-01-31' }),
    );

    expect(errors.map((error) => error.property)).toContain('from');
  });

  it('leaves the order of the range to the service', async () => {
    // The DTO only guarantees shape: an inverted range is a service 400 with
    // reports.invalid_range, because the assistant calls the service directly.
    const errors = await validate(
      transform({ from: '2026-02-01', to: '2026-01-01' }),
    );

    expect(errors).toHaveLength(0);
  });
});
