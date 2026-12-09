import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import * as bcrypt from 'bcrypt';
import { EmployeeService } from './employee.service';

/**
 * Typed matcher helpers. `expect.any`/`expect.objectContaining` are typed
 * `any`, and assigning that into an expected object trips the strict
 * `no-unsafe-assignment` rule. The matcher itself is unchanged; only the
 * static type is `unknown`, which is what the comparison actually accepts.
 */
const anyValue = (type: unknown): unknown => expect.any(type);
const objectContaining = (expected: object): unknown =>
  expect.objectContaining(expected);

jest.mock('bcrypt', () => ({ hash: jest.fn(), compare: jest.fn() }));

const hashMock = bcrypt.hash as unknown as jest.Mock;

const ownerId = randomUUID();
const employeeId = randomUUID();
const registerA = randomUUID();
const registerB = randomUUID();

function employeeRow(overrides: Record<string, unknown> = {}) {
  return {
    id: employeeId,
    ownerId,
    username: 'ali',
    password: 'hashed-secret',
    name: 'علی',
    position: null,
    isActive: true,
    createdAt: new Date('2026-10-01T08:00:00.000Z'),
    updatedAt: new Date('2026-10-02T08:00:00.000Z'),
    cashRegisters: [{ cashRegisterId: registerA }],
    ...overrides,
  };
}

function setup() {
  const prisma = {
    employee: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      deleteMany: jest.fn(),
    },
    cashRegister: { findMany: jest.fn() },
    shift: { findFirst: jest.fn() },
  };
  const planLimits = { assertCanCreate: jest.fn() };
  const tokenService = {
    revokeAllSessions: jest.fn(),
    clearAccountBlacklist: jest.fn(),
  };
  const service = new EmployeeService(
    prisma as never,
    planLimits as never,
    tokenService as never,
  );
  return { service, prisma, planLimits, tokenService };
}

beforeEach(() => {
  hashMock.mockReset();
  hashMock.mockResolvedValue('hashed-secret');
});

/** First recorded argument of a mock call, typed only where it is used. */
function callArg(mock: jest.Mock, index = 0): Record<string, unknown> {
  return (mock.mock.calls[index] as unknown[])[0] as Record<string, unknown>;
}

/** The `data` payload of one recorded employee.update call. */
function updateData(ctx: ReturnType<typeof setup>, call: number) {
  const args = callArg(ctx.prisma.employee.update, call);
  return args.data as Record<string, unknown>;
}

