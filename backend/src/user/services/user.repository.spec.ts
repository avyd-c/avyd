import { randomUUID } from 'crypto';
import { UserRepository } from './user.repository';

const userId = randomUUID();
const phone = '09123456789';

interface SetupOptions {
  byPhone?: Record<string, unknown> | null;
  byId?: Record<string, unknown> | null;
  updated?: Record<string, unknown>;
  items?: Record<string, unknown>[];
  total?: number;
}

function setup(options: SetupOptions = {}) {
  const prisma = {
    user: {
      create: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      deleteMany: jest.fn(),
    },
    $transaction: jest.fn((ops: Promise<unknown>[]) => Promise.all(ops)),
  };

  if (options.byPhone !== undefined)
    prisma.user.findUnique.mockResolvedValue(options.byPhone);
  if (options.byId !== undefined)
    prisma.user.findUnique.mockResolvedValue(options.byId);
  if (options.updated !== undefined)
    prisma.user.update.mockResolvedValue(options.updated);
  prisma.user.findMany.mockResolvedValue(options.items ?? []);
  prisma.user.count.mockResolvedValue(options.total ?? 0);
  prisma.user.deleteMany.mockResolvedValue({ count: 1 });

  const repository = new UserRepository(prisma as never);
  return { repository, prisma };
}

