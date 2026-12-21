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
    permissions: [] as string[],
    createdAt: new Date('2026-10-01T08:00:00.000Z'),
    updatedAt: new Date('2026-10-02T08:00:00.000Z'),
    cashRegisters: [{ cashRegisterId: registerA }],
    ...overrides,
  };
}

function setup() {
  const prisma = {
    $transaction: jest.fn(),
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
  // The interactive form runs the callback with one client; the mock client
  // doubles as the transaction so the existing delegate assertions still see
  // the same calls.
  prisma.$transaction.mockImplementation((arg: unknown) => {
    if (typeof arg === 'function') {
      return (arg as (client: unknown) => Promise<unknown>)(prisma);
    }
    return Promise.resolve(arg);
  });
  const planLimits = { assertCanCreate: jest.fn() };
  const tokenService = {
    revokeAllSessions: jest.fn(),
    clearAccountBlacklist: jest.fn(),
  };
  const auditService = { record: jest.fn() };
  const service = new EmployeeService(
    prisma as never,
    planLimits as never,
    tokenService as never,
    auditService as never,
  );
  return { service, prisma, planLimits, tokenService, auditService };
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

/** The `data` payload of one recorded employee.create call. */
function createData(ctx: ReturnType<typeof setup>, call: number) {
  const args = callArg(ctx.prisma.employee.create, call);
  return args.data as { permissions: string[] };
}

/** The audit entry of one recorded call, typed only as the fields asserted. */
function auditEntry(ctx: ReturnType<typeof setup>, call = 0) {
  const args = ctx.auditService.record.mock.calls[call] as unknown[];
  return args[0] as {
    action: string;
    targetId: string;
    details: Record<string, unknown>;
  };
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

    it('persists the capability grant, defaulting to none', async () => {
      const ctx = setup();
      ctx.prisma.employee.findUnique.mockResolvedValue(null);
      ctx.prisma.employee.create.mockResolvedValue(employeeRow());

      await ctx.service.create(ownerId, {
        username: 'ali',
        password: 'secret1',
        name: 'علی',
        permissions: ['orders:read'],
      } as never);
      await ctx.service.create(ownerId, {
        username: 'sara',
        password: 'secret1',
        name: 'سارا',
      } as never);

      const first = createData(ctx, 0);
      const second = createData(ctx, 1);
      expect(first.permissions).toEqual(['orders:read']);
      expect(second.permissions).toEqual([]);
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

    it('replaces the capability grant in the same update', async () => {
      const ctx = setup();
      ctx.prisma.employee.findFirst.mockResolvedValue(
        employeeRow({ permissions: ['orders:read'] }),
      );
      ctx.prisma.employee.update.mockResolvedValue(
        employeeRow({ permissions: ['shifts:write'] }),
      );

      await ctx.service.update(ownerId, employeeId, {
        permissions: ['shifts:write'],
      } as never);

      const data = updateData(ctx, 0);
      expect(data.permissions).toEqual({ set: ['shifts:write'] });
    });

    it('rejects a permission edit on a foreign employee', async () => {
      const ctx = setup();
      ctx.prisma.employee.findFirst.mockResolvedValue(null);

      const err = await ctx.service
        .update(ownerId, employeeId, { permissions: ['orders:read'] } as never)
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(NotFoundException);
      expect(ctx.prisma.employee.update).not.toHaveBeenCalled();
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });

    it('audits the permission change with employee.updated', async () => {
      const ctx = setup();
      ctx.prisma.employee.findFirst.mockResolvedValue(
        employeeRow({ permissions: ['orders:read'] }),
      );
      ctx.prisma.employee.update.mockResolvedValue(
        employeeRow({ permissions: ['orders:read', 'shifts:write'] }),
      );

      await ctx.service.update(ownerId, employeeId, {
        permissions: ['orders:read', 'shifts:write'],
      } as never);

      const entry = auditEntry(ctx);
      expect(entry.action).toBe('employee.updated');
      expect(entry.details.before).toMatchObject({
        permissions: ['orders:read'],
      });
      expect(entry.details.after).toMatchObject({
        permissions: ['orders:read', 'shifts:write'],
      });
      expect(entry.details.permissionsChanged).toBe(true);
    });

    it('leaves the permission flag off an unchanged grant', async () => {
      const ctx = setup();
      ctx.prisma.employee.findFirst.mockResolvedValue(
        employeeRow({ permissions: ['orders:read'] }),
      );
      ctx.prisma.employee.update.mockResolvedValue(employeeRow());

      await ctx.service.update(ownerId, employeeId, {
        permissions: ['orders:read'],
      } as never);

      const entry = auditEntry(ctx);
      expect(entry.details.permissionsChanged).toBeUndefined();
    });

    it('ignores a null grant instead of writing NULL', async () => {
      const ctx = setup();
      ctx.prisma.employee.findFirst.mockResolvedValue(employeeRow());
      ctx.prisma.employee.update.mockResolvedValue(employeeRow());

      await ctx.service.update(ownerId, employeeId, {
        permissions: null,
      } as never);

      const data = updateData(ctx, 0);
      expect(data).not.toHaveProperty('permissions');
      expect(auditEntry(ctx).details.permissionsChanged).toBeUndefined();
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

    // #494: a password change is a credential change, so it must end every
    // live session exactly like deactivation and the self-service change.
    it('revokes every session when the update changes the password', async () => {
      const ctx = setup();
      ctx.prisma.employee.findFirst.mockResolvedValue(employeeRow());
      ctx.prisma.employee.update.mockResolvedValue(employeeRow());

      await ctx.service.update(ownerId, employeeId, {
        password: 'new-secret',
      } as never);

      expect(ctx.tokenService.revokeAllSessions).toHaveBeenCalledTimes(1);
      expect(ctx.tokenService.revokeAllSessions).toHaveBeenCalledWith(
        employeeId,
      );
      // The owner is editing someone else; their own session must survive.
      expect(ctx.tokenService.revokeAllSessions).not.toHaveBeenCalledWith(
        ownerId,
      );
      expect(ctx.tokenService.clearAccountBlacklist).not.toHaveBeenCalled();
    });

    it('touches no session when the update only changes registers or permissions', async () => {
      const ctx = setup();
      ctx.prisma.employee.findFirst.mockResolvedValue(employeeRow());
      ctx.prisma.cashRegister.findMany.mockResolvedValue([{ id: registerB }]);
      ctx.prisma.employee.update.mockResolvedValue(employeeRow());

      await ctx.service.update(ownerId, employeeId, {
        position: 'صندوق‌دار',
        permissions: ['orders:read'],
        cashRegisterIds: [registerB],
      } as never);

      expect(ctx.tokenService.revokeAllSessions).not.toHaveBeenCalled();
      expect(ctx.tokenService.clearAccountBlacklist).not.toHaveBeenCalled();
    });

    it('revokes once when the password changes and the employee is deactivated', async () => {
      const ctx = setup();
      ctx.prisma.employee.findFirst.mockResolvedValue(employeeRow());
      ctx.prisma.employee.update.mockResolvedValue(
        employeeRow({ isActive: false }),
      );

      await ctx.service.update(ownerId, employeeId, {
        password: 'new-secret',
        isActive: false,
      } as never);

      expect(ctx.tokenService.revokeAllSessions).toHaveBeenCalledTimes(1);
      expect(ctx.tokenService.revokeAllSessions).toHaveBeenCalledWith(
        employeeId,
      );
      expect(ctx.tokenService.clearAccountBlacklist).not.toHaveBeenCalled();
    });

    it('revokes nothing when the update write fails', async () => {
      const ctx = setup();
      ctx.prisma.employee.findFirst.mockResolvedValue(employeeRow());
      ctx.prisma.employee.update.mockRejectedValue(new Error('write failed'));

      await expect(
        ctx.service.update(ownerId, employeeId, {
          password: 'new-secret',
        } as never),
      ).rejects.toThrow('write failed');

      // Revocation only happens after the committed write.
      expect(ctx.tokenService.revokeAllSessions).not.toHaveBeenCalled();
      expect(ctx.tokenService.clearAccountBlacklist).not.toHaveBeenCalled();
    });

    it('revokes but never clears the blacklist when the password changes while re-activating', async () => {
      const ctx = setup();
      ctx.prisma.employee.findFirst.mockResolvedValue(
        employeeRow({ isActive: false }),
      );
      ctx.prisma.employee.update.mockResolvedValue(
        employeeRow({ isActive: true }),
      );

      await ctx.service.update(ownerId, employeeId, {
        password: 'new-secret',
        isActive: true,
      } as never);

      expect(ctx.tokenService.revokeAllSessions).toHaveBeenCalledTimes(1);
      expect(ctx.tokenService.revokeAllSessions).toHaveBeenCalledWith(
        employeeId,
      );
      // Clearing after revoking would delete the bl_user cutoff the revoke
      // just wrote, handing the old sessions back.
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
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });

    it('audits the edit with before/after in the same transaction', async () => {
      const ctx = setup();
      ctx.prisma.employee.findFirst.mockResolvedValue(employeeRow());
      ctx.prisma.employee.update.mockResolvedValue(
        employeeRow({ name: 'حسن', isActive: false }),
      );

      await ctx.service.update(
        ownerId,
        employeeId,
        { name: 'حسن', isActive: false } as never,
        'req-7',
      );

      expect(ctx.auditService.record).toHaveBeenCalledTimes(1);
      const auditArgs = ctx.auditService.record.mock.calls[0] as unknown[];
      const entry = auditArgs[0] as {
        actorId: string;
        ownerId: string;
        action: string;
        targetType: string;
        targetId: string;
        details: Record<string, unknown>;
        requestId?: string;
      };
      expect(entry).toMatchObject({
        actorId: ownerId,
        ownerId,
        action: 'employee.updated',
        targetType: 'employee',
        targetId: employeeId,
        requestId: 'req-7',
      });
      expect(entry.details.before).toMatchObject({
        name: 'علی',
        isActive: true,
        cashRegisterIds: [registerA],
      });
      expect(entry.details.after).toMatchObject({
        name: 'حسن',
        isActive: false,
      });
      // The row joins the employee transaction, never the base client.
      expect(auditArgs[1]).toBe(ctx.prisma);
    });

    it('propagates a failed audit write instead of reporting success', async () => {
      const ctx = setup();
      ctx.prisma.employee.findFirst.mockResolvedValue(employeeRow());
      ctx.prisma.employee.update.mockResolvedValue(employeeRow());
      ctx.auditService.record.mockRejectedValue(new Error('audit store down'));

      await expect(
        ctx.service.update(ownerId, employeeId, { name: 'حسن' } as never),
      ).rejects.toThrow('audit store down');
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

    it('audits the deletion in the same transaction', async () => {
      const ctx = setup();
      ctx.prisma.employee.findFirst.mockResolvedValue(employeeRow());
      ctx.prisma.shift.findFirst.mockResolvedValue(null);
      ctx.prisma.employee.deleteMany.mockResolvedValue({ count: 1 });

      await ctx.service.remove(ownerId, employeeId, 'req-9');

      expect(ctx.auditService.record).toHaveBeenCalledTimes(1);
      const auditArgs = ctx.auditService.record.mock.calls[0] as unknown[];
      const entry = auditArgs[0] as {
        action: string;
        ownerId: string;
        targetId: string;
        requestId?: string;
        details: Record<string, unknown>;
      };
      expect(entry).toMatchObject({
        action: 'employee.deleted',
        ownerId,
        targetId: employeeId,
        requestId: 'req-9',
      });
      expect(entry.details).toMatchObject({ employeeId, username: 'ali' });
      // The row joins the delete transaction, never the base client.
      expect(auditArgs[1]).toBe(ctx.prisma);
    });

    it('writes no audit row when the employee was already gone', async () => {
      const ctx = setup();
      ctx.prisma.employee.findFirst.mockResolvedValue(employeeRow());
      ctx.prisma.shift.findFirst.mockResolvedValue(null);
      ctx.prisma.employee.deleteMany.mockResolvedValue({ count: 0 });

      await ctx.service.remove(ownerId, employeeId);

      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });
  });
});
