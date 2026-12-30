import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateManualOrderDto } from './create-manual-order.dto';
import { CreatePublicOrderDto } from './create-public-order.dto';

const itemId = '3f1a2b3c-4d5e-4f60-8a9b-0c1d2e3f4a5b';

function manualDto(overrides: Record<string, unknown> = {}) {
  return plainToInstance(CreateManualOrderDto, {
    items: [{ menuItemId: itemId, qty: 1 }],
    type: 'takeaway',
    customerName: 'علی',
    ...overrides,
  });
}

async function validateDto(dto: object) {
  return validate(dto, { whitelist: true, forbidNonWhitelisted: true });
}

describe('CreateManualOrderDto (#143)', () => {
  it.each(['cash', 'card', 'credit'])(
    'accepts paymentMethod %s',
    async (paymentMethod) => {
      expect(await validateDto(manualDto({ paymentMethod }))).toHaveLength(0);
    },
  );

  it('rejects an unknown paymentMethod instead of persisting it', async () => {
    const errors = await validateDto(manualDto({ paymentMethod: 'bar' }));

    expect(errors.length).toBeGreaterThan(0);
    expect(errors.some((e) => e.property === 'paymentMethod')).toBe(true);
  });

  it('accepts an optional cashRegisterId: the owner flow attaches it, the employee flow ignores it server-side', async () => {
    const errors = await validateDto(
      manualDto({ cashRegisterId: '3f1a2b3c-4d5e-4f60-8a9b-0c1d2e3f4a5c' }),
    );

    expect(errors).toHaveLength(0);
  });

  it('rejects a malformed cashRegisterId', async () => {
    const errors = await validateDto(
      manualDto({ cashRegisterId: 'not-a-uuid' }),
    );

    expect(errors.length).toBeGreaterThan(0);
    expect(errors.some((e) => e.property === 'cashRegisterId')).toBe(true);
  });

  it('keeps the public wire frozen: source pos is not accepted on public orders', async () => {
    const dto = plainToInstance(CreatePublicOrderDto, {
      items: [{ menuItemId: itemId, qty: 1 }],
      type: 'takeaway',
      customerName: 'علی',
      source: 'pos',
    });

    const errors = await validateDto(dto);
    expect(errors.some((e) => e.property === 'source')).toBe(true);
  });
});

describe('customerName', () => {
  it('accepts an omitted customer name on both DTOs', async () => {
    const manual = plainToInstance(CreateManualOrderDto, {
      items: [{ menuItemId: itemId, qty: 1 }],
      type: 'takeaway',
    });
    expect(await validateDto(manual)).toHaveLength(0);

    const publicDto = plainToInstance(CreatePublicOrderDto, {
      items: [{ menuItemId: itemId, qty: 1 }],
      type: 'takeaway',
    });
    expect(await validateDto(publicDto)).toHaveLength(0);
  });

  it('accepts an empty or blank customer name', async () => {
    for (const customerName of ['', '   ']) {
      expect(await validateDto(manualDto({ customerName }))).toHaveLength(0);
    }
  });

  it('still caps the customer name at 80 characters', async () => {
    expect(
      await validateDto(manualDto({ customerName: 'ا'.repeat(80) })),
    ).toHaveLength(0);
    const errors = await validateDto(
      manualDto({ customerName: 'ا'.repeat(81) }),
    );
    expect(errors.some((e) => e.property === 'customerName')).toBe(true);
  });
});

describe('idempotencyKey (#290)', () => {
  it('accepts an absent key: every call keeps creating a new order', async () => {
    expect(await validateDto(manualDto())).toHaveLength(0);
  });

  it('trims the key before it is used', async () => {
    const dto = manualDto({ idempotencyKey: ' k-1 ' });

    expect(await validateDto(dto)).toHaveLength(0);
    expect(dto.idempotencyKey).toBe('k-1');
  });

  it('accepts exactly 100 characters after trim', async () => {
    expect(
      await validateDto(manualDto({ idempotencyKey: 'k'.repeat(100) })),
    ).toHaveLength(0);
  });

  it('rejects a blank key instead of treating it as absent', async () => {
    const errors = await validateDto(manualDto({ idempotencyKey: '   ' }));

    expect(errors.some((e) => e.property === 'idempotencyKey')).toBe(true);
  });

  it('rejects an empty string and a key over 100 characters', async () => {
    for (const idempotencyKey of ['', 'k'.repeat(101)]) {
      const errors = await validateDto(manualDto({ idempotencyKey }));
      expect(errors.some((e) => e.property === 'idempotencyKey')).toBe(true);
    }
  });

  it('is not on the public wire: CreatePublicOrderDto rejects it', async () => {
    const dto = plainToInstance(CreatePublicOrderDto, {
      items: [{ menuItemId: itemId, qty: 1 }],
      type: 'takeaway',
      customerName: 'علی',
      idempotencyKey: 'k-1',
    });

    const errors = await validateDto(dto);
    expect(errors.some((e) => e.property === 'idempotencyKey')).toBe(true);
  });
});

