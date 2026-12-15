import { randomUUID } from 'crypto';
import { UserSerializer } from './user.serializer';

const userId = randomUUID();
const planId = randomUUID();

/** A plain Prisma row, not a Mongoose document. */
function row(overrides: Record<string, unknown> = {}) {
  return {
    id: userId,
    name: 'کافه رُز',
    phonenumber: '09111111111',
    password: 'hashed-password',
    email: 'rose@example.com',
    province: 'تهران',
    city: 'تهران',
    logo: './uploads/logos/logo.png',
    businessType: 'cafe',
    businessName: 'کافه رُز',
    seatingCapacity: 40,
    workingHours: { mon: '09:00-22:00' },
    workingDays: ['sat', 'sun'],
    fullAddress: 'خیابان ولیعصر',
    location: [51.4, 35.7],
    instagramHandle: 'rose.cafe',
    telegramHandle: 'rose_cafe',
    menuLanguages: ['fa'],
    pendingOrderTtlMinutes: 60,
    serviceChargeRate: 1000,
    taxRate: 500,
    loyaltyEnabled: true,
    loyaltyEarnRate: 100,
    loyaltyRedemptionValue: 1,
    loyaltyExpiryDays: 30,
    role: 'user',
    isActive: true,
    currentPlanId: null,
    subscriptionStartDate: null,
    subscriptionEndDate: null,
    ...overrides,
  };
}

describe('UserSerializer', () => {
  describe('serialize', () => {
    it('reports a password presence flag without leaking the hash', () => {
      const result: Record<string, unknown> = UserSerializer.serialize(
        row() as never,
      );

      expect(result.password).toBe(true);
      expect(typeof result.password).toBe('boolean');
      expect(JSON.stringify(result)).not.toContain('hashed-password');
    });

    it('reports no password when the projection omitted it', () => {
      const result = UserSerializer.serialize(
        row({ password: undefined }) as never,
      );
      expect(result.password).toBe(false);
    });

    it('treats a missing isActive flag as active and keeps a false one', () => {
      expect(
        UserSerializer.serialize(row({ isActive: undefined }) as never)
          .isActive,
      ).toBe(true);
      expect(
        UserSerializer.serialize(row({ isActive: false }) as never).isActive,
      ).toBe(false);
    });

    it('keeps zero, which disables the expiry sweep', () => {
      const result = UserSerializer.serialize(
        row({ pendingOrderTtlMinutes: 0 }) as never,
      );

      expect(result.pendingOrderTtlMinutes).toBe(0);
    });

    it('exposes the receipt rates in basis points, keeping zero', () => {
      const result = UserSerializer.serialize(
        row({ serviceChargeRate: 0, taxRate: 10000 }) as never,
      );

      // 10000 = 100%. Zero is the off switch, not an absent setting.
      expect(result.serviceChargeRate).toBe(0);
      expect(result.taxRate).toBe(10000);
    });

    it('exposes the loyalty settings, keeping false and zero', () => {
      const result = UserSerializer.serialize(
        row({
          loyaltyEnabled: false,
          loyaltyEarnRate: 0,
          loyaltyRedemptionValue: 0,
          loyaltyExpiryDays: 0,
        }) as never,
      );

      // Off is a setting, not an absent one: the settings screen must read
      // the same values back that it wrote.
      expect(result).toMatchObject({
        loyaltyEnabled: false,
        loyaltyEarnRate: 0,
        loyaltyRedemptionValue: 0,
        loyaltyExpiryDays: 0,
      });
    });

    it('maps the row id to the wire _id and the plan scalar to currentPlan', () => {
      const result = UserSerializer.serialize(
        row({ currentPlanId: planId }) as never,
      );

      expect(result._id).toBe(userId);
      expect(result.currentPlan).toBe(planId);
      // The relation scalar is an implementation detail, never a wire field.
      expect(result).not.toHaveProperty('currentPlanId');
      expect(result).not.toHaveProperty('id');
    });

    it('turns an unset optional column into an absent key, not null', () => {
      const result = UserSerializer.serialize(
        row({
          email: null,
          city: null,
          location: [],
          workingHours: null,
          subscriptionStartDate: null,
        }) as never,
      );
      const wire = JSON.parse(JSON.stringify(result)) as Record<
        string,
        unknown
      >;

      // The old Mongoose document omitted an unset path; `null` would make a
      // client's `"email" in user` check see a value that was never stored.
      // JSON is what actually goes on the wire: undefined keys disappear.
      expect(wire).not.toHaveProperty('email');
      expect(wire).not.toHaveProperty('city');
      expect(wire).not.toHaveProperty('location');
      expect(wire).not.toHaveProperty('workingHours');
      expect(wire).not.toHaveProperty('subscriptionStartDate');
    });

    it('emits exactly the whitelist and drops every other field', () => {
      const result: Record<string, unknown> = UserSerializer.serialize(
        row({
          ordering_methods: ['qr', 'delivery'],
          payment_methods: ['card'],
          established_date: new Date('2020-03-01T00:00:00.000Z'),
          business_license_number: '14012345678',
          tax_id: '0012345678',
          createdAt: new Date(),
          updatedAt: new Date(),
        }) as never,
      );

      expect(result).toMatchObject({
        name: 'کافه رُز',
        phonenumber: '09111111111',
        email: 'rose@example.com',
        province: 'تهران',
        city: 'تهران',
        logo: './uploads/logos/logo.png',
        businessType: 'cafe',
        businessName: 'کافه رُز',
        seatingCapacity: 40,
        workingHours: { mon: '09:00-22:00' },
        workingDays: ['sat', 'sun'],
        fullAddress: 'خیابان ولیعصر',
        location: [51.4, 35.7],
        instagramHandle: 'rose.cafe',
        telegramHandle: 'rose_cafe',
        menuLanguages: ['fa'],
        ordering_methods: ['qr', 'delivery'],
        payment_methods: ['card'],
        established_date: new Date('2020-03-01T00:00:00.000Z'),
        business_license_number: '14012345678',
        tax_id: '0012345678',
        role: 'user',
        isActive: true,
      });
      expect(Object.keys(result).sort()).toEqual(
        [
          '_id',
          'name',
          'phonenumber',
          'password',
          'email',
          'province',
          'city',
          'logo',
          'businessType',
          'businessName',
          'seatingCapacity',
          'workingHours',
          'workingDays',
          'fullAddress',
          'location',
          'instagramHandle',
          'telegramHandle',
          'menuLanguages',
          'ordering_methods',
          'payment_methods',
          'pendingOrderTtlMinutes',
          'serviceChargeRate',
          'taxRate',
          'loyaltyEnabled',
          'loyaltyEarnRate',
          'loyaltyRedemptionValue',
          'loyaltyExpiryDays',
          'established_date',
          'business_license_number',
          'tax_id',
          'role',
          'isActive',
          'currentPlan',
          'subscriptionStartDate',
          'subscriptionEndDate',
        ].sort(),
      );
      for (const leaked of ['id', 'currentPlanId', 'createdAt', 'updatedAt']) {
        expect(result).not.toHaveProperty(leaked);
      }
    });
  });
});
