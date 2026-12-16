import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { SupplierService } from './supplier.service';

const ownerId = randomUUID();

function setup() {
  const supplierRepository = {
    create: jest.fn(),
    findOwnedById: jest.fn(),
    findByName: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
    list: jest.fn(),
  };
  const service = new SupplierService(supplierRepository as never);
  return { service, supplierRepository };
}

/** One stored supplier row as the repository hands it back. */
function supplierRow(overrides: Record<string, unknown> = {}) {
  return {
    id: randomUUID(),
    ownerId,
    name: 'Ali Flour',
    phone: '',
    email: '',
    address: '',
    notes: '',
    isActive: true,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  };
}

describe('SupplierService', () => {
  describe('create', () => {
    it('stores the supplier under the calling tenant', async () => {
      const { service, supplierRepository } = setup();
      const created = supplierRow({ name: 'Ali Flour' });
      supplierRepository.findByName.mockResolvedValue(null);
      supplierRepository.create.mockResolvedValue(created);

      const result = await service.create(ownerId, {
        name: '  Ali Flour  ',
      } as never);

      // The name is trimmed once, in the service, before the uniqueness probe
      // and the write see it.
      expect(supplierRepository.create).toHaveBeenCalledWith({
        ownerId,
        name: 'Ali Flour',
        phone: '',
        email: '',
        address: '',
        notes: '',
      });
      expect(result.id).toBe(created.id);
      expect(result).not.toHaveProperty('ownerId');
    });

    it('rejects a duplicate name in the same tenant as a conflict, not a 500', async () => {
      const { service, supplierRepository } = setup();
      supplierRepository.findByName.mockResolvedValue(supplierRow());

      const err = await service
        .create(ownerId, { name: 'Ali Flour' } as never)
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(ConflictException);
      expect((err as Error).message).toBe('inventory.supplier_name_exists');
      expect(supplierRepository.create).not.toHaveBeenCalled();
    });

    it('maps a lost uniqueness race to the same conflict key', async () => {
      const { service, supplierRepository } = setup();
      supplierRepository.findByName.mockResolvedValue(null);
      supplierRepository.create.mockRejectedValue(
        Object.assign(new Error('unique'), { code: 'P2002' }),
      );

      const err = await service
        .create(ownerId, { name: 'Ali Flour' } as never)
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(ConflictException);
      expect((err as Error).message).toBe('inventory.supplier_name_exists');
    });
  });

  describe('getById', () => {
    it("reports another tenant's supplier as absent, never as forbidden", async () => {
      const { service, supplierRepository } = setup();
      supplierRepository.findOwnedById.mockResolvedValue(null);

      const err = await service
        .getById(ownerId, randomUUID())
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(NotFoundException);
      expect((err as Error).message).toBe('inventory.supplier_not_found');
    });
  });

  describe('update', () => {
    it('never writes a supplier the tenant does not own', async () => {
      const { service, supplierRepository } = setup();
      supplierRepository.findOwnedById.mockResolvedValue(null);

      const err = await service
        .update(ownerId, { id: randomUUID(), name: 'X' } as never)
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(NotFoundException);
      expect((err as Error).message).toBe('inventory.supplier_not_found');
      expect(supplierRepository.update).not.toHaveBeenCalled();
    });

    it('refuses an empty edit instead of writing nothing', async () => {
      const { service, supplierRepository } = setup();
      supplierRepository.findOwnedById.mockResolvedValue(supplierRow());

      const err = await service
        .update(ownerId, { id: randomUUID() } as never)
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(BadRequestException);
      expect((err as Error).message).toBe('inventory.no_fields_submitted');
      expect(supplierRepository.update).not.toHaveBeenCalled();
    });

    it('clears the email with an explicit null instead of storing the word', async () => {
      const { service, supplierRepository } = setup();
      supplierRepository.findOwnedById.mockResolvedValue(supplierRow());
      supplierRepository.update.mockResolvedValue(supplierRow({ email: '' }));

      await service.update(ownerId, {
        id: randomUUID(),
        email: null,
      } as never);

      expect(supplierRepository.update).toHaveBeenCalledWith(
        ownerId,
        expect.any(String),
        expect.objectContaining({ email: '' }),
      );
    });
  });

  describe('remove', () => {
    it('deletes an owned supplier and reports a lost race as 404', async () => {
      const { service, supplierRepository } = setup();
      supplierRepository.findOwnedById.mockResolvedValue(supplierRow());
      supplierRepository.delete.mockResolvedValue(false);

      const err = await service
        .remove(ownerId, randomUUID())
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(NotFoundException);
      expect((err as Error).message).toBe('inventory.supplier_not_found');
    });

    it('never attempts a delete for a foreign supplier', async () => {
      const { service, supplierRepository } = setup();
      supplierRepository.findOwnedById.mockResolvedValue(null);

      await expect(service.remove(ownerId, randomUUID())).rejects.toThrow(
        'inventory.supplier_not_found',
      );
      expect(supplierRepository.delete).not.toHaveBeenCalled();
    });
  });

  describe('list', () => {
    it('scopes the page to the tenant and maps the rows', async () => {
      const { service, supplierRepository } = setup();
      const row = supplierRow();
      supplierRepository.list.mockResolvedValue({ items: [row], total: 1 });

      const result = await service.list(ownerId, {
        pageNumber: 2,
        pageSize: 5,
        search: 'ali',
      } as never);

      expect(supplierRepository.list).toHaveBeenCalledWith(ownerId, {
        search: 'ali',
        isActive: undefined,
        skip: 5,
        limit: 5,
      });
      expect(result).toEqual({
        items: [expect.objectContaining({ id: row.id })],
        total: 1,
      });
    });
  });
});
