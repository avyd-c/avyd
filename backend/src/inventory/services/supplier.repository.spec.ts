import { randomUUID } from 'crypto';
import { SupplierRepository } from './supplier.repository';

const ownerId = randomUUID();

function delegate() {
  return {
    findFirst: jest.fn(),
    findMany: jest.fn(),
    count: jest.fn(),
    create: jest.fn(),
    updateMany: jest.fn(),
    deleteMany: jest.fn(),
  };
}

function setup() {
  const prisma = { supplier: delegate() };
  const repository = new SupplierRepository(prisma as never);
  return { repository, prisma };
}

describe('SupplierRepository', () => {
  describe('findOwnedById', () => {
    it('keeps the tenant in the where clause', async () => {
      const { repository, prisma } = setup();
      const id = randomUUID();
      prisma.supplier.findFirst.mockResolvedValue({ id });

      await repository.findOwnedById(ownerId, id);

      expect(prisma.supplier.findFirst).toHaveBeenCalledWith({
        where: { id, ownerId },
      });
    });

    it('treats a malformed id as absent instead of querying', async () => {
      const { repository, prisma } = setup();

      await expect(
        repository.findOwnedById(ownerId, 'nope'),
      ).resolves.toBeNull();
      expect(prisma.supplier.findFirst).not.toHaveBeenCalled();
    });
  });

  describe('update', () => {
    it('writes through an owner-guarded updateMany and re-reads the row', async () => {
      const { repository, prisma } = setup();
      const id = randomUUID();
      prisma.supplier.updateMany.mockResolvedValue({ count: 1 });
      prisma.supplier.findFirst.mockResolvedValue({ id });

      await repository.update(ownerId, id, { name: 'New', isActive: false });

      expect(prisma.supplier.updateMany).toHaveBeenCalledWith({
        where: { id, ownerId },
        data: { name: 'New', isActive: false },
      });
      expect(prisma.supplier.findFirst).toHaveBeenCalledWith({
        where: { id, ownerId },
      });
    });

    it('returns null when the ownership guard matches nothing', async () => {
      const { repository, prisma } = setup();
      prisma.supplier.updateMany.mockResolvedValue({ count: 0 });

      await expect(
        repository.update(ownerId, randomUUID(), { name: 'X' }),
      ).resolves.toBeNull();
      expect(prisma.supplier.findFirst).not.toHaveBeenCalled();
    });
  });

  describe('list', () => {
    it('scopes the page to the tenant and searches name or phone', async () => {
      const { repository, prisma } = setup();
      prisma.supplier.findMany.mockResolvedValue([]);
      prisma.supplier.count.mockResolvedValue(0);

      await repository.list(ownerId, {
        search: 'ali',
        isActive: true,
        skip: 20,
        limit: 10,
      });

      expect(prisma.supplier.findMany).toHaveBeenCalledWith({
        where: {
          ownerId,
          isActive: true,
          OR: [
            { name: { contains: 'ali', mode: 'insensitive' } },
            { phone: { contains: 'ali' } },
          ],
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: 20,
        take: 10,
      });
      expect(prisma.supplier.count).toHaveBeenCalledTimes(1);
    });
  });

  describe('delete', () => {
    it('deletes only inside the tenant', async () => {
      const { repository, prisma } = setup();
      const id = randomUUID();
      prisma.supplier.deleteMany.mockResolvedValue({ count: 1 });

      await expect(repository.delete(ownerId, id)).resolves.toBe(true);
      expect(prisma.supplier.deleteMany).toHaveBeenCalledWith({
        where: { id, ownerId },
      });
    });
  });
});
