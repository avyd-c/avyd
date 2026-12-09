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
