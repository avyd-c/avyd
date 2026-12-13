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
import { ShiftController } from './shift.controller';
import { ResponseFactory } from 'src/common/response/response.factory';
import { MessageResult } from 'src/common/response/result';

const ownerId = randomUUID();
const employeeId = randomUUID();
const registerId = randomUUID();

function setup() {
  const service = {
    clockIn: jest.fn().mockResolvedValue({ shift: {} }),
    clockOut: jest.fn().mockResolvedValue({ shift: {} }),
    getOpenShift: jest.fn().mockResolvedValue({ shift: null }),
    getOpenOwnerShift: jest.fn().mockResolvedValue({ shift: null }),
    list: jest.fn().mockResolvedValue({ items: [] }),
    report: jest.fn().mockResolvedValue({ items: [], totals: {} }),
    performance: jest.fn().mockResolvedValue({ items: [] }),
    getShift: jest.fn().mockResolvedValue({ shift: {} }),
  };
  const results = new ResponseFactory();
  const controller = new ShiftController(service as never, results);
  return { controller, service };
}

describe('ShiftController', () => {
  describe('clockIn', () => {
    it('ignores the body employee for an employee caller and uses the token identity', async () => {
      const { controller, service } = setup();

      const result = await controller.clockIn(
        {
          cashRegisterId: registerId,
          employeeId: randomUUID(),
          openingCash: 100,
        } as never,
        { userId: employeeId, ownerId, role: 'employee' } as never,
      );

      expect(service.clockIn).toHaveBeenCalledWith(
        ownerId,
        employeeId,
        registerId,
        100,
      );
      expect(result).toBeInstanceOf(MessageResult);
      expect(result.messageKey).toBe('shift.clocked_in');
    });

    it('self-opens with a null employee when the owner sends none', async () => {
      const { controller, service } = setup();

      await controller.clockIn(
        { cashRegisterId: registerId } as never,
        { userId: ownerId, role: 'user' } as never,
      );

      expect(service.clockIn).toHaveBeenCalledWith(
        ownerId,
        null,
        registerId,
        undefined,
      );
    });

    it('forwards an explicit employee uuid for an owner open', async () => {
      const { controller, service } = setup();

      await controller.clockIn(
        { cashRegisterId: registerId, employeeId } as never,
        { userId: ownerId, role: 'user' } as never,
      );

      expect(service.clockIn).toHaveBeenCalledWith(
        ownerId,
        employeeId,
        registerId,
        undefined,
      );
    });

    it('still lets the service reject an unassigned register for a capable employee', async () => {
      const { controller, service } = setup();
      service.clockIn.mockRejectedValue(
        new ForbiddenException('shift.register_not_assigned'),
      );

      const call = controller.clockIn(
        { cashRegisterId: registerId } as never,
        {
          userId: employeeId,
          ownerId,
          role: 'employee',
          capabilities: ['shifts:write'],
        } as never,
      );

      // A capability never bypasses register assignment: the service owns it.
      await expect(call).rejects.toMatchObject({
        message: 'shift.register_not_assigned',
      });
      expect(service.clockIn).toHaveBeenCalledTimes(1);
    });
  });

  describe('open', () => {
    it('reads the employee open shift for an employee caller', async () => {
      const { controller, service } = setup();

      const result = await controller.open({
        userId: employeeId,
        ownerId,
        role: 'employee',
      } as never);

      expect(service.getOpenShift).toHaveBeenCalledWith(employeeId);
      expect(service.getOpenOwnerShift).not.toHaveBeenCalled();
      expect(result).toBeInstanceOf(MessageResult);
      expect(result.messageKey).toBe('shift.open_fetched');
    });

    it('reads the owner-self open shift for an owner caller', async () => {
      const { controller, service } = setup();

      const result = await controller.open({
        userId: ownerId,
        role: 'user',
      } as never);

      expect(service.getOpenOwnerShift).toHaveBeenCalledWith(ownerId);
      expect(service.getOpenShift).not.toHaveBeenCalled();
      expect(result).toBeInstanceOf(MessageResult);
      expect(result.messageKey).toBe('shift.open_fetched');
    });
  });

  describe('reads', () => {
    it('forces the shift list to the caller for employees', async () => {
      const { controller, service } = setup();
      const query = { from: '2026-10-01' } as never;

      await controller.list(query, {
        userId: employeeId,
        ownerId,
        role: 'employee',
      } as never);

      expect(service.list).toHaveBeenCalledWith(ownerId, query, employeeId);
    });

    it('lists without a forced employee for owners', async () => {
      const { controller, service } = setup();
      const query = { employeeId } as never;

      await controller.list(query, {
        userId: ownerId,
        role: 'user',
      } as never);

      expect(service.list).toHaveBeenCalledWith(ownerId, query, undefined);
    });

    it('forces the report to the caller for employees', async () => {
      const { controller, service } = setup();
      const query = {} as never;

      await controller.report(query, {
        userId: employeeId,
        ownerId,
        role: 'employee',
      } as never);

      expect(service.report).toHaveBeenCalledWith(ownerId, query, employeeId);
    });

    it('forces performance to the caller for employees', async () => {
      const { controller, service } = setup();
      const query = {} as never;

      const result = await controller.performance(query, {
        userId: employeeId,
        ownerId,
        role: 'employee',
      } as never);

      expect(service.performance).toHaveBeenCalledWith(
        ownerId,
        query,
        employeeId,
      );
      expect(result.messageKey).toBe('shift.performance_fetched');
    });
  });
});

