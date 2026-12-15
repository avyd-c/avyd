import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UpdateUserInfoDto } from './update-user-info.dto';

async function validateBody(body: Record<string, unknown>) {
  const instance = plainToInstance(UpdateUserInfoDto, body);
  return validate(instance, { whitelist: true, forbidNonWhitelisted: true });
}

describe('UpdateUserInfoDto business settings (#205)', () => {
  it('accepts a per-day working-hours range', async () => {
    expect(
      await validateBody({
        workingHours: { sat: '09:00-18:00', mon: '18:00-02:00' },
      }),
    ).toHaveLength(0);
  });

  it('treats a blank day as closed instead of rejecting the save', async () => {
    expect(await validateBody({ workingHours: { mon: '' } })).toHaveLength(0);
  });

  it('rejects a malformed range with the working-hours key', async () => {
    const errors = await validateBody({ workingHours: { mon: '9-18' } });

    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('workingHours');
    expect(errors[0].children?.[0].property).toBe('mon');
    expect(Object.values(errors[0].children?.[0].constraints ?? {})).toContain(
      'user.working_hours_invalid',
    );
  });

  it('rejects a day outside the working week', async () => {
    const errors = await validateBody({
      workingHours: { xyz: '09:00-18:00' },
    });

    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('workingHours');
    expect(Object.keys(errors[0].children?.[0].constraints ?? {})).toContain(
      'whitelistValidation',
    );
  });

  it('accepts the three settings as configured lists', async () => {
    expect(
      await validateBody({
        workingDays: ['sat', 'mon'],
        ordering_methods: ['dine_in', 'takeaway'],
        payment_methods: ['cash', 'card'],
      }),
    ).toHaveLength(0);
  });

  it('caps each list at the size of its vocabulary', async () => {
    const ordering = await validateBody({
      ordering_methods: [
        'qr',
        'online',
        'dine_in',
        'takeaway',
        'delivery',
        'qr',
      ],
    });
    const payment = await validateBody({
      payment_methods: ['cash', 'card', 'online', 'wallet', 'cash'],
    });
    const days = await validateBody({
      workingDays: ['sat', 'sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'],
    });

    for (const errors of [ordering, payment, days]) {
      expect(errors).toHaveLength(1);
      expect(Object.keys(errors[0].constraints ?? {})).toContain(
        'arrayMaxSize',
      );
    }
  });

  it('rejects a method outside its vocabulary', async () => {
    const errors = await validateBody({ ordering_methods: ['telepathy'] });

    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('ordering_methods');
    expect(Object.keys(errors[0].constraints ?? {})).toContain('isIn');
  });
});

describe('UpdateUserInfoDto seating capacity (#277)', () => {
  it('accepts zero and a positive capacity', async () => {
    expect(await validateBody({ seatingCapacity: 0 })).toHaveLength(0);
    expect(await validateBody({ seatingCapacity: 120 })).toHaveLength(0);
  });

  it('rejects a negative capacity with its own key', async () => {
    const errors = await validateBody({ seatingCapacity: -1 });

    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('seatingCapacity');
    expect(Object.values(errors[0].constraints ?? {})).toContain(
      'user.seating_capacity_invalid',
    );
  });
});

describe('UpdateUserInfoDto pending-order window (#215)', () => {
  it('accepts zero, which disables expiry', async () => {
    expect(await validateBody({ pendingOrderTtlMinutes: 0 })).toHaveLength(0);
  });

  it('accepts the one-week cap', async () => {
    const errors = await validateBody({ pendingOrderTtlMinutes: 10080 });

    expect(errors).toHaveLength(0);
  });

  it('rejects a negative, fractional or over-cap window with its own key', async () => {
    for (const value of [-1, 1.5, 10081]) {
      const errors = await validateBody({ pendingOrderTtlMinutes: value });
      expect(errors).toHaveLength(1);
      expect(errors[0].property).toBe('pendingOrderTtlMinutes');
      expect(Object.values(errors[0].constraints ?? {})).toContain(
        'user.pending_order_ttl_invalid',
      );
    }
  });

  it('coerces the multipart string to a number', () => {
    const dto = plainToInstance(UpdateUserInfoDto, {
      pendingOrderTtlMinutes: '60',
    });

    expect(dto.pendingOrderTtlMinutes).toBe(60);
  });
});

