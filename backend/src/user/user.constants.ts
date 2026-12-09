/**
 * Closed vocabularies shared by the profile DTO and the database enums.
 *
 * They used to live on the Mongoose schema. The request validator and the
 * PostgreSQL enum now read one list, so a value the API accepts can never be
 * one the database refuses.
 */

export const BUSINESS_TYPES = [
  'cafe',
  'restaurant',
  'fast_food',
  'bakery',
  'other',
] as const;
export type BusinessType = (typeof BUSINESS_TYPES)[number];

export const WORKING_DAYS = [
  'sat',
  'sun',
  'mon',
  'tue',
  'wed',
  'thu',
  'fri',
] as const;
export type WorkingDay = (typeof WORKING_DAYS)[number];

/** How a business takes orders — not the order status machine. */
export const ORDERING_METHODS = [
  'qr',
  'online',
  'dine_in',
  'takeaway',
  'delivery',
] as const;
export type OrderingMethod = (typeof ORDERING_METHODS)[number];

export const PAYMENT_METHODS = ['cash', 'card', 'online', 'wallet'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
