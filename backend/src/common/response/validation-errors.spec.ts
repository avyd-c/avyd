import type { ValidationError } from 'class-validator';
import {
  flattenValidationErrors,
  resolveValidationKey,
  ROOT_FIELD,
} from './validation-errors';

const translate = (key: string): string => key;

/** `class-validator` trees are plain data here; cast once for brevity. */
function err(node: unknown): ValidationError {
  return node as ValidationError;
}

describe('resolveValidationKey', () => {
  it('namespaces a bare snake_case key', () => {
    expect(resolveValidationKey('quantity_positive', 'min')).toBe(
      'validation.quantity_positive',
    );
  });

  it('uses a dotted key verbatim because it already names a namespace', () => {
    expect(resolveValidationKey('order.type_invalid', 'isIn')).toBe(
      'order.type_invalid',
    );
  });

  it('treats a whitespace message as a class-validator default', () => {
    // An un-translated DTO must never put English on the wire.
    expect(resolveValidationKey('qty must not be less than 1', 'min')).toBe(
      'validation.min',
    );
  });

  it('falls back to the constraint name when no message is given', () => {
    expect(resolveValidationKey(undefined, 'isInt')).toBe('validation.isInt');
    expect(resolveValidationKey('', 'isInt')).toBe('validation.isInt');
  });

  it('trims surrounding whitespace before deciding', () => {
    expect(resolveValidationKey('  invalid_phone  ', 'matches')).toBe(
      'validation.invalid_phone',
    );
    expect(resolveValidationKey('   ', 'matches')).toBe('validation.matches');
  });
});

describe('flattenValidationErrors', () => {
  it('dresses a nested array item as a dotted index path', () => {
    const errors = flattenValidationErrors(
      [
        err({
          property: 'items',
          children: [
            err({
              property: '0',
              children: [
                err({
                  property: 'qty',
                  constraints: { min: 'quantity_positive' },
                }),
              ],
            }),
          ],
        }),
      ],
      translate,
    );

    expect(errors).toEqual([
      {
        field: 'items.0.qty',
        code: 'validation.quantity_positive',
        message: 'validation.quantity_positive',
      },
    ]);
  });

  it('reports one entry per field when several constraints fail', () => {
    const errors = flattenValidationErrors(
      [
        err({
          property: 'qty',
          constraints: {
            min: 'qty must not be less than 1',
            isInt: 'qty must be an integer number',
          },
        }),
      ],
      translate,
    );

    expect(errors).toHaveLength(1);
    expect(errors[0]).toEqual({
      field: 'qty',
      code: 'validation.isInt',
      message: 'validation.isInt',
    });
  });

  it('prefers a structural constraint over an alphabetical one', () => {
    const errors = flattenValidationErrors(
      [
        err({
          property: 'bogus',
          constraints: {
            isString: 'bogus must be a string',
            whitelistValidation: 'property bogus should not exist',
          },
        }),
      ],
      translate,
    );

    expect(errors[0].code).toBe('validation.whitelistValidation');
  });

  it('names the body when the root itself has no property', () => {
    const errors = flattenValidationErrors(
      [
        err({
          property: undefined,
          constraints: {
            unknownValue:
              'an unknown value was passed to the validate function',
          },
        }),
      ],
      translate,
    );

    expect(errors[0].field).toBe(ROOT_FIELD);
    expect(errors[0].code).toBe('validation.unknownValue');
  });

  it('does not emit a leading or trailing dot for nameless intermediates', () => {
    const errors = flattenValidationErrors(
      [
        err({
          property: undefined,
          children: [
            err({
              property: 'qty',
              constraints: { isInt: 'integer_required' },
            }),
          ],
        }),
      ],
      translate,
    );

    expect(errors).toEqual([
      {
        field: 'qty',
        code: 'validation.integer_required',
        message: 'validation.integer_required',
      },
    ]);
  });

  it('emits nothing for an empty tree', () => {
    expect(flattenValidationErrors([], translate)).toEqual([]);
  });

  it('emits no entry for a parent that only groups children', () => {
    const errors = flattenValidationErrors(
      [
        err({
          property: 'address',
          children: [err({ property: 'city', constraints: { isString: 'x' } })],
        }),
      ],
      translate,
    );

    expect(errors).toHaveLength(1);
    expect(errors[0].field).toBe('address.city');
  });

  it('ignores a node with neither constraints nor children', () => {
    expect(
      flattenValidationErrors([err({ property: 'x' })], translate),
    ).toEqual([]);
  });

  it('translates each code exactly once, and only for reported fields', () => {
    const spy = jest.fn((key: string) => `${key}!`);

    flattenValidationErrors(
      [
        err({
          property: 'qty',
          constraints: { isInt: 'integer_required' },
          children: [err({ property: 'ignored' })],
        }),
      ],
      spy,
    );

    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith('validation.integer_required');
  });

  it('resolves a dotted DTO message to its own namespace', () => {
    const errors = flattenValidationErrors(
      [
        err({
          property: 'type',
          constraints: { isIn: 'order.type_invalid' },
        }),
      ],
      translate,
    );

    expect(errors[0].code).toBe('order.type_invalid');
  });

  it('orders two sibling failures deterministically', () => {
    const errors = flattenValidationErrors(
      [
        err({ property: 'table', constraints: { isString: 'table_invalid' } }),
        err({
          property: 'customerPhone',
          constraints: { matches: 'invalid_phone' },
        }),
      ],
      translate,
    );

    expect(errors.map((e) => e.field)).toEqual(['table', 'customerPhone']);
  });
});