describe('UserRepository', () => {
  describe('create', () => {
    it('creates by phone number only', async () => {
      const { repository, prisma } = setup();
      const dto = { phonenumber: phone } as never;

      await repository.create(dto);

      expect(prisma.user.create).toHaveBeenCalledWith({
        data: { phonenumber: phone },
      });
    });
  });

  describe('findByPhone', () => {
    it('looks the user up by phone and omits the hash by default', async () => {
      const { repository, prisma } = setup({ byPhone: { id: userId, phone } });

      const result = await repository.findByPhone(phone);

      expect(prisma.user.findUnique).toHaveBeenCalledWith({
        where: { phonenumber: phone },
        omit: { password: true },
      });
      expect(result).toMatchObject({ id: userId });
    });

    it('reads the hash only when asked, for authentication', async () => {
      const { repository, prisma } = setup({ byPhone: { id: userId } });

      await repository.findByPhone(phone, true);

      // No `omit`: the only query allowed to see the hash is a login.
      expect(prisma.user.findUnique).toHaveBeenCalledWith({
        where: { phonenumber: phone },
      });
    });

    it('returns null when nobody holds the number', async () => {
      const { repository } = setup({ byPhone: null });

      await expect(repository.findByPhone(phone)).resolves.toBeNull();
    });
  });

  describe('findById', () => {
    it('looks the row up by UUID and omits the hash by default', async () => {
      const { repository, prisma } = setup({ byId: { id: userId } });

      const result = await repository.findById(userId);

      expect(prisma.user.findUnique).toHaveBeenCalledWith({
        where: { id: userId },
        omit: { password: true },
      });
      expect(result).toMatchObject({ id: userId });
    });

    it('reads the hash when the caller is authenticating', async () => {
      const { repository, prisma } = setup({ byId: { id: userId } });

      await repository.findById(userId, true);

      expect(prisma.user.findUnique).toHaveBeenCalledWith({
        where: { id: userId },
      });
    });

    it('returns null for a non-UUID without touching the database', async () => {
      const { repository, prisma } = setup();

      // The auth refresh path tries a user id before an employee id; a valid
      // employee UUID will also be a valid user lookup, so only a malformed id
      // may short-circuit. An ObjectId-shaped id is malformed here.
      await expect(
        repository.findById('507f1f77bcf86cd799439011'),
      ).resolves.toBeNull();
      expect(prisma.user.findUnique).not.toHaveBeenCalled();
    });
  });

  describe('updateUser', () => {
    it('writes a normal field and returns the fresh row', async () => {
      const { repository, prisma } = setup({ updated: { id: userId } });

      const result = await repository.updateUser(userId, { name: 'بهار' });

      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: userId },
        data: { name: 'بهار' },
      });
      expect(result).toMatchObject({ id: userId });
    });

    it('maps the admin DTO name currentPlan onto the relation scalar', async () => {
      const { repository, prisma } = setup({ updated: { id: userId } });
      const planId = randomUUID();

      await repository.updateUser(userId, {
        name: 'بهار',
        currentPlan: planId,
      });

      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: userId },
        data: { name: 'بهار', currentPlanId: planId },
      });
    });

    it('stores an email lower-cased, matching the old schema', async () => {
      const { repository, prisma } = setup({ updated: { id: userId } });

      await repository.updateUser(userId, { email: 'Rose@Example.COM' });

      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: userId },
        data: { email: 'rose@example.com' },
      });
    });

    it('writes nothing for a malformed id', async () => {
      const { repository, prisma } = setup();

      await expect(
        repository.updateUser('bad', { name: 'x' }),
      ).resolves.toBeNull();
      expect(prisma.user.update).not.toHaveBeenCalled();
    });
  });

  describe('getUsers', () => {
    it('returns the page and total from one transaction', async () => {
      const rows = [{ id: userId }];
      const { repository, prisma } = setup({ items: rows, total: 2 });

      const result = await repository.getUsers({});

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(result).toEqual({ items: rows, total: 2 });
    });

    it('filters by role when one is given and lists both for all', async () => {
      const { repository, prisma } = setup();

      await repository.getUsers({ role: 'admin' });
      await repository.getUsers({ role: 'all' });

      const first = (
        prisma.user.findMany.mock.calls[0] as unknown as [
          { where: Record<string, unknown> },
        ]
      )[0];
      const second = (
        prisma.user.findMany.mock.calls[1] as unknown as [
          { where: Record<string, unknown> },
        ]
      )[0];
      expect(first.where.role).toBe('admin');
      expect(second.where).not.toHaveProperty('role');
    });

    it('searches name, email and phone case-insensitively', async () => {
      const { repository, prisma } = setup();

      await repository.getUsers({ search: 'kebab' });

      const first = (
        prisma.user.findMany.mock.calls[0] as unknown as [
          { where: Record<string, unknown> },
        ]
      )[0];
      expect(first.where.OR).toEqual([
        { name: { contains: 'kebab', mode: 'insensitive' } },
        { email: { contains: 'kebab', mode: 'insensitive' } },
        { phonenumber: { contains: 'kebab', mode: 'insensitive' } },
      ]);
    });

    it('adds no search branch when the term is blank', async () => {
      const { repository, prisma } = setup();

      await repository.getUsers({ search: '' });

      const first = (
        prisma.user.findMany.mock.calls[0] as unknown as [
          { where: Record<string, unknown> },
        ]
      )[0];
      expect(first.where).not.toHaveProperty('OR');
    });

    it('clamps the page size to 1..100 and forwards the window', async () => {
      const { repository, prisma } = setup();

      await repository.getUsers({ limit: 0 });
      await repository.getUsers({ limit: 500 });
      await repository.getUsers({ skip: 20, limit: 10 });

      const args = prisma.user.findMany.mock.calls.map(
        (call) => (call as unknown as [{ take: number; skip: number }])[0],
      );
      expect(args[0].take).toBe(1);
      expect(args[1].take).toBe(100);
      expect(args[2].skip).toBe(20);
    });

    it('never selects the password hash into a list', async () => {
      const { repository, prisma } = setup();

      await repository.getUsers({});

      const first = (
        prisma.user.findMany.mock.calls[0] as unknown as [
          { omit: Record<string, unknown> },
        ]
      )[0];
      expect(first.omit).toEqual({ password: true });
    });
  });

  describe('deleteUser', () => {
    it('deletes by UUID and stays a no-op when the row is gone', async () => {
      const { repository, prisma } = setup();

      await repository.deleteUser(userId);

      expect(prisma.user.deleteMany).toHaveBeenCalledWith({
        where: { id: userId },
      });
    });

    it('does not touch the database for a malformed id', async () => {
      const { repository, prisma } = setup();

      await repository.deleteUser('bad');

      expect(prisma.user.deleteMany).not.toHaveBeenCalled();
    });
  });
});