describe('UpdateUserInfoDto receipt rates (#309)', () => {
  it('accepts zero (off) and the 10000 cap (100%)', async () => {
    const off = await validateBody({ serviceChargeRate: 0, taxRate: 0 });
    const full = await validateBody({
      serviceChargeRate: 10000,
      taxRate: 10000,
    });

    expect(off).toHaveLength(0);
    expect(full).toHaveLength(0);
  });

  it('coerces the multipart strings to basis points', () => {
    const dto = plainToInstance(UpdateUserInfoDto, {
      serviceChargeRate: '1000',
      taxRate: '500',
    });

    expect(dto.serviceChargeRate).toBe(1000);
    expect(dto.taxRate).toBe(500);
  });

  it.each([
    ['serviceChargeRate', 'user.service_charge_rate_invalid'],
    ['taxRate', 'user.tax_rate_invalid'],
  ])(
    'rejects a negative, fractional or over-cap %s with its own key',
    async (field, key) => {
      for (const value of [-1, 1.5, 10001]) {
        const errors = await validateBody({ [field]: value });
        expect(errors).toHaveLength(1);
        expect(errors[0].property).toBe(field);
        expect(Object.values(errors[0].constraints ?? {})).toContain(key);
      }
    },
  );
});

describe('UpdateUserInfoDto loyalty settings (#322)', () => {
  it('accepts every setting at its bound', async () => {
    expect(
      await validateBody({
        loyaltyEnabled: true,
        loyaltyEarnRate: 10000,
        loyaltyRedemptionValue: 1000000,
        loyaltyExpiryDays: 3650,
      }),
    ).toHaveLength(0);
    expect(
      await validateBody({
        loyaltyEnabled: false,
        loyaltyEarnRate: 0,
        loyaltyRedemptionValue: 0,
        loyaltyExpiryDays: 0,
      }),
    ).toHaveLength(0);
  });

  it('turns the multipart boolean string into a boolean', () => {
    expect(
      plainToInstance(UpdateUserInfoDto, { loyaltyEnabled: 'true' })
        .loyaltyEnabled,
    ).toBe(true);
    expect(
      plainToInstance(UpdateUserInfoDto, { loyaltyEnabled: 'false' })
        .loyaltyEnabled,
    ).toBe(false);
  });

  it('coerces the multipart numeric strings', () => {
    const dto = plainToInstance(UpdateUserInfoDto, {
      loyaltyEarnRate: '100',
      loyaltyRedemptionValue: '5',
      loyaltyExpiryDays: '30',
    });

    expect(dto.loyaltyEarnRate).toBe(100);
    expect(dto.loyaltyRedemptionValue).toBe(5);
    expect(dto.loyaltyExpiryDays).toBe(30);
  });

  it.each([
    ['loyaltyEarnRate', 'user.loyalty_earn_rate_invalid', 10001],
    [
      'loyaltyRedemptionValue',
      'user.loyalty_redemption_value_invalid',
      1000001,
    ],
    ['loyaltyExpiryDays', 'user.loyalty_expiry_days_invalid', 3651],
  ])('rejects an over-cap %s with its own key', async (field, key, value) => {
    const errors = await validateBody({ [field]: value });
    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe(field);
    expect(Object.values(errors[0].constraints ?? {})).toContain(key);
  });

  it.each([
    ['loyaltyEarnRate', 'user.loyalty_earn_rate_invalid'],
    ['loyaltyRedemptionValue', 'user.loyalty_redemption_value_invalid'],
    ['loyaltyExpiryDays', 'user.loyalty_expiry_days_invalid'],
  ])('rejects a negative or fractional %s', async (field, key) => {
    for (const value of [-1, 1.5]) {
      const errors = await validateBody({ [field]: value });
      expect(errors).toHaveLength(1);
      expect(errors[0].property).toBe(field);
      expect(Object.values(errors[0].constraints ?? {})).toContain(key);
    }
  });
});
