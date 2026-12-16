/*
 * Route handlers are read as values below so their decorator metadata can be
 * inspected. They are never invoked unbound.
 */
/* eslint-disable @typescript-eslint/unbound-method */
import { ForbiddenException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { randomUUID } from 'crypto';
import { REQUIRED_CAPABILITIES } from '../../auth/decorators/capabilities.decorator';
import { CapabilitiesGuard } from '../../auth/guards/capabilities.guard';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { MessageResult, PaginatedResult } from '../../common/response/result';
import { ResponseFactory } from '../../common/response/response.factory';
import { OrderController } from '../../order/controllers/order.controller';
import { KitchenController } from './kitchen.controller';

const ownerId = randomUUID();

function setup() {
  const kitchenService = {
    listQueue: jest.fn().mockResolvedValue({
      serverTime: new Date().toISOString(),
      items: [],
      total: 0,
    }),
    markReady: jest.fn(),
  };
  const results = new ResponseFactory();
  const controller = new KitchenController(kitchenService as never, results);
  return { controller, kitchenService };
}

describe('KitchenController', () => {
  it('returns the queue page as a paginated result', async () => {
    const { controller, kitchenService } = setup();
    const query = { pageNumber: 2, pageSize: 10 } as never;

    const result = await controller.listKitchenOrders(query, {
      userId: ownerId,
    } as never);

    expect(kitchenService.listQueue).toHaveBeenCalledWith(ownerId, query);
    expect(result).toBeInstanceOf(PaginatedResult);
    // The page arithmetic reaches the envelope's meta, like every other list.
    expect(result).toMatchObject({
      items: [],
      page: 2,
      limit: 10,
      total: 0,
      totalPages: 0,
    });
  });

  it('scopes an employee token to its owner tenant', async () => {
    const { controller, kitchenService } = setup();
    const employeeId = randomUUID();

    await controller.listKitchenOrders(
      { pageNumber: 1, pageSize: 20 } as never,
      {
        userId: employeeId,
        ownerId,
        role: 'employee',
      } as never,
    );

    expect(kitchenService.listQueue).toHaveBeenCalledWith(
      ownerId,
      expect.anything(),
    );
  });

  it('forwards the employee id and request id on the ready move', async () => {
    const { controller, kitchenService } = setup();
    const employeeId = randomUUID();
    const orderId = randomUUID();
    const dto = { orderId, to: 'ready' } as never;

    await controller.changeKitchenStatus(
      dto,
      { userId: employeeId, ownerId, role: 'employee' } as never,
      { id: 'req-1' } as never,
    );

    // The kitchen has no register: the employee is only the actor.
    expect(kitchenService.markReady).toHaveBeenCalledWith(
      ownerId,
      dto,
      employeeId,
      'req-1',
    );
  });

  it('passes no actor for an owner token', async () => {
    const { controller, kitchenService } = setup();

    await controller.changeKitchenStatus(
      { orderId: randomUUID(), to: 'ready' } as never,
      { userId: ownerId, role: 'user' } as never,
      { id: 'req-2' } as never,
    );

    expect(kitchenService.markReady).toHaveBeenCalledWith(
      ownerId,
      expect.anything(),
      undefined,
      'req-2',
    );
  });

  it('answers with the shared status-changed message', async () => {
    const { controller, kitchenService } = setup();
    kitchenService.markReady.mockResolvedValue({ id: randomUUID() });

    const result = await controller.changeKitchenStatus(
      { orderId: randomUUID(), to: 'ready' } as never,
      { userId: ownerId, role: 'user' } as never,
      { id: 'req-3' } as never,
    );

    expect(result).toBeInstanceOf(MessageResult);
    expect(result.messageKey).toBe('order.status_changed');
  });
});

describe('KitchenController capability enforcement (#203)', () => {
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

  it('the queue read requires kitchen:read behind the JWT and roles guards', () => {
    const handler: Handler = KitchenController.prototype.listKitchenOrders;
    const guards = guardsOf(handler);

    expect(
      Reflect.getMetadata(REQUIRED_CAPABILITIES, handler) as unknown,
    ).toEqual(['kitchen:read']);
    expect(guards.indexOf(JwtAuthGuard)).toBeGreaterThanOrEqual(0);
    expect(guards.indexOf(RolesGuard)).toBeGreaterThan(
      guards.indexOf(JwtAuthGuard),
    );
    expect(guards.indexOf(CapabilitiesGuard)).toBeGreaterThan(
      guards.indexOf(RolesGuard),
    );
  });

  it('the ready move requires kitchen:write', () => {
    const handler: Handler = KitchenController.prototype.changeKitchenStatus;

    expect(
      Reflect.getMetadata(REQUIRED_CAPABILITIES, handler) as unknown,
    ).toEqual(['kitchen:write']);
    expect(Reflect.getMetadata('roles', handler)).toEqual([
      'user',
      'admin',
      'employee',
    ]);
  });

  it('denies an employee without kitchen:read and reads nothing', async () => {
    const { controller, kitchenService } = setup();
    const handler: Handler = KitchenController.prototype.listKitchenOrders;
    const guard = new CapabilitiesGuard(new Reflector());
    const ctx = callerContext(handler, { role: 'employee', capabilities: [] });

    const read = async () => {
      guard.canActivate(ctx);
      return controller.listKitchenOrders(
        { pageNumber: 1, pageSize: 20 } as never,
        { userId: randomUUID(), ownerId, role: 'employee' } as never,
      );
    };

    await expect(read()).rejects.toThrow(ForbiddenException);
    expect(kitchenService.listQueue).not.toHaveBeenCalled();
  });

  it('a kitchen grant never satisfies an order mutation route', () => {
    const guard = new CapabilitiesGuard(new Reflector());
    const kitchenGrant = {
      role: 'employee',
      capabilities: ['kitchen:read', 'kitchen:write'],
    };
    const orderMutations: Handler[] = [
      OrderController.prototype.changeStatus,
      OrderController.prototype.registerTender,
      OrderController.prototype.refundOrder,
      OrderController.prototype.initiateOrderPayment,
    ];

    // Cancel, payment and every other order move require orders:write, which
    // a kitchen token does not hold: the guard refuses them all.
    for (const handler of orderMutations) {
      expect(() =>
        guard.canActivate(callerContext(handler, kitchenGrant)),
      ).toThrow(ForbiddenException);
    }
  });

  it('leaves the owner and admin unlimited', () => {
    const guard = new CapabilitiesGuard(new Reflector());
    const handler: Handler = KitchenController.prototype.changeKitchenStatus;

    expect(guard.canActivate(callerContext(handler, { role: 'user' }))).toBe(
      true,
    );
    expect(guard.canActivate(callerContext(handler, { role: 'admin' }))).toBe(
      true,
    );
  });
});
