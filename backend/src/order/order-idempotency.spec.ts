import { orderIdempotencyFingerprint } from './order-idempotency';
import type { CreateManualOrderDto } from './dto/create-manual-order.dto';

const itemA = '3f1a2b3c-4d5e-4f60-8a9b-0c1d2e3f4a5b';
const itemB = '3f1a2b3c-4d5e-4f60-8a9b-0c1d2e3f4a5c';

/** A validated manual-order body, as the pipe hands it to the service. */
function dto(overrides: Record<string, unknown> = {}): CreateManualOrderDto {
  return {
    type: 'dine_in',
    table: 'T-4',
    customerName: 'علی',
    items: [{ menuItemId: itemA, qty: 2 }],
    ...overrides,
  } as unknown as CreateManualOrderDto;
}

describe('orderIdempotencyFingerprint (#290)', () => {
  it('is the 64-char hex of a SHA-256 digest', () => {
    expect(orderIdempotencyFingerprint(dto())).toMatch(/^[0-9a-f]{64}$/);
  });

  it('excludes the idempotency key: the same body hashes identically whatever the key', () => {
    const plain = orderIdempotencyFingerprint(dto());

    expect(
      orderIdempotencyFingerprint(dto({ idempotencyKey: 'first-key' })),
    ).toBe(plain);
    expect(
      orderIdempotencyFingerprint(dto({ idempotencyKey: 'another-key' })),
    ).toBe(plain);
  });

  it('is independent of object key order', () => {
    const source = dto({ notes: 'بدون پیاز' });
    // The same fields inserted in the opposite order are the same payload.
    const reordered = {
      notes: source.notes,
      items: source.items,
      customerName: source.customerName,
      table: source.table,
      type: source.type,
    } as unknown as CreateManualOrderDto;

    expect(orderIdempotencyFingerprint(reordered)).toBe(
      orderIdempotencyFingerprint(source),
    );
  });

  it('is sensitive to item order: a reordered cart is a different payload', () => {
    const first = dto({
      items: [
        { menuItemId: itemA, qty: 1 },
        { menuItemId: itemB, qty: 1 },
      ],
    });
    const reversed = dto({
      items: [
        { menuItemId: itemB, qty: 1 },
        { menuItemId: itemA, qty: 1 },
      ],
    });

    // Arrays keep their order: only object keys are sorted.
    expect(orderIdempotencyFingerprint(first)).not.toBe(
      orderIdempotencyFingerprint(reversed),
    );
  });

  it('is sensitive to a nested array order too (selections)', () => {
    const picks = (
      selections: { groupName: string; optionName: string }[],
    ): CreateManualOrderDto =>
      dto({ items: [{ menuItemId: itemA, qty: 1, selections }] });
    const one = picks([
      { groupName: 'Size', optionName: 'Large' },
      { groupName: 'Milk', optionName: 'Oat' },
    ]);
    const two = picks([
      { groupName: 'Milk', optionName: 'Oat' },
      { groupName: 'Size', optionName: 'Large' },
    ]);

    expect(orderIdempotencyFingerprint(one)).not.toBe(
      orderIdempotencyFingerprint(two),
    );
  });

  it('drops undefined fields: an explicitly cleared optional equals an absent one', () => {
    const cleared = dto({ notes: undefined, table: 'T-4' });
    const absent = dto({ table: 'T-4' });

    expect(orderIdempotencyFingerprint(cleared)).toBe(
      orderIdempotencyFingerprint(absent),
    );
  });

  it('differs as soon as any payload field changes', () => {
    expect(orderIdempotencyFingerprint(dto({ table: 'T-5' }))).not.toBe(
      orderIdempotencyFingerprint(dto({ table: 'T-4' })),
    );
    expect(orderIdempotencyFingerprint(dto({ items: [] }))).not.toBe(
      orderIdempotencyFingerprint(dto()),
    );
  });

  it('includes the tip (#309) in the payload', () => {
    expect(orderIdempotencyFingerprint(dto({ tip: 5000 }))).not.toBe(
      orderIdempotencyFingerprint(dto({ tip: 0 })),
    );
  });

  it('includes pointsToRedeem (#323) in the payload', () => {
    // Same key, different points is a different request: the create answers
    // 409 instead of replaying an order that spent another amount.
    expect(orderIdempotencyFingerprint(dto({ pointsToRedeem: 500 }))).not.toBe(
      orderIdempotencyFingerprint(dto({ pointsToRedeem: 250 })),
    );
  });

  it('treats a null pointsToRedeem exactly like an absent one (#323)', () => {
    // The DTO pipe maps null to undefined; the fingerprint normalises it too,
    // so a JSON null replays the same order instead of answering 409.
    expect(orderIdempotencyFingerprint(dto({ pointsToRedeem: null }))).toBe(
      orderIdempotencyFingerprint(dto()),
    );
  });

  it('walks class instances by their own enumerable props, ignoring the prototype', () => {
    class Line {
      menuItemId = itemA;
      qty = 1;
    }
    const instance = dto({ items: [new Line()] });
    const plain = dto({ items: [{ menuItemId: itemA, qty: 1 }] });

    // A prototype field is not part of the payload the client sent.
    expect(orderIdempotencyFingerprint(instance)).toBe(
      orderIdempotencyFingerprint(plain),
    );
  });
});
