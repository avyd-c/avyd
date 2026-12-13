/*
 * Route handlers are read as values below so their decorator metadata can be
 * inspected. They are never invoked unbound.
 */
/* eslint-disable @typescript-eslint/unbound-method */
import { ForbiddenException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { randomUUID } from 'crypto';
import { REQUIRED_CAPABILITIES } from 'src/auth/decorators/capabilities.decorator';
import { CapabilitiesGuard } from 'src/auth/guards/capabilities.guard';
import { JwtAuthGuard } from 'src/auth/guards/jwt-auth.guard';
import { RolesGuard } from 'src/auth/guards/roles.guard';
import { CashRegisterController } from './cash-register.controller';
import { ResponseFactory } from 'src/common/response/response.factory';
import { MessageResult } from 'src/common/response/result';

const ownerId = randomUUID();
const callerId = randomUUID();

function setup() {
  const service = {
    list: jest.fn().mockResolvedValue({ items: [] }),
    listForEmployee: jest.fn().mockResolvedValue({ items: [] }),
  };
  const results = new ResponseFactory();
  const controller = new CashRegisterController(service as never, results);
  return { controller, service };
}

describe('CashRegisterController', () => {
  it('lists every owner register for a user caller', async () => {
    const { controller, service } = setup();

    const result = await controller.list({
      userId: ownerId,
      role: 'user',
    } as never);

    expect(service.list).toHaveBeenCalledWith(ownerId);
    expect(service.listForEmployee).not.toHaveBeenCalled();
    expect(result).toBeInstanceOf(MessageResult);
    expect(result.messageKey).toBe('cash_register.list_fetched');
  });

  it('lists only the assigned registers for an employee caller', async () => {
    const { controller, service } = setup();

    const result = await controller.list({
      userId: callerId,
      ownerId,
      role: 'employee',
    } as never);

    expect(service.listForEmployee).toHaveBeenCalledWith(ownerId, callerId);
    expect(service.list).not.toHaveBeenCalled();
    expect(result).toBeInstanceOf(MessageResult);
    expect(result.messageKey).toBe('cash_register.list_fetched');
  });

  it('returns an empty list (never 404) when the employee has no links', async () => {
    const { controller, service } = setup();
    service.listForEmployee.mockResolvedValue({ items: [] });

    const result = await controller.list({
      userId: callerId,
      ownerId,
      role: 'employee',
    } as never);

    expect(service.listForEmployee).toHaveBeenCalledWith(ownerId, callerId);
    expect((result as MessageResult<{ items: unknown[] }>).data).toEqual({
      items: [],
    });
  });
});

describe('CashRegisterController capability enforcement (#258)', () => {
  type Handler = (...args: never[]) => unknown;
  const handler: Handler = CashRegisterController.prototype.list;

  function guardsOf() {
    return (Reflect.getMetadata(GUARDS_METADATA, handler) ?? []) as unknown[];
  }

  function callerContext(user: Record<string, unknown>) {
    return {
      getHandler: () => handler,
      switchToHttp: () => ({ getRequest: () => ({ user }) }),
    } as never;
  }

  it('requires registers:read behind JWT and roles', () => {
    const guards = guardsOf();

    expect(
      Reflect.getMetadata(REQUIRED_CAPABILITIES, handler) as unknown,
    ).toEqual(['registers:read']);
    expect(guards.indexOf(JwtAuthGuard)).toBeGreaterThanOrEqual(0);
    expect(guards.indexOf(RolesGuard)).toBeGreaterThan(
      guards.indexOf(JwtAuthGuard),
    );
    expect(guards.indexOf(CapabilitiesGuard)).toBeGreaterThan(
      guards.indexOf(RolesGuard),
    );
  });

  it('denies an employee without registers:read', async () => {
    const { controller, service } = setup();
    const guard = new CapabilitiesGuard(new Reflector());
    const ctx = callerContext({ role: 'employee', capabilities: [] });

    const list = async () => {
      guard.canActivate(ctx);
      return controller.list({
        userId: callerId,
        ownerId,
        role: 'employee',
      } as never);
    };

    await expect(list()).rejects.toThrow(ForbiddenException);
    expect(service.listForEmployee).not.toHaveBeenCalled();
    expect(service.list).not.toHaveBeenCalled();
  });

  it('admits an employee holding registers:read', async () => {
    const { controller, service } = setup();
    const guard = new CapabilitiesGuard(new Reflector());
    const ctx = callerContext({
      role: 'employee',
      capabilities: ['registers:read'],
    });

    expect(guard.canActivate(ctx)).toBe(true);
    await controller.list({
      userId: callerId,
      ownerId,
      role: 'employee',
    } as never);

    // The capability never widens the read to every register of the tenant.
    expect(service.listForEmployee).toHaveBeenCalledWith(ownerId, callerId);
    expect(service.list).not.toHaveBeenCalled();
  });

  it('leaves the owner and admin unlimited', () => {
    const guard = new CapabilitiesGuard(new Reflector());

    expect(guard.canActivate(callerContext({ role: 'user' }))).toBe(true);
    expect(guard.canActivate(callerContext({ role: 'admin' }))).toBe(true);
  });
});