describe('EmployeeService', () => {
  describe('create', () => {
    it('hashes the password in the service and links the validated registers', async () => {
      const ctx = setup();
      ctx.prisma.employee.findUnique.mockResolvedValue(null);
      ctx.prisma.cashRegister.findMany.mockResolvedValue([{ id: registerA }]);
      ctx.prisma.employee.create.mockResolvedValue(employeeRow());
      const dto = {
        username: 'Ali',
        password: 'secret1',
        name: 'علی',
        cashRegisterIds: [registerA],
      } as never;

      const res = await ctx.service.create(ownerId, dto);

      expect(ctx.planLimits.assertCanCreate).toHaveBeenCalledWith(
        ownerId,
        'employees',
      );
      expect(hashMock).toHaveBeenCalledWith('secret1', 10);
      expect(ctx.prisma.employee.create).toHaveBeenCalledWith({
        data: objectContaining({
          ownerId,
          username: 'ali',
          password: 'hashed-secret',
          name: 'علی',
          isActive: true,
          cashRegisters: { create: [{ cashRegisterId: registerA }] },
        }),
        include: anyValue(Object),
      });
      expect(res.employee._id).toBe(employeeId);
      expect(res.employee.cashRegisters).toEqual([registerA]);
    });

    it('rejects a foreign or unknown register id in one lookup and writes nothing', async () => {
      const ctx = setup();
      ctx.prisma.employee.findUnique.mockResolvedValue(null);
      ctx.prisma.cashRegister.findMany.mockResolvedValue([]);
      const dto = {
        username: 'ali',
        password: 'secret1',
        name: 'علی',
        cashRegisterIds: [registerB],
      } as never;

      const err = await ctx.service
        .create(ownerId, dto)
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(BadRequestException);
      expect((err as BadRequestException).message).toBe(
        'employee.invalid_cash_register',
      );
      expect(ctx.prisma.cashRegister.findMany).toHaveBeenCalledTimes(1);
      expect(ctx.prisma.cashRegister.findMany).toHaveBeenCalledWith({
        where: { id: { in: [registerB] }, ownerId },
        select: { id: true },
      });
      expect(ctx.prisma.employee.create).not.toHaveBeenCalled();
    });

    it('rejects a duplicate username before touching registers or writing', async () => {
      const ctx = setup();
      ctx.prisma.employee.findUnique.mockResolvedValue({ id: employeeId });
      const dto = {
        username: 'Ali',
        password: 'secret1',
        name: 'علی',
        cashRegisterIds: [registerA],
      } as never;

      const err = await ctx.service
        .create(ownerId, dto)
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(ConflictException);
      expect((err as ConflictException).message).toBe(
        'employee.username_exists',
      );
      expect(ctx.prisma.cashRegister.findMany).not.toHaveBeenCalled();
      expect(ctx.prisma.employee.create).not.toHaveBeenCalled();
    });

    it('maps a concurrent unique collision to the same 409 instead of a 500', async () => {
      const ctx = setup();
      ctx.prisma.employee.findUnique.mockResolvedValue(null);
      ctx.prisma.employee.create.mockRejectedValue({ code: 'P2002' });
      const dto = {
        username: 'ali',
        password: 'secret1',
        name: 'علی',
      } as never;

      const err = await ctx.service
        .create(ownerId, dto)
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(ConflictException);
      expect((err as ConflictException).message).toBe(
        'employee.username_exists',
      );
    });
  });

  describe('read', () => {
    it('lists only the owner rows, newest first, with their registers', async () => {
      const ctx = setup();
      ctx.prisma.employee.findMany.mockResolvedValue([employeeRow()]);

      const res = await ctx.service.list(ownerId);

      expect(ctx.prisma.employee.findMany).toHaveBeenCalledWith({
        where: { ownerId },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        include: anyValue(Object),
      });
      expect(res.items).toHaveLength(1);
      expect(res.items[0]._id).toBe(employeeId);
      expect(res.items[0].cashRegisters).toEqual([registerA]);
    });

    it('scopes findById to the owner and never returns another tenant row', async () => {
      const ctx = setup();
      ctx.prisma.employee.findFirst.mockResolvedValue(null);

      const err = await ctx.service
        .findById(ownerId, employeeId)
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(NotFoundException);
      expect((err as NotFoundException).message).toBe('employee.not_found');
      expect(ctx.prisma.employee.findFirst).toHaveBeenCalledWith(
        objectContaining({ where: { id: employeeId, ownerId } }),
      );
    });

    it('returns 404 for a malformed id without querying PostgreSQL', async () => {
      const ctx = setup();

      const err = await ctx.service
        .findById(ownerId, 'not-a-uuid')
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(NotFoundException);
      expect(ctx.prisma.employee.findFirst).not.toHaveBeenCalled();
    });

    it('serializes one owner employee for GET /employee/:id', async () => {
      const ctx = setup();
      ctx.prisma.employee.findFirst.mockResolvedValue(employeeRow());

      const res = await ctx.service.get(ownerId, employeeId);

      expect(res.employee._id).toBe(employeeId);
      expect(res.employee).not.toHaveProperty('password');
      expect(res.employee.isActive).toBe(true);
    });

    it('findByUsername keeps the password for auth to compare with bcrypt', async () => {
      const ctx = setup();
      ctx.prisma.employee.findUnique.mockResolvedValue(employeeRow());

      const emp = await ctx.service.findByUsername('Ali');

      expect(ctx.prisma.employee.findUnique).toHaveBeenCalledWith(
        objectContaining({ where: { username: 'ali' } }),
      );
      expect(emp?.password).toBe('hashed-secret');
      expect(emp?.id).toBe(employeeId);
    });

    it('findByIdAny keeps the password and treats a malformed id as absent', async () => {
      const ctx = setup();
      ctx.prisma.employee.findUnique.mockResolvedValue(employeeRow());

      const emp = await ctx.service.findByIdAny(employeeId);
      expect(emp?.password).toBe('hashed-secret');

      const missing = await ctx.service.findByIdAny('not-a-uuid');
      expect(missing).toBeNull();
      expect(ctx.prisma.employee.findUnique).toHaveBeenCalledTimes(1);
    });
  });

  describe('update', () => {
    it('replaces the register links in one nested write', async () => {
      const ctx = setup();
      ctx.prisma.employee.findFirst.mockResolvedValue(employeeRow());
      ctx.prisma.cashRegister.findMany.mockResolvedValue([{ id: registerB }]);
      ctx.prisma.employee.update.mockResolvedValue(
        employeeRow({ cashRegisters: [{ cashRegisterId: registerB }] }),
      );
      const dto = {
        name: 'حسن',
        cashRegisterIds: [registerB],
      } as never;

      const res = await ctx.service.update(ownerId, employeeId, dto);

      expect(ctx.prisma.employee.update).toHaveBeenCalledWith({
        where: { id: employeeId },
        data: {
          name: 'حسن',
          cashRegisters: {
            deleteMany: {},
            create: [{ cashRegisterId: registerB }],
          },
        },
        include: anyValue(Object),
      });
      expect(res.employee.cashRegisters).toEqual([registerB]);
    });

    it('hashes a new password but leaves the stored hash alone when none is sent', async () => {
      const ctx = setup();
      ctx.prisma.employee.findFirst.mockResolvedValue(employeeRow());
      ctx.prisma.employee.update.mockResolvedValue(employeeRow());
      const withSecret = { password: 'new-secret' } as never;

      await ctx.service.update(ownerId, employeeId, withSecret);
      expect(hashMock).toHaveBeenCalledWith('new-secret', 10);
      expect(updateData(ctx, 0).password).toBe('hashed-secret');

      hashMock.mockClear();
      const withoutSecret = { name: 'حسن' } as never;
      await ctx.service.update(ownerId, employeeId, withoutSecret);
      expect(hashMock).not.toHaveBeenCalled();
      expect(updateData(ctx, 1)).not.toHaveProperty('password');
    });

    it('revokes every session when the update disables the employee', async () => {
      const ctx = setup();
      ctx.prisma.employee.findFirst.mockResolvedValue(employeeRow());
      ctx.prisma.employee.update.mockResolvedValue(
        employeeRow({ isActive: false }),
      );

      await ctx.service.update(ownerId, employeeId, {
        isActive: false,
      } as never);

      expect(ctx.tokenService.revokeAllSessions).toHaveBeenCalledWith(
        employeeId,
      );
      expect(ctx.tokenService.clearAccountBlacklist).not.toHaveBeenCalled();
    });

    it('clears the account blacklist when the update re-enables the employee', async () => {
      const ctx = setup();
      ctx.prisma.employee.findFirst.mockResolvedValue(employeeRow());
      ctx.prisma.employee.update.mockResolvedValue(employeeRow());

      await ctx.service.update(ownerId, employeeId, {
        isActive: true,
      } as never);

      expect(ctx.tokenService.clearAccountBlacklist).toHaveBeenCalledWith(
        employeeId,
      );
      expect(ctx.tokenService.revokeAllSessions).not.toHaveBeenCalled();
    });

    it('touches no session when the update sends other fields only', async () => {
      const ctx = setup();
      ctx.prisma.employee.findFirst.mockResolvedValue(employeeRow());
      ctx.prisma.employee.update.mockResolvedValue(employeeRow());

      await ctx.service.update(ownerId, employeeId, { name: 'حسن' } as never);

      expect(ctx.tokenService.revokeAllSessions).not.toHaveBeenCalled();
      expect(ctx.tokenService.clearAccountBlacklist).not.toHaveBeenCalled();
    });

    it('rejects an invalid register and performs no update at all', async () => {
      const ctx = setup();
      ctx.prisma.employee.findFirst.mockResolvedValue(employeeRow());
      ctx.prisma.cashRegister.findMany.mockResolvedValue([{ id: registerA }]);
      const dto = { cashRegisterIds: [registerA, registerB] } as never;

      const err = await ctx.service
        .update(ownerId, employeeId, dto)
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(BadRequestException);
      expect((err as BadRequestException).message).toBe(
        'employee.invalid_cash_register',
      );
      expect(ctx.prisma.employee.update).not.toHaveBeenCalled();
    });
  });

  describe('remove', () => {
    it('refuses to delete an employee who still has an open shift', async () => {
      const ctx = setup();
      ctx.prisma.employee.findFirst.mockResolvedValue(employeeRow());
      ctx.prisma.shift.findFirst.mockResolvedValue({ id: randomUUID() });

      const err = await ctx.service
        .remove(ownerId, employeeId)
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(BadRequestException);
      expect((err as BadRequestException).message).toBe(
        'employee.has_open_shift',
      );
      expect(ctx.prisma.shift.findFirst).toHaveBeenCalledWith({
        where: { employeeId, status: 'open' },
        select: { id: true },
      });
      expect(ctx.prisma.employee.deleteMany).not.toHaveBeenCalled();
    });

    it('deletes when no shift is open', async () => {
      const ctx = setup();
      ctx.prisma.employee.findFirst.mockResolvedValue(employeeRow());
      ctx.prisma.shift.findFirst.mockResolvedValue(null);
      ctx.prisma.employee.deleteMany.mockResolvedValue({ count: 1 });

      const res = await ctx.service.remove(ownerId, employeeId);

      expect(ctx.prisma.employee.deleteMany).toHaveBeenCalledWith({
        where: { id: employeeId },
      });
      expect(res.message).toBe('employee.deleted');
    });
  });
});