describe('discountCode (#197)', () => {
  it('accepts an optional code on the public wire and normalises it to upper-case', async () => {
    const dto = plainToInstance(CreatePublicOrderDto, {
      items: [{ menuItemId: itemId, qty: 1 }],
      type: 'takeaway',
      customerName: 'علی',
      discountCode: '  welcome10 ',
    });

    expect(await validateDto(dto)).toHaveLength(0);
    expect(dto.discountCode).toBe('WELCOME10');
  });

  it('is inherited by the manual order DTO', async () => {
    const dto = manualDto({ discountCode: 'promo5' });

    expect(await validateDto(dto)).toHaveLength(0);
    expect(dto.discountCode).toBe('PROMO5');
  });

  it('rejects a code longer than 40 characters', async () => {
    const errors = await validateDto(
      manualDto({ discountCode: 'A'.repeat(41) }),
    );

    expect(errors.some((e) => e.property === 'discountCode')).toBe(true);
  });

  it('rejects client-sent money: discount and total are server-computed', async () => {
    for (const field of ['discount', 'total']) {
      const errors = await validateDto(manualDto({ [field]: 1000 }));
      expect(errors.some((e) => e.property === field)).toBe(true);
    }
  });
});

describe('tip (#309)', () => {
  it('accepts an absent tip, like the pre-#309 wire', async () => {
    expect(await validateDto(manualDto())).toHaveLength(0);
  });

  it('accepts zero, a normal tip and the 1,000,000,000 cap', async () => {
    for (const tip of [0, 5000, 1_000_000_000]) {
      expect(await validateDto(manualDto({ tip }))).toHaveLength(0);
    }
  });

  it('coerces a numeric string to an integer', () => {
    expect(manualDto({ tip: '5000' }).tip).toBe(5000);
  });

  it('rejects a negative, fractional or over-cap tip', async () => {
    for (const tip of [-1, 1.5, 1_000_000_001]) {
      const errors = await validateDto(manualDto({ tip }));
      const tipError = errors.find((e) => e.property === 'tip');
      expect(tipError).toBeDefined();
      expect(Object.values(tipError?.constraints ?? {})).toContain(
        'order.tip_invalid',
      );
    }
  });

  it('rejects every server-computed money field from the client', async () => {
    for (const field of [
      'serviceCharge',
      'tax',
      'serviceChargeRate',
      'taxRate',
      'subtotal',
      'discount',
      'total',
    ]) {
      const errors = await validateDto(manualDto({ [field]: 1000 }));
      expect(errors.some((e) => e.property === field)).toBe(true);
    }
  });
});

describe('pointsToRedeem (#323)', () => {
  it('accepts an absent field: the pre-#323 wire is unchanged', async () => {
    expect(await validateDto(manualDto())).toHaveLength(0);
  });

  it('treats null exactly like absent, so JSON null never reads as redeem zero', async () => {
    const nulled = manualDto({ pointsToRedeem: null });

    expect(await validateDto(nulled)).toHaveLength(0);
    // The transform maps null to undefined: the fingerprint then hashes it
    // exactly like an absent field.
    expect(nulled.pointsToRedeem).toBeUndefined();
  });

  it('accepts a positive integer on the manual wire only', async () => {
    expect(await validateDto(manualDto({ pointsToRedeem: 500 }))).toHaveLength(
      0,
    );

    // Staff-only (#323 review): the public checkout has no verified customer
    // identity, so the field is not on its DTO and the whitelist rejects it
    // like any unknown field.
    const publicDto = plainToInstance(CreatePublicOrderDto, {
      items: [{ menuItemId: itemId, qty: 1 }],
      type: 'takeaway',
      customerName: 'علی',
      customerPhone: '09123456789',
      pointsToRedeem: 500,
    });
    const errors = await validateDto(publicDto);
    expect(errors.some((e) => e.property === 'pointsToRedeem')).toBe(true);
  });

  it('coerces a numeric string, since form posts send strings', () => {
    expect(manualDto({ pointsToRedeem: '500' }).pointsToRedeem).toBe(500);
  });

  it('rejects zero, negative, fractional, non-numeric and over-cap values with the order key', async () => {
    for (const pointsToRedeem of [0, -1, 1.5, 'abc', 2147483648]) {
      const errors = await validateDto(manualDto({ pointsToRedeem }));
      const pointsError = errors.find((e) => e.property === 'pointsToRedeem');
      expect(pointsError).toBeDefined();
      expect(Object.values(pointsError?.constraints ?? {})).toContain(
        'order.redeem_points_invalid',
      );
    }
  });

  it('rejects a client-sent redeem amount: the client sends points, the server prices them', async () => {
    for (const field of ['redeemAmount', 'pointsDiscount']) {
      const errors = await validateDto(manualDto({ [field]: 1000 }));
      expect(errors.some((e) => e.property === field)).toBe(true);
    }
  });
});
