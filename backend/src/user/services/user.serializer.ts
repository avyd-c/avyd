import type { User } from '../../generated/prisma/client';

type UserRow = Pick<
  User,
  | 'id'
  | 'name'
  | 'phonenumber'
  | 'email'
  | 'province'
  | 'city'
  | 'logo'
  | 'businessType'
  | 'businessName'
  | 'seatingCapacity'
  | 'workingHours'
  | 'workingDays'
  | 'fullAddress'
  | 'location'
  | 'instagramHandle'
  | 'telegramHandle'
  | 'menuLanguages'
  | 'ordering_methods'
  | 'payment_methods'
  // #215: minutes a pending order may wait before the expiry sweep cancels it.
  | 'pendingOrderTtlMinutes'
  // #309: receipt rates in basis points (10000 = 100%).
  | 'serviceChargeRate'
  | 'taxRate'
  // #322: loyalty programme settings.
  | 'loyaltyEnabled'
  | 'loyaltyEarnRate'
  | 'loyaltyRedemptionValue'
  | 'loyaltyExpiryDays'
  | 'established_date'
  | 'business_license_number'
  | 'tax_id'
  | 'role'
  | 'isActive'
  | 'currentPlanId'
  | 'subscriptionStartDate'
  | 'subscriptionEndDate'
> & { password?: string | null };

export class UserSerializer {
  /**
   * The wire keeps `_id` (the clients were written against it) and the
   * `password` projection stays a presence flag, never the hash. The list is
   * explicit on purpose: spreading the row would leak `currentPlanId`,
   * timestamps and the hash itself.
   */
  static serialize(user: UserRow) {
    return {
      _id: user.id,
      name: user.name,
      phonenumber: user.phonenumber,
      password: Boolean(user.password),
      email: user.email ?? undefined,
      province: user.province ?? undefined,
      city: user.city ?? undefined,
      logo: user.logo ?? undefined,
      businessType: user.businessType ?? undefined,
      businessName: user.businessName ?? undefined,
      seatingCapacity: user.seatingCapacity ?? undefined,
      workingHours: user.workingHours ?? undefined,
      workingDays: user.workingDays,
      fullAddress: user.fullAddress ?? undefined,
      location: user.location?.length ? user.location : undefined,
      instagramHandle: user.instagramHandle ?? undefined,
      telegramHandle: user.telegramHandle ?? undefined,
      menuLanguages: user.menuLanguages,
      ordering_methods: user.ordering_methods,
      payment_methods: user.payment_methods,
      pendingOrderTtlMinutes: user.pendingOrderTtlMinutes,
      // #309: the settings screen reads the current rates back from here.
      serviceChargeRate: user.serviceChargeRate,
      taxRate: user.taxRate,
      // #322: the loyalty settings screen reads these back from here.
      loyaltyEnabled: user.loyaltyEnabled,
      loyaltyEarnRate: user.loyaltyEarnRate,
      loyaltyRedemptionValue: user.loyaltyRedemptionValue,
      loyaltyExpiryDays: user.loyaltyExpiryDays,
      established_date: user.established_date ?? undefined,
      business_license_number: user.business_license_number ?? undefined,
      tax_id: user.tax_id ?? undefined,
      role: user.role,
      isActive: user.isActive !== false,
      currentPlan: user.currentPlanId ?? undefined,
      subscriptionStartDate: user.subscriptionStartDate ?? undefined,
      subscriptionEndDate: user.subscriptionEndDate ?? undefined,
    };
  }
}