describe('ShiftController capability enforcement (#258)', () => {
  type Handler = (...args: never[]) => unknown;

  const routes: Array<[string, Handler, string]> = [
    ['clockIn', ShiftController.prototype.clockIn, 'shifts:write'],
    ['clockOut', ShiftController.prototype.clockOut, 'shifts:write'],
    ['open', ShiftController.prototype.open, 'shifts:read'],
    ['list', ShiftController.prototype.list, 'shifts:read'],
    ['performance', ShiftController.prototype.performance, 'reports:read'],
    ['report', ShiftController.prototype.report, 'reports:read'],
  ];

  function guardsOf(handler: Handler) {
    return (Reflect.getMetadata(GUARDS_METADATA, handler) ?? []) as unknown[];
  }

  function requiredOf(handler: Handler) {
    return Reflect.getMetadata(REQUIRED_CAPABILITIES, handler) as
      | string[]
      | undefined;
  }

  function callerContext(handler: Handler, user: Record<string, unknown>) {
    return {
      getHandler: () => handler,
      switchToHttp: () => ({ getRequest: () => ({ user }) }),
    } as never;
  }

  it.each(routes)('%s requires %s', (_, handler: Handler, capability) => {
    const guards = guardsOf(handler);

    expect(requiredOf(handler)).toEqual([capability]);
    expect(guards.indexOf(JwtAuthGuard)).toBeGreaterThanOrEqual(0);
    expect(guards.indexOf(CapabilitiesGuard)).toBeGreaterThan(
      guards.indexOf(JwtAuthGuard),
    );
  });

  it('denies an employee without shifts:write', async () => {
    const { controller, service } = setup();
    const handler: Handler = ShiftController.prototype.clockIn;
    const guard = new CapabilitiesGuard(new Reflector());
    const ctx = callerContext(handler, {
      role: 'employee',
      capabilities: ['shifts:read'],
    });

    const clockIn = async () => {
      guard.canActivate(ctx);
      return controller.clockIn(
        { cashRegisterId: registerId } as never,
        { userId: employeeId, ownerId, role: 'employee' } as never,
      );
    };

    await expect(clockIn()).rejects.toThrow(ForbiddenException);
    expect(service.clockIn).not.toHaveBeenCalled();
  });

  it('denies an employee without shifts:read', async () => {
    const { controller, service } = setup();
    const handler: Handler = ShiftController.prototype.list;
    const guard = new CapabilitiesGuard(new Reflector());
    const ctx = callerContext(handler, {
      role: 'employee',
      capabilities: ['shifts:write'],
    });

    const list = async () => {
      guard.canActivate(ctx);
      return controller.list(
        {} as never,
        { userId: employeeId, ownerId, role: 'employee' } as never,
      );
    };

    await expect(list()).rejects.toThrow(ForbiddenException);
    expect(service.list).not.toHaveBeenCalled();
  });

  it('admits an employee holding shifts:write', async () => {
    const { controller, service } = setup();
    const handler: Handler = ShiftController.prototype.clockIn;
    const guard = new CapabilitiesGuard(new Reflector());
    const ctx = callerContext(handler, {
      role: 'employee',
      capabilities: ['shifts:write'],
    });

    expect(guard.canActivate(ctx)).toBe(true);
    await controller.clockIn(
      { cashRegisterId: registerId } as never,
      { userId: employeeId, ownerId, role: 'employee' } as never,
    );

    // The capability never replaces the assignment check: the service still
    // receives the token identity and the register, and owns the refusal.
    expect(service.clockIn).toHaveBeenCalledWith(
      ownerId,
      employeeId,
      registerId,
      undefined,
    );
  });

  it('admits an employee holding shifts:read', async () => {
    const { controller, service } = setup();
    const handler: Handler = ShiftController.prototype.list;
    const guard = new CapabilitiesGuard(new Reflector());
    const ctx = callerContext(handler, {
      role: 'employee',
      capabilities: ['shifts:read'],
    });

    expect(guard.canActivate(ctx)).toBe(true);
    await controller.list(
      {} as never,
      { userId: employeeId, ownerId, role: 'employee' } as never,
    );

    expect(service.list).toHaveBeenCalledWith(ownerId, {}, employeeId);
  });

  it('denies an employee without reports:read', async () => {
    const { controller, service } = setup();
    const handler: Handler = ShiftController.prototype.report;
    const guard = new CapabilitiesGuard(new Reflector());
    const ctx = callerContext(handler, {
      role: 'employee',
      capabilities: ['shifts:read'],
    });

    const report = async () => {
      guard.canActivate(ctx);
      return controller.report(
        {} as never,
        { userId: employeeId, ownerId, role: 'employee' } as never,
      );
    };

    await expect(report()).rejects.toThrow(ForbiddenException);
    expect(service.report).not.toHaveBeenCalled();
  });

  it('admits an employee holding reports:read', async () => {
    const { controller, service } = setup();
    const handler: Handler = ShiftController.prototype.report;
    const guard = new CapabilitiesGuard(new Reflector());
    const ctx = callerContext(handler, {
      role: 'employee',
      capabilities: ['reports:read'],
    });

    expect(guard.canActivate(ctx)).toBe(true);
    await controller.report(
      {} as never,
      { userId: employeeId, ownerId, role: 'employee' } as never,
    );

    expect(service.report).toHaveBeenCalledWith(ownerId, {}, employeeId);
  });

  it('leaves the owner and admin unlimited', () => {
    const guard = new CapabilitiesGuard(new Reflector());
    const handler: Handler = ShiftController.prototype.list;

    expect(guard.canActivate(callerContext(handler, { role: 'user' }))).toBe(
      true,
    );
    expect(guard.canActivate(callerContext(handler, { role: 'admin' }))).toBe(
      true,
    );
  });
});
