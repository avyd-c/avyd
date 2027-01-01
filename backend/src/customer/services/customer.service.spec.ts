import { ConflictException, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { CustomerService } from './customer.service';
import { ListCustomersDto } from '../dto/list-customers.dto';

const ownerId = randomUUID();
const otherOwnerId = randomUUID();
const customerId = randomUUID();

function setup() {
  const customerRepository = {
    create: jest.fn(),
    findOwnedById: jest.fn(),
    findByPhone: jest.fn(),
    upsertByPhone: jest.fn(),
    list: jest.fn(),
    update: jest.fn(),
    restore: jest.fn(),
    softDelete: jest.fn(),
    linkDebtsByPhone: jest.fn(),
    attachStats: jest
      .fn()
      .mockImplementation((_userId: string, rows: unknown[]) =>
        Promise.resolve(
          (rows as Record<string, unknown>[]).map((row) => ({
            ...row,
            stats: {
              ordersCount: 0,
              totalSpent: 0,
              debtBalance: 0,
              openDebtsCount: 0,
              lastOrderAt: null,
            },
          })),
        ),
      ),
  };
  const service = new CustomerService(customerRepository as never);
  return { service, customerRepository };
}

/** One stored customer row as the repository hands it back. */
function customerRow(overrides: Record<string, unknown> = {}) {
  return {
    id: customerId,
    userId: ownerId,
    name: 'علی',
    phone: '09123456789',
    notes: '',
    preferences: null,
    deletedAt: null,
    createdAt: new Date('2026-01-01T10:00:00.000Z'),
    updatedAt: new Date('2026-01-01T10:00:00.000Z'),
    ...overrides,
  };
}

describe('CustomerService', () => {
  describe('create', () => {
    it('stores a new customer under the caller tenant and echoes the wire shape', async () => {
      const ctx = setup();
      ctx.customerRepository.findByPhone.mockResolvedValue(null);
      ctx.customerRepository.create.mockResolvedValue(customerRow());

      const result = await ctx.service.create(ownerId, {
        name: 'علی',
        phone: '09123456789',
      } as never);

      expect(ctx.customerRepository.create).toHaveBeenCalledWith({
        userId: ownerId,
        name: 'علی',
        phone: '09123456789',
        notes: '',
      });
      expect(result).toMatchObject({ id: customerId, _id: customerId });
      // Tenant key and the soft-delete marker never reach the wire.
      expect(result).not.toHaveProperty('userId');
      expect(result).not.toHaveProperty('deletedAt');
    });

    it('forwards a null preference so the repository stores SQL NULL', async () => {
      const ctx = setup();
      ctx.customerRepository.findByPhone.mockResolvedValue(null);
      ctx.customerRepository.create.mockResolvedValue(customerRow());

      await ctx.service.create(ownerId, {
        name: 'علی',
        phone: '09123456789',
        preferences: null,
      } as never);

      // The repository turns null into Prisma.DbNull for create and update
      // alike; the service must pass it through instead of dropping it.
      expect(ctx.customerRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ preferences: null }),
      );
    });

    it('forwards email and marketing consent to the repository', async () => {
      const ctx = setup();
      ctx.customerRepository.findByPhone.mockResolvedValue(null);
      ctx.customerRepository.create.mockResolvedValue(
        customerRow({ email: 'a@b.co', marketingOptOut: true }),
      );

      const result = await ctx.service.create(ownerId, {
        name: 'علی',
        phone: '09123456789',
        email: 'a@b.co',
        marketingOptOut: true,
      } as never);

      expect(ctx.customerRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({
          email: 'a@b.co',
          marketingOptOut: true,
        }),
      );
      // The consent flag is owner data: it is echoed, not hidden.
      expect(result).toMatchObject({ email: 'a@b.co', marketingOptOut: true });
    });

    it('rejects a duplicate phone of a live customer and writes nothing', async () => {
      const ctx = setup();
      ctx.customerRepository.findByPhone.mockResolvedValue(customerRow());

      const failure = ctx.service.create(ownerId, {
        name: 'علی',
        phone: '09123456789',
      } as never);

      await expect(failure).rejects.toBeInstanceOf(ConflictException);
      await expect(failure).rejects.toThrow('customer.customer_exists');
      expect(ctx.customerRepository.create).not.toHaveBeenCalled();
      expect(ctx.customerRepository.restore).not.toHaveBeenCalled();
    });

    it('restores a soft-deleted row instead of inserting a duplicate', async () => {
      const ctx = setup();
      const deleted = customerRow({ deletedAt: new Date() });
      ctx.customerRepository.findByPhone.mockResolvedValue(deleted);
      ctx.customerRepository.restore.mockResolvedValue(
        customerRow({ name: 'رضا' }),
      );

      const result = await ctx.service.create(ownerId, {
        name: 'رضا',
        phone: '09123456789',
      } as never);

      // The unique pair still belongs to the deleted row: recreate = restore.
      expect(ctx.customerRepository.create).not.toHaveBeenCalled();
      expect(ctx.customerRepository.restore).toHaveBeenCalledWith(
        ownerId,
        deleted.id,
        expect.objectContaining({ name: 'رضا' }),
      );
      expect(result).toMatchObject({ _id: customerId });
    });

    it('maps a raced unique collision to the same conflict key', async () => {
      const ctx = setup();
      ctx.customerRepository.findByPhone.mockResolvedValue(null);
      ctx.customerRepository.create.mockRejectedValue({ code: 'P2002' });

      const failure = ctx.service.create(ownerId, {
        name: 'علی',
        phone: '09123456789',
      } as never);

      await expect(failure).rejects.toBeInstanceOf(ConflictException);
      await expect(failure).rejects.toThrow('customer.customer_exists');
      // One insert was attempted and lost the race; it is never retried and
      // no restore runs on the back of the collision.
      expect(ctx.customerRepository.create).toHaveBeenCalledTimes(1);
      expect(ctx.customerRepository.restore).not.toHaveBeenCalled();
    });

    it('reports the row as gone when a restore matches nothing', async () => {
      const ctx = setup();
      ctx.customerRepository.findByPhone.mockResolvedValue(
        customerRow({ deletedAt: new Date() }),
      );
      ctx.customerRepository.restore.mockResolvedValue(null);

      const failure = ctx.service.create(ownerId, {
        name: 'علی',
        phone: '09123456789',
      } as never);

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('customer.customer_not_found');
      // The deleted row still owns the pair: no second insert may be tried.
      expect(ctx.customerRepository.create).not.toHaveBeenCalled();
    });
  });

  describe('list', () => {
    it('pages with the DTO bounds and maps every row to the wire', async () => {
      const ctx = setup();
      ctx.customerRepository.list.mockResolvedValue({
        items: [customerRow(), customerRow({ id: randomUUID() })],
        total: 2,
      });
      const query = Object.assign(new ListCustomersDto(), {
        page: 2,
        limit: 10,
        search: 'علی',
        hasDebt: true,
        archived: true,
      });

      const result = await ctx.service.list(ownerId, query);

      expect(ctx.customerRepository.list).toHaveBeenCalledWith(ownerId, {
        search: 'علی',
        hasDebt: true,
        archived: true,
        skip: 10,
        limit: 10,
      });
      expect(result.total).toBe(2);
      expect(result.items).toHaveLength(2);
      expect(result.items[0]).toMatchObject({ _id: customerId });
    });
  });

  describe('getById', () => {
    it('returns the tenant row from an owner-scoped read', async () => {
      const ctx = setup();
      ctx.customerRepository.findOwnedById.mockResolvedValue(customerRow());

      const result = await ctx.service.getById(ownerId, customerId);

      expect(ctx.customerRepository.findOwnedById).toHaveBeenCalledWith(
        ownerId,
        customerId,
      );
      expect(result).toMatchObject({ id: customerId, _id: customerId });
    });

    it('carries the aggregated stats onto the profile response', async () => {
      const ctx = setup();
      const stats = {
        ordersCount: 4,
        totalSpent: 1000000,
        debtBalance: 250000,
        openDebtsCount: 2,
        lastOrderAt: new Date('2026-02-01T00:00:00.000Z'),
      };
      ctx.customerRepository.findOwnedById.mockResolvedValue(customerRow());
      ctx.customerRepository.attachStats.mockResolvedValue([
        { ...customerRow(), stats },
      ]);

      const result = await ctx.service.getById(ownerId, customerId);

      expect(ctx.customerRepository.attachStats).toHaveBeenCalledWith(ownerId, [
        expect.objectContaining({ id: customerId }),
      ]);
      expect(result.stats).toEqual(stats);
    });

    it('reports a foreign id exactly like a missing one', async () => {
      const ctx = setup();
      ctx.customerRepository.findOwnedById.mockResolvedValue(null);

      const failure = ctx.service.getById(ownerId, randomUUID());

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('customer.customer_not_found');
    });
  });

  describe('update', () => {
    it('writes through the tenant-scoped update and returns the row', async () => {
      const ctx = setup();
      ctx.customerRepository.update.mockResolvedValue(
        customerRow({ name: 'رضا' }),
      );

      const result = await ctx.service.update(ownerId, {
        id: customerId,
        name: 'رضا',
      } as never);

      expect(ctx.customerRepository.update).toHaveBeenCalledWith(
        ownerId,
        customerId,
        expect.objectContaining({ name: 'رضا' }),
      );
      expect(result).toMatchObject({ name: 'رضا', _id: customerId });
    });

    it('writes an email clear and a consent flip through the same update', async () => {
      const ctx = setup();
      ctx.customerRepository.update.mockResolvedValue(
        customerRow({ email: null, marketingOptOut: true }),
      );

      await ctx.service.update(ownerId, {
        id: customerId,
        email: null,
        marketingOptOut: true,
      } as never);

      expect(ctx.customerRepository.update).toHaveBeenCalledWith(
        ownerId,
        customerId,
        expect.objectContaining({ email: null, marketingOptOut: true }),
      );
    });

    it('reports a foreign or deleted id as not found', async () => {
      const ctx = setup();
      ctx.customerRepository.update.mockResolvedValue(null);

      const failure = ctx.service.update(ownerId, { id: customerId } as never);

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('customer.customer_not_found');
      // A foreign id never turns into a write of any kind.
      expect(ctx.customerRepository.create).not.toHaveBeenCalled();
    });

    it('maps moving onto another customer’s phone to a conflict', async () => {
      const ctx = setup();
      ctx.customerRepository.update.mockRejectedValue({ code: 'P2002' });

      const failure = ctx.service.update(ownerId, {
        id: customerId,
        phone: '09120000000',
      } as never);

      await expect(failure).rejects.toBeInstanceOf(ConflictException);
      await expect(failure).rejects.toThrow('customer.customer_exists');
      // The collision is reported, never retried as a second write.
      expect(ctx.customerRepository.update).toHaveBeenCalledTimes(1);
      expect(ctx.customerRepository.create).not.toHaveBeenCalled();
    });
  });

  describe('remove', () => {
    it('archives through the single guarded delete when the debts are settled', async () => {
      const ctx = setup();
      ctx.customerRepository.softDelete.mockResolvedValue(true);

      await expect(
        ctx.service.remove(ownerId, customerId),
      ).resolves.toBeUndefined();
      expect(ctx.customerRepository.softDelete).toHaveBeenCalledWith(
        ownerId,
        customerId,
      );
      // The guard lives inside the delete statement: no pre-read is needed
      // on the success path.
      expect(ctx.customerRepository.findOwnedById).not.toHaveBeenCalled();
    });

    it('refuses to archive when the guarded delete matches no row but a live customer remains (open debt)', async () => {
      const ctx = setup();
      // The NOT EXISTS predicate inside softDelete matched nothing: an open
      // debt exists. The re-read proves the customer is still live, which is
      // what distinguishes this 409 from a gone id's 404.
      ctx.customerRepository.softDelete.mockResolvedValue(false);
      ctx.customerRepository.findOwnedById.mockResolvedValue(customerRow());

      const failure = ctx.service.remove(ownerId, customerId);

      await expect(failure).rejects.toBeInstanceOf(ConflictException);
      await expect(failure).rejects.toThrow('customer.customer_has_open_debt');
      // The guarded statement was attempted (and changed no row).
      expect(ctx.customerRepository.softDelete).toHaveBeenCalledWith(
        ownerId,
        customerId,
      );
      expect(ctx.customerRepository.findOwnedById).toHaveBeenCalledWith(
        ownerId,
        customerId,
      );
    });

    it('reports an already-gone (deleted or foreign) id as not found', async () => {
      const ctx = setup();
      ctx.customerRepository.softDelete.mockResolvedValue(false);
      ctx.customerRepository.findOwnedById.mockResolvedValue(null);

      const failure = ctx.service.remove(ownerId, customerId);

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('customer.customer_not_found');
      // The delete was attempted and matched nothing; that is the whole
      // write surface of a refused archive.
      expect(ctx.customerRepository.softDelete).toHaveBeenCalledTimes(1);
    });
  });

  describe('requireOwned', () => {
    it('returns the live tenant row', async () => {
      const ctx = setup();
      ctx.customerRepository.findOwnedById.mockResolvedValue(customerRow());

      const result = await ctx.service.requireOwned(ownerId, customerId);

      expect(result.id).toBe(customerId);
    });

    it('rejects a foreign id with the same 404 key, never 403', async () => {
      const ctx = setup();
      ctx.customerRepository.findOwnedById.mockResolvedValue(null);

      const failure = ctx.service.requireOwned(ownerId, randomUUID());

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('customer.customer_not_found');
    });
  });

  describe('resolveOrCreateByPhone', () => {
    it('returns the live row of the same tenant without writing', async () => {
      const ctx = setup();
      ctx.customerRepository.findByPhone.mockResolvedValue(customerRow());

      const result = await ctx.service.resolveOrCreateByPhone(
        ownerId,
        '09123456789',
        'علی',
      );

      expect(result).toBe(customerId);
      expect(ctx.customerRepository.upsertByPhone).not.toHaveBeenCalled();
    });

    it('restores a soft-deleted row through the atomic upsert', async () => {
      const ctx = setup();
      ctx.customerRepository.findByPhone.mockResolvedValue(
        customerRow({ deletedAt: new Date() }),
      );
      ctx.customerRepository.upsertByPhone.mockResolvedValue(customerRow());

      await ctx.service.resolveOrCreateByPhone(ownerId, '09123456789', 'علی');

      expect(ctx.customerRepository.upsertByPhone).toHaveBeenCalledWith(
        { userId: ownerId, phone: '09123456789', name: 'علی' },
        undefined,
      );
    });

    it('creates a new phone through the atomic upsert', async () => {
      const ctx = setup();
      ctx.customerRepository.findByPhone.mockResolvedValue(null);
      ctx.customerRepository.upsertByPhone.mockResolvedValue(customerRow());

      const result = await ctx.service.resolveOrCreateByPhone(
        ownerId,
        '09123456789',
        'علی',
      );

      expect(result).toBe(customerId);
      expect(ctx.customerRepository.upsertByPhone).toHaveBeenCalledWith(
        { userId: ownerId, phone: '09123456789', name: 'علی' },
        undefined,
      );
    });

    it('keeps tenants apart: the same phone for another business is another lookup', async () => {
      const ctx = setup();
      ctx.customerRepository.findByPhone.mockResolvedValue(null);
      const otherRow = customerRow({ id: randomUUID(), userId: otherOwnerId });
      ctx.customerRepository.upsertByPhone.mockResolvedValue(otherRow);

      const result = await ctx.service.resolveOrCreateByPhone(
        otherOwnerId,
        '09123456789',
        'علی',
      );

      // The tenant is part of every key: no row can be shared across them.
      expect(ctx.customerRepository.findByPhone).toHaveBeenCalledWith(
        otherOwnerId,
        '09123456789',
        undefined,
      );
      expect(ctx.customerRepository.upsertByPhone).toHaveBeenCalledWith(
        { userId: otherOwnerId, phone: '09123456789', name: 'علی' },
        undefined,
      );
      expect(result).toBe(otherRow.id);
    });

    it('falls back to the phone when the order carries no name', async () => {
      const ctx = setup();
      ctx.customerRepository.findByPhone.mockResolvedValue(null);
      ctx.customerRepository.upsertByPhone.mockResolvedValue(customerRow());

      await ctx.service.resolveOrCreateByPhone(ownerId, '09123456789', '');

      expect(ctx.customerRepository.upsertByPhone).toHaveBeenCalledWith(
        { userId: ownerId, phone: '09123456789', name: '09123456789' },
        undefined,
      );
    });
  });

  describe('linkDebtsByPhone', () => {
    it('forwards the tenant, phone and customer inside the caller transaction', async () => {
      const ctx = setup();
      ctx.customerRepository.linkDebtsByPhone.mockResolvedValue(2);
      const tx = {} as never;

      const linked = await ctx.service.linkDebtsByPhone(
        ownerId,
        '09123456789',
        customerId,
        tx,
      );

      expect(linked).toBe(2);
      expect(ctx.customerRepository.linkDebtsByPhone).toHaveBeenCalledWith(
        ownerId,
        '09123456789',
        customerId,
        tx,
      );
    });
  });
});
