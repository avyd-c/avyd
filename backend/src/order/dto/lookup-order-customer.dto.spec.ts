import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { LookupOrderCustomerDto } from './lookup-order-customer.dto';

function lookupDto(overrides: Record<string, unknown> = {}) {
  return plainToInstance(LookupOrderCustomerDto, {
    search: '0912',
    ...overrides,
  });
}

async function validateDto(dto: object) {
  return validate(dto, { whitelist: true, forbidNonWhitelisted: true });
}

describe('LookupOrderCustomerDto', () => {
  it('accepts a search term and trims it before validation', async () => {
    const dto = lookupDto({ search: '  09123456789  ' });

    expect(await validateDto(dto)).toHaveLength(0);
    expect(dto.search).toBe('09123456789');
  });

  it('accepts a three-character search after trimming', async () => {
    const dto = lookupDto({ search: '  abc  ' });

    expect(await validateDto(dto)).toHaveLength(0);
    expect(dto.search).toBe('abc');
  });

  it('accepts a term at the 80-character boundary', async () => {
    const dto = lookupDto({ search: 'x'.repeat(80) });

    expect(await validateDto(dto)).toHaveLength(0);
  });

  it.each([undefined, '', '   '])(
    'rejects a missing or blank search (%p)',
    async (search) => {
      const errors = await validateDto(lookupDto({ search }));

      expect(errors.some((e) => e.property === 'search')).toBe(true);
    },
  );

  it.each(['a', 'ab', '  ab  '])(
    'rejects a search shorter than 3 characters after trimming (%p)',
    async (search) => {
      const errors = await validateDto(lookupDto({ search }));

      expect(errors.some((e) => e.property === 'search')).toBe(true);
    },
  );

  it('rejects a term over 80 characters', async () => {
    const errors = await validateDto(lookupDto({ search: 'x'.repeat(81) }));

    expect(errors.some((e) => e.property === 'search')).toBe(true);
  });

  it('rejects a non-string search', async () => {
    const errors = await validateDto(lookupDto({ search: 912 }));

    expect(errors.some((e) => e.property === 'search')).toBe(true);
  });

  it('rejects an unknown field instead of accepting it', async () => {
    const errors = await validateDto(lookupDto({ page: 1 }));

    expect(errors.length).toBeGreaterThan(0);
  });
});
