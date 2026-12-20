import {
  ValidationArguments,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';

/**
 * #464: `DiscountCode.value` is shared by percent and amount codes, but the
 * Toman columns an amount lands in are Int. A fractional amount would only
 * fail later at the subscription write (a 500), so the pair is judged where
 * it is entered.
 */
@ValidatorConstraint({ name: 'discountValue', async: false })
export class DiscountValueConstraint implements ValidatorConstraintInterface {
  validate(value: unknown, args: ValidationArguments): boolean {
    // `@IsNumber` already reports the type error; this only judges a number.
    if (typeof value !== 'number' || Number.isNaN(value)) return true;
    const type = discountTypeOf(args);
    if (type === 'amount') return Number.isInteger(value);
    if (type === 'percent') return value <= 100;
    // An update may send `value` without `type`; the service checks the
    // stored type there.
    return true;
  }

  defaultMessage(args: ValidationArguments): string {
    const type = discountTypeOf(args);
    if (type === 'amount') {
      return 'value must be an integer for an amount discount';
    }
    if (type === 'percent') {
      return 'value must not be greater than 100 for a percent discount';
    }
    return 'value is invalid for this discount type';
  }
}

function discountTypeOf(args: ValidationArguments): unknown {
  return (args.object as { type?: unknown }).type;
}
