/*
 * Route handlers are read as values below so their decorator metadata can be
 * inspected. They are never invoked unbound.
 */
/* eslint-disable @typescript-eslint/unbound-method */
import { ForbiddenException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { ThrottlerGuard } from '@nestjs/throttler';
import { randomUUID } from 'crypto';
import { REQUIRED_CAPABILITIES } from 'src/auth/decorators/capabilities.decorator';
import { CapabilitiesGuard } from 'src/auth/guards/capabilities.guard';
import { JwtAuthGuard } from 'src/auth/guards/jwt-auth.guard';
import { RolesGuard } from 'src/auth/guards/roles.guard';
import { ResponseFactory } from 'src/common/response/response.factory';
import { DataResult, PaginatedResult } from 'src/common/response/result';
import { ListExpensesDto } from '../dto/list-expenses.dto';
import { ExpenseController } from './expense.controller';

const ownerId = randomUUID();
const employeeId = randomUUID();
const expenseId = randomUUID();

function setup() {
  const service = {
    list: jest.fn().mockResolvedValue({ items: [], total: 0 }),
    getById: jest.fn().mockResolvedValue({ id: expenseId }),
    create: jest.fn().mockResolvedValue({ id: expenseId }),
    update: jest.fn().mockResolvedValue({ id: expenseId }),
    remove: jest.fn().mockResolvedValue(undefined),
  };
  const results = new ResponseFactory();
  const controller = new ExpenseController(service as never, results);
  return { controller, service };
}

type Handler = (...args: never[]) => unknown;

function guardsOf(handler: Handler) {
  return (Reflect.getMetadata(GUARDS_METADATA, handler) ?? []) as unknown[];
}

function callerContext(handler: Handler, user: Record<string, unknown>) {
  return {
    getHandler: () => handler,
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as never;
}

describe('ExpenseController', () => {
  it('pins the read to the owner tenant even for an employee token', async () => {
    const { controller, service } = setup();
    const query = Object.assign(new ListExpensesDto(), { page: 2, limit: 10 });

    const result = await controller.listExpenses(query, {
      userId: employeeId,
      ownerId,
      role: 'employee',
    } as never);

    // The employee's own userId is not the tenant.
    expect(service.list).toHaveBeenCalledWith(ownerId, query);
    expect(service.list).not.toHaveBeenCalledWith(employeeId, query);
    expect(result).toBeInstanceOf(PaginatedResult);
    expect((result as PaginatedResult<unknown>).page).toBe(2);
    expect((result as PaginatedResult<unknown>).limit).toBe(10);
  });

  it('forwards tenant and id for the detail read', async () => {
    const { controller, service } = setup();
    const params = { id: expenseId };
    const caller = { userId: ownerId, ownerId, role: 'user' } as never;

    const result = await controller.getExpenseById(params, caller);

    expect(service.getById).toHaveBeenCalledWith(ownerId, expenseId);
    expect(result).toBeInstanceOf(DataResult);
  });

  it('passes the employee id only for an employee caller', async () => {
    const { controller, service } = setup();
    const employee = {
      userId: employeeId,
      ownerId,
      role: 'employee',
    } as never;
    const owner = { userId: ownerId, ownerId, role: 'user' } as never;

    await controller.createExpense({ category: 'rent' } as never, employee);
    await controller.createExpense({ category: 'rent' } as never, owner);

    expect(service.create).toHaveBeenNthCalledWith(
      1,
      ownerId,
      expect.objectContaining({ category: 'rent' }),
      employeeId,
    );
    expect(service.create).toHaveBeenNthCalledWith(
      2,
      ownerId,
      expect.objectContaining({ category: 'rent' }),
      undefined,
    );
  });

  it('answers each write with its message key', async () => {
    const { controller } = setup();
    const caller = { userId: ownerId, ownerId, role: 'user' } as never;

    const created = await controller.createExpense({} as never, caller);
    const updated = await controller.updateExpense({} as never, caller);
    const deleted = await controller.deleteExpense({ id: expenseId }, caller);

    expect(created).toMatchObject({ messageKey: 'expense.created' });
    expect(updated).toMatchObject({ messageKey: 'expense.updated' });
    expect(deleted).toMatchObject({ messageKey: 'expense.deleted' });
  });
});

describe('ExpenseController capability enforcement (#271)', () => {
  const listHandler: Handler = ExpenseController.prototype.listExpenses;
  const detailHandler: Handler = ExpenseController.prototype.getExpenseById;
  const createHandler: Handler = ExpenseController.prototype.createExpense;
  const updateHandler: Handler = ExpenseController.prototype.updateExpense;
  const deleteHandler: Handler = ExpenseController.prototype.deleteExpense;

  it('requires expenses:read behind JWT and roles on both reads', () => {
    for (const handler of [listHandler, detailHandler]) {
      const guards = guardsOf(handler);
      expect(
        Reflect.getMetadata(REQUIRED_CAPABILITIES, handler) as unknown,
      ).toEqual(['expenses:read']);
      expect(guards.indexOf(JwtAuthGuard)).toBeGreaterThanOrEqual(0);
      expect(guards.indexOf(RolesGuard)).toBeGreaterThan(
        guards.indexOf(JwtAuthGuard),
      );
      expect(guards.indexOf(CapabilitiesGuard)).toBeGreaterThan(
        guards.indexOf(RolesGuard),
      );
    }
  });

  it('requires expenses:write and an effective throttle on every write', () => {
    for (const handler of [createHandler, updateHandler, deleteHandler]) {
      const guards = guardsOf(handler);
      expect(
        Reflect.getMetadata(REQUIRED_CAPABILITIES, handler) as unknown,
      ).toEqual(['expenses:write']);
      expect(guards).toContain(CapabilitiesGuard);
      // @Throttle alone enforces nothing: the route must also carry the guard.
      expect(guards).toContain(ThrottlerGuard);
    }
  });

  it('denies an employee without expenses:read and calls nothing', () => {
    const { service } = setup();
    const guard = new CapabilitiesGuard(new Reflector());
    const ctx = callerContext(listHandler, {
      role: 'employee',
      capabilities: [],
    });

    expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
    expect(service.list).not.toHaveBeenCalled();
  });

  it('denies an employee holding only expenses:read on a write', () => {
    const { service } = setup();
    const guard = new CapabilitiesGuard(new Reflector());
    const ctx = callerContext(createHandler, {
      role: 'employee',
      capabilities: ['expenses:read'],
    });

    expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
    expect(service.create).not.toHaveBeenCalled();
  });

  it('admits an employee holding the write capability', () => {
    const guard = new CapabilitiesGuard(new Reflector());
    const ctx = callerContext(createHandler, {
      role: 'employee',
      capabilities: ['expenses:write'],
    });

    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('leaves the owner and admin unlimited', () => {
    const guard = new CapabilitiesGuard(new Reflector());
    const ownerCtx = callerContext(createHandler, { role: 'user' });
    const adminCtx = callerContext(createHandler, { role: 'admin' });

    expect(guard.canActivate(ownerCtx)).toBe(true);
    expect(guard.canActivate(adminCtx)).toBe(true);
  });
});
