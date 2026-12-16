import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { randomUUID } from 'crypto';
import { UpdatePurchaseOrderDto } from './update-purchase-order.dto';

function dto(overrides: Record<string, unknown> = {}) {
  return plainToInstance(UpdatePurchaseOrderDto, {
    purchaseOrderId: randomUUID(),
    ...overrides,
  });
}

function validateDto(value: object) {
  return validate(value, { whitelist: true, forbidNonWhitelisted: true });
}

/** The failing property names, for a compact assertion. */
function failed(errors: { property: string }[]): string[] {
  return errors.map((error) => error.property);
}

describe('UpdatePurchaseOrderDto (#204)', () => {
  it('accepts an id-only body (an empty edit is the service 400, not a DTO error)', async () => {
    expect(await validateDto(dto())).toHaveLength(0);
  });

  it('rejects null for every optional field instead of letting it reach Prisma', async () => {
    for (const field of ['supplierId', 'notes', 'expectedAt']) {
      const errors = await validateDto(dto({ [field]: null }));

      expect(failed(errors)).toContain(field);
      // The field itself stays nullable on the wire type check: the
      // service's `!== undefined` guard would otherwise forward it.
    }
  });

  it('accepts a full valid edit', async () => {
    expect(
      await validateDto(
        dto({
          supplierId: randomUUID(),
          notes: 'urgent',
          expectedAt: '2026-12-20T10:00:00.000Z',
        }),
      ),
    ).toHaveLength(0);
  });

  it('rejects a malformed supplier id or date', async () => {
    expect(
      failed(await validateDto(dto({ supplierId: 'not-a-uuid' }))),
    ).toContain('supplierId');
    expect(
      failed(await validateDto(dto({ expectedAt: 'not-a-date' }))),
    ).toContain('expectedAt');
  });
});
