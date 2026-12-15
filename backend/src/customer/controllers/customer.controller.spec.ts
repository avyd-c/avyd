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
import {
  DataResult,
  MessageResult,
  PaginatedResult,
} from '../../common/response/result';
import { ResponseFactory } from '../../common/response/response.factory';
import { ListCustomersDto } from '../dto/list-customers.dto';
import { ListCustomerPointsDto } from '../dto/list-customer-points.dto';
import { CustomerController } from './customer.controller';

const ownerId = randomUUID();
const customerId = randomUUID();

function customerView(overrides: Record<string, unknown> = {}) {
  return {
    id: customerId,
    _id: customerId,
    name: 'علی',
    phone: '09123456789',
    notes: '',
    preferences: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function setup() {
  const customerService = {
    create: jest.fn(),
    list: jest.fn(),
    getById: jest.fn(),
    update: jest.fn(),
    remove: jest.fn(),
    requireOwned: jest.fn(),
    resolveOrCreateByPhone: jest.fn(),
    linkDebtsByPhone: jest.fn(),
  };
  const loyaltyService = { getCustomerPoints: jest.fn() };
  const results = new ResponseFactory();
  const controller = new CustomerController(
    customerService as never,
    loyaltyService as never,
    results,
  );
  return { controller, customerService, loyaltyService };
}

/** One balance read as the loyalty service renders it. */
function pointsView(overrides: Record<string, unknown> = {}) {
  return {
    customerId,
    balance: 0,
    expiringSoon: 0,
    entries: { items: [], total: 0, page: 1, limit: 20 },
    ...overrides,
  };
}

describe('CustomerController', () => {
  it('lists as a paginated result with the DTO bounds', async () => {
    const { controller, customerService } = setup();
    customerService.list.mockResolvedValue({
      items: [customerView()],
      total: 1,
    });
    const query = Object.assign(new ListCustomersDto(), { page: 2, limit: 5 });

    const result = await controller.listCustomers(query, {
      userId: ownerId,
    } as never);

    expect(customerService.list).toHaveBeenCalledWith(ownerId, query);
    expect(result).toBeInstanceOf(PaginatedResult);
    expect(result).toMatchObject({ page: 2, limit: 5, total: 1 });
  });

  it('reads one customer as plain data', async () => {
    const { controller, customerService } = setup();
    customerService.getById.mockResolvedValue(customerView());

    const result = await controller.getCustomerById(
      { id: customerId } as never,
      { userId: ownerId } as never,
    );

    expect(customerService.getById).toHaveBeenCalledWith(ownerId, customerId);
    expect(result).toBeInstanceOf(DataResult);
    expect(result).toMatchObject({ data: { id: customerId } });
  });

  it('reads one customer’s points with the tenant and the retrieved message', async () => {
    const { controller, loyaltyService } = setup();
    loyaltyService.getCustomerPoints.mockResolvedValue(pointsView());
    const query = Object.assign(new ListCustomerPointsDto(), {
      page: 2,
      limit: 5,
      reason: 'earn',
    });

    const result = await controller.getCustomerPoints(
      { id: customerId } as never,
      query,
      { userId: ownerId } as never,
    );

    expect(loyaltyService.getCustomerPoints).toHaveBeenCalledWith(
      ownerId,
      customerId,
      query,
    );
    expect(result).toBeInstanceOf(MessageResult);
    expect(result.messageKey).toBe('customer.loyalty_points_retrieved');
  });

  it('resolves the points tenant from an employee token’s owner', async () => {
    const { controller, loyaltyService } = setup();
    const employeeId = randomUUID();
    loyaltyService.getCustomerPoints.mockResolvedValue(pointsView());

    await controller.getCustomerPoints(
      { id: customerId } as never,
      Object.assign(new ListCustomerPointsDto(), {}),
      { userId: employeeId, ownerId, role: 'employee' } as never,
    );

    // The employee id is its own row, never a customer tenant.
    expect(loyaltyService.getCustomerPoints).toHaveBeenCalledWith(
      ownerId,
      customerId,
      expect.anything(),
    );
    expect(loyaltyService.getCustomerPoints).not.toHaveBeenCalledWith(
      employeeId,
      customerId,
      expect.anything(),
    );
  });

  it('creates with the created message key', async () => {
    const { controller, customerService } = setup();
    customerService.create.mockResolvedValue(customerView());
    const dto = { name: 'علی', phone: '09123456789' } as never;

    const result = await controller.createCustomer(dto, {
      userId: ownerId,
    } as never);

    expect(customerService.create).toHaveBeenCalledWith(ownerId, dto);
    expect(result).toBeInstanceOf(MessageResult);
    expect(result.messageKey).toBe('customer.customer_created');
  });

  it('updates with the updated message key', async () => {
    const { controller, customerService } = setup();
    customerService.update.mockResolvedValue(customerView());
    const dto = { id: customerId, name: 'رضا' } as never;

    const result = await controller.updateCustomer(dto, {
      userId: ownerId,
    } as never);

    expect(customerService.update).toHaveBeenCalledWith(ownerId, dto);
    expect(result).toBeInstanceOf(MessageResult);
    expect(result.messageKey).toBe('customer.customer_updated');
  });

  it('deletes softly and answers with the deleted message only', async () => {
    const { controller, customerService } = setup();
    customerService.remove.mockResolvedValue(undefined);

    const result = await controller.deleteCustomer(
      { id: customerId } as never,
      { userId: ownerId } as never,
    );

    expect(customerService.remove).toHaveBeenCalledWith(ownerId, customerId);
    expect(result).toBeInstanceOf(MessageResult);
    expect(result.messageKey).toBe('customer.customer_deleted');
  });
});

describe('CustomerController capability enforcement (#258)', () => {
  type Handler = (...args: never[]) => unknown;

  const reads: Array<[string, Handler]> = [
    ['listCustomers', CustomerController.prototype.listCustomers],
    ['getCustomerById', CustomerController.prototype.getCustomerById],
    ['getCustomerPoints', CustomerController.prototype.getCustomerPoints],
  ];

  function guardsOf(handler: Handler) {
    return (Reflect.getMetadata(GUARDS_METADATA, handler) ?? []) as unknown[];
  }

  function callerContext(handler: Handler, user: Record<string, unknown>) {
    return {
      getHandler: () => handler,
      switchToHttp: () => ({ getRequest: () => ({ user }) }),
    } as never;
  }

  it.each(reads)('%s requires customers:read', (_, handler: Handler) => {
    const guards = guardsOf(handler);

    expect(
      Reflect.getMetadata(REQUIRED_CAPABILITIES, handler) as unknown,
    ).toEqual(['customers:read']);
    expect(guards.indexOf(JwtAuthGuard)).toBeGreaterThanOrEqual(0);
    expect(guards.indexOf(RolesGuard)).toBeGreaterThan(
      guards.indexOf(JwtAuthGuard),
    );
    expect(guards.indexOf(CapabilitiesGuard)).toBeGreaterThan(
      guards.indexOf(RolesGuard),
    );
  });

  it('denies an employee without customers:read', async () => {
    const { controller, customerService } = setup();
    const handler: Handler = CustomerController.prototype.listCustomers;
    const guard = new CapabilitiesGuard(new Reflector());
    const ctx = callerContext(handler, { role: 'employee', capabilities: [] });

    const list = async () => {
      guard.canActivate(ctx);
      return controller.listCustomers(
        Object.assign(new ListCustomersDto(), { page: 1, limit: 20 }),
        { userId: randomUUID(), ownerId, role: 'employee' } as never,
      );
    };

    await expect(list()).rejects.toThrow(ForbiddenException);
    expect(customerService.list).not.toHaveBeenCalled();
  });

  it('reads the tenant for an employee holding customers:read', async () => {
    const { controller, customerService } = setup();
    const employeeId = randomUUID();
    const handler: Handler = CustomerController.prototype.listCustomers;
    const guard = new CapabilitiesGuard(new Reflector());
    const ctx = callerContext(handler, {
      role: 'employee',
      capabilities: ['customers:read'],
    });
    customerService.list.mockResolvedValue({ items: [], total: 0 });
    const query = Object.assign(new ListCustomersDto(), { page: 1, limit: 20 });

    expect(guard.canActivate(ctx)).toBe(true);
    await controller.listCustomers(query, {
      userId: employeeId,
      ownerId,
      role: 'employee',
    } as never);

    // The tenant is the owner: the employee id is never a customer tenant.
    expect(customerService.list).toHaveBeenCalledWith(ownerId, query);
    expect(customerService.list).not.toHaveBeenCalledWith(employeeId, query);
  });

  it('reads one customer for a capable employee', async () => {
    const { controller, customerService } = setup();
    const employeeId = randomUUID();
    const handler: Handler = CustomerController.prototype.getCustomerById;
    const guard = new CapabilitiesGuard(new Reflector());
    const ctx = callerContext(handler, {
      role: 'employee',
      capabilities: ['customers:read'],
    });
    customerService.getById.mockResolvedValue(customerView());

    expect(guard.canActivate(ctx)).toBe(true);
    await controller.getCustomerById(
      { id: customerId } as never,
      { userId: employeeId, ownerId, role: 'employee' } as never,
    );

    expect(customerService.getById).toHaveBeenCalledWith(ownerId, customerId);
    expect(customerService.getById).not.toHaveBeenCalledWith(
      employeeId,
      customerId,
    );
  });

  it('leaves the owner and admin unlimited', () => {
    const guard = new CapabilitiesGuard(new Reflector());
    const handler: Handler = CustomerController.prototype.listCustomers;

    expect(guard.canActivate(callerContext(handler, { role: 'user' }))).toBe(
      true,
    );
    expect(guard.canActivate(callerContext(handler, { role: 'admin' }))).toBe(
      true,
    );
  });
});
